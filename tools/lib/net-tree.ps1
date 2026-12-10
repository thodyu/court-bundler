# The process tree of tools\net-watch.ps1, dot-sourced by it, and by a test.

# The processes of the tree: each seed still running (the same process, by its
# start time, not a later one given its ID) and every descendant. A child is
# counted only when Windows gives both its start time and its parent's, and its
# own is later. Windows keeps a process's parent ID after the parent has gone,
# so a protected process (wininit.exe, csrss.exe) whose dead parent's ID a seed
# was later given would read as the seed's child, and every service under it
# with it (ruled on build issue 22, F-F). A child by ID whose start time, or its parent's,
# Windows does not give is not counted but put in $unread, by its ID, so the
# summary names it.
function Get-Tree($all, $seeds, $unread = @{}) {
  $byId = @{}
  $byParent = @{}
  foreach ($p in $all) {
    $byId[$p.Pid] = $p
    if (-not $byParent.ContainsKey($p.ParentPid)) { $byParent[$p.ParentPid] = New-Object System.Collections.ArrayList }
    [void] $byParent[$p.ParentPid].Add($p)
  }
  $tree = @{}
  $queue = New-Object System.Collections.Queue
  foreach ($id in @($seeds.Keys)) {
    $p = $byId[[int] $id]
    if ($p -and ($null -eq $seeds[$id] -or $p.Created -eq $seeds[$id]) -and -not $tree.ContainsKey($p.Pid)) {
      $tree[$p.Pid] = $p
      $queue.Enqueue($p)
    }
  }
  while ($queue.Count -gt 0) {
    $p = $queue.Dequeue()
    if (-not $byParent.ContainsKey($p.Pid)) { continue }
    foreach ($c in $byParent[$p.Pid]) {
      if ($tree.ContainsKey($c.Pid) -or $c.Pid -eq $p.Pid) { continue }
      if ($c.Created -eq 0 -or $p.Created -eq 0) {
        $unread[$c.Pid] = $c
      } elseif ($c.Created -ge $p.Created) {
        $tree[$c.Pid] = $c
        $queue.Enqueue($c)
      }
    }
  }
  return $tree
}

# The summary's line for each child Get-Tree put in $unread.
function Get-UnreadLines($unread) {
  foreach ($c in $unread.Values) { "not counted: $($c.Name) ($($c.Pid)), a child by ID of the tree whose start time Windows does not give." }
}
