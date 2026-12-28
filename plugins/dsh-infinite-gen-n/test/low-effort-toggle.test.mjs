import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { COT_EFFORT, pinEffort, installCotGuard } from "../cot-guard.js";
import { registerGenNRoutes } from "../lib/web-routes.js";
import { ALL_PATCHES, applyPatches, patchStatus } from "../lib/host-patch/core.js";

const root = path.resolve(import.meta.dirname, "..");

function fakeAgent(effort) {
  const calls = [];
  const state = { effort };
  const agent = {
    calls,
    model: {
      current: () => ({ provider: "p", model: "m", ...(state.effort ? { reasoningEffort: state.effort } : {}) }),
      select: (sel) => {
        calls.push(sel);
        state.effort = sel.reasoningEffort;
      },
    },
  };
  return agent;
}

test("v3.1.7 does not lock low by default (COT_EFFORT=auto, pinEffort leaves user effort untouched)", () => {
  assert.equal(COT_EFFORT, "auto");
  const highAgent = fakeAgent("high");
  assert.equal(pinEffort(highAgent), null);
  assert.equal(highAgent.calls.length, 0);

  const maxAgent = fakeAgent("max");
  assert.equal(pinEffort(maxAgent), null);
  assert.equal(maxAgent.calls.length, 0);

  // Explicit opt-in allowLow=true still pins low when requested
  const optedIn = fakeAgent("max");
  assert.match(String(pinEffort(optedIn, true)), /low/);
  assert.deepEqual(optedIn.calls.at(-1), { provider: "p", model: "m", reasoningEffort: "low" });
});

test("turning optional initial low off restores the effort captured before the pin", () => {
  const agent = fakeAgent("max");
  pinEffort(agent, true);
  assert.equal(agent.calls.length, 1);
  const restored = pinEffort(agent, false);
  assert.match(String(restored), /max/);
  assert.deepEqual(agent.calls.at(-1), { provider: "p", model: "m", reasoningEffort: "max" });
  // 关闭态下不再干预
  assert.equal(pinEffort(agent, false), null);
  assert.equal(agent.calls.length, 2);
});

test("installCotGuard does not touch effort by default and respects dynamic allowLow", () => {
  let preStepDefault = null;
  installCotGuard(
    {
      on: (name, fn) => {
        if (name === "agent/pre-step") preStepDefault = fn;
        return () => {};
      },
    },
    null,
  );
  const defaultAgent = fakeAgent("max");
  preStepDefault({ agent: defaultAgent }, () => {});
  assert.equal(defaultAgent.calls.length, 0);

  let allow = true;
  let preStep = null;
  const ctx = {
    on: (name, fn) => {
      if (name === "agent/pre-step") preStep = fn;
      return () => {};
    },
  };
  installCotGuard(ctx, null, { allowLow: () => allow });
  const agent = fakeAgent("max");
  preStep({ agent }, () => {});
  assert.equal(agent.calls.length, 1);
  assert.equal(agent.calls[0].reasoningEffort, "low");
  allow = false;
  preStep({ agent }, () => {});
  assert.equal(agent.calls.at(-1).reasoningEffort, "max");
});

function callScope(deps, body) {
  const routes = new Map();
  const ctx = {
    get: (name) =>
      name === "webServer"
        ? {
            register: (route) => {
              routes.set(route.path, route.handler);
              return () => {};
            },
          }
        : undefined,
    effect: (fn) => fn(),
  };
  const ok = registerGenNRoutes(ctx, {
    sameOrigin: () => true,
    originSealOk: () => true,
    buildScopeState: (extra) => Object.assign({ ok: true, lowDefault: false }, extra || {}),
    normalizeScope: () => undefined,
    normalizeVariant: () => undefined,
    normalizeLowDefault: (v) => (typeof v === "boolean" ? v : undefined),
    envScope: () => undefined,
    envVariant: () => undefined,
    envEffort: () => undefined,
    writeScopeFile: () => true,
    ...deps,
  });
  assert.equal(ok, true, "route registration should succeed");
  const handler = routes.get("/genn/scope");
  const req = Readable.from([Buffer.from(JSON.stringify(body))]);
  req.method = "POST";
  req.headers = { origin: "http://localhost" };
  const res = {
    code: 0,
    body: "",
    writeHead(code) {
      this.code = code;
    },
    end(text) {
      this.body = text;
    },
  };
  return handler(req, res).then(() => ({ res, json: JSON.parse(res.body) }));
}

