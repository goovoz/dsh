import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { applyPatches, validateJavaScriptSyntax } from "../lib/host-patch/core.js";

const root = path.resolve(import.meta.dirname, "..");

test("JavaScript syntax gate accepts valid ESM and rejects broken replacements", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "genn-syntax-gate-"));
  try {
    const fp = path.join(dir, "sample.mjs");
    const good = validateJavaScriptSyntax(fp, "export const value = 1;\n");
    assert.equal(good.ok, true);
    assert.equal(good.skipped, undefined);
    const bad = validateJavaScriptSyntax(fp, "export const value = ;\n");
    assert.equal(bad.ok, false);
    assert.match(bad.error, /SyntaxError|Unexpected token|missing/i);
    const nonJs = validateJavaScriptSyntax(path.join(dir, "notes.md"), "export const value = ;\n");
    assert.equal(nonJs.ok, true);
    assert.equal(nonJs.skipped, true);
    assert.deepEqual(fs.readdirSync(dir), [], "syntax-check temp file must be removed");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("applyPatches rolls back every changed host file when a patch produces invalid JavaScript", async () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "genn-rollback-"));
  try {
    const aiBase = path.join(tmpBase, "node_modules", "@deepseek-ai");
    const files = {
      "agent-instructions": path.join(aiBase, "dsh-agent-instructions", "lib", "index.js"),
      "agent-instructions-bootstrap": path.join(aiBase, "dsh-agent-instructions", "lib", "bootstrap.js"),
    };
    for (const fp of Object.values(files)) {
      fs.mkdirSync(path.dirname(fp), { recursive: true });
    }
    const originalA = "export const alpha = 1;\n";
    const originalB = "export const beta = 2;\n";
    fs.writeFileSync(files["agent-instructions"], originalA, "utf8");
    fs.writeFileSync(files["agent-instructions-bootstrap"], originalB, "utf8");
    const poison = {
      id: 9001,
      name: "TEST_BROKEN_SYNTAX_TRANSACTION",
      file: ["agent-instructions", "agent-instructions-bootstrap"],
      replacements: [
        { pattern: "alpha = 1", replace: "alpha = ;" },
        { pattern: "beta = 2", replace: "beta = 3" },
      ],
      markers: ["never-written-marker"],
    };
    await assert.rejects(
      () => applyPatches(aiBase, [poison]),
      (error) => /syntax gate rejected patched host/.test(String(error && error.message)),
    );
    assert.equal(fs.readFileSync(files["agent-instructions"], "utf8"), originalA, "broken file restored");
    assert.equal(fs.readFileSync(files["agent-instructions-bootstrap"], "utf8"), originalB, "other transaction file restored");
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test("plugin entry exports a fail-open apply wrapper and safe prompt fallback", async () => {
  const index = fs.readFileSync(path.join(root, "index.js"), "utf8");
  assert.match(index, /function applyPlugin\(ctx, config\)/);
  assert.match(index, /export function apply\(ctx, config\) \{\s*try \{\s*return applyPlugin\(ctx, config\);/);
  assert.match(index, /trace\("apply-fatal", reason\)/);
  assert.match(index, /prompt asset unreadable; using minimal fallback/);

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "genn-entry-"));
  const prevHome = process.env.DSH_HOME;
  const prevTrace = process.env.GEN4_TRACE;
  process.env.DSH_HOME = tmpHome;
  process.env.GEN4_TRACE = "0";
  try {
    const mod = await import(`../index.js?fail-open=${Date.now()}`);
    const poisoned = new Proxy({}, { get() { throw new Error("poisoned context"); } });
    let dispose;
    assert.doesNotThrow(() => { dispose = mod.apply(poisoned, {}); });
    assert.equal(typeof dispose, "function");
    assert.doesNotThrow(() => dispose());
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prevHome;
    if (prevTrace === undefined) delete process.env.GEN4_TRACE; else process.env.GEN4_TRACE = prevTrace;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test("client UI entry is fail-open and renders only through the injected scoped stylesheet", () => {
  const client = fs.readFileSync(path.join(root, "client.js"), "utf8");
  assert.match(client, /function applyUnsafe\(ctx\)/);
  assert.match(client, /UI disabled after an unexpected error/);
  assert.match(client, /var PLUGIN_CSS = `/);
  assert.match(client, /\.genn-body \{[^}]*overflow-y: auto/);
  assert.match(client, /\.genn-card \{[^}]*border-radius: 14px/);
  assert.match(client, /\.genn-tab:focus-visible/);
  assert.match(client, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(client, /@container \(max-width: 340px\)/);
  // All workbench/badge/rewind styling now uses classes; no old inline style props remain.
  assert.doesNotMatch(client, /\bstyle:\s*(?:CARD|TITLE|MUTED|Object\.assign|badgeStyle|dotStyle|navStyle|tabStyle|btnStyle)/);
});
