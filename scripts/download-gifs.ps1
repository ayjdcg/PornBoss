# 批量下载 GIF 链接（配合 98tang-gif-helper 导出的 gifs.txt）
# 用法:
#   .\download-gifs.ps1 -InputFile gifs.txt -OutDir D:\Downloads\98tang_gifs -Referer "https://你的论坛域名/"
#   Get-Clipboard -Raw | .\download-gifs.ps1 -Referer "https://你的论坛域名/"
#
# 推荐安装 aria2: winget install aria2.aria2

param(
    [string]$InputFile = "",
    [string]$OutDir = "$env:USERPROFILE\Downloads\98tang_gifs",
    [string]$Referer = "",
    [int]$Jobs = 8
)

function Get-UrlList {
    if ($InputFile -and (Test-Path $InputFile)) {
        return Get-Content $InputFile | Where-Object { $_.Trim() -match '^https?://' }
    }
    $clip = Get-Clipboard -Format Text -Raw -ErrorAction SilentlyContinue
    if ($clip) {
        return ($clip -split "`r?`n") | Where-Object { $_.Trim() -match '^https?://' }
    }
    throw "没有输入：请指定 -InputFile 或先把链接复制到剪贴板"
}

$urls = @(Get-UrlList | ForEach-Object { $_.Trim() } | Select-Object -Unique)
if (-not $urls.Count) { throw "没有找到有效链接" }

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$aria2 = Get-Command aria2c -ErrorAction SilentlyContinue
if ($aria2) {
    $listFile = Join-Path $env:TEMP "pb-gifs-$(Get-Date -Format 'yyyyMMddHHmmss').txt"
    $urls | Set-Content $listFile -Encoding UTF8

    $args = @(
        "-i", $listFile,
        "-d", $OutDir,
        "-j", "$Jobs",
        "-s", "$Jobs",
        "-x", "$Jobs",
        "-c",
        "--auto-file-renaming=false",
        "--allow-overwrite=false",
        "--console-log-level=warn"
    )
    if ($Referer) {
        $args += @("--header=Referer: $Referer")
    }

    Write-Host "aria2 下载 $($urls.Count) 个文件 -> $OutDir"
    & aria2c @args
    Remove-Item $listFile -ErrorAction SilentlyContinue
    exit $LASTEXITCODE
}

# 无 aria2 时用 PowerShell 并行回退
Write-Host "未找到 aria2，使用 PowerShell 并行下载（建议: winget install aria2.aria2）"

$urls | ForEach-Object -Parallel {
    param($OutDir, $Referer)
    $url = $_
    $name = [System.IO.Path]::GetFileName(($url -split '\?')[0])
    $dest = Join-Path $OutDir $name
    if (Test-Path $dest) {
        Write-Host "跳过 $name"
        return
    }
    try {
        $headers = @{}
        if ($Referer) { $headers['Referer'] = $Referer }
        Invoke-WebRequest -Uri $url -OutFile $dest -Headers $headers -UseBasicParsing
        Write-Host "OK  $name"
    } catch {
        Write-Warning "失败 $name : $_"
    }
} -ArgumentList $OutDir, $Referer -ThrottleLimit $Jobs
