<#
The harness of T5.1 (spec section 2.5), for Windows PowerShell 5.1.

It launches the app in the pinned Electron with --log-net-log=<a new file>, then
every 250 ms, until the app and every process it started have closed, lists the
app's whole process tree (the main process and every descendant, found through
their parent IDs, so the renderer, GPU and network service processes are
included) and that tree's TCP connections and UDP endpoints. It reads the tables
that Win32_Process, Get-NetTCPConnection and Get-NetUDPEndpoint read, straight
from Windows, since the cmdlets are too slow for a 250 ms poll.
The poll fails on a TCP connection whose remote address, or a UDP endpoint whose
address, is neither loopback (127.0.0.0/8, ::1) nor unspecified (0.0.0.0, ::).
Once the app has closed, tools/net-log-check reads the net log, which records
requests too short for the poll to see.

  powershell -File tools\net-watch.ps1 -Electron <pinned exe>
      [-App <folder or script>] [-Out <new folder>] [-PollMs 250]
      [-BoundSeconds 1800] [-RemoteDebuggingPort <port>] [-InspectPort <port>]
  powershell -File tools\net-watch.ps1 -WatchPid <process ID> -MaxSeconds <n>
      [-Out <new folder>]

-Electron    must match tools\electron-pin.json, or nothing starts: an exe named
             Court Bundler.exe, the one the portable build makes, must have the
             pin's courtBundlerExeSha256, and an exe of any other name, such as
             Electron's own electron.exe, the pin's electronExeSha256, as
             app\main\exe-pin.js holds them (build issue 233).
-App         what Electron runs, by default this repository.
-WatchPid    polls a tree that is already running, with no net log, for a test.
-BoundSeconds  the longest the poll runs. A tree still running then fails the
             poll with a problem line, so a tree that never empties does not
             hang the harness (ruled on build issue 22, F-F). -MaxSeconds stops the poll
             with no problem, for a test.
-RemoteDebuggingPort, -InspectPort
             each adds one switch to the app's command line, for a driver that
             runs the app and reads or answers it on a loopback port
             (tools\smoke-windows, build issue 141): --remote-debugging-port=<port> for
             Chromium's, --inspect=<port> for the main process's. Each is a
             whole number from 1 to 65535, and only with -Electron. By default
             neither is added. A listening loopback socket passes the poll.
-Out         a folder that does not exist yet, by default a new one in the
             temporary folder. It gets poll.csv (each entry once, when first
             seen), net-log.json and summary.txt.

Exit 0 when the poll and the net log pass, 1 when either fails, 2 on a refusal
or a usage error. The script itself makes no network call: it only reads the
system's lists of processes, connections and endpoints.
#>
[CmdletBinding()]
param(
  [string] $Electron = '',
  [string] $App = '',
  [int] $WatchPid = 0,
  [int] $MaxSeconds = 0,
  [string] $Out = '',
  [int] $PollMs = 250,
  [int] $BoundSeconds = 1800,
  [string] $Node = 'node',
  [int] $RemoteDebuggingPort = 0,
  [int] $InspectPort = 0
)

$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent $PSScriptRoot

# The poll reads the tables Get-NetTCPConnection, Get-NetUDPEndpoint and
# Win32_Process read, straight from Windows: GetExtendedTcpTable and
# GetExtendedUdpTable (iphlpapi) and a Toolhelp snapshot, which holds each
# process's parent ID. On the build machine the cmdlets were too slow for a
# 250 ms poll, and these are not. A test compares the
# two.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Net;
using System.Runtime.InteropServices;

public static class CbNetWatch {
  public class Entry { public string Kind; public int Pid; public string LocalAddress; public int LocalPort; public string RemoteAddress; public int RemotePort; public string State; }
  public class Proc { public int Pid; public int ParentPid; public string Name; public long Created; }

