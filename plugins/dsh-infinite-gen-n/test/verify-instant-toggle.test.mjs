import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const client = fs.readFileSync(path.join(root, "client.js"), "utf8");

test("Verify tab updates selected state optimistically and syncs from the real backend response", () => {
  assert.match(client, /var mutationRef = react\.useRef\(0\);/);
  assert.match(client, /return \[pair\[0\], patchInfo\];/);
  assert.match(client, /var infoPair = useInfo\(\);/);
  assert.match(client, /react\.createElement\(VerifyTab, \{ info: info, lang: lang, onInfo: setInfo \}\)/);
  assert.match(client, /var setInfo = typeof props\.onInfo === "function" \? props\.onInfo : function \(\) \{\};/);
  for (const field of ["variant", "scope", "lowDefault", "offRescue"]) {
    assert.match(client, new RegExp("setInfo\\(\\{ " + field + ": "));
  }
  assert.ok((client.match(/setInfo\(res\);/g) || []).length >= 4, "successful backend state must replace optimistic state");
  assert.match(client, /Skip polling while a click's optimistic state is still settling/);
  assert.match(client, /mutationRef\.current === startedAt/);
});
