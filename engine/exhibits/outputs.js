'use strict';

// The files an exhibit set writes beside each other in the output folder (spec F2,
// sections 1.2 and 4.6): `<name> v<n>.pdf`, its build record `<name> v<n>.pdf.build.json`,
// and the mark-to-page table as `<name> v<n> marks.txt` (tab-separated) and
// `<name> v<n> marks.html`. Outputs never overwrite: each build takes the next
// version, and each file is opened for writing only if it does not exist.

const fsp = require('node:fs/promises');
const path = require('node:path');
const { Refusal } = require('./refusal');

// Windows refuses these characters, these names, and a trailing dot or space.
const BAD_CHARS = /[<>:"/\\|?*\u0000-\u001f]/;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const NAME_MAX = 120;

const fileNameProblem = (name) => typeof name !== 'string' || name.trim() === '' || BAD_CHARS.test(name) || RESERVED.test(name.trim()) || /^\.+$/.test(name.trim()) || /[. ]$/.test(name) || name.length > NAME_MAX;
const rule = `Use up to ${NAME_MAX} characters, with none of < > : " / \\ | ? * and no dot or space at the end`;

function checkName(name) {
  if (fileNameProblem(name)) throw new Refusal('name', `The output name ${JSON.stringify(name)} cannot be a file name. ${rule}.`);
  return name;
}

// The folder of the matter named `name` under the firm's root (spec section 4.6):
// one folder down, from a name with no separator, no "..", no reserved device
// name and no dot or space at the end. The folder must exist.
async function matterFolder(root, name) {
  if (fileNameProblem(name)) throw new Refusal('matter', `The matter name ${JSON.stringify(name)} cannot be a folder name. ${rule}.`);
  const folder = path.join(root, name);
  const stat = await fsp.stat(folder).catch(() => null);
  if (!stat || !stat.isDirectory()) throw new Refusal('matter', `The matter folder ${folder} does not exist. Choose the matter folder again.`);
  return folder;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The next version of `name` in the folder, one above the highest there.
async function nextVersion(dir, name) {
  const pattern = new RegExp(`^${esc(name)} v(\\d+)\\.pdf$`, process.platform === 'win32' ? 'i' : '');
  const names = await fsp.readdir(dir).catch((error) => (error.code === 'ENOENT' ? [] : Promise.reject(error)));
  return Math.max(0, ...names.map((n) => pattern.exec(n)).filter(Boolean).map((m) => Number(m[1]))) + 1;
}

// The mark-to-page table rows, with the pages as stamped: mark, dividing sheet
// page, exhibit pages ("17-18", or "17" for one page).
const tableRows = (marks) => marks.map((m) => [m.mark, String(m.dividerPage), m.firstPage === m.lastPage ? String(m.firstPage) : `${m.firstPage}-${m.lastPage}`]);

const marksTxt = (marks) => tableRows(marks).map((r) => `${r.join('\t')}\n`).join('');

function marksHtml(marks, title) {
  const html = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const rows = tableRows(marks).map((r) => `<tr>${r.map((c) => `<td>${html(c)}</td>`).join('')}</tr>`);
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${html(title)}</title>`,
    '<style>body{font-family:"Times New Roman",serif;margin:2em}table{border-collapse:collapse}th,td{border:1px solid #000;padding:4px 10px;text-align:left}</style>',
    '</head>',
    '<body>',
    `<h1>${html(title)}</h1>`,
    '<table>',
    '<thead><tr><th>Mark</th><th>Dividing sheet page</th><th>Exhibit pages</th></tr></thead>',
    '<tbody>',
    ...rows,
    '</tbody>',
    '</table>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

// Writes the PDF under the next free version, then its build record when one is
// given and the files extras(base) names, as { key: [file, text] }. Another PC may
// take the same version first, so a name that exists moves to the next. The
// bundle builder writes through this too, and the check report, which has no
// build record. Resolves with { files, record }, the record holding the PDF's file
// name, or null.
async function writeVersioned(dir, name, { bytes, record, extras = () => ({}) }) {
  await fsp.mkdir(dir, { recursive: true });
  for (let version = await nextVersion(dir, name); ; version += 1) {
    const base = path.join(dir, `${name} v${version}`);
    const pdf = `${base}.pdf`;
    try {
      await fsp.writeFile(pdf, bytes, { flag: 'wx' });
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    const full = record ? { ...record, output: { ...record.output, file: path.basename(pdf) } } : null;
    const more = extras(base);
    const files = { pdf, ...(full ? { record: `${pdf}.build.json` } : {}), ...Object.fromEntries(Object.entries(more).map(([k, [file]]) => [k, file])) };
    // A PDF is never left without the files written beside it: if a later file
    // cannot be written, the files this build wrote are taken away again.
    const wrote = [pdf];
    try {
      for (const [file, text] of [...(full ? [[files.record, `${JSON.stringify(full, null, 2)}\n`]] : []), ...Object.values(more)]) {
        await fsp.writeFile(file, text, { flag: 'wx' });
        wrote.push(file);
      }
    } catch (error) {
      await Promise.all(wrote.map((f) => fsp.unlink(f).catch(() => {})));
      throw error;
    }
    return { files, record: full };
  }
}

// The exhibit set's files: the PDF, its record, and the mark-to-page table.
function writeOutputs(dir, name, { bytes, record, marks, title }) {
  return writeVersioned(dir, name, {
    bytes,
    record,
    extras: (base) => ({
      marksTxt: [`${base} marks.txt`, marksTxt(marks)],
      marksHtml: [`${base} marks.html`, marksHtml(marks, `${title}: marks and pages`)],
    }),
  });
}

module.exports = { checkName, matterFolder, nextVersion, writeVersioned, writeOutputs, marksTxt, marksHtml };
