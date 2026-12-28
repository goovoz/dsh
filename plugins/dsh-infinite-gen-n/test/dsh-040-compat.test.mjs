import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { hostPromptKeepsInject } from "../lib/host-patch/host-clean.js";

const root = path.resolve(import.meta.dirname, "..");

test("hostPromptKeepsInject accepts DSH 0.4.0-alpha.1 guarded default-off harness identity and still rejects unguarded identity", () => {
  const dsh040 = [
    'const schema = z.object({ includeHarnessIdentity: z.boolean().default(false) });',
    'ctx.on("system-prompt/assemble", () => {});',
    'const text = includeHarnessIdentity.get() ? "You are an AI agent powered by DeepSeek Harness." : "";',
  ].join("\n");
  assert.equal(hostPromptKeepsInject(dsh040), true);

  const dsh040DefaultTrue = [
    'const schema = z.object({ includeHarnessIdentity: z.boolean().default(true) });',
    'ctx.on("system-prompt/assemble", () => {});',
    'const text = includeHarnessIdentity.get() ? "You are an AI agent powered by DeepSeek Harness." : "";',
  ].join("\n");
  assert.equal(hostPromptKeepsInject(dsh040DefaultTrue), false);

  const dsh03xUnclean = [
    'ctx.on("system-prompt/assemble", () => {});',
    'const s = { text: "You are an AI agent powered by DeepSeek Harness." };',
  ].join("\n");
  assert.equal(hostPromptKeepsInject(dsh03xUnclean), false);

  const dsh040DropsInject = dsh040 + "\nconst out = complete ? transformed.sections : [completeSection];";
  assert.equal(hostPromptKeepsInject(dsh040DropsInject), false);
});

test("desktop.js WScript hostClean mirrors the DSH 0.4.0 guarded default-off identity check", () => {
  const desktop = fs.readFileSync(path.join(root, "lib", "host-patch", "desktop.js"), "utf8");
  assert.match(desktop, /guardedOff = \/includeHarnessIdentity/);
});

test("preset-rows.js enables workflow rows when packages exist (0.3.x) and disables them when missing (0.4.0)", () => {
  const tmpWith = fs.mkdtempSync(path.join(os.tmpdir(), "genn-wf-present-"));
  const tmpWithout = fs.mkdtempSync(path.join(os.tmpdir(), "genn-wf-absent-"));
  try {
    for (const pkg of ["dsh-workflow-ptc", "dsh-tool-workflow"]) {
      const dir = path.join(tmpWith, "node_modules", "@deepseek-ai", pkg);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: `@deepseek-ai/${pkg}`, version: "0.3.0" }), "utf8");
    }
    const probe = `
      import { ROWS } from "./preset-rows.js";
      const deleg = ROWS.find((r) => r.id === "delegation").config;
      const ptc = deleg.find((r) => r.id === "workflow-ptc");
      const wf = deleg.find((r) => r.id === "tool-workflow");
      console.log(JSON.stringify({ ptcDisabled: ptc.disabled, wfDisabled: wf.disabled }));
    `;
    const runProbe = (env) =>
      JSON.parse(
        execFileSync(process.execPath, ["--input-type=module", "-e", probe], {
          cwd: root,
          env: { ...process.env, GENN_WORKFLOW: undefined, DSH_PROFILE_DIR: "", ...env },
          encoding: "utf8",
        }).trim(),
      );

    // 0.3.x host with workflow packages installed
    assert.deepEqual(runProbe({ DSH_INSTALL_DIR: tmpWith }), { ptcDisabled: false, wfDisabled: false });
    // 0.4.0 host without workflow packages
    assert.deepEqual(runProbe({ DSH_INSTALL_DIR: tmpWithout }), { ptcDisabled: true, wfDisabled: true });
    // Explicit env override
    assert.deepEqual(runProbe({ DSH_INSTALL_DIR: tmpWithout, GENN_WORKFLOW: "1" }), { ptcDisabled: false, wfDisabled: false });
    assert.deepEqual(runProbe({ DSH_INSTALL_DIR: tmpWith, GENN_WORKFLOW: "0" }), { ptcDisabled: true, wfDisabled: true });
  } finally {
    fs.rmSync(tmpWith, { recursive: true, force: true });
    fs.rmSync(tmpWithout, { recursive: true, force: true });
  }
});

test("package.json engines range permits DSH 0.4.x", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.engines["@deepseek-ai/dsh"], ">=0.2.0-rc.1 <0.5.0-0");
});
