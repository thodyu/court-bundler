'use strict';

// Records the PC the spike runs on, as spec section 4.5 asks before any figure:
// CPU model and cores, RAM, disk type, Windows build and the installed font list.
// It reads them from Windows through PowerShell. Nothing leaves the PC.

const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { FONT_STACK } = require('./index-html');

const SCRIPT = `
$ErrorActionPreference = 'Stop'
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$osInfo = Get-CimInstance Win32_OperatingSystem
$cv = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
$disks = @(Get-PhysicalDisk | ForEach-Object { [pscustomobject]@{ name = $_.FriendlyName; media = [string]$_.MediaType; bus = [string]$_.BusType; gb = [math]::Round($_.Size / 1GB) } })
$fontKeys = @('HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts', 'HKCU:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts')
$fonts = @(foreach ($k in $fontKeys) { if (Test-Path $k) { (Get-Item $k).GetValueNames() } }) | Sort-Object -Unique
[pscustomobject]@{
  cpu = $cpu.Name.Trim()
  cores = $cpu.NumberOfCores
  threads = $cpu.NumberOfLogicalProcessors
  windows = $osInfo.Caption
  version = $cv.DisplayVersion
  build = "$($osInfo.BuildNumber).$($cv.UBR)"
  disks = $disks
  fonts = @($fonts)
} | ConvertTo-Json -Depth 4 -Compress
`;

// Poppler's version, since the scanned fixtures' bytes depend on it.
function popplerVersion() {
  const r = spawnSync('pdftoppm', ['-v'], { encoding: 'utf8' });
  const m = /pdftoppm version (\S+)/.exec(`${r.stdout}${r.stderr}`);
  return m ? m[1] : 'not installed';
}

function recordPc() {
  const base = { ramBytes: os.totalmem(), freeBytes: os.freemem(), node: process.version, poppler: popplerVersion() };
  if (process.platform !== 'win32') return { ...base, error: 'not Windows, so no build, disk or font list' };
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { encoding: 'utf8' });
  if (r.status !== 0) return { ...base, error: `PowerShell failed: ${r.stderr.trim()}` };
  return { ...base, ...JSON.parse(r.stdout) };
}

// The named fonts of the index font stack (spec section 2.1), and whether each is installed.
const STACK = FONT_STACK.split(',')
  .map((f) => f.trim().replace(/"/g, ''))
  .filter((f) => f !== 'serif');
function stackFonts(fonts = []) {
  return STACK.map((name) => ({ name, installed: fonts.some((f) => f.toLowerCase().startsWith(name.toLowerCase())) }));
}

module.exports = { recordPc, stackFonts };
