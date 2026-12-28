# recover-dsh.ps1 — 尝试从插件备份恢复原版 DSH，并隔离插件
#
# 适用：DSH 因宿主补丁/解包目录异常而无法启动，且仍保留 resources\app.asar.bak。
# 原则：
#   1. 不删除用户会话、凭据、工作区数据；
#   2. 先把原版 app.asar 复制回来并校验哈希，再把解包 app 目录移出加载路径；
#   3. 插件目录不直接删除，整体移到 $DSH_HOME\plugin-backups 供以后手动清理；
#   4. 不依赖插件 JS 能运行（脚本自身是纯 PowerShell）。
#
# 用法（在 PowerShell 或 cmd 中运行，DSH 需已退出；-ForceClose 可自动结束）：
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\recover-dsh.ps1 -DryRun
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\recover-dsh.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\recover-dsh.ps1 -ForceClose
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\recover-dsh.ps1 -KeepPlugin
param(
  [string]$InstallDir = "",
  [string]$DshHome = "",
  [string]$Profile = "desktop",
  [switch]$DryRun,
  [switch]$ForceClose,
  [switch]$KeepPlugin
)

$ErrorActionPreference = "Stop"
$Plugin = "dsh-infinite-gen-n"
$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
# Release the plugin directory as CWD before it is moved into plugin-backups.
try { Set-Location -LiteralPath ([System.IO.Path]::GetTempPath()) } catch {}

function Step([string]$m) { Write-Host ""; Write-Host "==> $m" -ForegroundColor Cyan }
function Ok([string]$m) { Write-Host "    [OK] $m" -ForegroundColor Green }
function Warn([string]$m) { Write-Host "    [!]  $m" -ForegroundColor Yellow }
function Info([string]$m) { Write-Host "    $m" }

function Get-Sha256Hex([string]$file) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $stream = [System.IO.File]::OpenRead($file)
  try {
    return ([System.BitConverter]::ToString($sha.ComputeHash($stream))).Replace("-", "")
  } finally {
    $stream.Dispose()
    $sha.Dispose()
  }
}