  [DllImport("iphlpapi.dll")] static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool order, int af, int tableClass, uint reserved);
  [DllImport("iphlpapi.dll")] static extern uint GetExtendedUdpTable(IntPtr table, ref int size, bool order, int af, int tableClass, uint reserved);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snapshot, ref PROCESSENTRY32W entry);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snapshot, ref PROCESSENTRY32W entry);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr process, out long created, out long exited, out long kernel, out long user);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct PROCESSENTRY32W {
    public uint dwSize; public uint cntUsage; public uint th32ProcessID; public IntPtr th32DefaultHeapID; public uint th32ModuleID;
    public uint cntThreads; public uint th32ParentProcessID; public int pcPriClassBase; public uint dwFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
  }

  static readonly string[] States = { "", "Closed", "Listen", "SynSent", "SynReceived", "Established", "FinWait1", "FinWait2", "CloseWait", "Closing", "LastAck", "TimeWait", "DeleteTCB" };

  static IntPtr Table(bool tcp, int af, out int rows) {
    int size = 0;
    int tableClass = tcp ? 5 : 1;
    if (tcp) GetExtendedTcpTable(IntPtr.Zero, ref size, false, af, tableClass, 0); else GetExtendedUdpTable(IntPtr.Zero, ref size, false, af, tableClass, 0);
    for (int tries = 0; tries < 5; tries++) {
      size += 4096;
      IntPtr buffer = Marshal.AllocHGlobal(size);
      uint result = tcp ? GetExtendedTcpTable(buffer, ref size, false, af, tableClass, 0) : GetExtendedUdpTable(buffer, ref size, false, af, tableClass, 0);
      if (result == 0) { rows = Marshal.ReadInt32(buffer); return buffer; }
      Marshal.FreeHGlobal(buffer);
      if (result != 122) throw new InvalidOperationException("the connection table could not be read: error " + result);
    }
    throw new InvalidOperationException("the connection table kept growing");
  }

  static string Address(IntPtr at, int length) {
    byte[] bytes = new byte[length];
    Marshal.Copy(at, bytes, 0, length);
    return new IPAddress(bytes).ToString();
  }

  static int Port(IntPtr at) { int p = Marshal.ReadInt32(at); return ((p & 0xFF) << 8) | ((p >> 8) & 0xFF); }

  // Every TCP connection and UDP endpoint, IPv4 and IPv6, of the given processes.
  public static List<Entry> Entries(int[] pids) {
    HashSet<int> wanted = new HashSet<int>(pids);
    List<Entry> list = new List<Entry>();
    foreach (int af in new int[] { 2, 23 }) {
      bool v4 = af == 2;
      int rows;
      IntPtr t = Table(true, af, out rows);
      try {
        int rowSize = v4 ? 24 : 56;
        for (int i = 0; i < rows; i++) {
          IntPtr r = IntPtr.Add(t, 4 + i * rowSize);
          int pid = Marshal.ReadInt32(r, v4 ? 20 : 52);
          if (!wanted.Contains(pid)) continue;
          int state = Marshal.ReadInt32(r, v4 ? 0 : 48);
          list.Add(new Entry { Kind = "tcp", Pid = pid,
            LocalAddress = Address(r + (v4 ? 4 : 0), v4 ? 4 : 16), LocalPort = Port(r + (v4 ? 8 : 20)),
            RemoteAddress = Address(r + (v4 ? 12 : 24), v4 ? 4 : 16), RemotePort = Port(r + (v4 ? 16 : 44)),
            State = state > 0 && state < States.Length ? States[state] : state.ToString() });
        }
      } finally { Marshal.FreeHGlobal(t); }
      IntPtr u = Table(false, af, out rows);
      try {
        int rowSize = v4 ? 12 : 28;
        for (int i = 0; i < rows; i++) {
          IntPtr r = IntPtr.Add(u, 4 + i * rowSize);
          int pid = Marshal.ReadInt32(r, v4 ? 8 : 24);
          if (!wanted.Contains(pid)) continue;
          list.Add(new Entry { Kind = "udp", Pid = pid, LocalAddress = Address(r, v4 ? 4 : 16), LocalPort = Port(r + (v4 ? 4 : 20)), RemoteAddress = "", RemotePort = 0, State = "" });
        }
      } finally { Marshal.FreeHGlobal(u); }
    }
    return list;
  }

  // Every process with its parent's ID and its start time, 0 where Windows
  // does not give it.
  public static List<Proc> Processes() {
    List<Proc> list = new List<Proc>();
    IntPtr snapshot = CreateToolhelp32Snapshot(2, 0);
    if (snapshot == new IntPtr(-1)) throw new InvalidOperationException("no process snapshot: error " + Marshal.GetLastWin32Error());
    try {
      PROCESSENTRY32W e = new PROCESSENTRY32W();
      e.dwSize = (uint) Marshal.SizeOf(typeof(PROCESSENTRY32W));
      for (bool more = Process32FirstW(snapshot, ref e); more; more = Process32NextW(snapshot, ref e)) {
        long created = 0;
        IntPtr h = OpenProcess(0x1000, false, e.th32ProcessID);
        if (h != IntPtr.Zero) {
          long x, k, u;
          if (!GetProcessTimes(h, out created, out x, out k, out u)) created = 0;
          CloseHandle(h);
        }
        list.Add(new Proc { Pid = (int) e.th32ProcessID, ParentPid = (int) e.th32ParentProcessID, Name = e.szExeFile, Created = created });
      }
    } finally { CloseHandle(snapshot); }
    return list;
  }
}
'@

