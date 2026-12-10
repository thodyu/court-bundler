'use strict';

// What a PNG or a JPEG source would decode to, read from its header alone, so the
// bundle builder can refuse a source before pdf-lib or a viewer decodes it (build issue 35).
// Nothing here decodes a pixel. Each reader gives { width, height, decoded }, and
// a PNG's also rows and animated, or null for a header it cannot read. decoded is
// the bytes the decode holds, and rows the bytes a PNG's image data inflates to.
//
// PNG. pdf-lib's decoder (@pdf-lib/upng, called by PNG.load) makes these typed
// arrays for an image w pixels wide and h high, at bpp bits a pixel:
//
//   inflated   (ceil(w * bpp / 8) + 1) * h   the filtered scanlines, a filter byte
//                                            ahead of each row
//   RGBA       4 * w * h                     each pixel widened to 8-bit RGBA
//   RGB        3 * w * h                     the colour channels split from it
//   alpha      w * h                         and the alpha channel
//
// When pdf-lib decodes an interlaced image it makes one more byte a row in the
// inflated scanlines, and ceil(w * bpp / 8) * h more for the rows put back in order.
// The decoder frees nothing before it returns, so decoded is all of them: the
// inflated bytes, plus 8 * w * h. Held against pdf-lib on every colour type and
// depth, and on an interlaced file given to it as it is, the typed arrays it makes
// come to this figure to the byte. But pdf-lib is not given an interlaced image:
// png-rebuild.js writes it as a plain one, and pdf-lib decodes that. So for an
// interlaced source the figure is larger than what pdf-lib holds, by the extra byte
// a row and the rows put back. It is left as it is, so the cap refuses no image the
// figure let through before, and an interlaced source is held to a stricter bound
// than it needs. For a PNG that compresses well a process's working set rises by
// less, as the garbage collector frees some before the end. The figure leaves out
// about four lengths of the file: the file's own bytes, the PNG built from it for
// pdf-lib (png-rebuild.js), which is about as long, and the two copies the decoder
// takes of that. Before the decode, the image data runs through an inflate and a
// deflate in pieces, so for an image that is not interlaced it holds no copy of the
// data or of the rows. For an interlaced image it holds the packed rows of the image
// once, as it puts the rows of the passes in order, which is less than the figure
// counts. So the peak of a noisy PNG, whose file is a large share of its decode, is
// above the figure, and by more than that of a PNG of zeros whose decode is as large.
// The cap is unchanged.
//
// The image data inflates to the filtered scanlines, a filter byte and the packed
// samples of each row, which is the inflated figure above for an image that is not
// interlaced. An interlaced image holds the rows of each of its seven passes
// instead, and a pass with no pixels has no rows. That is rows.
//
// JPEG. pdf-lib embeds the file as it is and decodes none of it, so the figure is
// not what pdf-lib holds. It stands for the raster a viewer makes of it, 8-bit
// RGBA at 4 bytes a pixel, and 8 for samples wider than 8 bits. It is a rule of
// the cap, not a measure of any one viewer. For a note, pdf.js holds fewer bytes a
// pixel than that to decode a grey JPEG, which is not the cap's basis.

const MAX_PNG_SIDE = 2 ** 31 - 1;

// Each PNG colour type, with the bit depths the PNG table allows it and its
// samples a pixel.
const PNG_COLOUR = new Map([
  [0, { depths: [1, 2, 4, 8, 16], samples: 1 }],
  [2, { depths: [8, 16], samples: 3 }],
  [3, { depths: [1, 2, 4, 8], samples: 1 }],
  [4, { depths: [8, 16], samples: 2 }],
  [6, { depths: [8, 16], samples: 4 }],
]);

// Walks the chunks before IEND, where pdf-lib stops reading, for those that make
// the header's figure no bound on what pdf-lib holds or costs. Chunks are hopped
// by their lengths and only a text chunk's data is read. It gives { animated }, or
// null for a PNG that holds a second IHDR, a chunk that runs past the end of the
// file, or a text chunk without the NUL bytes the decoder searches for.
//
// An acTL chunk makes a PNG animated. pdf-lib refuses one of more than one frame,
// but only after it has decoded each frame onto the whole canvas, about 4 * w * h
// bytes a frame. A PNG of one frame is refused with them, since the decoder makes
// more arrays for it than the figure counts.
//
// pdf-lib runs its IHDR read on every IHDR chunk it meets, with no check of the
// chunk's place, and decodes at the last one's size. So an IHDR of 1 by 1 followed
// by one of 10,000 by 10,000 would pass a header read of the first chunk alone.
// The first chunk is at 8, and an IHDR anywhere after it is refused.
//
// The decoder also loops once for each byte a chunk declares, past the end of the
// file as well: a PLTE chunk, or a tRNS chunk of colour type 3, makes an array
// element for each, and an IDAT chunk, or an fdAT chunk after an acTL, copies
// each byte, up to 4.29 billion of them. So a chunk before IEND, with its CRC, must
// lie within the file. A PNG cut short is refused with them, as is one whose last
// chunk lacks only its CRC. IEND is not read.
//
// It finds the end of a tEXt chunk's keyword, and of an iTXt chunk's keyword,
// language and translated keyword, by a search for a NUL byte that has no end at
// the end of the file, so a file with no NUL byte from the chunk's data to its end
// hangs it for ever. The check asks for the NUL bytes within the chunk's data,
// which every well-formed text chunk holds. A file with one only in a later chunk
// or in a CRC is refused too, though the decoder would finish it.
function walkChunks(bytes) {
  let animated = false;
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (type === 'IHDR' && at > 8) return null;
    if (type === 'acTL') animated = true;
    if (type === 'IEND') break;
    if (at + 12 + length > bytes.length) return null;
    if (type === 'tEXt' && !hasNuls(bytes, at + 8, at + 8 + length, [0])) return null;
    if (type === 'iTXt' && !hasNuls(bytes, at + 8, at + 8 + length, [2, 0, 0])) return null;
    at += 12 + length;
  }
  return { animated };
}