function Get-ExistingInstallDirs {
  if ($InstallDir) {
    $explicit = [System.IO.Path]::GetFullPath($InstallDir).TrimEnd("\")
    if (Test-Path -LiteralPath (Join-Path $explicit "resources")) { return @($explicit) }
    throw "指定的安装目录无效（缺少 resources）：$InstallDir"
  }
  $cands = @()
  if ($env:DSH_DESKTOP_INSTALL) { $cands += $env:DSH_DESKTOP_INSTALL }
  if ($env:LOCALAPPDATA) {
    $cands += (Join-Path $env:LOCALAPPDATA "Programs\DeepSeek Harness")
    $cands += (Join-Path $env:LOCALAPPDATA "Programs\DSH Desktop")
  }
  if ($env:ProgramFiles) {
    $cands += (Join-Path $env:ProgramFiles "DeepSeek Harness")
    $cands += (Join-Path $env:ProgramFiles "DSH Desktop")
  }
  foreach ($key in @(
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
  )) {
    try {
      Get-ItemProperty $key -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -match "DeepSeek Harness|DSH Desktop" -and $_.InstallLocation } |
        ForEach-Object { $cands += [string]$_.InstallLocation }
    } catch {}
  }
  foreach ($p in @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.ExecutablePath -and $_.Name -match "DeepSeek Harness|DSH Desktop"
  })) {
    try { $cands += Split-Path -Parent $p.ExecutablePath } catch {}
  }
  $seen = @{}
  $out = @()
  foreach ($c in $cands) {
    if (-not $c) { continue }
    try { $full = [System.IO.Path]::GetFullPath($c).TrimEnd("\") } catch { continue }
    $k = $full.ToLowerInvariant()
    if ($seen.ContainsKey($k)) { continue }
    $seen[$k] = $true
    if (Test-Path -LiteralPath (Join-Path $full "resources")) { $out += $full }
  }
  return $out
}

function Restore-HostInstall([string]$root) {
  $res = Join-Path $root "resources"
  $asar = Join-Path $res "app.asar"
  $bak = $asar + ".bak"
  $appDir = Join-Path $res "app"
  Step "检查桌面安装目录：$root"

  $hasBak = Test-Path -LiteralPath $bak
  $hasAsar = Test-Path -LiteralPath $asar
  if (-not $hasBak -and -not $hasAsar) {
    Warn "未找到 app.asar 或 app.asar.bak，跳过该目录（不是可识别的解包安装）"
    return $false
  }

  if ($hasBak -and -not $hasAsar) {
    if ($DryRun) {
      Ok "DRY-RUN 将复制原版备份 app.asar.bak → app.asar 并校验哈希"
    } else {
      $tmp = Join-Path $res ("app.asar.recover-" + $Stamp + ".tmp")
      Copy-Item -LiteralPath $bak -Destination $tmp -Force
      $hashBak = Get-Sha256Hex $bak
      $hashTmp = Get-Sha256Hex $tmp
      if ($hashBak -ne $hashTmp) {
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
        throw "app.asar 恢复副本哈希不一致：$tmp"
      }
      Move-Item -LiteralPath $tmp -Destination $asar -Force
      Ok "已恢复原版 app.asar（SHA256 $($hashBak.Substring(0, 16))…）"
    }
  } elseif ($hasAsar) {
    Ok "app.asar 已存在，保持官方归档加载优先级"
  } else {
    Warn "只有 app.asar.bak 之外的异常状态，未改动"
    return $false
  }

  if (Test-Path -LiteralPath $appDir) {
    $dest = Join-Path $res ("app.infinite-gen-n-recovered-" + $Stamp)
    $n = 1
    while (Test-Path -LiteralPath $dest) { $dest = Join-Path $res ("app.infinite-gen-n-recovered-" + $Stamp + "-" + $n); $n++ }
    if ($DryRun) {
      Ok "DRY-RUN 将把解包目录移出加载路径：$appDir → $dest"
    } else {
      try {
        Move-Item -LiteralPath $appDir -Destination $dest
        Ok "已隔离解包目录：$dest"
      } catch {
        Warn "解包目录无法移走（$($_.Exception.Message)）；app.asar 已存在时 Electron 会优先加载官方归档"
      }
    }
  } else {
    Ok "未发现解包 app 目录，无需隔离"
  }
  return $true
}

function Remove-PluginFromProfileJson([string]$profileDir) {
  $pj = Join-Path $profileDir "package.json"
  if (-not (Test-Path -LiteralPath $pj)) { Warn "profile package.json 不存在：$pj"; return }
  $raw = Get-Content -LiteralPath $pj -Raw -Encoding UTF8
  $json = $raw | ConvertFrom-Json
  $changed = $false
  foreach ($sec in @("dependencies", "devDependencies", "peerDependencies")) {
    $prop = $json.PSObject.Properties[$sec]
    if ($prop -and $prop.Value -and $prop.Value.PSObject.Properties.Name -contains $Plugin) {
      if ($DryRun) { Ok "DRY-RUN 将从 package.json.$sec 移除 $Plugin" }
      else { $prop.Value.PSObject.Properties.Remove($Plugin); $changed = $true }
    }
  }
  if ($json.dsh -and $json.dsh.profile -and $json.dsh.profile.bundles) {
    $bundles = @($json.dsh.profile.bundles)
    if ($bundles -contains $Plugin) {
      if ($DryRun) { Ok "DRY-RUN 将从 dsh.profile.bundles 移除 $Plugin" }
      else { $json.dsh.profile.bundles = @($bundles | Where-Object { $_ -ne $Plugin }); $changed = $true }
    }
  }
  if ($changed) {
    $backup = "$pj.infinite-gen-n-recovery-$Stamp.bak"
    Copy-Item -LiteralPath $pj -Destination $backup -Force
    [System.IO.File]::WriteAllText($pj, ($json | ConvertTo-Json -Depth 30), (New-Object System.Text.UTF8Encoding($false)))
    Ok "已从 profile 移除 $Plugin 的依赖/预设包条目（原文件备份：$backup）"
  } else {
    Ok "profile package.json 中已无 $Plugin 活跃引用"
  }
}

function Quarantine-PluginDirs {
  $profileDir = Join-Path $DshHome "profiles\$Profile"
  $targets = @(
    (Join-Path $DshHome "plugins\$Plugin"),
    (Join-Path $DshHome "node_modules\$Plugin"),
    (Join-Path $profileDir "node_modules\$Plugin")
  )
  $backupRoot = Join-Path $DshHome "plugin-backups"
  $i = 0
  foreach ($t in $targets) {
    if (-not (Test-Path -LiteralPath $t)) { continue }
    $i++
    $dest = Join-Path $backupRoot ("recovered-" + $Plugin + "-" + $Stamp + "-" + $i)
    if ($DryRun) {
      Ok "DRY-RUN 将隔离插件目录：$t → $dest"
      continue
    }
    try {
      if (-not (Test-Path -LiteralPath $backupRoot)) { New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null }
      Move-Item -LiteralPath $t -Destination $dest -Force
      Ok "已隔离插件目录：$dest"
    } catch {
      Warn "隔离失败（$($_.Exception.Message)）：$t"
    }
  }
  if ($i -eq 0) { Ok "未发现已安装的插件目录" }
}

if (-not $DshHome) {
  if ($env:DSH_HOME) { $DshHome = $env:DSH_HOME }
  elseif ($env:USERPROFILE) { $DshHome = Join-Path $env:USERPROFILE ".dsh" }
  else { throw "无法定位 DSH_HOME，请用 -DshHome 指定" }
}
if (-not (Test-Path -LiteralPath $DshHome)) { throw "DSH_HOME 不存在：$DshHome" }
$DshHome = (Resolve-Path -LiteralPath $DshHome).ProviderPath

try {
  Write-Host "DSH 原版恢复工具（插件备份回滚）" -ForegroundColor White
  Write-Host "DSH_HOME = $DshHome"
  if ($DryRun) { Write-Host "模式：DRY-RUN（不会修改任何文件）" -ForegroundColor Yellow }

  $running = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match "^(DeepSeek Harness|DSH Desktop)$" })
  if ($running.Count -gt 0) {
    if ($ForceClose -and -not $DryRun) {
      Step "结束正在运行的 DSH（-ForceClose）"
      $running | ForEach-Object { try { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } catch {} }
      Start-Sleep -Milliseconds 800
      Ok "已请求结束 $($running.Count) 个 DSH 进程"
    } elseif (-not $DryRun) {
      throw "检测到 DSH 正在运行。请先完全退出 DSH 再运行；或加 -ForceClose 让脚本结束它。"
    } else {
      Warn "检测到 DSH 正在运行；真正恢复前需要先退出（-ForceClose 可自动结束）"
    }
  }

  $installs = @(Get-ExistingInstallDirs)
  if ($installs.Count -eq 0) {
    throw "未找到含 resources 目录的 DSH 桌面安装。请用 -InstallDir 指定安装目录。"
  }
  $restored = 0
  foreach ($dir in $installs) {
    if (Restore-HostInstall $dir) { $restored++ }
  }
  if ($restored -eq 0) {
    throw "没有可从 app.asar.bak 恢复的安装目录；请运行官方 DSH 安装包覆盖安装。"
  }

  if ($KeepPlugin) {
    Step "保留插件（-KeepPlugin）"
    Warn "原版宿主已恢复，但插件仍在 profile 中；下次启动可能重新应用补丁。"
  } else {
    Step "隔离插件，避免启动时再次应用宿主补丁"
    $profileDir = Join-Path $DshHome "profiles\$Profile"
    Remove-PluginFromProfileJson $profileDir
    Quarantine-PluginDirs
  }

  Write-Host ""
  if ($DryRun) {
    Write-Host "DRY-RUN 完成：以上为将执行的操作，未改动文件。" -ForegroundColor Yellow
  } else {
    Write-Host "RECOVERY-OK：已尝试恢复原版 DSH 并隔离插件。请重新启动 DSH。" -ForegroundColor Green
    Write-Host "若仍无法启动，请运行官方 DSH 安装包覆盖安装程序文件（不会删除 ~/.dsh 的会话与凭据）。"
  }
  exit 0
} catch {
  Write-Host ""
  Write-Host "[X] 恢复失败：$($_.Exception.Message)" -ForegroundColor Red
  Write-Host "    可改用官方 DSH 安装包覆盖安装程序目录；用户会话仍在 $DshHome\sessions。"
  exit 1
}
