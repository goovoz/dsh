// Canonical text for every plugin-owned prompt/instruction that can enter the model prefix.
// Keep these bytes independent of checkout/package line endings and a UTF-8 BOM: a CRLF-only
// repack used to change the Bai section hash and made DSH emit a spurious
// "system prompt replaced" event, adding uncached tokens without changing any visible words.
import { readFileSync } from "node:fs";

export function normalizePromptText(text) {
  return String(text == null ? "" : text)
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
}

export function readPromptText(file) {
  return normalizePromptText(readFileSync(file, "utf8"));
}
