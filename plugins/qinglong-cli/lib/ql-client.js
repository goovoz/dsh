// 青龙面板 OpenAPI 客户端：应用凭据登录、token 缓存、401 自动重登、/open/* 通用请求。
export class QinglongClient {
  /** @param cfg {{ url: string, clientId: string, clientSecret: string, timeoutMs?: number }} */
  constructor(cfg) {
    this.cfg = cfg;
    this.token = null;
    this.expiration = 0;
  }

  /** 应用凭据换取 token；成功更新缓存。 */
  async login() {
    const u = new URL('/open/auth/token', this.cfg.url);
    u.searchParams.set('client_id', this.cfg.clientId);
    u.searchParams.set('client_secret', this.cfg.clientSecret);
    let r, j;
    try {
      r = await fetch(u, { signal: AbortSignal.timeout(this.timeout()) });
      j = await r.json();
    } catch (e) {
      throw new Error(`青龙面板不可达 ${this.cfg.url}: ${e?.message ?? e}`);
    }
    if (j?.code !== 200 || !j?.data?.token) {
      throw new Error(`青龙登录失败: ${j?.message ?? `HTTP ${r.status}`}`);
    }
    this.token = String(j.data.token);
    this.expiration = Number(j.data.expiration) || 0;
    return { ok: true, expiration: this.expiration };
  }

  /** 面板测试连通性（不消耗登录次数以外的东西，token 接口限流 100/15min）。 */
  async ping() {
    await this.login();
    return { ok: true, url: this.cfg.url, expiration: this.expiration };
  }

  timeout() { return this.cfg.timeoutMs && this.cfg.timeoutMs > 0 ? this.cfg.timeoutMs : 30000; }

  async #tokenValid() {
    return Boolean(this.token) && this.expiration > 0 && this.expiration * 1000 > Date.now() + 60000;
  }

  /**
   * 通用 /open/* 请求。返回 { status, body }；body 为面板 JSON（非 JSON 响应回退文本）。
   * token 缺失/过期自动登录；HTTP 401 自动重登一次后重试。
   */
  async request(method, apiPath, { query = {}, body, raw = false } = {}) {
    if (typeof apiPath !== 'string' || !apiPath.startsWith('/')) apiPath = '/' + String(apiPath);
    if (!apiPath.startsWith('/open/')) throw new Error(`仅允许 /open/ 前缀接口，收到: ${apiPath}`);
    if (!(await this.#tokenValid())) await this.login();
    let res = await this.#send(method, apiPath, query, body, raw);
    if (res.status === 401) {
      await this.login();
      res = await this.#send(method, apiPath, query, body, raw);
    }
    return res;
  }

  async #send(method, apiPath, query, body, raw) {
    const u = new URL(apiPath, this.cfg.url);
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
    }
    const headers = { Authorization: `Bearer ${this.token}` };
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const r = await fetch(u, { method, headers, body: payload, signal: AbortSignal.timeout(this.timeout()) });
    if (raw) return { status: r.status, response: r };
    const text = await r.text();
    let j;
    try { j = JSON.parse(text); } catch { j = { code: r.status, message: text.slice(0, 800) }; }
    return { status: r.status, body: j };
  }

  /** 面板业务成功判定。 */
  ok(res) { return res?.body?.code === 200; }

  /** 抛出可读错误。 */
  assertOk(res, what = '请求') {
    if (!this.ok(res)) {
      const c = res?.body?.code ?? res?.status ?? '?';
      const m = res?.body?.message ?? '无消息';
      throw new Error(`青龙 ${what}失败 code=${c}: ${m}`);
    }
    return res.body;
  }

  /** 取 data（业务失败抛错）。 */
  async data(method, apiPath, opts = {}, what = '请求') {
    const res = await this.request(method, apiPath, opts);
    return this.assertOk(res, what).data;
  }
}