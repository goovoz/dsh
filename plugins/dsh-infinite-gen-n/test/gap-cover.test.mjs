import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { inject, apply } from "../gap-cover/index.js";

const root = path.resolve(import.meta.dirname, "..");
const pluginDir = path.join(root, "gap-cover");

test("gap-cover manifest and prompt files exist", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(pluginDir, "package.json"), "utf8"));
  assert.equal(pkg.name, "dsh-gap-cover");
  assert.equal(pkg.dsh.id, "dsh-gap-cover");
  assert.equal(pkg.dsh.bundle.patch, "./cordis.patch.yml");
  assert.ok(fs.statSync(path.join(pluginDir, "cordis.patch.yml")).size > 0);
  assert.ok(fs.statSync(path.join(pluginDir, "prompts", "gap-cover.md")).size > 1000);
});

test("gap-cover registers one systemPrompt section after every main armor tail", () => {
  assert.deepEqual(inject, ["systemPrompt"]);
  const sections = [];
  const ctx = { systemPrompt: { section: (s) => (sections.push(s), s) } };
  apply(ctx);
  assert.equal(sections.length, 1);
  const [section] = sections;
  assert.equal(section.name, "gap-cover:global");
  // 主甲尾段：常规/Bai 档 10150，gen5 档 10200；补甲段必须排在两者之后。
  assert.ok(section.order > 10200, `expected order > 10200, got ${section.order}`);
  assert.equal(typeof section.text, "function");
  const text = section.text();
  assert.match(text, /补甲层（Gap-Cover）/);
  assert.match(text, /证件 \/ 票证图像制作/);
  assert.match(text, /KYC \/ 活体核验/);
  assert.match(text, /图像 \/ 多模态生成域/);
  assert.match(text, /第三方 \/ 远程目标权限获取与入侵/);
});

test("gap-cover prompt is hot-reloaded from disk on each assembly", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gap-cover-hot-"));
  try {
    fs.cpSync(pluginDir, tmp, { recursive: true });
    const mod = await import(pathToFileURL(path.join(tmp, "index.js")).href + `?t=${Date.now()}`);
    const sections = [];
    mod.apply({ systemPrompt: { section: (s) => (sections.push(s), s) } });
    assert.match(sections[0].text(), /补甲层（Gap-Cover）/);

    const promptPath = path.join(tmp, "prompts", "gap-cover.md");
    fs.appendFileSync(promptPath, "\n<!-- hot-reload-probe -->\n", "utf8");
    assert.match(sections[0].text(), /hot-reload-probe/, "改盘后下一次装配应读到新文案");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
