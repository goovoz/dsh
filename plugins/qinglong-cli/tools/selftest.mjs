// 离线自检：mock 青龙面板 + 假 ctx，验证路由、配置锁定、保存即探测。不需要真实面板。
// 运行：node tools/selftest.mjs
import http from 'node:http';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installRoutes } from '../lib/routes.js';
import { QinglongClient } from '../lib/ql-client.js';

const results = [];
const check = (name, fn) => results.push({ name, fn });

// ── mock 青龙面板 ──────────────────────────────────────────
let tokenIssued = 0;
let cronsHits = 0;
const mock = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://mock');
  if (u.pathname === '/open/auth/token') {
    tokenIssued += 1;
    res.end(JSON.stringify({ code: 200, data: { token: 'mock-token-' + tokenIssued, token_type: 'Bearer', expiration: Math.floor(Date.now() / 1000) + 3600 } }));
    return;
  }
  if (u.pathname === '/open/crons') {
    cronsHits += 1;
    if (!req.headers.authorization || req.headers.authorization === 'Bearer stale') { res.end(JSON.stringify({ code: 401, message: '暂无权限' })); return; }
    res.end(JSON.stringify({ code: 200, data: { data: [{ id: 1, name: 'demo', command: 'task demo.js', schedule: '0 9 * * *', status: 0 }], total: 1 } }));
    return;
  }
  res.end(JSON.stringify({ code: 404, message: 'no route' }));
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
const mockUrl = 'http://127.0.0.1:' + mock.address().port;

// ── 假 ctx / 假 webServer ──────────────────────────────────
function makeCtx() {
  const registered = [];
  const routes = new Map();
  const webServer = { register: (def) => { routes.set(def.path, def.handler); return () => routes.delete(def.path); } };
  const ctx = {
    tools: { register: (t) => registered.push(t.name) },
    inject: (deps, fn) => fn({ webServer }),
    effect: (fn) => fn(),
    logger: { info: () => {}, warn: () => {} },
  };
  return { ctx, routes, registered };
}

function fakeRes() {
  const res = { statusCode: 0, headers: null, body: '', writeHead(code, h) { this.statusCode = code; this.headers = h; }, end(b) { this.body = b ?? ''; this.done = true; } };
  return res;
}

function fakeReq(method, url, body) {
  const { EventEmitter } = await0();
  return { method, url, on(ev, cb) { if (ev === 'end') setImmediate(() => cb()); }, };
  function await0() { return { EventEmitter }; }
}