function Stop-Refused([string] $Message) {
  [Console]::Error.WriteLine("net-watch: $Message")
  exit 2
}

# Whether an address is loopback or unspecified. A zone such as %1 is dropped.
function Test-Local([string] $Address) {
  $a = ($Address -replace '%.*$', '').Trim().ToLowerInvariant()
  if ($a -match '^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$' -or $a -match '^::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3}$') { return $true }
  $ip = $null
  if (-not [System.Net.IPAddress]::TryParse($a, [ref] $ip)) { return $false }
  return [System.Net.IPAddress]::IsLoopback($ip) -or $ip.Equals([System.Net.IPAddress]::Any) -or $ip.Equals([System.Net.IPAddress]::IPv6Any)
}

# One argument quoted as a Windows command line takes it.
function Format-Arg([string] $s) {
  if ($s -and $s -notmatch '[\s"]') { return $s }
  $s = $s -replace '(\\*)"', '$1$1\"'
  $s = $s -replace '(\\+)$', '$1$1'
  return '"' + $s + '"'
}

. (Join-Path $PSScriptRoot 'lib\net-tree.ps1')

if (-not $Electron -and $WatchPid -le 0) { Stop-Refused 'name -Electron or -WatchPid.' }
if ($Electron -and $WatchPid -gt 0) { Stop-Refused 'name -Electron or -WatchPid, not both.' }
if ($PollMs -lt 1) { Stop-Refused "-PollMs needs a whole number of milliseconds, 1 or more, not $PollMs." }
if ($BoundSeconds -lt 1) { Stop-Refused "-BoundSeconds needs a whole number of seconds, 1 or more, not $BoundSeconds." }
foreach ($port in @(@('-RemoteDebuggingPort', $RemoteDebuggingPort), @('-InspectPort', $InspectPort))) {
  if ($port[1] -ne 0 -and ($port[1] -lt 1 -or $port[1] -gt 65535)) { Stop-Refused "$($port[0]) needs a port from 1 to 65535, not $($port[1])." }
  if ($port[1] -ne 0 -and -not $Electron) { Stop-Refused "$($port[0]) is for -Electron, not -WatchPid." }
}

if ($Electron) {
  if (-not (Test-Path -LiteralPath $Electron -PathType Leaf)) { Stop-Refused "$Electron is not a file." }
  $pin = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'electron-pin.json') | ConvertFrom-Json
  $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Electron).Hash.ToLowerInvariant()
  $field = if ((Split-Path -Leaf $Electron) -ieq 'Court Bundler.exe') { 'courtBundlerExeSha256' } else { 'electronExeSha256' }
  if ($hash -ne $pin.$field) { Stop-Refused "$Electron does not match tools\electron-pin.json (its SHA-256 is $hash, the pin's $field $($pin.$field))." }
}

if (-not $Out) { $Out = Join-Path ([System.IO.Path]::GetTempPath()) ('cb-net-watch-' + [guid]::NewGuid().ToString('N').Substring(0, 8)) }
if (Test-Path -LiteralPath $Out) { Stop-Refused "$Out already exists. Name a new folder, so no earlier run's logs are read." }
New-Item -ItemType Directory -Path $Out | Out-Null
$csv = Join-Path $Out 'poll.csv'
$netLog = Join-Path $Out 'net-log.json'
Set-Content -Encoding ASCII -LiteralPath $csv -Value '"Kind","Pid","Process","LocalAddress","LocalPort","RemoteAddress","RemotePort","State","Local","FirstSeen"'

$proc = $null
$seeds = @{}
if ($Electron) {
  if (-not $App) { $App = $Repo }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $Electron
  $appArgs = @($App, "--log-net-log=$netLog")
  if ($RemoteDebuggingPort -ne 0) { $appArgs += "--remote-debugging-port=$RemoteDebuggingPort" }
  if ($InspectPort -ne 0) { $appArgs += "--inspect=$InspectPort" }
  $psi.Arguments = ($appArgs | ForEach-Object { Format-Arg $_ }) -join ' '
  $psi.UseShellExecute = $false
  if ($psi.EnvironmentVariables.ContainsKey('ELECTRON_RUN_AS_NODE')) { $psi.EnvironmentVariables.Remove('ELECTRON_RUN_AS_NODE') }
  $proc = [System.Diagnostics.Process]::Start($psi)
  $seeds[$proc.Id] = $null
} else {
  $seeds[$WatchPid] = $null
}

