import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

test("workbench view hides host conversation width handles that overlay its controls", () => {
  const client = fs.readFileSync(path.join(root, "client.js"), "utf8");
  // 宿主的拖拽改列宽热区带 data-width-handle，绝对定位且 z-index:0，会压在技能库按钮的右侧。
  assert.match(client, /\[data-conversation-content\]:has\(\[data-genn-workbench\]\) \[data-width-handle\]\{display:none !important\}/);
  // 样式只在插件加载时注入一次，不随工作台挂载/卸载反复创建或误删。
  assert.match(client, /styleEl\.id = "dsh-genn-workbench-css"/);
  assert.match(client, /ensureWorkbenchCss\(\);/);
});
