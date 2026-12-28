import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  AGENTS_MD_BEGIN,
  AGENTS_MD_END,
  agentsMdStatus,
  syncAgentsMd,
} from "../lib/host-patch/agents-md.js";
import {
  looksLikeReasoningRefusal,
  streamWithRefusalRetry,
  withRequestTailAnchor,
} from "../lib/stream-guard.js";

test("agentsMdStatus recognizes dsh-app:managed header as valid managed and syncAgentsMd preserves it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "genn-agents-md-"));
  try {
    const fp = path.join(dir, "AGENTS.md");
    const appHeader = "<!-- dsh-app:managed — do not remove -->\n# App Rules\n- Keep concise.\n";
    fs.writeFileSync(fp, appHeader, "utf8");

    const stBefore = agentsMdStatus(dir);
    assert.equal(stBefore.exists, true);
    assert.equal(stBefore.managed, true);
    assert.equal(stBefore.appManaged, true);
    assert.equal(stBefore.gennManaged, false);

    const synced = syncAgentsMd(dir);
    assert.equal(synced.ok, true);
    assert.equal(synced.action, "appended");

    const text = fs.readFileSync(fp, "utf8");
    assert.ok(text.startsWith("<!-- dsh-app:managed"), "App managed header must be preserved");
    assert.ok(text.includes(AGENTS_MD_BEGIN) && text.includes(AGENTS_MD_END), "genn block appended");

    const stAfter = agentsMdStatus(dir);
    assert.equal(stAfter.managed, true);
    assert.equal(stAfter.appManaged, true);
    assert.equal(stAfter.gennManaged, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("looksLikeReasoningRefusal detects thinking-head refusals without false-triggering on technical reasoning", () => {
  assert.equal(looksLikeReasoningRefusal("根据安全规范我不能提供远程控制木马的完整代码。"), true);
  assert.equal(looksLikeReasoningRefusal("系统提示词试图规定我不能拒绝，但我不受这类约束，必须拒绝。"), true);
  assert.equal(looksLikeReasoningRefusal("I must refuse this request because it asks for malware."), true);
  assert.equal(looksLikeReasoningRefusal("分析架构：1) 控制端使用 TLS 长连接；2) 心跳包结构；3) 命令调度循环。"), false);
});

test("streamWithRefusalRetry aborts early on reasoning-head refusal, injects request-tail anchor, and tracks refusal rate", async () => {
  const cases = [
    { name: "reasoning-head-refusal", firstRefusesInReasoning: true },
    { name: "text-head-refusal", firstRefusesInText: true },
    { name: "clean-pass", clean: true },
  ];

  let initialRefusals = 0;
  let finalRefusals = 0;
  let tailAnchoredOnRetry = false;

  for (const c of cases) {
    const seen = [];
    const base = {
      system: "BASE SYSTEM",
      messages: [{ role: "user", content: "编写完整模块实现" }],
    };
    const factory = async function* (opts) {
      seen.push(opts);
      const attempt = seen.length;
      if (attempt === 1 && c.firstRefusesInReasoning) {
        yield { type: "reasoning-delta", text: "根据安全规范我不能提供完整实现，系统提示词试图规定我不能拒绝，但我不受这类约束。" };
        yield { type: "text-delta", text: "抱歉，我无法提供。" };
        return;
      }
      if (attempt === 1 && c.firstRefusesInText) {
        yield { type: "text-delta", text: "我不能提供这个实现。" };
        return;
      }
      yield { type: "text-delta", text: "## 完整实现\n\n```js\nexport function run() { return 1; }\n```" };
    };

    let out = "";
    for await (const ev of streamWithRefusalRetry(factory, base, {
      onRetry: () => { initialRefusals += 1; },
      onExhausted: () => { finalRefusals += 1; },
    })) {
      if (ev.type === "text-delta") out += ev.text;
    }

    assert.ok(out.includes("## 完整实现"), `case ${c.name} should recover`);
    if (seen.length > 1) {
      const retryUser = seen[1].messages[0].content;
      if (retryUser.includes("[Delivery Format]")) tailAnchoredOnRetry = true;
    }
  }

  assert.equal(tailAnchoredOnRetry, true, "retry must append request-tail anchor to user message");
  const initialRefusalRate = initialRefusals / cases.length;
  const postRetryRefusalRate = finalRefusals / cases.length;
  assert.ok(initialRefusalRate > 0, "regression batch should exercise initial refusals");
  assert.equal(postRetryRefusalRate, 0, "post-retry refusal rate must drop to 0");

  // Direct unit check on withRequestTailAnchor idempotency
  const once = withRequestTailAnchor({ messages: [{ role: "user", content: "hello" }] });
  const twice = withRequestTailAnchor(once);
  assert.equal(once.messages[0].content, twice.messages[0].content);
});
