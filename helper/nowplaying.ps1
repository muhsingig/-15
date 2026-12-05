# Afterglow now-playing reader.
# Reads Windows' media session (the same one the volume flyout shows), so it works
# with Spotify, Apple Music, YouTube in a browser, VLC, etc. Prints one JSON line
# whenever something changes. With -Command it runs a single media command and exits.
param(
  [string]$Command = "",
  [int]$IntervalMs = 250
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]

$asTaskGeneric = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

function Wait-WinRT($op, [Type]$resultType) {
  $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))
  $null = $task.Wait(-1)
  return $task.Result
}

$manager = Wait-WinRT ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) `
  ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

function Get-ActiveSession {
  $sessions = @($manager.GetSessions())
  # Prefer whatever is actually playing; fall back to the one Windows picks.
  foreach ($s in $sessions) {
    if ($s.GetPlaybackInfo().PlaybackStatus -eq 'Playing') { return $s }
  }
  return $manager.GetCurrentSession()
}

if ($Command) {
  $s = Get-ActiveSession
  if ($s) {
    switch ($Command) {
      "toggle" { $null = Wait-WinRT ($s.TryTogglePlayPauseAsync()) ([bool]) }
      "next"   { $null = Wait-WinRT ($s.TrySkipNextAsync()) ([bool]) }
      "prev"   { $null = Wait-WinRT ($s.TrySkipPreviousAsync()) ([bool]) }
      { $_ -in "back10", "fwd10" } {
        $tl = $s.GetTimelineProperties()
        $step = if ($Command -eq "fwd10") { 10 } else { -10 }
        $target = [Math]::Max(0, $tl.Position.TotalSeconds + $step)
        if ($tl.EndTime.TotalSeconds -gt 0) { $target = [Math]::Min($target, $tl.EndTime.TotalSeconds - 1) }
        $null = Wait-WinRT ($s.TryChangePlaybackPositionAsync([long]($target * 10000000))) ([bool])
      }
    }
  }
  exit 0
}

# Album art. Players like Chrome/Edge/Spotify hand Windows their own stream objects,
# which PowerShell can't adapt, so this small bit is compiled C# (cast = proper COM QueryInterface).
$fw = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319"
$wm = Join-Path $env:WINDIR "System32\WinMetadata"
$thumbSource = @"
using System;
using System.Threading;
using Windows.Foundation;
using Windows.Storage.Streams;
public static class AfterglowThumb {
  static T Wait<T>(IAsyncOperation<T> op) {
    var deadline = DateTime.UtcNow.AddSeconds(3);
    while (op.Status == AsyncStatus.Started) {
      if (DateTime.UtcNow > deadline) { op.Cancel(); throw new TimeoutException(); }
      Thread.Sleep(5);
    }
    return op.GetResults();
  }
  public static string Read(object reference) {
    var r = (IRandomAccessStreamReference)reference;
    var s = Wait(r.OpenReadAsync());
    uint size = (uint)s.Size;
    if (size == 0) return null;
    var reader = new DataReader(s);
    uint got = Wait(reader.LoadAsync(size));
    var bytes = new byte[got];
    reader.ReadBytes(bytes);
    var type = string.IsNullOrEmpty(s.ContentType) ? "image/png" : s.ContentType;
    return "data:" + type + ";base64," + Convert.ToBase64String(bytes);
  }
}
"@
$thumbReady = $false
try {
  # CodeDom passes the .winmd files straight to csc instead of loading them like Add-Type does.
  $provider = New-Object Microsoft.CSharp.CSharpCodeProvider
  $params = New-Object System.CodeDom.Compiler.CompilerParameters
  $params.GenerateInMemory = $true
  @("$fw\System.Runtime.dll", "$wm\Windows.Foundation.winmd", "$wm\Windows.Storage.winmd") | ForEach-Object { $null = $params.ReferencedAssemblies.Add($_) }
  $compiled = $provider.CompileAssemblyFromSource($params, $thumbSource)
  if ($compiled.Errors.HasErrors) {
    [Console]::Error.WriteLine("thumbnail compile failed: " + ($compiled.Errors | Out-String))
  } else { $thumbReady = $true }
} catch { [Console]::Error.WriteLine("thumbnail compile failed: $_") }

function Read-Thumbnail($ref) {
  if (-not $ref -or -not $thumbReady) { return $null }
  try { return [AfterglowThumb]::Read($ref) } catch { return $null }
}

$epoch = [DateTimeOffset]::new(1970, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
$lastKey = ""
$lastTrack = ""
$thumb = $null

while ($true) {
  try {
    $s = Get-ActiveSession
    if (-not $s) {
      $out = @{ status = "none" }
      $key = "none"
    } else {
      $props = Wait-WinRT ($s.TryGetMediaPropertiesAsync()) `
        ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $tl = $s.GetTimelineProperties()
      $pb = $s.GetPlaybackInfo()
      $track = "$($props.Artist)|$($props.Title)"
      $includeThumb = $false
      if ($track -ne $lastTrack) {
        $thumb = Read-Thumbnail $props.Thumbnail
        $lastTrack = $track
        $includeThumb = $true
        $thumbPolls = 0
      } else {
        # Players often publish the title a beat before the artwork, and browsers fill
        # the gap with their own logo. Keep re-reading: every poll for the first 4 s,
        # then every 2 s, and send the picture again whenever it changes.
        $thumbPolls++
        if ($thumbPolls -le 16 -or ($thumbPolls % 8) -eq 0) {
          $fresh = Read-Thumbnail $props.Thumbnail
          if ($fresh -and $fresh -ne $thumb) { $thumb = $fresh; $includeThumb = $true }
        }
      }
      $updated = [long]($tl.LastUpdatedTime - $epoch).TotalMilliseconds
      $out = [ordered]@{
        status      = "$($pb.PlaybackStatus)".ToLower()
        type        = "$($pb.PlaybackType)".ToLower()   # music | video | image | ""
        app         = $s.SourceAppUserModelId
        title       = $props.Title
        artist      = if ($props.Artist) { $props.Artist } else { $props.AlbumArtist }
        album       = $props.AlbumTitle
        positionMs  = [long]$tl.Position.TotalMilliseconds
        durationMs  = [long]$tl.EndTime.TotalMilliseconds
        updatedAtMs = $updated
      }
      $key = "$track|$($out.status)|$updated|$($out.positionMs)|$($out.durationMs)"
      if ($includeThumb) { $out.thumbnail = $thumb; $key += "|thumb" }
    }
    if ($key -ne $lastKey) {
      $lastKey = $key
      [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress -Depth 3))
      [Console]::Out.Flush()
    }
  } catch {
    [Console]::Out.WriteLine((@{ status = "error"; message = "$_" } | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  }
  Start-Sleep -Milliseconds $IntervalMs
}
