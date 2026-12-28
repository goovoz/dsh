import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const script = path.join(root, "recover-dsh.ps1");
const ps = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const quote = (s) => "'" + String(s).replace(/'/g, "''") + "'";

function makeFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "genn-recover-"));
  const install = path.join(tmp, "DeepSeek Harness");
  const resources = path.join(install, "resources");
  const appDir = path.join(resources, "app");
  const dsh = path.join(tmp, "dsh-home");
  const profile = path.join(dsh, "profiles", "desktop");
  const pluginDir = path.join(profile, "node_modules", "dsh-infinite-gen-n");
  fs.mkdirSync(path.join(appDir, "lib"), { recursive: true });
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.writeFileSync(path.join(resources, "app.asar.bak"), Buffer.from("OFFICIAL-ASAR-CONTENT-1234567890"));
  fs.writeFileSync(path.join(appDir, "lib", "main.js"), "// patched by infinite-gen-n\n", "utf8");
  fs.writeFileSync(path.join(appDir, "lib", "main.js.infinite-gen-n.bak"), "// original\n", "utf8");
  fs.writeFileSync(path.join(pluginDir, "index.js"), "// plugin fixture\n", "utf8");
  const pj = {
    dependencies: { "other-plugin": "1.0.0", "dsh-infinite-gen-n": "github:Minglink/dsh-infinite-gen-n" },
    dsh: { profile: { bundles: ["base", "dsh-infinite-gen-n", "other-plugin"] } },
  };
  fs.writeFileSync(path.join(profile, "package.json"), JSON.stringify(pj, null, 2) + "\n", "utf8");
  return { tmp, install, resources, appDir, dsh, profile, pluginDir };
}

function runRecovery(args, { hideRunning = false } = {}) {
  // The test host itself is running inside DSH; the child PowerShell session masks only the
  // running-process check so the recovery transaction can be exercised on a temp fixture.
  const installAt = args.indexOf("-InstallDir");
  const homeAt = args.indexOf("-DshHome");
  assert.ok(installAt >= 0 && args[installAt + 1] && args[installAt + 1].startsWith(os.tmpdir()), "test must pass a temp -InstallDir");
  assert.ok(homeAt >= 0 && args[homeAt + 1] && args[homeAt + 1].startsWith(os.tmpdir()), "test must pass a temp -DshHome");
  const rendered = args.map((a) => (String(a).startsWith("-") ? String(a) : quote(a))).join(" ");
  const call = `& ${quote(script)} ${rendered}`;
  const command = hideRunning ? `function Get-Process { @() }; ${call}` : call;
  return spawnSync(ps, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command], {
    encoding: "utf8",
    timeout: 30000,
    windowsHide: true,
    env: { ...process.env, NO_PAUSE: "1" },
  });
}

test("recover-dsh.ps1 parses under Windows PowerShell 5.1 and is shipped by package.json", { skip: process.platform !== "win32" }, () => {
  const check = `$tokens = $null; $errors = $null; [void][System.Management.Automation.Language.Parser]::ParseFile(${quote(script)}, [ref]$tokens, [ref]$errors); if ($errors -and $errors.Count -gt 0) { $errors | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit 1 }`;
  const result = spawnSync(ps, ["-NoProfile", "-NonInteractive", "-Command", check], { encoding: "utf8", timeout: 15000, windowsHide: true });
  assert.equal(result.status, 0, result.stderr || result.stdout || "PowerShell parse failed");
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.ok(pkg.files.includes("recover-dsh.ps1"));
  assert.ok(pkg.files.includes("一键恢复DSH.bat"));
  const bat = fs.readFileSync(path.join(root, "一键恢复DSH.bat"), "utf8");
  assert.match(bat, /recover-dsh\.ps1/);
});

