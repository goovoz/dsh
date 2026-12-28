import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  clearStaleExtractedApps,
  clearUpgradeMarker,
  upgradeMarkerExists,
  upgradeMarkerPath,
} from "../lib/host-patch/official-update.js";

test("upgradeMarker lifecycle detects, clears marker and cleans stale extracted app dirs", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "genn-rc5-marker-"));
  try {
    const exe = path.join(root, "DeepSeek Harness.exe");
    const resDir = path.join(root, "resources");
    fs.mkdirSync(resDir, { recursive: true });
    fs.writeFileSync(exe, "", "utf8");

    const marker = upgradeMarkerPath(exe);
    assert.equal(upgradeMarkerExists(exe), false);

    fs.writeFileSync(marker, "1\n", "utf8");
    const staleDir = path.join(resDir, "app.infinite-gen-n-prev-123");
    fs.mkdirSync(staleDir, { recursive: true });
    fs.writeFileSync(path.join(staleDir, "dummy.txt"), "x", "utf8");

    assert.equal(upgradeMarkerExists(exe), true);
    clearUpgradeMarker(exe);
    clearStaleExtractedApps(exe);

    assert.equal(upgradeMarkerExists(exe), false);
    assert.equal(fs.existsSync(staleDir), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Issue #36: official-update.wscript is strictly ASCII and terminates all processes under installDir (including dsh-cua-windows.exe)", () => {
  const scriptPath = path.resolve(import.meta.dirname, "..", "lib", "host-patch", "official-update.wscript");
  const body = fs.readFileSync(scriptPath, "utf8");
  for (let i = 0; i < body.length; i += 1) {
    assert.ok(body.charCodeAt(i) <= 127, `non-ASCII char at index ${i} breaks Patch #45 ASCII gate`);
  }
  // Must NOT restrict WMI query to Name = 'DeepSeek Harness.exe' (which missed dsh-cua-windows.exe and caused WinError 32)
  assert.doesNotMatch(body, /WHERE Name = 'DeepSeek Harness\.exe'/i);
  assert.match(body, /WHERE ExecutablePath IS NOT NULL/);
  assert.match(body, /isUnderInstallDir/);
  assert.match(body, /taskkill\.exe \/F \/T \/PID/);
  assert.match(body, /left-detail/);
});