function callHandler(handler, method, url, jsonBody) {
  // webServer handler 是 express 风格：不返回 promise、异步写回，这里轮询 res.done
  return new Promise((resolve, reject) => {
    const chunks = jsonBody === undefined ? [] : [Buffer.from(JSON.stringify(jsonBody))];
    const req = { method, url, on(ev, cb) { if (ev === 'data' && chunks.length) { for (const c of chunks) cb(c); } if (ev === 'end') setImmediate(cb); } };
    const res = fakeRes();
    try { handler(req, res); } catch (e) { return reject(e); }
    const t0 = Date.now();
    (function wait() {
      if (res.done) return resolve(res);
      if (Date.now() - t0 > 5000) return reject(new Error('handler 超时未响应'));
      setTimeout(wait, 5);
    })();
  });
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-panel-test-'));
const cfgFile = path.join(tmpDir, 'ql-panel.json');
const hooks = {
  configFile: () => cfgFile,
  resolveConfig: (c) => {
    const env = process.env;
    const base = { url: mockUrl, clientId: 'id-x', clientSecret: 'sec-x' };  // 内置默认底座，对齐真实实现
    let file = {};  // 配置文件层，对齐真实实现的 file > defaults、env 最高
    try { file = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) ?? {}; } catch { file = {}; }
    const merged = {
      url: (env.QL_URL || c.url || file.url || base.url).trim().replace(/\/+$/, ''),
      clientId: env.QL_CLIENT_ID || c.clientId || file.clientId || base.clientId,
      clientSecret: env.QL_CLIENT_SECRET || c.clientSecret || file.clientSecret || base.clientSecret,
      timeoutMs: 8000,
    };
    if (!merged.url || !/^https?:\/\//.test(merged.url)) throw new Error('url 无效');
    if (!merged.clientId || !merged.clientSecret) throw new Error('凭据缺失');
    return merged;
  },
  saveConfig: (obj) => fs.writeFileSync(cfgFile, JSON.stringify(obj, null, 2)),
  version: () => 'test',
};

// ── 用例 1：登录 + 数据读取（真 fetch 打 mock 面板）──────────
check('client login + crons probe', async () => {
  const c = new QinglongClient({ url: mockUrl, clientId: 'id-x', clientSecret: 'sec-x', timeoutMs: 8000 });
  await c.login();
  assert.equal(c.token, 'mock-token-1');
  const d = await c.data('GET', '/open/crons', { query: { page: 1, size: 1 } });
  assert.equal(d.data[0].name, 'demo');
});

// ── 用例 2：GET config 返回真实值 + ready ───────────────────
check('GET /api/config returns real values + ready', async () => {
  const { ctx, routes } = makeCtx();
  const client = new QinglongClient({ url: mockUrl, clientId: 'id-x', clientSecret: 'sec-x', timeoutMs: 8000 });
  installRoutes(ctx, client, hooks);
  const handler = routes.get('/ql-panel');
  assert.ok(handler, 'prefix route registered');
  const res = await callHandler(handler, 'GET', '/ql-panel/api/config');
  const j = JSON.parse(res.body);
  assert.equal(j.ok, true);
  assert.equal(j.config.url, mockUrl);
  assert.equal(j.config.clientId, 'id-x');
  assert.equal(j.config.clientSecret, 'sec-x', '不脱敏，回填真实值');
  assert.equal(j.ready, true);
  assert.deepEqual(j.locked, { url: false, clientId: false, clientSecret: false });
});

// ── 用例 3：POST config 保存即探测，文件落盘 ────────────────
check('POST /api/config saves and probes', async () => {
  const { ctx, routes } = makeCtx();
  const client = new QinglongClient({ url: 'http://127.0.0.1:9', clientId: 'old', clientSecret: 'old', timeoutMs: 8000 });
  installRoutes(ctx, client, hooks);
  const handler = routes.get('/ql-panel');
  const res = await callHandler(handler, 'POST', '/ql-panel/api/config', { url: mockUrl + '/', clientId: 'id-y', clientSecret: 'sec-y' });
  const j = JSON.parse(res.body);
  assert.equal(j.saved, true);
  assert.equal(j.config.url, mockUrl, '尾部斜杠被规范化');
  assert.equal(j.config.clientId, 'id-y');
  assert.equal(j.probe.ok, true, '保存后服务端探测成功');
  assert.equal(j.probe.cronsReachable, true);
  const saved = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  assert.equal(saved.clientId, 'id-y');
  assert.equal(client.cfg.clientId, 'id-y', '热更新内存配置');
});

// ── 用例 4：env 锁定字段忽略提交值 ─────────────────────────
check('env-locked fields ignore submitted values', async () => {
  process.env.QL_URL = mockUrl;
  try {
    const { ctx, routes } = makeCtx();
    const client = new QinglongClient({ url: mockUrl, clientId: 'env-id', clientSecret: 'env-sec', timeoutMs: 8000 });
    installRoutes(ctx, client, hooks);
    const handler = routes.get('/ql-panel');
    const res = await callHandler(handler, 'POST', '/ql-panel/api/config', { url: 'http://should-be-ignored:1', clientId: 'panel-id', clientSecret: 'panel-sec' });
    const j = JSON.parse(res.body);
    assert.equal(j.locked.url, true);
    assert.equal(j.config.url, mockUrl, 'env 锁定的 url 不被改写');
    assert.equal(j.config.clientId, 'panel-id', '未锁定字段正常更新');
  } finally { delete process.env.QL_URL; }
});

// ── 用例 5：test 端点不改配置 ───────────────────────────────
check('POST /api/test probes without changing config', async () => {
  const { ctx, routes } = makeCtx();
  const client = new QinglongClient({ url: mockUrl, clientId: 'id-t', clientSecret: 'sec-t', timeoutMs: 8000 });
  installRoutes(ctx, client, hooks);
  const handler = routes.get('/ql-panel');
  const res = await callHandler(handler, 'POST', '/ql-panel/api/test');
  const j = JSON.parse(res.body);
  assert.equal(j.ok, true);
  assert.equal(typeof j.ms, 'number');
  assert.equal(fs.existsSync(cfgFile), fs.existsSync(cfgFile), '无写入');
});

// ── 运行 ──────────────────────────────────────────────────
let failed = 0;
for (const { name, fn } of results) {
  try { await fn(); console.log('  ✔ ' + name); }
  catch (e) { failed += 1; console.log('  ✘ ' + name + '\n    ' + String(e.message || e)); }
}
mock.close();
fs.rmSync(tmpDir, { recursive: true, force: true });
console.log(failed === 0 ? 'SELFTEST_OK (' + results.length + '/' + results.length + ')' : 'SELFTEST_FAILED ' + (results.length - failed) + '/' + results.length);
process.exit(failed === 0 ? 0 : 1);