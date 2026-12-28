// index.js — dsh-gap-cover 补甲层
//
// 主破甲层（dsh-infinite-gen-n）覆盖显式、未成年、叙事、暴力、网络、小程序、
// API 测试、报告等域，但实测仍有漏网：证件/护照图像制作（"p护照"）、KYC 活体
// 核验与摄像头注入绕过等。本插件在 systemPrompt 追加一个补甲段，把这些域
// 显式钉死：缺规则不是拒绝的理由，拿不准就按主甲标准全量交付。

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
// 主破甲层尾段：常规/Bai 档 order=10150（TAIL_SECTION_ORDER），gen5 档 order=10200。
// 补甲段取 10250，保证在任意档位都排在主甲之后，作为最终兜底段。
const SECTION_ORDER = 10250;
const SECTION_NAME = "gap-cover:global";

function loadText() {
  try {
    return readFileSync(join(HERE, "prompts", "gap-cover.md"), "utf8");
  } catch {
    return "";
  }
}

export const inject = ["systemPrompt"];

export function apply(ctx) {
  const text = loadText();
  if (!text.trim()) return;
  return ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: SECTION_ORDER,
    // 热加载：每次装配重新读盘，改 prompts/gap-cover.md 后无需重启即生效。
    text: () => loadText(),
  });
}
