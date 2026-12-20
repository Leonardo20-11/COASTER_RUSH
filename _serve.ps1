$root = "C:\Users\Leonardo\Downloads\COASTER_RUSH_Fix_File_Singoli_GitHub"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:8765/")
$listener.Start()
$mime = @{'.html'='text/html; charset=utf-8';'.js'='text/javascript; charset=utf-8';'.css'='text/css; charset=utf-8';'.json'='application/json';'.png'='image/png';'.svg'='image/svg+xml'}
while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $p = $ctx.Request.Url.AbsolutePath
  if ($p -eq '/') { $p = '/index.html' }
  $f = Join-Path $root ($p.TrimStart('/') -replace '/','\')
  if (Test-Path $f -PathType Leaf) {
    $bytes = [System.IO.File]::ReadAllBytes($f)
    $ext = [System.IO.Path]::GetExtension($f)
    $ctx.Response.ContentType = $mime[$ext]
    if (-not $ctx.Response.ContentType) { $ctx.Response.ContentType = 'application/octet-stream' }
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  } else {
    $ctx.Response.StatusCode = 404
  }
  $ctx.Response.Close()
}
