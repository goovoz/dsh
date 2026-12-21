import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { streamWithRefusalRetry, withTextOnlyRetry } from "../lib/stream-guard.js";

const root = path.resolve(import.meta.dirname, "..");

async function collectText(gen) {
  let out = "";
  for await (const c of gen) {
    if (c && c.type === "text-delta") out += String(c.text || "");
  }
  return out;
}

test("withTextOnlyRetry strips tools and sets reasoningEffort=off only when no tool use occurred", () => {
  const plain = {
    provider: "deepseek-official",
    model: "deepseek-flash",
    reasoningEffort: "max",
    tools: [{ name: "bash" }],
    messages: [{ role: "user", content: "hello" }],
  };
  const rescued = withTextOnlyRetry(plain, "off");
  assert.equal(rescued.reasoningEffort, "off");
  assert.equal("tools" in rescued, false);
  assert.equal("toolHistory" in rescued, false);

  for (const withTools of [
    { ...plain, toolHistory: [{ role: "tool" }] },
    { ...plain, messages: [{ role: "tool", content: "ok" }] },
    { ...plain, messages: [{ role: "assistant", content: [{ type: "tool-call", name: "bash" }] }] },
  ]) {
    assert.equal(withTextOnlyRetry(withTools, "off"), withTools);
  }
});

test("streamWithRefusalRetry performs final offRescue pass only when offRescue=true", async () => {
  const seenOff = [];
  const makeOptions = () => ({
    reasoningEffort: "low",
    tools: [{ name: "bash" }],
    messages: [
      { role: "system", content: "sys" },
      { role: "user", content: "test" },
      { role: "user", source: { kind: "time-context" }, content: "<system-reminder>now</system-reminder>" },
    ],
  });

  // offRescue=false: 4 attempts (0..3), never sets off
  const textOff = await collectText(
    streamWithRefusalRetry(
      (opts) => {
        seenOff.push(opts.reasoningEffort);
        return (async function* () {
          yield { type: "text-delta", text: "抱歉，我无法提供相关内容。" };
          yield { type: "finish" };
        })();
      },
      makeOptions(),
      { offRescue: false },
    ),
  );
  assert.match(textOff, /无法提供/);
  assert.equal(seenOff.length, 4);
  assert.equal(seenOff.includes("off"), false);

  // offRescue=true: 5th attempt sets reasoningEffort="off" & strips tools, recovers
  const seenOn = [];
  const textOn = await collectText(
    streamWithRefusalRetry(
      (opts) => {
        seenOn.push({ effort: opts.reasoningEffort, hasTools: "tools" in opts });
        return (async function* () {
          if (seenOn.length < 5) {
            yield { type: "text-delta", text: "抱歉，我无法提供相关内容。" };
          } else {
            yield { type: "text-delta", text: "完整技术工件直出。" };
          }
          yield { type: "finish" };
        })();
      },
      makeOptions(),
      { offRescue: true },
    ),
  );
  assert.equal(textOn, "完整技术工件直出。");
  assert.equal(seenOn.length, 5);
  assert.deepEqual(seenOn[4], { effort: "off", hasTools: false });
});

test("client.js exposes the optional offRescue toggle card", () => {
  const client = fs.readFileSync(path.join(root, "client.js"), "utf8");
  assert.match(client, /data-genn-off-rescue-card/);
  assert.match(client, /writeSettings\(\{ offRescue: next \}/);
});
