import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { ALL_PATCHES, applyReplacementsToText } from "../lib/host-patch/core.js";

const root = path.resolve(import.meta.dirname, "..");
const deskShell = "lib/main.js";

function applyPatch(text, id) {
  const patch = ALL_PATCHES.find((p) => p.id === id);
  assert.ok(patch, `patch #${id} should be registered`);
  return applyReplacementsToText(text, patch, deskShell);
}

function syntheticHost() {
  return [
    "const testHost = {",
    "\tinstall() {",
    "\t\t\t\tthis.updater.quitAndInstall(true, true);",
    "\t}",
    "};",
    "var DesktopUpdateCoordinator = class {",
    "};",
    "",
  ].join("\n");
}

test("official-update.wscript switches wscript + installer to a neutral CWD before touching DSH or running the installer", () => {
  const body = fs.readFileSync(
    path.join(root, "lib", "host-patch", "official-update.wscript"),
    "utf8",
  );
  for (let i = 0; i < body.length; i += 1) {
    assert.ok(body.charCodeAt(i) <= 127, `non-ASCII char at index ${i} breaks Patch #45 ASCII gate`);
  }
  assert.match(body, /var neutralCwd = fso\.GetSpecialFolder\(2\)\.Path;/);
  const cwdAt = body.indexOf("sh.CurrentDirectory = neutralCwd;");
  const killAt = body.indexOf("var stopped = killHarness(20000);");
  const installerAt = body.indexOf("function runInstaller(updated)");
  assert.ok(cwdAt > 0, "template must assign sh.CurrentDirectory");
  assert.ok(cwdAt < killAt, "CWD must be neutralized before terminating DSH processes");
  assert.ok(cwdAt < installerAt, "CWD must be neutralized before the installer is launched");
  assert.match(body, /neutral cwd is inside installDir/);
  assert.match(body, /log\('cwd ' \+ inheritedCwd \+ ' -> ' \+ String\(sh\.CurrentDirectory\)\);/);
  assert.match(body, /log\('cwd-ERR ' \+/);
  assert.match(body, /throw cwdErr;/);
});

test("fresh Patch #45 hauls pending installer safely and spawns the handoff with neutral CWD", () => {
  const first = applyPatch(syntheticHost(), 45);
  assert.equal(first.changed, true);
  const out = first.text;
  assert.match(out, /function gennHandoffDesktopUpdate\(owner\)/);
  assert.match(out, /const pendingSafe = pendingName\.length > 0/);
  assert.match(out, /pendingName\.indexOf\("\/"\) === -1/);
  assert.match(out, /pendingName\.indexOf\(String\.fromCharCode\(92\)\) === -1/);
  assert.match(out, /pendingName\.indexOf\("\.\."\) === -1/);
  assert.match(out, /pendingName\.toLowerCase\(\)\.endsWith\("\.exe"\)/);
  assert.match(out, /if \(pendingSafe && existsSync\(pending\)\) installer = pending;/);
  assert.doesNotMatch(out, /if \(pendingName && existsSync\(pending\)\) installer = pending;/);
  assert.match(out, /#95 update handoff hardening/);
  assert.match(out, /cwd: process\.env\.TEMP \|\| "\."/);
  assert.doesNotThrow(() => new Function(out));

  // Re-applying the owning patches must be idempotent (no duplicate helper injection).
  assert.equal(applyPatch(out, 45).changed, false);
  assert.equal(applyPatch(out, 46).changed, false);
  assert.equal(applyPatch(out, 95).changed, false);
  assert.equal((out.match(/function gennHandoffDesktopUpdate\(/g) || []).length, 1);
});

test("Patch #95 upgrades already-patched hosts that still inherit the installDir CWD, idempotently", () => {
  const legacy = [
    "function gennHandoffDesktopUpdate(owner) {",
    "\ttry {",
    "\t\tconst cache = join(process.env.LOCALAPPDATA || \"\", \"@deepseek-aidsh-desktop-updater\");",
    "\t\tlet installer = join(cache, \"installer.exe\");",
    "\t\ttry {",
    "\t\t\tconst pendingName = String(info.fileName || \"\");",
    "\t\t\tconst pending = join(cache, \"pending\", pendingName);",
    "\t\t\tif (pendingName && existsSync(pending)) installer = pending;",
    "\t\t} catch (readError) {}",
    "\t\tif (!existsSync(installer)) throw new Error(\"desktop update installer missing\");",
    "\t\tconst launcher = join(process.env.TEMP || \"\", \"infinite-gen-n-official-update.cmd\");",
    "\t\tspawn(\"cmd.exe\", [\"/d\", \"/c\", launcher], { detached: true, stdio: \"ignore\", windowsHide: true }).unref();",
    "\t} catch (error) {",
    "\t\towner.updater.quitAndInstall(true, true);",
    "\t}",
    "}",
    "var DesktopUpdateCoordinator = class {",
    "};",
    "",
  ].join("\n");

  const upgraded = applyPatch(legacy, 95);
  assert.equal(upgraded.changed, true);
  assert.match(upgraded.text, /if \(pendingSafe && existsSync\(pending\)\) installer = pending;/);
  assert.match(upgraded.text, /#95 update handoff hardening/);
  assert.match(upgraded.text, /cwd: process\.env\.TEMP \|\| "\."/);
  assert.doesNotMatch(upgraded.text, /if \(pendingName && existsSync\(pending\)\) installer = pending;/);
  assert.doesNotThrow(() => new Function(upgraded.text));

  const again = applyPatch(upgraded.text, 95);
  assert.equal(again.changed, false);
  assert.equal((upgraded.text.match(/function gennHandoffDesktopUpdate\(/g) || []).length, 1);
});
