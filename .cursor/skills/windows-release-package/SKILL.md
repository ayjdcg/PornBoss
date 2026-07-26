---
name: windows-release-package
description: >-
  Builds the Windows double-click release package (pornboss.exe + web/mpv/ffprobe).
  Use when the user asks to 打包, release, 打成 exe, 做发布包, or package for Windows.
---

# Windows Release 打包

在仓库根目录执行。Shell 需要 `all` 权限（本机 Windows + npm/go PATH）。

## 前置

- Go、Node、MinGW `gcc` 可用
- 需要 `bin/windows-x86_64/ffprobe.exe` 与 `bin/windows-x86_64/mpv/mpv.exe`
- 若缺依赖：先有 `internal/bin` 则拷贝；否则 CLI download

```powershell
# 可选：从 internal/bin 复用
New-Item -ItemType Directory -Force -Path bin\windows-x86_64 | Out-Null
Copy-Item -Force internal\bin\ffprobe.exe bin\windows-x86_64\ffprobe.exe
Copy-Item -Recurse -Force internal\bin\mpv bin\windows-x86_64\mpv
```

或：

```powershell
cd scripts\cli; npm install; npm run build; cd ..\..
node scripts\cli\build\pornboss-cli.cjs download windows-x86_64
```

## 打包步骤（按顺序）

1. **确保 CLI 已构建**

```powershell
cd scripts\cli
if (-not (Test-Path node_modules)) { npm install }
npm run build
cd ..\..
```

2. **单独构建前端**（Windows 上 CLI 内 spawn `npm` 会 ENOENT，必须外置）

```powershell
cd web
npm run build
cd ..
```

3. **release（跳过前端）**

```powershell
$env:CC = "gcc"
$env:SKIP_WEB_BUILD = "1"
node scripts\cli\build\pornboss-cli.cjs release windows-x86_64 <VERSION>
```

`<VERSION>` 用户未给时默认 `0.1.0`。

4. **补 zip**（系统通常无 `zip`，CLI 最后一步会失败，目录已可用）

```powershell
$ver = "<VERSION>"
$outDir = "release\pornboss-$ver-windows-x86_64"
$zipPath = "release\pornboss-$ver-windows-x86_64.zip"
Compress-Archive -Path $outDir -DestinationPath $zipPath -Force
```

## 验收

确认存在：

- `release/pornboss-<ver>-windows-x86_64/pornboss.exe`
- `.../web/dist/index.html`
- `.../internal/bin/ffprobe.exe`
- `.../internal/bin/mpv/mpv.exe`
- `.../config.toml`

## 注意

- 不要用 `scripts/cli.sh`（bash；PowerShell 不适用）
- 不要让 CLI 自己 `npm run build` 前端；始终 `SKIP_WEB_BUILD=1`
- zip 失败可忽略，用 `Compress-Archive` 补
- 不要提交 `release/`、`bin/`、`scripts/cli/build/`、`scripts/cli/node_modules/` 除非用户明确要求