// Whether the searches the decoder makes in a text chunk's data, from `from` to
// `end`, each find a NUL byte in it. skips gives, for each search, the bytes it
// steps over after the NUL: an iTXt chunk has its compression flag and method there.
function hasNuls(bytes, from, end, skips) {
  let at = from;
  for (const skip of skips) {
    const nul = bytes.indexOf(0, at);
    if (nul < 0 || nul >= end) return false;
    at = nul + 1 + skip;
  }
  return true;
}

// The seven passes of an interlaced PNG: the first column and row of each, and the
// step between its columns and between its rows.
const ADAM7 = [[0n, 0n, 8n, 8n], [4n, 0n, 8n, 8n], [0n, 4n, 4n, 8n], [2n, 0n, 4n, 4n], [0n, 2n, 2n, 4n], [1n, 0n, 2n, 2n], [0n, 1n, 1n, 2n]];

// The bytes of the filtered rows of an image wide by high pixels, at bits a pixel.
const rowsOf = (wide, high, bits) => (wide > 0n && high > 0n ? high * ((wide * bits + 7n) / 8n + 1n) : 0n);

// A PNG's IHDR must come first and be 13 bytes long. Bytes 0 to 7 are the
// signature, which the caller has checked.
function pngSize(bytes) {
  if (bytes.length < 29 || bytes.readUInt32BE(8) !== 13 || bytes.toString('latin1', 12, 16) !== 'IHDR') return null;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const [depth, colourType, compression, filter, interlace] = bytes.subarray(24, 29);
  const colour = PNG_COLOUR.get(colourType);
  if (!colour || !colour.depths.includes(depth) || compression !== 0 || filter !== 0 || interlace > 1) return null;
  if (width < 1 || height < 1 || width > MAX_PNG_SIDE || height > MAX_PNG_SIDE) return null;
  // In BigInt, since two sides of 2^31 less 1 multiply past what a number holds exactly.
  const [wide, high] = [BigInt(width), BigInt(height)];
  const row = (wide * BigInt(colour.samples * depth) + 7n) / 8n;
  const decoded = (row + 1n + BigInt(interlace)) * high + (interlace ? row * high : 0n) + 8n * wide * high;
  if (decoded > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  const chunks = walkChunks(bytes);
  if (!chunks) return null;
  const bits = BigInt(colour.samples * depth);
  const rows = interlace ? ADAM7.reduce((sum, [x, y, dx, dy]) => sum + rowsOf((wide - x + dx - 1n) / dx, (high - y + dy - 1n) / dy, bits), 0n) : rowsOf(wide, high, bits);
  return { width, height, decoded: Number(decoded), rows: Number(rows), animated: chunks.animated };
}

// The markers that begin a frame: SOF0 to SOF15, but for DHT (C4), JPG (C8) and DAC (CC).
const isFrame = (m) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
// The markers with no length: TEM, RST0 to RST7 and SOI.
const isStandalone = (m) => m === 0x01 || (m >= 0xd0 && m <= 0xd8);

// Walks the markers after SOI to the first frame header. The file is in memory
// and each hop is by a segment's length, so metadata ahead of the frame, such as a
// large colour profile, is skipped at no cost and the walk has no bound of its
// own. A start of scan or an end of image before any frame, a byte that is not a
// marker, a segment that runs past the file, or a frame header with no width,
// height or component is a header it cannot read.
function jpegSize(bytes) {
  const end = bytes.length;
  let at = 2;
  while (at + 4 <= end) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      // A fill byte, which may come ahead of any marker.
      at += 1;
    } else if (isStandalone(marker)) {
      at += 2;
    } else if (marker === 0x00 || marker === 0xd9 || marker === 0xda) {
      return null;
    } else {
      // A length under 2 steps onto a byte of the length field, which is never 0xFF,
      // so the next pass refuses it.
      const length = bytes.readUInt16BE(at + 2);
      if (isFrame(marker)) {
        // The length, then the precision, height and width, and the components.
        if (length < 8 || at + 10 > end) return null;
        const precision = bytes[at + 4];
        const height = bytes.readUInt16BE(at + 5);
        const width = bytes.readUInt16BE(at + 7);
        if (width < 1 || height < 1 || bytes[at + 9] < 1) return null;
        return { width, height, decoded: width * height * (precision > 8 ? 8 : 4) };
      }
      at += 2 + length;
    }
  }
  return null;
}

// kind is 'png' or 'jpg', as kindOf gives it.
const imageSize = (kind, bytes) => (kind === 'png' ? pngSize(bytes) : jpegSize(bytes));

module.exports = { imageSize, pngSize, jpegSize, ADAM7, PNG_COLOUR };
