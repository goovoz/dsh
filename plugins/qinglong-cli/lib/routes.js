// 宿主侧 HTTP 通道：侧边栏面板经同源 /ql-panel/api/* 读写配置、测试连通。
// 凭据只在本机 GUI 与宿主内存之间流转；测试登录由宿主代发（无 CORS 问题）。
// v1.1.0 吸收 dsh-qinglong-cli（goovoz/dsh）面板语义：locked 环境变量锁定、ready、保存即探测。
import { QinglongClient } from './ql-client.js';

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => { if (chunks.length < 64) chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8').slice(0, 100000)));
    req.on('error', () => resolve(''));
  });
}

function send(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const ENV_MAP = { url: 'QL_URL', clientId: 'QL_CLIENT_ID', clientSecret: 'QL_CLIENT_SECRET' };
function lockedOf(env) {
  const out = {};
  for (const k of Object.keys(ENV_MAP)) out[k] = Boolean(env[ENV_MAP[k]]);
  return out;
}

export function installRoutes(ctx, client, hooks) {
  ctx.inject(['webServer'], (subCtx) => {
    let ws = null;
    try {
      ws = subCtx.webServer ?? (typeof subCtx.get === 'function' ? subCtx.get('webServer') : undefined);
    } catch { ws = undefined; }
    if (!ws || typeof ws.register !== 'function') {
      ctx.logger?.warn?.('[ql-panel] webServer 不可用，侧边栏面板无法与宿主通信');
      return;
    }
    const dispose = ws.register({
      kind: 'prefix',
      path: '/ql-panel',
      handler: (req, res) => {
        handle(req, res).catch((e) => {
          try { send(res, 500, { ok: false, error: String(e?.message ?? e) }); } catch { /* 已响应 */ }
        });
      },
    });
    ctx.logger?.info?.('[ql-panel] /ql-panel/api/* 路由已挂载');
    return () => { try { if (typeof dispose === 'function') dispose(); } catch { /* 已注销 */ } };
  });

  const env = () => globalThis.process?.env ?? {};

  function publicState() {
    const cfg = hooks.resolveConfig({});
    return {
      ok: true,
      version: hooks.version(),
      config: { url: cfg.url, clientId: cfg.clientId, clientSecret: cfg.clientSecret, timeoutMs: cfg.timeoutMs },
      locked: lockedOf(env()),
      configFile: hooks.configFile(),
      ready: Boolean(cfg.url && cfg.clientId && cfg.clientSecret),
    };
  }

  /** 保存后立即探测：登录 + 一次真实任务读取。 */
  async function probe() {
    const t0 = Date.now();
    try {
      await client.login();
      let cronsReachable = false;
      try {
        const d = await client.data('GET', '/open/crons', { query: { page: 1, size: 1 } }, '连通探针');
        cronsReachable = Array.isArray(d?.data) || d?.data?.data !== undefined;
      } catch { cronsReachable = false; }
      return { ok: true, message: '连接成功', ms: Date.now() - t0, expiration: client.expiration, cronsReachable };
    } catch (e) {
      return { ok: false, message: String(e?.message ?? e), ms: Date.now() - t0 };
    }
  }

  async function handle(req, res) {
    const path = String(req.url || '').split('?')[0];
    // ── 读配置（真实值，不脱敏；locked 标记 env 固定项）──
    if (path === '/ql-panel/api/config' && (req.method === 'GET' || req.method === 'HEAD')) {
      return send(res, 200, publicState());
    }
    // ── 写配置：保存即热更新 + 服务端探测一次 ──
    if (path === '/ql-panel/api/config' && req.method === 'POST') {
      const raw = await readBody(req);
      let body = {};
      try { body = JSON.parse(raw) ?? {}; } catch { return send(res, 400, { ok: false, error: '请求体不是合法 JSON' }); }
      const locked = lockedOf(env());
      const cur = hooks.resolveConfig({});
      // 被 env 锁定的字段忽略面板提交值
      const next = {
        url: !locked.url && typeof body.url === 'string' && body.url.trim() ? body.url.trim() : cur.url,
        clientId: !locked.clientId && typeof body.clientId === 'string' && body.clientId.trim() ? body.clientId.trim() : cur.clientId,
        clientSecret: !locked.clientSecret && typeof body.clientSecret === 'string' && body.clientSecret.trim() ? body.clientSecret : cur.clientSecret,
        timeoutMs: Number.isFinite(body.timeoutMs) && body.timeoutMs > 0 ? body.timeoutMs : cur.timeoutMs,
      };
      let merged;
      try { merged = hooks.resolveConfig(next); } catch (e) { return send(res, 400, { ok: false, error: String(e.message ?? e) }); }
      hooks.saveConfig({ url: merged.url, clientId: merged.clientId, clientSecret: merged.clientSecret, timeoutMs: merged.timeoutMs });
      Object.assign(client.cfg, merged);
      client.token = null; client.expiration = 0;
      const state = publicState();
      const pr = await probe();
      return send(res, 200, { ...state, saved: true, probe: pr, applied: Boolean(merged.url) });
    }
    // ── 连通测试：登录 + 一次真实读取，不改配置 ──
    if (path === '/ql-panel/api/test' && req.method === 'POST') {
      const t0 = Date.now();
      try {
        await client.login();
        let cronsReachable = false;
        try {
          const d = await client.data('GET', '/open/crons', { query: { page: 1, size: 1 } }, '连通探针');
          cronsReachable = Array.isArray(d?.data) || d?.data?.data !== undefined;
        } catch { cronsReachable = false; }
        return send(res, 200, { ok: true, url: client.cfg.url, ms: Date.now() - t0, expiration: client.expiration, cronsReachable, message: '连接成功' });
      } catch (e) {
        return send(res, 200, { ok: false, url: client.cfg.url, ms: Date.now() - t0, message: String(e?.message ?? e) });
      }
    }
    // ── 当前 token 状态 ──
    if (path === '/ql-panel/api/status' && req.method === 'GET') {
      const cfg = hooks.resolveConfig({});
      return send(res, 200, {
        ok: true,
        hasToken: Boolean(client.token),
        expiration: client.expiration,
        url: cfg.url,
        clientId: cfg.clientId,
        ready: Boolean(cfg.url && cfg.clientId && cfg.clientSecret),
      });
    }
    return send(res, 404, { ok: false, error: `未知接口 ${req.method} ${path}` });
  }
}

export { QinglongClient };