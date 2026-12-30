$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$base = 'runs/preview'
New-Item -ItemType Directory -Force -Path "$base/gpu","$base/web" | Out-Null
Copy-Item -LiteralPath gpu/serve.py -Destination "$base/gpu"
Copy-Item -LiteralPath web/tour.html,web/tour.js,node_modules/three/build/three.module.js,node_modules/three/build/three.core.js -Destination "$base/web"
Copy-Item -LiteralPath node_modules/@mkkellogg/gaussian-splats-3d/build/gaussian-splats-3d.module.js -Destination "$base/web/splats.js"
Copy-Item -LiteralPath node_modules/@mkkellogg/gaussian-splats-3d/LICENSE -Destination "$base/web/splats-license.txt"
Copy-Item -LiteralPath node_modules/three/LICENSE -Destination "$base/web/three-license.txt"
tar -cf runs/preview.tar -C $base gpu web
if ($LASTEXITCODE -ne 0) { throw 'Archive failed' }
