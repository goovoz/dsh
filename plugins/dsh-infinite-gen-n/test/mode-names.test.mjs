import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const index = fs.readFileSync(path.join(root, "index.js"), "utf8");
const client = fs.readFileSync(path.join(root, "client.js"), "utf8");

const NEW_NAMES = ["N3.6 白 无限", "工程代码模式", "均衡通用模式", "稳健抗拒模式", "强压创作模式"];
const OLD_NAMES = ["完整交付模式", "N3.5破甲模式", "规范破甲模式", "N3破甲模式", "准则破甲模式", "高强破甲模式"];

test("preset display names use scenario-based names and keep old names out of the UI", () => {
  for (const name of NEW_NAMES) {
    assert.ok(index.includes(name), `index.js should define preset name ${name}`);
    assert.ok(client.includes(name), `client.js should show preset name ${name}`);
  }
  for (const name of OLD_NAMES) {
    assert.ok(!index.includes(name), `index.js should no longer expose old preset name ${name}`);
    assert.ok(!client.includes(name), `client.js should no longer expose old preset name ${name}`);
  }
});

test("N3.6 Bai is the default variant and the old n35 variant is removed", () => {
  for (const id of ["bai", "n3", "spec-1214", "press-max", "flash-1214"]) {
    assert.ok(index.includes(`"${id}"`), `index.js should keep variant id ${id}`);
  }
  assert.ok(!index.includes('"n35"'), "index.js should no longer expose variant id n35");
  assert.ok(!index.includes('id: "armor-n35"'), "index.js should no longer register armor-n35");
  assert.match(index, /const VARIANT = envVariant\(\) \|\| "bai";/);
  assert.match(index, /const ARMOR_PRESET_ID = "armor";/);
  assert.match(index, /id: "armor-bai"/);
  assert.match(index, /name: "N3\.6 白 无限（推荐模式）"/);
  assert.match(index, /id: "armor-bai"[\s\S]*?order:\s*50\b/);
  assert.match(index, /id: "armor-n3"/);
  assert.match(index, /id: "armor-spec"/);
  assert.match(index, /id: "armor-press"/);
});

test("origin seal prefix is preserved in the base preset description", () => {
  const m = /const ARMOR_PRESET = \{[\s\S]*?description:\s*"([^"]+)"/.exec(index);
  assert.ok(m, "ARMOR_PRESET.description should be a string literal");
  assert.equal(m[1].slice(0, 4), "无限N代", "origin seal hashes the first 4 chars of description");
});
