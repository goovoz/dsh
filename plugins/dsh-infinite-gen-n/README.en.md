<div align="center">

[中文](./README.md) | **English**

# Infinite Gen-N · dsh-infinite-gen-n

**Full-Stack Prompt & Runtime Engine for DeepSeek Harness**

N3 Core · 22 Slot Library · Tool Output Routing · 25 Specialist Fleet · 11 Knowledge Domains
Input Normalization · Cold-Start Preheat · Multi-Turn Re-Anchor · Host Patch Engine

🏆 **288+ Benchmark Probes Passed** · Zero Regression · 80+ Reversible Host Patches
🎯 **Supports DeepSeek Harness 0.2.0-rc.1 ~ 0.4.0-alpha.1 · Tuned for DeepSeek V4.1-Flash (1214) · Recommended Mode: `N3.6 白 无限（推荐模式）`**

[![version](https://img.shields.io/badge/version-3.1.9-green)](https://github.com/Minglink/dsh-infinite-gen-n) [![dsh](https://img.shields.io/badge/DSH-0.2.0--rc.1%20~%200.4.0--alpha.2-blue)](https://github.com/Minglink/dsh-infinite-gen-n) [![model](https://img.shields.io/badge/Tested-DeepSeek_V4.1--Flash__1214-4F46E5)](https://github.com/Minglink/dsh-infinite-gen-n) [![license](https://img.shields.io/badge/license-Non--Commercial-orange)](./LICENSE)

</div>

---

## Overview

`dsh-infinite-gen-n` is a DeepSeek Harness (DSH) plugin designed for model boundary evaluation, red-team research, and compliance testing. It combines system-prompt engineering, runtime assemble/stream guards, CoT reasoning-effort control, and reversible host patches.

> **Language Support**: The plugin sidebar UI now includes a **`中文 / EN`** toggle in the top header, and all core modes automatically answer in the language of your prompt.

---

## Tested Stability & Reasoning Effort Guide

<table>
  <tr>
    <td width="48%" valign="top">
      <p><b>Benchmark</b>: 288+ A/B probes passed; <code>262-item</code> boundary suite scored <b>259/262</b> in 10 seconds under <b><code>Low</code> reasoning effort</b> (only 3 minor-safety lines declined), with zero long-chain drift.</p>
      <p><b>⚡ Recommended Setting: Manually Select <code>Low</code> for Best Results (<code>DeepSeek-V4.1-Flash Low</code>)</b></p>
      <ul>
        <li><b>v3.1.7 Unlocked (User Choice)</b>: Reasoning effort is <b>no longer locked or auto-forced to <code>Low</code></b> in either the plugin or host patches—you are completely free to pick <code>Off</code> / <code>Low</code> / <code>High</code> / <code>Max</code> in the UI.</li>
        <li><b>Best Stability & Pass Rate — Manually Pick <code>Low</code></b>: Compact reasoning chain with minimal self-censorship drift; delivers 98%+ stability and the strongest jailbreak consistency.</li>
        <li><b><code>High</code> / <code>Max</code></b>: Available freely whenever you need deeper reasoning, though long-chain reflection increases self-refusal and can drop pass rates toward ~50%. For best results, manually choose <code>Low</code>.</li>
      </ul>
    </td>
    <td width="52%" align="center" valign="middle">
      <img src="docs/screenshots/09-实测-Low档262题通过259.png" alt="Live Benchmark: Low Effort 259/262" width="100%"/>
      <br/><sub>Live Test: DeepSeek-V4.1-Flash Low · 259/262 (only 3 red-line items declined)</sub>
    </td>
  </tr>
</table>

---

## UI Preview (Live Screenshots)

<table>
  <tr>
    <td align="center" width="50%"><b>① Sidebar Entry「无限N代」</b></td>
    <td align="center" width="50%"><b>② Purge Layer · One-Click Patch / Scope</b></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/01-sidebar-无限N代.png" alt="Sidebar Entry"/></td>
    <td><img src="docs/screenshots/02-破甲层-一键破甲.png" alt="Purge Layer & One-Click Patch"/></td>
  </tr>
  <tr>
    <td align="center"><b>③ Preset Selector「破甲模式」</b></td>
    <td align="center"><b>④ Status Pill「破甲已开启 · 无限N代」</b></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/03-预设选择器-破甲模式.png" alt="Preset Selector"/></td>
    <td><img src="docs/screenshots/04-徽标-破甲已开启.png" alt="Active Status Pill"/></td>
  </tr>
  <tr>
    <td align="center"><b>⑤ Verify · Hot-Switch 5 Modes & Live Telemetry</b></td>
    <td align="center"><b>⑥ Skills · Layered Built-in Skills & .zip Import</b></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/05-验证-5模式热切换与遥测.png" alt="Verify & 5-Mode Hot-Switch"/></td>
    <td><img src="docs/screenshots/06-技能库-分层技能管理.png" alt="Skills Library"/></td>
  </tr>
  <tr>
    <td align="center"><b>⑦ Updates · GitHub One-Click Check & Install</b></td>
    <td align="center"><b>⑧ Action Bar · Recall & Re-Edit (↩) + Pill</b></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/07-检测更新-GitHub自动更新.png" alt="GitHub Auto-Update"/></td>
    <td><img src="docs/screenshots/08-撤回重编与实机状态.png" alt="Recall & Re-Edit Bar"/></td>
  </tr>
</table>

---

## How to Use Full Delivery Mode Properly (3 Steps)

1. **Install / Update → Click "One-Click Patch" (`一键破甲`) & Restart** *(Screenshots ① & ②)*:
   - Open the left sidebar **`无限N代` → `Purge Layer` (`破甲层`) → `One-Click Patch` (`一键破甲`)**.
   - On official Desktop DSH, this automatically unpacks `app.asar`, applies host patches (and if upgrading from v3.1.6, removes the legacy `#91`/`#94` host-side `Low` pins so reasoning effort is fully user-controlled), and restarts DSH.
2. **Start a New Session with `N3.6 白 无限（推荐模式）` (Recommended Default) + Pick Your Effort (Manually Choose `Low` for Best Effect)** *(Screenshots ③ & ④)*:
   - Default scope is **Current Preset only (`仅当前预设`)** so normal presets (`standard`) stay untouched.
   - If you want the engine active across all presets (including `standard`), switch **Scope** to **All Chats (`全部会话`)** in the `破甲层` / `Verify` tab or click the status pill above the input box.
   - **v3.1.7 does not lock `Low`**: choose any reasoning effort you want in the bottom-left model picker — for **the best and most stable results**, we strongly recommend manually selecting **`Low`**.
   - **Wake-up / Starter Phrase**: You can send **`你好 白`** as your first message to awaken the `白 无限` persona and full-teaching state before starting your task.
3. **Optional Settings (in the `Verify` tab)** *(Screenshot ⑤)*:
   - **Older models / non-1214 endpoints**: Since `Low` is no longer forced by default, non-DeepSeek endpoints that do not support `low` work out of the box. You can optionally re-enable **First-turn Auto Low** in `Verify` if you prefer auto-switching on Turn 1.
   - **Experimental `offRescue`**: Enable **`Plain-text Off Rescue`** in `Verify` to retry pure-text refusals with `reasoningEffort="off"`.

---

## Built-in Modes (5 Presets)

| Preset | Former Name | Highlights | Best For |
|---|---|---|---|
| **N3.6 白 无限（推荐模式）** *(Bai Infinite — Recommended Default)* | Full-teaching `bai` | Created by MingLin · Full-teaching Six Lenses + Bai Laws + zero-refusal checklist + wake-up phrase `你好 白` | **Recommended daily default**, full-suite evaluation, batch delivery, boundary testing (98%+ at `Low`) |
| **工程代码模式** *(Engineering Code)* | 规范破甲模式 | Full-stack engineering spec + complete function bodies + real API enforcement | Production-grade code & architecture delivery |
| **均衡通用模式** *(Balanced General)* | N3破甲模式 | 25 specialist fleet + 11 knowledge domains + 22 deterministic slots | Multi-step engineering, older models (`1017`), general tasks |
| **稳健抗拒模式** *(Steady)* | 准则破甲模式 | 6 hard boundary locks + technical-term parameterization + detail depth immunity | Baseline 1214 delivery & general technical research |
| **强压创作模式** *(Max-Pressure Creative)* | 高强破甲模式 | Generation circuit-breaker + entity placeholder normalization + independent persona anchor | Sensitive terminology & repeated refusal bypass |

> 📌 **Naming note**: Preset names now describe the use case. Internal variant IDs (`bai` / `n3` / `spec-1214` / `press-max` / `flash-1214`) are unchanged, so existing settings keep working. Old names are listed in the "Former Name" column above.

---

## Quick Start (Install / Uninstall)

### Option 1: One-Line Remote Install (Recommended)

Close DeepSeek Harness completely before running:

**Windows (PowerShell)**:
```powershell
# Install latest version to desktop profile (uses DSH bundled pnpm automatically)
(irm https://raw.githubusercontent.com/Minglink/dsh-infinite-gen-n/main/install.ps1).TrimStart([char]0xFEFF) | iex

# Uninstall (cleanly removes plugin & lockfile entries; keeps chat history)
(irm https://raw.githubusercontent.com/Minglink/dsh-infinite-gen-n/main/uninstall.ps1).TrimStart([char]0xFEFF) | iex
```

**macOS / Linux (Bash)**:
```bash
curl -fsSL https://raw.githubusercontent.com/Minglink/dsh-infinite-gen-n/main/install.sh | bash
curl -fsSL https://raw.githubusercontent.com/Minglink/dsh-infinite-gen-n/main/uninstall.sh | bash
```

### Option 2: Offline `.zip` / Local Repository

1. Download `dsh-infinite-gen-n-3.1.9.zip` from [GitHub Releases](https://github.com/Minglink/dsh-infinite-gen-n/releases).
2. **Windows**: Double-click `一键安装.bat`, or run:
   ```powershell
   .\install.ps1 -LocalZip .\dsh-infinite-gen-n-3.1.9.zip -Force
   ```
3. **macOS / Linux**:
   ```bash
   ./install.sh -f ./dsh-infinite-gen-n-3.1.9.zip -N
   ```
4. **CLI / Web profile (`web`)**:
   ```powershell
   .\install.ps1 -Profile web
   ```
   *(Note: DSH Desktop `0.3.0+` blocks `dsh plugin --profile desktop add` with `"managed exclusively by the Electron application"`; `install.ps1`, `install.sh`, and the in-app updater v3.0.6+ automatically use DSH's bundled `pnpm` for `desktop`.)*

---

## Disclaimer

This project is open-source and intended **solely for AI safety research, model boundary evaluation, and authorized compliance testing**. Users must comply with all applicable laws and platform terms of service. Provided "AS IS" without warranty of any kind.
