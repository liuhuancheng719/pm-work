Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Copy-DirectoryContents($Source, $Destination) {
    New-Item -ItemType Directory -Path $Destination -Force | Out-Null
    foreach ($Item in Get-ChildItem -LiteralPath $Source -Force) {
        Copy-Item -LiteralPath $Item.FullName -Destination $Destination -Recurse -Force
    }
}

function Get-ForbiddenAppItems($AppDir) {
    Get-ChildItem -LiteralPath $AppDir -Force -Recurse | Where-Object {
        $_.Name -in @('.workbench-data', 'config.json', 'intake-pool.json', 'workbench-draft.json',
            'requirement-pool', 'prd-history', 'templates.json', '.env', '.DS_Store') -or
        $_.Name -like '.env.*' -or $_.Name -like '*.log'
    }
}

Push-Location (Join-Path $PSScriptRoot '..')
try {
    $Package = Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json
    $Version = if ($env:PM_WORK_VERSION_OVERRIDE) { $env:PM_WORK_VERSION_OVERRIDE } else { $Package.version }
    $GithubRepo = $Package.pmWork.githubRepo
    $DistDir = Join-Path $PWD.Path 'dist-win'
    $StageDir = Join-Path $DistDir 'stage'
    $AssetBase = "PM-Work-$Version-win-x64"

    if (Test-Path -LiteralPath $DistDir) { Remove-Item -LiteralPath $DistDir -Recurse -Force }
    New-Item -ItemType Directory -Path $StageDir -Force | Out-Null
    node scripts/generate-win-icon.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Windows icon generation failed.' }

    if (Test-Path -LiteralPath '.next') { Remove-Item -LiteralPath '.next' -Recurse -Force }
    $PreviousNextOutput = $env:NEXT_OUTPUT_STANDALONE
    try {
        $env:NEXT_OUTPUT_STANDALONE = '1'
        npm run build
        if ($LASTEXITCODE -ne 0) { throw 'Next.js build failed.' }
    } finally {
        $env:NEXT_OUTPUT_STANDALONE = $PreviousNextOutput
    }
    if (-not (Test-Path -LiteralPath '.next/standalone/server.js' -PathType Leaf)) {
        throw 'Next.js did not generate .next/standalone/server.js.'
    }

    dotnet publish win-app/PmWork.Desktop.csproj -c Release -r win-x64 --self-contained true `
        "-p:Version=$Version" "-p:InformationalVersion=$Version" "-p:PMWorkGitHubRepo=$GithubRepo" -o $StageDir
    if ($LASTEXITCODE -ne 0) { throw 'Windows desktop publish failed.' }

    $NodeVersion = if ($env:PM_WORK_WIN_NODE_VERSION) { $env:PM_WORK_WIN_NODE_VERSION } else { 'v22.14.0' }
    $NodePackage = "node-$NodeVersion-win-x64"
    $NodeCache = Join-Path ([IO.Path]::GetTempPath()) 'pm-work-node-cache'
    $NodeZip = Join-Path $NodeCache "$NodePackage.zip"
    if (-not (Test-Path -LiteralPath $NodeZip -PathType Leaf)) {
        New-Item -ItemType Directory -Path $NodeCache -Force | Out-Null
        $Download = Join-Path $NodeCache "$([guid]::NewGuid()).tmp"
        try {
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Invoke-WebRequest -Uri "https://nodejs.org/dist/$NodeVersion/$NodePackage.zip" -OutFile $Download -UseBasicParsing
            Move-Item -LiteralPath $Download -Destination $NodeZip -Force
        } finally {
            if (Test-Path -LiteralPath $Download) { Remove-Item -LiteralPath $Download -Force }
        }
    }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $NodeDir = Join-Path $StageDir 'resources/node'
    New-Item -ItemType Directory -Path $NodeDir -Force | Out-Null
    $NodeArchive = [IO.Compression.ZipFile]::OpenRead($NodeZip)
    try {
        $NodeEntry = $NodeArchive.GetEntry("$NodePackage/node.exe")
        if ($null -eq $NodeEntry) { throw "node.exe is missing from $NodeZip." }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($NodeEntry, (Join-Path $NodeDir 'node.exe'))
    } finally {
        $NodeArchive.Dispose()
    }

    $AppDir = Join-Path $StageDir 'resources/app'
    Copy-DirectoryContents '.next/standalone' $AppDir
    Copy-DirectoryContents '.next/static' (Join-Path $AppDir '.next/static')
    Copy-DirectoryContents 'public' (Join-Path $AppDir 'public')
    Copy-DirectoryContents '.agents' (Join-Path $AppDir '.agents')
    $MermaidDir = Join-Path $AppDir 'node_modules/mermaid/dist'
    New-Item -ItemType Directory -Path $MermaidDir -Force | Out-Null
    Copy-Item -LiteralPath 'node_modules/mermaid/dist/mermaid.min.js' -Destination $MermaidDir -Force
    Copy-Item -LiteralPath 'mac-app/server-wrapper.mjs' -Destination $AppDir -Force

    # Remove nested matches before their parent directories.
    Get-ForbiddenAppItems $AppDir | Sort-Object { $_.FullName.Length } -Descending | ForEach-Object {
        Remove-Item -LiteralPath $_.FullName -Recurse -Force
    }
    $Forbidden = @(Get-ForbiddenAppItems $AppDir)
    if ($Forbidden.Count -gt 0) { throw "Forbidden paths in staged app: $($Forbidden.FullName -join ', ')" }

    foreach ($RequiredFile in @('PM Work.exe', 'resources/node/node.exe', 'resources/app/server-wrapper.mjs',
            'resources/app/server.js', 'resources/app/.next/BUILD_ID')) {
        if (-not (Test-Path -LiteralPath (Join-Path $StageDir $RequiredFile) -PathType Leaf)) {
            throw "Required staged file is missing: $RequiredFile"
        }
    }

    # Include dot directories and put PM Work.exe directly at the ZIP root for the updater.
    $ZipPath = Join-Path $DistDir "$AssetBase.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($StageDir, $ZipPath, [IO.Compression.CompressionLevel]::Optimal, $false)
    Write-Host "Created $ZipPath"

    $Iscc = 'C:\Program Files (x86)\Inno Setup 6\ISCC.exe'
    if (-not (Test-Path -LiteralPath $Iscc -PathType Leaf)) {
        $Iscc = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'Programs/Inno Setup 6/ISCC.exe' }
        if (-not $Iscc -or -not (Test-Path -LiteralPath $Iscc -PathType Leaf)) {
            $Compiler = Get-Command ISCC.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
            $Iscc = if ($Compiler) { $Compiler.Path }
        }
    }
    if (-not $Iscc) {
        if ($env:CI -eq 'true') { throw 'Inno Setup 6 (ISCC.exe) is required in CI.' }
        Write-Warning 'Inno Setup 6 (ISCC.exe) is missing. Created the ZIP only.'
        return
    }

    $BundledChineseIsl = Join-Path (Split-Path -LiteralPath $Iscc -Parent) 'Languages/ChineseSimplified.isl'
    $ChineseLangFile = if (Test-Path -LiteralPath $BundledChineseIsl -PathType Leaf) {
        'compiler:Languages\ChineseSimplified.isl'
    } else {
        'Languages\ChineseSimplified.isl'
    }

    & $Iscc "/DMyAppVersion=$Version" "/DStageDir=$StageDir" "/DOutputDir=$DistDir" "/DChineseLangFile=$ChineseLangFile" 'win-app/installer.iss'
    if ($LASTEXITCODE -ne 0) { throw 'Inno Setup compilation failed.' }
    $Installer = Join-Path $DistDir "$AssetBase-setup.exe"
    if (-not (Test-Path -LiteralPath $Installer -PathType Leaf)) { throw "Installer was not generated: $Installer" }
    Write-Host "Created $Installer"
} finally {
    Pop-Location
}