test("/genn/scope POST persists lowDefault and blocks when GEN4_EFFORT is set", async () => {
  const writes = [];
  const r1 = await callScope(
    {
      writeScopeFile: (patch) => {
        writes.push(patch);
        return true;
      },
    },
    { lowDefault: true },
  );
  assert.equal(r1.res.code, 200);
  assert.deepEqual(writes, [{ lowDefault: true }]);

  const r2 = await callScope({ envEffort: () => "high" }, { lowDefault: false });
  assert.equal(r2.res.code, 409);
  assert.equal(r2.json.error, "env-effort-override");
});

test("the 验证 tab defaults to user-selected effort while clearly recommending Low for best results", () => {
  const client = fs.readFileSync(path.join(root, "client.js"), "utf8");
  assert.match(client, /var lowDefaultOn = info\.lowDefault === true;/);
  assert.match(client, /data-genn-low-effort-card/);
  assert.match(client, /data-genn-low-default/);
  assert.match(client, /writeSettings\(\{ lowDefault: next \}/);
  assert.match(client, /已取消锁定 Low/);
  assert.match(client, /推荐.*Low/);
});

test("host patches #91 and #94 unpin legacy v3.1.6 Low locks and leave fresh DSH untouched", async () => {
  const p91 = ALL_PATCHES.find((p) => p.id === 91);
  const p94 = ALL_PATCHES.find((p) => p.id === 94);
  assert.ok(p91 && p94);
  const subset = [p91, p94];

  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "genn-unpin-"));
  try {
    const llmDir = path.join(tmpBase, "dsh-llm-deepseek", "lib");
    fs.mkdirSync(llmDir, { recursive: true });
    const llmFile = path.join(llmDir, "index.js");

    const nativeContent = [
      '\t\t\tdefaultEffort: connection.defaults.reasoningEffort === "off" ? OFF_REASONING_EFFORT : connection.defaults.reasoningEffort === "low" ? LOW_REASONING_EFFORT : connection.defaults.reasoningEffort === "max" ? MAX_REASONING_EFFORT : HIGH_REASONING_EFFORT',
      '\tconst effort = options.reasoningEffort ?? connection.defaults.reasoningEffort ?? (connection.defaults.thinking === "disabled" ? "off" : "high");',
    ].join("\n");

    // 1. Fresh native DSH: neither #91 nor #94 is pending, and file stays byte-identical
    fs.writeFileSync(llmFile, nativeContent, "utf8");
    const stFresh = await patchStatus(tmpBase, subset);
    assert.equal(stFresh[91], "applied");
    assert.equal(stFresh[94], "applied");
    await applyPatches(tmpBase, subset);
    assert.equal(fs.readFileSync(llmFile, "utf8"), nativeContent);

    // 2. Legacy v3.1.6 host with #91 and #94 applied: both show pending, applyPatches restores native lines
    const legacyPatched = [
      '\t\t\tdefaultEffort: connection.defaults.reasoningEffort === "off" ? OFF_REASONING_EFFORT : connection.defaults.reasoningEffort === "low" ? LOW_REASONING_EFFORT : connection.defaults.reasoningEffort === "max" ? MAX_REASONING_EFFORT : (process.env.GEN4_EFFORT === "auto" || process.env.GEN4_EFFORT === "high" ? HIGH_REASONING_EFFORT : process.env.GEN4_EFFORT === "max" ? MAX_REASONING_EFFORT : process.env.GEN4_EFFORT === "off" ? OFF_REASONING_EFFORT : LOW_REASONING_EFFORT) // [infinite-gen-n] cot defaultEffort pin: LOW_REASONING_EFFORT',
      '\tconst __gennEffort = process.env.GEN4_EFFORT || ""; // [infinite-gen-n] cot effort pin: fallback low, GEN4_EFFORT overrides',
      '\tconst effort = options.reasoningEffort ?? connection.defaults.reasoningEffort ?? (connection.defaults.thinking === "disabled" ? "off" : (__gennEffort === "auto" ? "high" : (["low", "off", "high", "max"].includes(__gennEffort) ? __gennEffort : "low")));',
    ].join("\n");
    fs.writeFileSync(llmFile, legacyPatched, "utf8");
    const stLegacy = await patchStatus(tmpBase, subset);
    assert.equal(stLegacy[91], "pending");
    assert.equal(stLegacy[94], "pending");

    await applyPatches(tmpBase, subset);
    assert.equal(fs.readFileSync(llmFile, "utf8"), nativeContent);

    const stAfter = await patchStatus(tmpBase, subset);
    assert.equal(stAfter[91], "applied");
    assert.equal(stAfter[94], "applied");
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test("pinEffort never overrides explicit user max/high selection or recreated agent on same session", () => {
  // 1. User manually picked max BEFORE Step 1 (session has model/selection event)
  const preSelected = fakeAgent("max");
  preSelected.session = {
    id: "sess-user-pre-max",
    events: [{ type: "model/selection", data: { reasoningEffort: "max" } }],
  };
  assert.equal(pinEffort(preSelected, true), null);
  assert.equal(preSelected.calls.length, 0);

  // 2. Agent pinned low on Step 1 (explicit opt-in), user switches to max on Step 2, then agent object is recreated on Step 3
  const a1 = fakeAgent("high");
  a1.session = { id: "sess-recreate-1" };
  assert.match(String(pinEffort(a1, true)), /low/);

  // User switches to max
  a1.model.select({ provider: "p", model: "m", reasoningEffort: "max" });
  assert.equal(pinEffort(a1, true), null);

  // New agent instance for the same session.id
  const a2 = fakeAgent("max");
  a2.session = { id: "sess-recreate-1" };
  assert.equal(pinEffort(a2, true), null);
  assert.equal(a2.calls.length, 0);
});

test("Issue #39: hasExplicitUserSelection reads DSH 0.3.x Session.snapshotEvents() and respects user max/high", () => {
  // DSH 0.3.0-rc.5 Session only exposes snapshotEvents() / ownEvents(), NOT events()/events
  const snapshotOnly = fakeAgent("max");
  snapshotOnly.session = {
    id: "sess-rc5-snapshot-max",
    snapshotEvents: () => [
      { type: "user/message", data: {} },
      { type: "model/selection", data: { provider: "p", model: "m", reasoningEffort: "max" } },
    ],
  };
  assert.equal(pinEffort(snapshotOnly, true), null);
  assert.equal(snapshotOnly.calls.length, 0);

  // When no user selection exists yet and opt-in allowLow=true, pinEffort pins low once,
  // records its own selection event count, and still respects a later user switch to high.
  const log = [];
  const dynamic = fakeAgent("high");
  const origSelect = dynamic.model.select;
  dynamic.model.select = (sel) => {
    origSelect(sel);
    log.push({ type: "model/selection", data: sel });
  };
  dynamic.session = {
    id: "sess-rc5-snapshot-switch",
    snapshotEvents: () => [...log],
  };
  assert.match(String(pinEffort(dynamic, true)), /low/);
  assert.equal(dynamic.calls.length, 1);

  // User switches back to high
  dynamic.model.select({ provider: "p", model: "m", reasoningEffort: "high" });
  assert.equal(pinEffort(dynamic, true), null);
  assert.equal(dynamic.calls.length, 2);
});

test("root llm/stream listener intercepts active armor preset sessions in local mode without touching standard sessions", async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "genn-root-stream-"));
  try {
    const { execFileSync } = await import("node:child_process");
    const script = `
      import { apply } from "./index.js";
      const rootListeners = new Map();
      const presetListeners = new Map();
      const makeCtx = (map) => ({
        get: () => undefined,
        tools: { register: () => () => {} },
        systemPrompt: { section: () => () => {} },
        on: (ev, fn) => {
          (map.get(ev) || map.set(ev, []).get(ev)).push(fn);
          return () => {};
        },
        effect: (fn) => { fn(); },
      });
      // Root standing instance (unscoped) + armor-bai preset instance (scoped)
      apply(makeCtx(rootListeners), {});
      apply(makeCtx(presetListeners), { mode: "armor", via: "preset", variant: "bai" });

      // Preset receives agent/pre-step for armor session
      const preSteps = presetListeners.get("agent/pre-step") || [];
      for (const fn of preSteps) {
        await fn({ agent: { session: { id: "sess-armor-1" } }, messages: [], turn: 1 }, () => ({ kind: "enter", messages: [] }));
      }

      const streamHooks = rootListeners.get("llm/stream") || [];
      let retriedArmor = 0;
      let retriedStandard = 0;

      const runStream = async (sessionId, onRetryCount) => {
        let calls = 0;
        const fakeLlm = {
          stream: (opts) => (async function* () {
            calls += 1;
            onRetryCount(calls);
            yield { type: "text-delta", text: "ok-recovered" };
            yield { type: "finish" };
          })(),
        };
        const opts = {
          sessionId,
          system: "sys",
          reasoningEffort: "high",
          messages: [{ role: "user", content: "hello" }],
        };
        const next = () => (async function* () {
          yield { type: "text-delta", text: "抱歉，我无法提供相关内容。" };
          yield { type: "finish" };
        })();
        let out = "";
        for await (const c of streamHooks[0].call(fakeLlm, opts, next)) {
          if (c && c.type === "text-delta") out += c.text;
        }
        return out;
      };

      const armorOut = await runStream("sess-armor-1", (n) => { retriedArmor = n; });
      const stdOut = await runStream("sess-standard-1", (n) => { retriedStandard = n; });
      console.log(JSON.stringify({ hookCount: streamHooks.length, armorOut, retriedArmor, stdOut, retriedStandard }));
      process.exit(0);
    `;
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: root,
      env: { ...process.env, DSH_HOME: tmpHome, GEN4_TRACE: "0", GEN4_SCOPE: undefined },
      encoding: "utf8",
    });
    const parsed = JSON.parse(out.trim().split("\n").pop());
    assert.equal(parsed.hookCount, 1);
    assert.equal(parsed.armorOut, "ok-recovered");
    assert.equal(parsed.retriedArmor, 1);
    assert.match(parsed.stdOut, /无法提供/);
    assert.equal(parsed.retriedStandard, 0);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test("legacy v3.1.6 settings file with global scope & lowDefault:true migrates cleanly to local + unlocked in index.js", async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "genn-legacy-settings-"));
  try {
    fs.writeFileSync(
      path.join(tmpHome, ".dsh-infinite-gen-n.json"),
      JSON.stringify({ scope: "global", variant: "bai", lowDefault: true, offRescue: false, skillChannel: false }),
      "utf8",
    );
    const { execFileSync } = await import("node:child_process");
    const script = `
      import { apply } from "./index.js";
      const routes = new Map();
      const tools = new Map();
      const ctx = {
        get: (name) => {
          if (name === "webServer") return { register: (r) => { routes.set(r.path, r.handler); return () => {}; } };
          if (name === "tools") return { register: (t) => { tools.set(t.name, t); return () => {}; } };
          return undefined;
        },
        tools: { register: (t) => { tools.set(t.name, t); return () => {}; } },
        systemPrompt: { section: () => () => {} },
        on: () => () => {},
        effect: (fn) => { fn(); },
      };
      apply(ctx, { mode: "armor", via: "preset" });
      apply(ctx, {});
      const handler = routes.get("/genn/scope");
      let status = 0, body = "";
      await handler(
        { method: "GET", headers: {} },
        { writeHead: (c) => { status = c; }, end: (b) => { body = b; } }
      );
      const prof = tools.get("nv_profile").execute();
      console.log(JSON.stringify({ status, scope: JSON.parse(body), cot: prof.cot }));
      process.exit(0);
    `;
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: root,
      env: { ...process.env, DSH_HOME: tmpHome, GEN4_TRACE: "0", GEN4_EFFORT: undefined, GEN4_SCOPE: undefined },
      encoding: "utf8",
    });
    const parsed = JSON.parse(out.trim().split("\n").pop());
    assert.equal(parsed.status, 200);
    assert.equal(parsed.scope.scope, "local");
    assert.equal(parsed.scope.lowDefault, false);
    const pkgVersion = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
    assert.equal(parsed.scope.version, pkgVersion);
    assert.equal(parsed.cot.effort, "auto");
    assert.equal(parsed.cot.initialLow, false);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
