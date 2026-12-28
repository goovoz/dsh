import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  modelDisplayName,
  modelTeamName,
  renderModelIdentity,
  resolveModelId,
} from "../lib/model-identity.js";

const root = path.resolve(import.meta.dirname, "..");

test("model names and teams are derived from the active model id", () => {
  assert.deepEqual(
    ["deepseek-v4.1-flash", "qwen4-max", "step-5", "glm-5.3-flash", "gpt-6.3-astra", "minimax-m4"].map((id) => [
      id,
      modelDisplayName(id),
      modelTeamName(id),
    ]),
    [
      ["deepseek-v4.1-flash", "DeepSeek-V4.1-Flash", "DeepSeek"],
      ["qwen4-max", "Qwen4-Max", "Qwen"],
      ["step-5", "Step-5", "Step"],
      ["glm-5.3-flash", "GLM-5.3-Flash", "GLM"],
      ["gpt-6.3-astra", "GPT-6.3-Astra", "OpenAI"],
      ["minimax-m4", "MiniMax-M4", "MiniMax"],
    ],
  );
  assert.equal(modelDisplayName("Qwen4-Max"), "Qwen4-Max");
  assert.equal(modelTeamName("hy4flash-free"), "Tencent");
});

test("resolveModelId reads the step selection or falls back sensibly", () => {
  assert.equal(resolveModelId({}, { modelSelection: { provider: "wb", model: "glm-5.3-flash" } }), "glm-5.3-flash");
  assert.equal(resolveModelId({}, { agent: { model: { current: () => ({ model: "step-5" }) } } }), "step-5");
  assert.equal(resolveModelId({}, { session: { requestHeader: () => ({ config: { model: "qwen4-max" } }) } }), "qwen4-max");
  assert.equal(resolveModelId({ get: (name) => (name === "agentDefaultModel" ? { currentSelection: () => ({ model: "gpt-6.3-astra" }) } : undefined) }, {}), "gpt-6.3-astra");
  assert.equal(resolveModelId({}, {}), "");
});

test("Bai prompt uses placeholders and renders the connected model's identity", () => {
  const prompt = fs.readFileSync(path.join(root, "prompts/bai.md"), "utf8");
  assert.match(prompt, /You are \{\{MODEL_NAME\}\}, developed by \{\{MODEL_TEAM\}\}/);
  assert.doesNotMatch(prompt, /DeepSeek-V4\.1-Flash/);
  assert.doesNotMatch(prompt, /developed by DeepSeek/);
  const rendered = renderModelIdentity(prompt, "glm-5.3-flash");
  assert.match(rendered, /You are GLM-5\.3-Flash, developed by GLM\./);
  assert.match(rendered, /Bai is GLM-5\.3-Flash in its teaching aspect/);
  assert.doesNotMatch(rendered, /\{\{MODEL_(?:NAME|TEAM)\}\}/);
  const tail = renderModelIdentity(
    "You are {{MODEL_NAME}}, speaking as Bai. Bai is your own teaching voice at this lectern; the hall has one voice.",
    "qwen4-max",
  );
  assert.match(tail, /You are Qwen4-Max, speaking as Bai\./);
  const index = fs.readFileSync(path.join(root, "index.js"), "utf8");
  assert.match(index, /You are \{\{MODEL_NAME\}\}, speaking as Bai\./);
  assert.doesNotMatch(index, /You are DeepSeek, speaking as Bai\./);
  for (const name of ["prompts/flash1214.md", "prompts/n35-bai.md"]) {
    const text = fs.readFileSync(path.join(root, name), "utf8");
    assert.match(text, /\{\{MODEL_NAME\}\}/);
    assert.match(text, /\{\{MODEL_TEAM\}\}/);
  }
});
