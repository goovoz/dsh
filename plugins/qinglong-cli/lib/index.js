// dsh-ql-panel —— 青龙面板 OpenAPI 的 DSH 宿主插件。
// 模式：具名导出 name/inject/apply；工具为纯 JSON Schema 定义，经 ctx.tools.register 暴露。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { QinglongClient } from './ql-client.js';
import { buildTools } from './tools.js';
import { installRoutes } from './routes.js';

export const name = 'ql-panel';
export const inject = ['tools'];

export const PLUGIN_ID = 'dsh-ql-panel';
export const PLUGIN_VERSION = '1.1.0';

const DEFAULTS = Object.freeze({
  url: 'http://172.20.0.9:5700',
  clientId: 'QP7F2-O18lfh',
  clientSecret: '_YXVocPhRnodj50cVDKNjjFj',
  timeoutMs: 30000,
});

export function configFile() { return path.join(os.homedir(), '.dsh', 'ql-panel.json'); }

function loadFileConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

export function saveConfig(obj) {
  const file = configFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  return file;
}

/** 配置优先级：apply 显式 config > 环境变量 > ~/.dsh/ql-panel.json > 内置默认。 */
export function resolveConfig(config = {}) {
  const file = loadFileConfig();
  const env = globalThis.process?.env ?? {};
  const merged = {
    ...DEFAULTS,
    ...pick(file, ['url', 'clientId', 'clientSecret', 'timeoutMs']),
    ...(env.QL_URL ? { url: env.QL_URL } : {}),
    ...(env.QL_CLIENT_ID ? { clientId: env.QL_CLIENT_ID } : {}),
    ...(env.QL_CLIENT_SECRET ? { clientSecret: env.QL_CLIENT_SECRET } : {}),
    ...pick(config ?? {}, ['url', 'clientId', 'clientSecret', 'timeoutMs']),
  };
  merged.url = String(merged.url ?? '').trim().replace(/\/+$/, '');
  if (!merged.url) throw new Error('ql-panel: 未配置面板地址 url');
  if (!/^https?:\/\//.test(merged.url)) throw new Error(`ql-panel: url 需以 http(s):// 开头，收到 ${merged.url}`);
  if (!merged.clientId || !merged.clientSecret) throw new Error('ql-panel: 未配置 clientId / clientSecret');
  if (!Number.isFinite(merged.timeoutMs) || merged.timeoutMs <= 0) merged.timeoutMs = DEFAULTS.timeoutMs;
  return merged;
}

function pick(obj, keys) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

export function apply(ctx, config = {}) {
  let cfg;
  try {
    cfg = resolveConfig(config);
  } catch (e) {
    ctx.logger?.warn?.(`[ql-panel] 配置无效，工具不注册: ${e.message}`);
    return;
  }
  const client = new QinglongClient(cfg);
  const hooks = { configFile, resolveConfig, saveConfig, version: () => PLUGIN_VERSION };
  const tools = buildTools(client, cfg, hooks);
  installRoutes(ctx, client, hooks);
  ctx.effect(() => {
    const disposers = tools.map((t) => ctx.tools.register(t));
    ctx.logger?.info?.(`[ql-panel] 已注册 ${disposers.length} 个青龙工具 → ${cfg.url}`);
    return () => {
      for (const d of disposers.splice(0)) { try { d?.(); } catch { /* 忽略注销错误 */ } }
    };
  }, 'ql-panel:register-tools');
}

export default { name, inject, apply };