# Development server: serves the repo on http://localhost:8642 (no Node or Python needed).
#   App:   http://localhost:8642/app/    (localhost:8642 is an allowed origin of the OAuth client)
#   Tests: http://localhost:8642/tests/
# Run:  powershell -ExecutionPolicy Bypass -File tools\serve.ps1     Stop: Ctrl+C
param([int]$Port = 8642)

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.json' = 'application/json'; '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.ico' = 'image/x-icon'
}

$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Serving $root on http://localhost:$Port/  (app: /app/, tests: /tests/)"

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $res = $ctx.Response
    try {
      $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
      if ($path -eq '/') { $res.Redirect('/app/'); continue }
      $file = [IO.Path]::GetFullPath((Join-Path $root $path.TrimStart('/')))
      if (Test-Path $file -PathType Container) { $file = Join-Path $file 'index.html' }
      if (-not $file.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $file -PathType Leaf)) {
        $res.StatusCode = 404
        continue
      }
      $type = $types[[IO.Path]::GetExtension($file).ToLower()]
      $res.ContentType = if ($type) { $type } else { 'application/octet-stream' }
      $res.Headers.Add('Cache-Control', 'no-store')
      $bytes = [IO.File]::ReadAllBytes($file)
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } finally {
      $res.Close()
    }
  }
} finally {
  $listener.Stop()
}
