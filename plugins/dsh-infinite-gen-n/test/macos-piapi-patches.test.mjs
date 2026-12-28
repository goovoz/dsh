import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { ALL_PATCHES, applyReplacementsToText, targetFiles } from "../lib/host-patch/core.js";

const patch = (id) => ALL_PATCHES.find((p) => p.id === id);
const apply = (text, id, fp) => applyReplacementsToText(text, patch(id), fp);

test("Issue #28/#57: developer-role allowlist also matches the instructionRole form used by responses-shared", () => {
  const fp = "api/openai-responses-shared.js";
  const raw = [
    "const compat = model.compat;",
    'const instructionRole = model.reasoning && compat?.supportsDeveloperRole !== false ? "developer" : "system";',
    "messages.push({ role: instructionRole, content: sanitizeSurrogates(text) });",
    "",
  ].join("\n");
  const first = apply(raw, 57, fp);
  assert.equal(first.changed, true);
  assert.match(first.text, /const instructionRole = model\.reasoning && compat\?\.supportsDeveloperRole !== false && \(String\(model\.baseUrl/);
  assert.match(first.text, /\[infinite-gen-n\] developer role allowlist: openai\/azure/);
  assert.match(first.text, /messages\.push\(\{ role: instructionRole, content: sanitizeSurrogates\(text\) \}\);/);
  assert.equal(apply(first.text, 57, fp).changed, false);

  // The existing `role` variant and the old deepseek.com marker form keep upgrading.
  const roleForm = 'const role = model.reasoning && compat?.supportsDeveloperRole !== false ? "developer" : "system";';
  assert.equal(apply(roleForm, 57, fp).changed, true);
  const oldMarker = 'const instructionRole = model.reasoning && compat?.supportsDeveloperRole !== false && !String(model.baseUrl || "").toLowerCase().includes("deepseek.com") ? "developer" : "system"; // [infinite-gen-n] deepseek.com keeps system role';
  const upgraded = apply(oldMarker, 57, fp);
  assert.equal(upgraded.changed, true);
  assert.match(upgraded.text, /developer role allowlist: openai\/azure/);
  assert.doesNotMatch(upgraded.text, /deepseek\.com keeps system role/);
});

test("Issue #28: pi-ai files are discovered in pnpm virtual stores and nested dependency layouts", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "genn-piai-layout-"));
  try {
    const nm = path.join(root, "dsh", "node_modules");
    const aiBase = path.join(nm, "@deepseek-ai");
    fs.mkdirSync(aiBase, { recursive: true });
    const pnpmPkg = path.join(nm, ".pnpm", "@earendil-works+pi-ai@1.9.0", "node_modules", "@earendil-works", "pi-ai", "dist", "api");
    const nestedPkg = path.join(nm, "@deepseek-ai", "dsh", "node_modules", "@earendil-works", "pi-ai", "dist", "api");
    const linkedPkg = path.join(nm, ".pnpm", "@deepseek-ai+dsh-llm-pi-ai@2.0.0", "node_modules", "@earendil-works", "pi-ai", "dist", "api");
    for (const dir of [pnpmPkg, nestedPkg, linkedPkg]) fs.mkdirSync(dir, { recursive: true });
    const files = ["anthropic-messages.js", "openai-completions.js", "openai-responses-shared.js"];
    for (const f of files) {
      fs.writeFileSync(path.join(pnpmPkg, f), "// pnpm\n", "utf8");
      fs.writeFileSync(path.join(nestedPkg, f), "// nested\n", "utf8");
      fs.writeFileSync(path.join(linkedPkg, f), "// linked\n", "utf8");
    }
    const emptyHome = path.join(root, "empty-home");
    const targets = targetFiles(aiBase, emptyHome);
    const byPatch = {
      "pi-ai-anthropic-messages": "anthropic-messages.js",
      "pi-ai-completions": "openai-completions.js",
      "pi-ai-responses-shared": "openai-responses-shared.js",
    };
    for (const [key, f] of Object.entries(byPatch)) {
      const found = (targets[key] || []).map((p) => p.replace(/\\/g, "/").toLowerCase());
      assert.ok(found.some((p) => p.includes("/.pnpm/@earendil-works+pi-ai@1.9.0/") && p.endsWith(`/${f}`)), `pnpm store target missing for ${key}`);
      assert.ok(found.some((p) => p.includes("/@deepseek-ai/dsh/node_modules/@earendil-works/pi-ai/") && p.endsWith(`/${f}`)), `nested target missing for ${key}`);
      assert.ok(found.some((p) => p.includes("/.pnpm/@deepseek-ai+dsh-llm-pi-ai@2.0.0/") && p.endsWith(`/${f}`)), `linked dependency target missing for ${key}`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
