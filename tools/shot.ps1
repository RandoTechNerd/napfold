# Screenshot a local file or URL with headless Chrome.  .\tools\shot.ps1 <file-or-url> <out.png> [width] [height]
param([string]$Target, [string]$Out, [int]$W = 1588, [int]$H = 1123, [int]$Wait = 4000)
$url = if ($Target -match '^https?://') { $Target } else { 'file:///' + ((Resolve-Path $Target).Path -replace '\\', '/' -replace ' ', '%20') }
$outFull = [System.IO.Path]::GetFullPath($Out)
$profile = Join-Path $env:TEMP ("fpl-shot-" + (Get-Random))
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --disable-gpu --hide-scrollbars --enable-unsafe-swiftshader --use-angle=swiftshader "--user-data-dir=$profile" "--window-size=$W,$H" "--virtual-time-budget=$Wait" "--screenshot=$outFull" $url 2>$null | Out-Null
if (Test-Path $outFull) { "saved $outFull" } else { "FAILED $url" }
