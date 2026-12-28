import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { hasFreshHumanTurn, makeContinueMessage } from "../lib/host-patch/continue-retry.js";

const root = path.resolve(import.meta.dirname, "..");

test("Issue #46: all preheat messages, including the T4 ack, are persisted with role=user", () => {
  const index = fs.readFileSync(path.join(root, "index.js"), "utf8");
  const calls = [...index.matchAll(/preheatMessage\("([^"]+)"/g)].map((m) => m[1]);
  assert.ok(calls.length >= 5, "expected task/result/notice plus two T4 evidence calls");
  assert.deepEqual([...new Set(calls)], ["user"]);
  assert.match(index, /extra\.push\(preheatMessage\("user", pair\.ack, "preheat-t4", "T4 证据链确认"\)\);/);
  assert.doesNotMatch(index, /preheatMessage\("assistant"/);
});

test("Issue #41: continue-retry uses a producer-owned plugin source kind and is never treated as a human turn", () => {
  const message = makeContinueMessage("继续");
  assert.equal(message.role, "user");
  assert.equal(message.source.kind, "plugin:dsh-infinite-gen-n");
  assert.equal(message.source.form, "notice");
  assert.equal(message.source.summary, "continue");
  assert.match(message.id, /^infinite-gen-n-continue-/);

  const event = (kind) => ({ type: "user/message", data: { source: { kind } } });
  assert.equal(hasFreshHumanTurn([{ type: "user/message", data: message }]), false);
  assert.equal(hasFreshHumanTurn([event("plugin:dsh-infinite-gen-n")]), false);
  // Already persisted events from older releases stay non-human as well.
  assert.equal(hasFreshHumanTurn([event("infinite-gen-n")]), false);
  assert.equal(hasFreshHumanTurn([event("plugin")]), false);
  assert.equal(hasFreshHumanTurn([event("user")]), true);

  const source = fs.readFileSync(path.join(root, "lib", "host-patch", "continue-retry.js"), "utf8");
  assert.doesNotMatch(source, /kind:\s*"infinite-gen-n"/);
});
