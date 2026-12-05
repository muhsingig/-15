# Afterglow: puts the album cover on the real Windows lock screen (opt-in, tray menu).
#   -Image <file>       set this picture as the lock screen
#   -SaveOriginal <file> save the current lock-screen picture first, so it can be put back
#   -Check              only check that Windows allows it (prints ok)
# Turning the feature off in Afterglow sets the saved original back with -Image.
param(
  [string]$Image = "",
  [string]$SaveOriginal = "",
  [switch]$Check
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.System.UserProfile.LockScreen, Windows.System.UserProfile, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]

$ext = [System.WindowsRuntimeSystemExtensions].GetMethods()
$asTaskOp = $ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$asTaskAction = $ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1

function Wait-Op($op, [Type]$t) { $task = $asTaskOp.MakeGenericMethod($t).Invoke($null, @($op)); $null = $task.Wait(-1); $task.Result }
function Wait-Action($op) { $task = $asTaskAction.Invoke($null, @($op)); $null = $task.Wait(-1) }

try {
  if ($Check) {
    $null = [Windows.System.UserProfile.LockScreen]::OriginalImageFile
    "ok"; exit 0
  }
  if ($SaveOriginal -and -not (Test-Path $SaveOriginal)) {
    $stream = [Windows.System.UserProfile.LockScreen]::GetImageStream()
    if ($stream) {
      $src = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
      $dst = [System.IO.File]::Create($SaveOriginal)
      try { $src.CopyTo($dst) } finally { $dst.Close(); $src.Close() }
    }
  }
  if ($Image) {
    $file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Resolve-Path $Image).Path)) ([Windows.Storage.StorageFile])
    Wait-Action ([Windows.System.UserProfile.LockScreen]::SetImageFileAsync($file))
    "ok"
  }
} catch {
  $e = $_.Exception; if ($e.InnerException) { $e = $e.InnerException }
  "error: $($e.Message)"
  exit 1
}
