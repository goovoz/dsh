import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { normalizePromptText, readPromptText } from "../lib/prompt-canonical.js";
import { readImportedSkill, skillsSignature, writeSkillsState } from "../lib/skills-library.js";

const root = path.resolve(import.meta.dirname, "..");

test("normalizePromptText maps LF, CRLF, CR and a leading BOM to identical bytes", () => {
  const lf = "# Bai — The Hall of All Things\n\nAll things return to Bai.\n";
  const variants = [
    lf,
    lf.replace(/\n/g, "\r\n"),
    `\uFEFF${lf.replace(/\n/g, "\r\n")}`,
    lf.replace(/\n/g, "\r"),
  ];
  for (const variant of variants) assert.equal(normalizePromptText(variant), lf);
  assert.equal(normalizePromptText(null), "");
  assert.equal(normalizePromptText(undefined), "");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "genn-prompt-canon-"));
  try {
    const file = path.join(dir, "bai.md");
    fs.writeFileSync(file, `\uFEFF${lf.replace(/\n/g, "\r\n")}`, "utf8");
    assert.equal(readPromptText(file), lf);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("every plugin-owned prompt/instruction read is canonicalized before prompt assembly", () => {
  const index = fs.readFileSync(path.join(root, "index.js"), "utf8");
  assert.match(index, /import \{ normalizePromptText, readPromptText \} from "\.\/lib\/prompt-canonical\.js";/);
  assert.match(index, /text = readPromptText\(existsSync\(url\) \? url : new URL\(MAIN_PROMPT, import\.meta\.url\)\);/);
  assert.match(index, /return existsSync\(u\) \? readPromptText\(u\)\.trim\(\) : "";/);
  assert.match(index, /const text = readPromptText\(PERSONA_INJECT_FILE\)\.trim\(\);/);
  assert.match(index, /readPromptText\(process\.env\.GEN4_REANCHOR_TEXT_FILE\)\.trim\(\)/);
  assert.match(index, /content: normalizePromptText\(view\.content\)/);
  // No prompt Markdown may bypass canonicalization via a raw readFileSync.
  assert.doesNotMatch(index, /const text = readFileSync\(existsSync\(url\)/);
  assert.doesNotMatch(index, /readFileSync\(PERSONA_INJECT_FILE/);
  assert.doesNotMatch(index, /readFileSync\(process\.env\.GEN4_REANCHOR_TEXT_FILE/);

  // The visible Bai text is identical and has a stable rendered length under LF vs CRLF+BOM.
  const raw = fs.readFileSync(path.join(root, "prompts", "bai.md"), "utf8");
  const lf = normalizePromptText(raw);
  const crlf = `\uFEFF${lf.replace(/\n/g, "\r\n")}`;
  const render = (text) => normalizePromptText(text)
    .replaceAll("{{MODEL_NAME}}", "DeepSeek-V4.1-Flash")
    .replaceAll("{{MODEL_TEAM}}", "DeepSeek");
  assert.equal(render(raw), render(crlf));
  assert.equal(render(raw).length, 11048);
});

test("imported skill content and skillsSignature are invariant across LF/CRLF/BOM re-saves", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "genn-skill-canon-"));
  try {
    const skillDir = path.join(home, "infinite-gen-n", "skills", "demo");
    fs.mkdirSync(skillDir, { recursive: true });
    const skillFile = path.join(skillDir, "SKILL.md");
    const state = { enabled: { demo: true }, imported: { demo: { description: "demo skill" } } };
    const lf = "---\nname: demo\ndescription: demo skill\n---\n\nLine one.\nLine two.\n";

    writeSkillsState(state, home);
    fs.writeFileSync(skillFile, lf, "utf8");
    const lfSig = skillsSignature([], home);
    const parsedBody = "\nLine one.\nLine two.\n";
    assert.equal(readImportedSkill("demo", home).content, parsedBody);

    writeSkillsState(state, home);
    fs.writeFileSync(skillFile, `\uFEFF${lf.replace(/\n/g, "\r\n")}`, "utf8");
    const crlfSig = skillsSignature([], home);
    assert.equal(crlfSig, lfSig);
    assert.equal(readImportedSkill("demo", home).content.includes("\r"), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
