param(
    [ValidateSet('analysis','sfm','status','fetch','results','setup','inspect')]
    [string]$Action = 'status',
    [string]$Server = 'ubuntu@192.168.1.230',
    [int]$Port = 22
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$sshOptions = @('-o','StrictHostKeyChecking=yes','-p',$Port)
$scpOptions = @('-o','StrictHostKeyChecking=yes','-P',$Port)
function Invoke-ShowroomRemote([string]$RemoteCommand) {
    ssh @sshOptions $Server $RemoteCommand
    if ($LASTEXITCODE -ne 0) { throw "SSH failed ($LASTEXITCODE)" }
}
function Copy-ShowroomFiles([string[]]$Paths, [string]$Target) {
    scp @scpOptions -r @Paths $Target
    if ($LASTEXITCODE -ne 0) { throw "SCP failed ($LASTEXITCODE)" }
}
if ($Action -eq 'inspect') {
    Invoke-ShowroomRemote 'id; hostname; cat /etc/os-release; nproc; free -h; df -h .; lspci -nn | grep -Ei -e VGA -e NVIDIA -e display -e 3D; nvidia-smi; nvcc --version; python3 -V'
} elseif ($Action -eq 'setup') {
    Invoke-ShowroomRemote 'umask 077; mkdir -p vr-showroom/scripts'
    Copy-ShowroomFiles @('requirements.txt') "${Server}:vr-showroom/"
    Copy-ShowroomFiles @(Get-ChildItem scripts -File -Include *.sh,*.py -Recurse | ForEach-Object FullName) "${Server}:vr-showroom/scripts/"
    Invoke-ShowroomRemote 'cd vr-showroom && bash scripts/setup.sh'
} elseif ($Action -in @('analysis','sfm')) {
    $files = @(Get-ChildItem -LiteralPath materials -File -Filter '*.mp4' | Sort-Object Name)
    if ($files.Count -eq 0) { throw 'No MP4 files' }
    $hashes = foreach ($file in $files) {
        if ($file.Name -cnotmatch '^[a-zA-Z0-9_.-]+\.mp4$') { throw 'Use simple ASCII filenames ending in .mp4' }
        (Get-FileHash -LiteralPath $file.FullName).Hash.ToLower() + '  materials/' + $file.Name
    }
    [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'inputs.sha256'), ($hashes -join "`n") + "`n", [Text.Encoding]::ASCII)
    Invoke-ShowroomRemote 'cd vr-showroom && mkdir -p materials && test -x .venv/bin/python && chmod 700 materials scripts'
    Copy-ShowroomFiles @('inputs.sha256') "${Server}:vr-showroom/"
    $needed = @(Invoke-ShowroomRemote 'cd vr-showroom && while read sum path; do if test -e $path; then test $(sha256sum $path | cut -c1-64) = $sum || exit 3; else basename $path; fi; done <inputs.sha256')
    if ($needed.Count) {
        $uploads = @($files | Where-Object { $_.Name -cin $needed } | ForEach-Object FullName)
        if ($uploads.Count) { Copy-ShowroomFiles $uploads "${Server}:vr-showroom/materials/" }
    }
    Invoke-ShowroomRemote ('cd vr-showroom && sha256sum -c inputs.sha256 && (nohup bash scripts/run.sh ' + $Action + ' >launch.log 2>&1 </dev/null &)')
} else {
    $run = (Invoke-ShowroomRemote 'cd vr-showroom && cat runs/latest').Trim()
    if ($run -cnotmatch '^runs/[a-f0-9]{16}$') { throw 'Invalid run identifier' }
    if ($Action -eq 'status') {
        Invoke-ShowroomRemote "cd vr-showroom/$run && cat state && tail -n 20 pipeline.log"
    } else {
        New-Item -ItemType Directory -Force -Path $run | Out-Null
        if ($Action -eq 'results') {
            Copy-ShowroomFiles @("${Server}:vr-showroom/$run") 'runs/'
        } else {
            Copy-ShowroomFiles @("${Server}:vr-showroom/$run/*.json","${Server}:vr-showroom/$run/*.csv","${Server}:vr-showroom/$run/*.jpg","${Server}:vr-showroom/$run/pipeline.log") "$run/"
        }
    }
}