$seen = @{}
$names = @{}
$unread = @{}
$problems = New-Object System.Collections.Generic.List[string]
$polls = 0
$longest = 0
$clock = [System.Diagnostics.Stopwatch]::StartNew()
$lastStart = $null

function Add-Entry($kind, $owner, $la, $lp, $ra, $rp, $state, [bool] $local) {
  $key = "$kind|$owner|$la|$lp|$ra|$rp|$state"
  if ($seen.ContainsKey($key)) { return }
  $seen[$key] = $true
  $name = $names[[int] $owner]
  $at = (Get-Date).ToString('o')
  Add-Content -Encoding ASCII -LiteralPath $csv -Value ('"{0}","{1}","{2}","{3}","{4}","{5}","{6}","{7}","{8}","{9}"' -f $kind, $owner, $name, $la, $lp, $ra, $rp, $state, $local, $at)
  if (-not $local) {
    if ($kind -eq 'tcp') { $problems.Add("tcp from $name ($owner) ${la}:$lp to ${ra}:$rp ($state), which is not loopback or unspecified.") }
    else { $problems.Add("udp endpoint of $name ($owner) on ${la}:$lp, which is not loopback or unspecified.") }
  }
}

while ($true) {
  $now = $clock.ElapsedMilliseconds
  if ($null -ne $lastStart) { $longest = [Math]::Max($longest, $now - $lastStart) }
  $lastStart = $now
  if ($MaxSeconds -gt 0 -and $now -ge $MaxSeconds * 1000) { break }
  $tree = Get-Tree ([CbNetWatch]::Processes()) $seeds $unread
  if ($tree.Count -gt 0 -and $now -ge $BoundSeconds * 1000) {
    $problems.Add("the poll reached its bound of $BoundSeconds s with the tree still running, so it stopped.")
    break
  }
  if ($tree.Count -eq 0) { break }
  $polls++
  foreach ($id in @($tree.Keys)) {
    $seeds[$id] = $tree[$id].Created
    $names[$id] = $tree[$id].Name
  }
  foreach ($e in [CbNetWatch]::Entries([int[]] @($tree.Keys))) {
    if ($e.Kind -eq 'tcp') { Add-Entry 'tcp' $e.Pid $e.LocalAddress $e.LocalPort $e.RemoteAddress $e.RemotePort $e.State (Test-Local $e.RemoteAddress) }
    else { Add-Entry 'udp' $e.Pid $e.LocalAddress $e.LocalPort '' '' '' (Test-Local $e.LocalAddress) }
  }
  $rest = $PollMs - ($clock.ElapsedMilliseconds - $now)
  if ($rest -gt 0) { Start-Sleep -Milliseconds $rest }
}

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add("poll: $(if ($problems.Count) { 'fail' } else { 'pass' })")
$counted = ($names.Values | Group-Object | Sort-Object Name | ForEach-Object { "$($_.Name) x$($_.Count)" }) -join ', '
$lines.Add("processes seen: $($names.Count) ($counted)")
$lines.Add("polls: $polls, longest gap $longest ms")
$lines.Add("entries: $($seen.Count), in $csv")
foreach ($l in @(Get-UnreadLines $unread)) { $lines.Add($l) }
foreach ($p in $problems) { $lines.Add("problem: $p") }

$netFailed = $false
if ($proc) {
  if (-not $proc.HasExited) {
    $lines.Add('problem: the app is still running, so the net log was not read.')
    $netFailed = $true
  } elseif (-not (Test-Path -LiteralPath $netLog)) {
    $lines.Add("problem: the app wrote no net log at $netLog.")
    $netFailed = $true
  } else {
    $check = @((Join-Path $PSScriptRoot 'net-log-check'), $netLog)
    $ErrorActionPreference = 'Continue'
    $output = & $Node @check 2>&1
    $netFailed = $LASTEXITCODE -ne 0
    $ErrorActionPreference = 'Stop'
    foreach ($l in $output) { $lines.Add([string] $l) }
  }
}

foreach ($l in $lines) { Write-Output $l }
Set-Content -Encoding ASCII -LiteralPath (Join-Path $Out 'summary.txt') -Value $lines
if ($problems.Count -or $netFailed) { exit 1 }
exit 0
