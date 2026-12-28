import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { registerGenNRoutes } from "../lib/web-routes.js";

const root = path.resolve(import.meta.dirname, "..");

function makeHarness({ envChannel, writes = [] } = {}) {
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
  let channel = false;
  const ok = registerGenNRoutes(ctx, {
    sameOrigin: () => true,
    originSealOk: () => true,
    buildScopeState: (extra) => Object.assign({ ok: true }, extra || {}),
    normalizeScope: () => undefined,
    normalizeVariant: () => undefined,
    normalizeLowDefault: (v) => (typeof v === "boolean" ? v : undefined),
    envScope: () => undefined,
    envVariant: () => undefined,
    envEffort: () => undefined,
    envSkillChannel: () => envChannel,
    writeScopeFile: (patch) => {
      writes.push(patch);
      if (typeof patch.skillChannel === "boolean") channel = patch.skillChannel;
      return true;
    },
    buildSkillsState: (extra) =>
      Object.assign({ ok: true, channel, channelEnv: envChannel === undefined ? null : envChannel ? "1" : "0" }, extra || {}),
    skillsToggle: () => {},
    skillsImport: async () => ({ imported: [] }),
    skillsRemove: () => {},
  });
  assert.equal(ok, true);
  const handler = routes.get("/genn/skills");
  async function post(body) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))]);
    req.method = "POST";
    req.headers = { origin: "http://localhost", "content-type": "application/json" };
    const res = {
      code: 0,
      body: "",
      writeHead(code) { this.code = code; },
      end(text) { this.body = text; },
    };
    await handler(req, res);
    return { code: res.code, json: JSON.parse(res.body) };
  }
  return { post, writes };
}

test("/genn/skills channel toggles the persisted injection setting", async () => {
  const writes = [];
  const { post } = makeHarness({ writes });
  const on = await post({ op: "channel", enabled: true });
  assert.equal(on.code, 200);
  assert.equal(on.json.channel, true);
  assert.deepEqual(writes, [{ skillChannel: true }]);

  const off = await post({ op: "channel", enabled: false });
  assert.equal(off.code, 200);
  assert.equal(off.json.channel, false);
  assert.deepEqual(writes, [{ skillChannel: true }, { skillChannel: false }]);
});

test("channel toggle validates payload and respects GEN4_SKILL_CHANNEL override", async () => {
  const writes = [];
  const { post } = makeHarness({ envChannel: false, writes });
  const forced = await post({ op: "channel", enabled: true });
  assert.equal(forced.code, 409);
  assert.equal(forced.json.error, "env-skill-channel-override");
  assert.equal(writes.length, 0);

  const bad = await post({ op: "channel", enabled: "yes" });
  assert.equal(bad.code, 400);
  assert.equal(bad.json.error, "enabled");
});

test("Skills tab renders the L1.5 auto-injection toggle, off by default", () => {
  const client = fs.readFileSync(path.join(root, "client.js"), "utf8");
  const index = fs.readFileSync(path.join(root, "index.js"), "utf8");
  assert.match(client, /data-genn-skill-channel/);
  assert.match(client, /开启自动注入/);
  assert.match(client, /关闭自动注入/);
  assert.match(client, /op: "channel"/);
  assert.match(index, /function envSkillChannel\(\)/);
  assert.match(index, /skillChannel: nextSkillChannel/);
  assert.match(index, /return typeof configured === "boolean" \? configured : false/);
});