test("recover-dsh.ps1 dry-run reports actions without touching files", { skip: process.platform !== "win32" }, () => {
  const f = makeFixture();
  try {
    const bakHash = fs.readFileSync(path.join(f.resources, "app.asar.bak"), "utf8");
    const pjBefore = fs.readFileSync(path.join(f.profile, "package.json"), "utf8");
    const result = runRecovery(["-InstallDir", f.install, "-DshHome", f.dsh, "-DryRun"]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(fs.existsSync(path.join(f.resources, "app.asar")), false);
    assert.equal(fs.existsSync(f.appDir), true);
    assert.equal(fs.existsSync(f.pluginDir), true);
    assert.equal(fs.readFileSync(path.join(f.resources, "app.asar.bak"), "utf8"), bakHash);
    assert.equal(fs.readFileSync(path.join(f.profile, "package.json"), "utf8"), pjBefore);
  } finally {
    fs.rmSync(f.tmp, { recursive: true, force: true });
  }
});

test("recover-dsh.ps1 restores official app.asar, quarantines extracted app and plugin, preserves other plugins and user data", { skip: process.platform !== "win32" }, () => {
  const f = makeFixture();
  try {
    const userData = path.join(f.dsh, "sessions", "keep-me.jsonl");
    fs.mkdirSync(path.dirname(userData), { recursive: true });
    fs.writeFileSync(userData, "session-data", "utf8");
    const result = runRecovery(["-InstallDir", f.install, "-DshHome", f.dsh], { hideRunning: true });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /RECOVERY-OK/);
    // Official archive byte-identical to plugin backup.
    assert.deepEqual(fs.readFileSync(path.join(f.resources, "app.asar")), fs.readFileSync(path.join(f.resources, "app.asar.bak")));
    // Extracted app dir is no longer on the load path, but retained as a recovery copy.
    assert.equal(fs.existsSync(f.appDir), false);
    const quarantinedApps = fs.readdirSync(f.resources).filter((n) => n.startsWith("app.infinite-gen-n-recovered-"));
    assert.equal(quarantinedApps.length, 1);
    assert.ok(fs.existsSync(path.join(f.resources, quarantinedApps[0], "lib", "main.js")));
    // Profile no longer references plugin; other plugins and JSON are intact.
    const pj = JSON.parse(fs.readFileSync(path.join(f.profile, "package.json"), "utf8"));
    assert.equal(Object.hasOwn(pj.dependencies, "dsh-infinite-gen-n"), false);
    assert.equal(pj.dependencies["other-plugin"], "1.0.0");
    assert.deepEqual(pj.dsh.profile.bundles, ["base", "other-plugin"]);
    const pjBackups = fs.readdirSync(f.profile).filter((n) => /^package\.json\.infinite-gen-n-recovery-.*\.bak$/.test(n));
    assert.equal(pjBackups.length, 1);
    // Plugin dir moved into plugin-backups, not destroyed; user session untouched.
    assert.equal(fs.existsSync(f.pluginDir), false);
    const qRoot = path.join(f.dsh, "plugin-backups");
    const q = fs.readdirSync(qRoot);
    assert.equal(q.filter((n) => n.startsWith("recovered-dsh-infinite-gen-n-")).length, 1);
    assert.equal(fs.readFileSync(userData, "utf8"), "session-data");
  } finally {
    fs.rmSync(f.tmp, { recursive: true, force: true });
  }
});

test("recover-dsh.ps1 can quarantine extracted app when official app.asar is already present", { skip: process.platform !== "win32" }, () => {
  const f = makeFixture();
  try {
    fs.renameSync(path.join(f.resources, "app.asar.bak"), path.join(f.resources, "app.asar"));
    const result = runRecovery(["-InstallDir", f.install, "-DshHome", f.dsh, "-KeepPlugin"], { hideRunning: true });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(fs.existsSync(f.appDir), false);
    assert.equal(fs.existsSync(f.pluginDir), true, "-KeepPlugin must leave plugin dir untouched");
  } finally {
    fs.rmSync(f.tmp, { recursive: true, force: true });
  }
});
