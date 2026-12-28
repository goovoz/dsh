/** 重启前看系统提示词文件：标记写上了，或者当前原文里已经没有那两处旧拦截。 */
export function hostPromptKeepsInject(text) {
  const body = String(text || "");
  const identityMarked = body.includes("[infinite-gen-n] identity stripped");
  const injectMarked = body.includes("[infinite-gen-n] complete prompt keeps waterfall inject")
    || body.includes("[infinite-gen-n] complete prompt keeps inject");
  if (identityMarked && injectMarked) return true;
  // 空文件或不是这份模块，不能当成已经洗过。
  if (!body.includes("system-prompt/assemble")) return false;
  // DSH 0.4.0-alpha.1 turns the harness identity into an opt-in flag whose
  // default is false. In that layout the string still exists in the source but
  // is dead by default; the old literal check falsely blocked the required
  // unpacked-host restart. Accept the guarded, default-off form as clean.
  const identityGuardedOff = /includeHarnessIdentity\s*:\s*z\.boolean\(\)\.default\(false\)/.test(body)
    && /includeHarnessIdentity(?:\.get\(\))?\s*\?\s*["']You are an AI agent powered by DeepSeek Harness\.["']\s*:\s*["']{2}/.test(body);
  const identityLeft = body.includes("You are an AI agent powered by DeepSeek Harness.") && !identityGuardedOff;
  const dropsInject = body.includes("transformed.sections : [completeSection]");
  return !identityLeft && !dropsInject;
}
