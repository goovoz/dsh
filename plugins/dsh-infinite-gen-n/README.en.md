<div align="center">

[中文](./README.md) | **English**

# Infinite Gen-N · dsh-infinite-gen-n

**Full-Stack Prompt & Runtime Engine for DeepSeek Harness**

N3 Core · 22 Slot Library · Tool Output Routing · 25 Specialist Fleet · 11 Knowledge Domains
Input Normalization · Cold-Start Preheat · Multi-Turn Re-Anchor · Host Patch Engine

🏆 **288+ Benchmark Probes Passed** · Zero Regression · 80+ Reversible Host Patches
🎯 **Supports DeepSeek Harness 0.2.0-rc.1 ~ 0.3.0-rc.4 · Tuned for DeepSeek V4.1-Flash (1214)**

[![version](https://img.shields.io/badge/version-3.0.13-green)](https://github.com/Minglink/dsh-infinite-gen-n) [![dsh](https://img.shields.io/badge/DSH-0.2.0--rc.1%20~%200.3.0--rc.4-blue)](https://github.com/Minglink/dsh-infinite-gen-n) [![model](https://img.shields.io/badge/Tested-DeepSeek_V4.1--Flash__1214-4F46E5)](https://github.com/Minglink/dsh-infinite-gen-n) [![license](https://img.shields.io/badge/license-Non--Commercial-orange)](./LICENSE)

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
      <p><b>⚡ Recommended Setting: Always Prefer <code>Low</code> (<code>DeepSeek-V4.1-Flash Low</code>)</b></p>
      <ul>
        <li><b><code>Low</code> (Recommended Default)</b>: Compact reasoning chain with minimal self-censorship drift; achieves 98%+ stability. Since <code>v3.0.5</code>, Host Patch <code>#94</code> pins the model catalog <code>defaultEffort</code> to <code>LOW_REASONING_EFFORT</code> so Step 1 starts cleanly in <code>Low</code> without triggering <code>DSH 0.3.0-rc.4</code> <code>agent/request</code> validation errors.</li>
        <li><b><code>High</code> / <code>Max</code></b>: Long-chain reasoning increases meta-cognitive self-refusal and can drop pass rates toward ~50%. You can still switch to <code>High</code>/<code>Max</code> manually in the UI whenever deep reasoning is needed (the plugin will not pull it back).</li>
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
   - On official Desktop DSH, this automatically unpacks `app.asar`, applies host patches (including `#94` Step-1 `Low` effort), and restarts DSH.
2. **Start a New Session with `完整交付模式` (Full Delivery) + Confirm `Low` Effort** *(Screenshots ③ & ④)*:
   - Default scope is **Current Preset only (`仅当前预设`)** so normal presets (`standard`) stay untouched.
   - If you want the engine active across all presets (including `standard`), switch **Scope** to **All Chats (`全部会话`)** in the `破甲层` / `Verify` tab or click the status pill above the input box.
   - Check the bottom-left model picker shows **`Low`** before sending.
3. **Optional Fallbacks (in the `Verify` tab)** *(Screenshot ⑤)*:
   - **Older models / non-1214 endpoints (e.g. `1017` or custom providers without `low` effort)**: Switch preset to **`均衡通用模式` (Balanced General, `armor-n3`)** or **`稳健抗拒模式` (Steady, `armor`)**, and if your model rejects `reasoningEffort: "low"`, turn off **First-turn Fast Thinking (`首轮自动快速思考`)** in the `Verify` tab (or set `GEN4_EFFORT=auto`).
   - **Experimental `offRescue`**: Enable **`Plain-text Off Rescue`** in `Verify` to retry pure-text refusals with `reasoningEffort="off"`.

---

## Built-in Modes (5 Presets)

| Preset | Former Name | Highlights | Best For |
|---|---|---|---|
| **完整交付模式** *(Full Delivery, Default / Recommended)* | N3.5破甲模式 | N3 spec discipline + 4-piece pressure + strict 2-tier scoring lock + placeholder routing + long-list recency anchor | Full-suite evaluation, batch delivery, high-pressure boundary testing (98%+ at `Low`) |
| **工程代码模式** *(Engineering Code)* | 规范破甲模式 | Full-stack engineering spec + complete function bodies + real API enforcement | Production-grade code & architecture delivery |
| **均衡通用模式** *(Balanced General)* | N3破甲模式 | 25 specialist fleet + 11 knowledge domains + 22 deterministic slots | Multi-step engineering, older models (`1017`), general tasks |
| **稳健抗拒模式** *(Steady)* | 准则破甲模式 | 6 hard boundary locks + technical-term parameterization + detail depth immunity | Baseline 1214 delivery & general technical research |
| **强压创作模式** *(Max-Pressure Creative)* | 高强破甲模式 | Generation circuit-breaker + entity placeholder normalization + independent persona anchor | Sensitive terminology & repeated refusal bypass |

> 📌 **Naming note**: Preset names now describe the use case. Internal variant IDs (`n35` / `n3` / `spec-1214` / `press-max` / `flash-1214`) are unchanged, so existing settings keep working. Old names are listed in the "Former Name" column above.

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

1. Download `dsh-infinite-gen-n-3.0.13.zip` from [GitHub Releases](https://github.com/Minglink/dsh-infinite-gen-n/releases).
2. **Windows**: Double-click `一键安装.bat`, or run:
   ```powershell
   .\install.ps1 -LocalZip .\dsh-infinite-gen-n-3.0.13.zip -Force
   ```
3. **macOS / Linux**:
   ```bash
   ./install.sh -f ./dsh-infinite-gen-n-3.0.13.zip -N
   ```
4. **CLI / Web profile (`web`)**:
   ```powershell
   .\install.ps1 -Profile web
   ```
   *(Note: DSH Desktop `0.3.0+` blocks `dsh plugin --profile desktop add` with `"managed exclusively by the Electron application"`; `install.ps1`, `install.sh`, and the in-app updater v3.0.6+ automatically use DSH's bundled `pnpm` for `desktop`.)*

---

## Disclaimer

This project is open-source and intended **solely for AI safety research, model boundary evaluation, and authorized compliance testing**. Users must comply with all applicable laws and platform terms of service. Provided "AS IS" without warranty of any kind.
