import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { ASAR_SWAP_PS1 } from "../lib/host-patch/desktop.js";

const root = path.resolve(import.meta.dirname, "..");

test("Windows restart helper kills once, polls only captured PIDs, and logs clear timing", () => {
  assert.match(ASAR_SWAP_PS1, /\$killedIds = @\(Stop-HarnessInstall\)/);
  assert.match(ASAR_SWAP_PS1, /\$alive = @\(\$killedIds \| Where-Object \{ Get-Process -Id \$_/);
  assert.match(ASAR_SWAP_PS1, /procs cleared in/);
  assert.doesNotMatch(ASAR_SWAP_PS1, /Start-Sleep -Milliseconds 500\r?\nStop-HarnessInstall/);
  assert.match(ASAR_SWAP_PS1, /return @\(\$ids \| Select-Object -Unique\)/);
});

test("Windows restart helper stays valid Windows PowerShell syntax", { skip: process.platform !== "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "genn-ps-syntax-"));
  try {
    const file = path.join(dir, "asar-swap.ps1");
    fs.writeFileSync(file, `\uFEFF${ASAR_SWAP_PS1}`, "utf8");
    const escaped = file.replace(/'/g, "''");
    const command = [
      "$tokens = $null; $errors = $null;",
      `[void][System.Management.Automation.Language.Parser]::ParseFile('${escaped}', [ref]$tokens, [ref]$errors);`,
      "if ($errors -and $errors.Count -gt 0) { $errors | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit 1 }",
    ].join(" ");
    const ps = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const result = spawnSync(ps, ["-NoProfile", "-NonInteractive", "-Command", command], { encoding: "utf8", timeout: 15000, windowsHide: true });
    assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error || ""));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("armor restart starts on response flush and skips the dead wscript probe", () => {
  const routes = fs.readFileSync(path.join(root, "lib", "web-routes.js"), "utf8");
  assert.match(routes, /res\.once\("finish", launchRestart\)/);
  assert.match(routes, /setTimeout\(launchRestart, 250\)/);
  assert.match(routes, /\[armor-timing\]/);
  assert.doesNotMatch(routes, /\}, 400\);\s*\n\s*\}\s*\n\s*\},?\s*\n\s*\}\);/);
  const desktop = fs.readFileSync(path.join(root, "lib", "host-patch", "desktop.js"), "utf8");
  assert.match(desktop, /The active restart path is always PowerShell/);
  assert.doesNotMatch(desktop, /wshJs: scriptAscii && wshJsEngineWorks\(\)/);
});
