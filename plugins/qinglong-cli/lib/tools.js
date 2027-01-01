// 工具面定义：与青龙远程 CLI（@whyour/qinglong-cli）命令组对齐。
// 纯 JSON Schema 参数 + canonical JSON 输出；写入类操作交由宿主审批策略管控。

const textRender = (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 1) }];

const outObj = { schema: { type: 'object', additionalProperties: true }, render: textRender };

function def(name, description, parameters, execute, timeoutMs = 30000) {
  return { name, description, parameters, output: outObj, execute, timeoutMs };
}

const idsSchema = {
  type: 'object',
  properties: { ids: { type: 'array', items: { type: 'integer' }, minItems: 1, description: '面板数字 ID 数组' } },
  required: ['ids'],
  additionalProperties: false,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function tail(text, max) {
  if (typeof text !== 'string') return text;
  return text.length > max ? text.slice(-max) : text;
}

export function buildTools(client, cfg, hooks) {
  const T = [];
  const one = (a) => (Array.isArray(a.ids) ? a.ids : [a.id]);

  // ── 认证与配置 ──────────────────────────────────────────────
  T.push(def('ql_status',
    '青龙面板状态：连通性、token 过期时间、面板版本信息与当前配置（密钥打码）。修改配置后用它确认。',
    { type: 'object', properties: {}, additionalProperties: false },
    async () => {
      let sys = null, auth = null;
      try { auth = await client.ping(); } catch (e) { auth = { ok: false, error: String(e.message ?? e) }; }
      if (auth.ok) { try { sys = await client.data('GET', '/open/system', {}, '获取系统信息'); } catch (e) { sys = { error: String(e.message ?? e) }; } }
      return { auth, system: sys, url: cfg.url, clientId: cfg.clientId, clientSecret: cfg.clientSecret ? cfg.clientSecret.slice(0, 4) + '****' : null, configFile: hooks.configFile() };
    }));

  T.push(def('ql_login',
    '用应用凭据向青龙面板重新登录并刷新 token（token 过期或更换凭据后使用）。',
    { type: 'object', properties: {}, additionalProperties: false },
    async () => client.ping()));

  T.push(def('ql_config',
    '查看或更新本机插件配置（面板地址 url、Client ID、Client Secret），set 写入配置文件 ~/.dsh/ql-panel.json 并即时生效。',
    {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set'] },
        url: { type: 'string', description: 'set 时的新面板根地址，如 http://172.20.0.9:5700' },
        clientId: { type: 'string' },
        clientSecret: { type: 'string' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    async (a) => {
      if (a.action === 'get') {
        const c = hooks.resolveConfig({});
        return { url: c.url, clientId: c.clientId, clientSecret: c.clientSecret ? c.clientSecret.slice(0, 4) + '****' : null, configFile: hooks.configFile() };
      }
      const cur = hooks.resolveConfig({});
      const next = { url: a.url ?? cur.url, clientId: a.clientId ?? cur.clientId, clientSecret: a.clientSecret ?? cur.clientSecret };
      const merged = hooks.resolveConfig(next);
      hooks.saveConfig({ url: merged.url, clientId: merged.clientId, clientSecret: merged.clientSecret });
      Object.assign(client.cfg, { url: merged.url, clientId: merged.clientId, clientSecret: merged.clientSecret, timeoutMs: merged.timeoutMs });
      client.token = null; client.expiration = 0;
      return { ok: true, savedTo: hooks.configFile(), url: merged.url, clientId: merged.clientId };
    }));

  // ── 定时任务 crons ─────────────────────────────────────────
  T.push(def('ql_task_list',
    '列出青龙定时任务（ql task list）。可按关键词过滤、分页。',
    {
      type: 'object',
      properties: {
        searchValue: { type: 'string', description: '按名称/命令关键词过滤' },
        page: { type: 'integer', minimum: 1 },
        size: { type: 'integer', minimum: 1, maximum: 200 },
      },
      additionalProperties: false,
    },
    async (a) => ({ tasks: await client.data('GET', '/open/crons', { query: { searchValue: a.searchValue, page: a.page, size: a.size } }, '任务列表') })));

  T.push(def('ql_task_get',
    '按 ID 获取单个定时任务详情（ql task get）。',
    { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false },
    async (a) => ({ task: await client.data('GET', `/open/crons/${a.id}`, {}, '任务详情') })));

  T.push(def('ql_task_create',
    '创建定时任务（ql task create）。command 为面板内可执行命令，如 task xxx.js 或 python3 xxx.py；schedule 为 5 段 crontab 表达式。',
    {
      type: 'object',
      properties: {
        name: { type: 'string', description: '任务名' },
        command: { type: 'string' },
        schedule: { type: 'string', description: 'crontab，如 0 9 * * *' },
        labels: { type: 'array', items: { type: 'string' } },
      },
      required: ['command', 'schedule'],
      additionalProperties: false,
    },
    async (a) => ({ created: await client.data('POST', '/open/crons', { body: { name: a.name, command: a.command, schedule: a.schedule, labels: a.labels ?? [] } }, '创建任务') })));

  T.push(def('ql_task_update',
    '更新定时任务（ql task update）。先读取现有值再合并提交；command/schedule 建议成对提供。',
    {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        name: { type: 'string' },
        command: { type: 'string' },
        schedule: { type: 'string' },
        labels: { type: 'array', items: { type: 'string' } },
      },
      required: ['id'],
      additionalProperties: false,
    },
    async (a) => {
      const cur = await client.data('GET', `/open/crons/${a.id}`, {}, '读取任务');
      const body = {
        id: a.id,
        name: a.name ?? cur.name,
        command: a.command ?? cur.command,
        schedule: a.schedule ?? cur.schedule,
        labels: a.labels ?? cur.labels ?? [],
      };
      return { updated: await client.data('PUT', '/open/crons', { body }, '更新任务') };
    }));

  T.push(def('ql_task_delete',
    '删除定时任务（ql task delete），按 ID 数组批量删除。', idsSchema,
    async (a) => ({ deleted: await client.data('DELETE', '/open/crons', { body: a.ids }, '删除任务') })));

  T.push(def('ql_task_run',
    '立即运行定时任务（ql task run）。wait=true 时轮询直到运行结束并回传最新日志；accepted 仅代表面板已接收。',
    {
      type: 'object',
      properties: {
        id: { type: 'integer', description: '单个任务 ID' },
        wait: { type: 'boolean', description: '是否等待本次运行结束' },
        timeout: { type: 'integer', description: '等待上限秒数，默认 60，最大 600' },
        logLimit: { type: 'integer', description: '回传日志的最大字符数，默认 8000' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    async (a) => {
      const run = await client.data('PUT', '/open/crons/run', { body: [a.id] }, '运行任务');
      if (!a.wait) return { ok: true, accepted: run };
      const timeout = Math.min(Math.max(a.timeout ?? 60, 1), 600) * 1000;
      const deadline = Date.now() + timeout;
      let task = null;
      while (Date.now() < deadline) {
        await sleep(2000);
        try { task = await client.data('GET', `/open/crons/${a.id}`, {}, '轮询任务'); } catch { break; }
        if (task?.status !== 1) break;
      }
      let log = null;
      try {
        log = await client.data('GET', `/open/crons/${a.id}/log`, { query: { tail: true, limit: 262144 } }, '读取日志');
        log = typeof log === 'string' ? log : (log?.data ?? log);
      } catch (e) { log = `日志读取失败: ${String(e.message ?? e)}`; }
      return { ok: true, task, log: tail(log, a.logLimit ?? 8000) };
    },
    300000));

  T.push(def('ql_task_stop',
    '停止运行中的定时任务（ql task stop）。', idsSchema,
    async (a) => ({ stopped: await client.data('PUT', '/open/crons/stop', { body: a.ids }, '停止任务') })));

  T.push(def('ql_task_set',
    '批量设置定时任务状态：enable / disable / pin（置顶）/ unpin。',
    {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'integer' }, minItems: 1 },
        action: { type: 'string', enum: ['enable', 'disable', 'pin', 'unpin'] },
      },
      required: ['ids', 'action'],
      additionalProperties: false,
    },
    async (a) => ({ result: await client.data('PUT', `/open/crons/${a.action}`, { body: a.ids }, a.action) })));

  T.push(def('ql_task_logs',
    '任务日志（ql task logs）。content=false 返回日志文件列表；content=true 返回最新一次运行日志内容（可截断）。',
    {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        content: { type: 'boolean' },
        limit: { type: 'integer', description: '内容模式最大字节数，默认 65536' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    async (a) => {
      if (!a.content) {
        const files = await client.data('GET', `/open/crons/${a.id}/logs`, {}, '日志列表');
        return { files };
      }
      let log = await client.data('GET', `/open/crons/${a.id}/log`, { query: { tail: true, limit: a.limit ?? 65536 } }, '读取日志');
      log = typeof log === 'string' ? log : (log?.data ?? log);
      return { log };
    }));

  T.push(def('ql_task_preview',
    '预览 crontab 表达式未来 3 次运行时间（ql task create 前先校验 schedule）。',
    { type: 'object', properties: { schedule: { type: 'string' } }, required: ['schedule'], additionalProperties: false },
    async (a) => ({ preview: await client.data('GET', '/open/crons/preview', { query: { schedule: a.schedule } }, '表达式预览') })));

  // ── 环境变量 envs ──────────────────────────────────────────
  T.push(def('ql_env_list',
    '列出环境变量（ql env list），可按名称关键词过滤。',
    { type: 'object', properties: { searchValue: { type: 'string' } }, additionalProperties: false },
    async (a) => ({ envs: await client.data('GET', '/open/envs', { query: { searchValue: a.searchValue } }, '环境变量列表') })));

  T.push(def('ql_env_get',
    '按 ID 获取单个环境变量（值明文）。',
    { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false },
    async (a) => ({ env: await client.data('GET', `/open/envs/${a.id}`, {}, '环境变量详情') })));

  T.push(def('ql_env_create',
    '批量创建环境变量（ql env create）。items 为对象数组 [{name, value, remarks?}]。',
    {
      type: 'object',
      properties: {
        items: {
          type: 'array', minItems: 1,
          items: {
            type: 'object',
            properties: { name: { type: 'string' }, value: { type: 'string' }, remarks: { type: 'string' } },
            required: ['name', 'value'],
            additionalProperties: false,
          },
        },
      },
      required: ['items'],
      additionalProperties: false,
    },
    async (a) => ({ created: await client.data('POST', '/open/envs', { body: a.items }, '创建环境变量') })));

  T.push(def('ql_env_update',
    '更新环境变量（ql env update）。读取现有项合并后整体提交。',
    {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        name: { type: 'string' },
        value: { type: 'string' },
        remarks: { type: 'string' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    async (a) => {
      const cur = await client.data('GET', `/open/envs/${a.id}`, {}, '读取环境变量');
      const item = cur?.id ? cur : (Array.isArray(cur) ? cur[0] : null) ?? {};
      const body = { ...item, id: a.id, name: a.name ?? item.name, value: a.value ?? item.value, remarks: a.remarks ?? item.remarks ?? '' };
      return { updated: await client.data('PUT', '/open/envs', { body }, '更新环境变量') };
    }));

  T.push(def('ql_env_delete',
    '删除环境变量（ql env delete），按 ID 数组。', idsSchema,
    async (a) => ({ deleted: await client.data('DELETE', '/open/envs', { body: a.ids }, '删除环境变量') })));

  T.push(def('ql_env_set',
    '批量启用/禁用环境变量。',
    {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'integer' }, minItems: 1 },
        action: { type: 'string', enum: ['enable', 'disable'] },
      },
      required: ['ids', 'action'],
      additionalProperties: false,
    },
    async (a) => ({ result: await client.data('PUT', `/open/envs/${a.action}`, { body: a.ids }, a.action) })));

  // ── 脚本 scripts ───────────────────────────────────────────
  T.push(def('ql_script_tree',
    '脚本文件树（ql script 管理）。返回 scripts 目录整棵树。',
    { type: 'object', properties: {}, additionalProperties: false },
    async () => ({ tree: await client.data('GET', '/open/scripts', {}, '脚本树') })));

  T.push(def('ql_script_get',
    '读取脚本内容（ql script get）。file 为文件名，path 为相对 scripts 的目录（根目录传空串或省略）。',
    {
      type: 'object',
      properties: { path: { type: 'string' }, file: { type: 'string' } },
      required: ['file'],
      additionalProperties: false,
    },
    async (a) => ({ content: await client.data('GET', '/open/scripts/detail', { query: { path: a.path ?? '', file: a.file } }, '读取脚本') })));

  T.push(def('ql_script_save',
    '保存脚本（ql script create/update）。create=true 新建，否则覆盖更新；路径不存在时面板会报错，先建目录或置于根目录。',
    {
      type: 'object',
      properties: {
        path: { type: 'string', description: '相对 scripts 的目录，根目录为空串' },
        filename: { type: 'string' },
        content: { type: 'string' },
        create: { type: 'boolean' },
      },
      required: ['filename', 'content'],
      additionalProperties: false,
    },
    async (a) => {
      const body = { filename: a.filename, path: a.path ?? '', content: a.content };
      const method = a.create ? 'POST' : 'PUT';
      return { saved: await client.data(method, '/open/scripts', { body }, '保存脚本') };
    }));

  T.push(def('ql_script_delete',
    '删除脚本文件。',
    {
      type: 'object',
      properties: { path: { type: 'string' }, filename: { type: 'string' } },
      required: ['filename'],
      additionalProperties: false,
    },
    async (a) => ({ deleted: await client.data('DELETE', '/open/scripts', { body: { filename: a.filename, path: a.path ?? '' } }, '删除脚本') })));

  T.push(def('ql_script_rename',
    '重命名/移动脚本（ql 面板 rename）。newPath 为目标目录（根目录空串）。',
    {
      type: 'object',
      properties: {
        path: { type: 'string' },
        filename: { type: 'string' },
        newPath: { type: 'string' },
        newFilename: { type: 'string' },
      },
      required: ['filename', 'newFilename'],
      additionalProperties: false,
    },
    async (a) => ({ renamed: await client.data('PUT', '/open/scripts/rename', { body: { filename: a.filename, path: a.path ?? '', newFilename: a.newFilename, newPath: a.newPath ?? '' } }, '重命名脚本') })));

  T.push(def('ql_script_run',
    '立即运行一个脚本文件（面板 scripts/run）。可传 content 覆盖运行内容。运行结束的输出在面板日志目录查询。',
    {
      type: 'object',
      properties: {
        path: { type: 'string' },
        filename: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['filename'],
      additionalProperties: false,
    },
    async (a) => ({ started: await client.data('PUT', '/open/scripts/run', { body: { filename: a.filename, path: a.path ?? '', content: a.content } }, '运行脚本') })));

  // ── 日志 logs ──────────────────────────────────────────────
  T.push(def('ql_log_tree',
    '面板日志目录树（ql log）。',
    { type: 'object', properties: {}, additionalProperties: false },
    async () => ({ tree: await client.data('GET', '/open/logs', {}, '日志树') })));

  T.push(def('ql_log_get',
    '读取日志文件内容（ql log download 的读取版）。file 为树中的 key 文件名，path 为目录。',
    {
      type: 'object',
      properties: { path: { type: 'string' }, file: { type: 'string' }, limit: { type: 'integer' } },
      required: ['file'],
      additionalProperties: false,
    },
    async (a) => {
      const r = await client.request('GET', '/open/logs/detail', { query: { path: a.path ?? '', file: a.file, limit: a.limit ?? 262144 } });
      const text = client.ok(r) ? (typeof r.body.data === 'string' ? r.body.data : (r.body.data?.data ?? JSON.stringify(r.body.data))) : null;
      return client.ok(r) ? { log: text } : { error: r.body };
    }));

  T.push(def('ql_log_delete',
    '删除日志文件或目录。',
    {
      type: 'object',
      properties: { path: { type: 'string' }, filename: { type: 'string' } },
      required: ['filename'],
      additionalProperties: false,
    },
    async (a) => ({ deleted: await client.data('DELETE', '/open/logs', { body: { filename: a.filename, path: a.path ?? '' } }, '删除日志') })));

  // ── 订阅 subscriptions ─────────────────────────────────────
  T.push(def('ql_sub_list',
    '列出订阅（ql subscription list）。',
    { type: 'object', properties: {}, additionalProperties: false },
    async () => ({ subscriptions: await client.data('GET', '/open/subscriptions', {}, '订阅列表') })));

  T.push(def('ql_sub_get',
    '按 ID 获取订阅详情。',
    { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false },
    async (a) => ({ subscription: await client.data('GET', `/open/subscriptions/${a.id}`, {}, '订阅详情') })));

  T.push(def('ql_sub_run',
    '运行订阅（ql subscription run），按 ID 数组。', idsSchema,
    async (a) => ({ accepted: await client.data('PUT', '/open/subscriptions/run', { body: a.ids }, '运行订阅') })));

  T.push(def('ql_sub_stop',
    '停止订阅运行。', idsSchema,
    async (a) => ({ stopped: await client.data('PUT', '/open/subscriptions/stop', { body: a.ids }, '停止订阅') })));

  T.push(def('ql_sub_set',
    '启用/禁用订阅。',
    {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'integer' }, minItems: 1 },
        action: { type: 'string', enum: ['enable', 'disable'] },
      },
      required: ['ids', 'action'],
      additionalProperties: false,
    },
    async (a) => ({ result: await client.data('PUT', `/open/subscriptions/${a.action}`, { body: a.ids }, a.action) })));

  T.push(def('ql_sub_logs',
    '订阅日志。content=false 返回日志文件列表；content=true 返回最新日志内容。',
    {
      type: 'object',
      properties: { id: { type: 'integer' }, content: { type: 'boolean' } },
      required: ['id'],
      additionalProperties: false,
    },
    async (a) => {
      if (!a.content) return { files: await client.data('GET', `/open/subscriptions/${a.id}/logs`, {}, '订阅日志列表') };
      let log = await client.data('GET', `/open/subscriptions/${a.id}/log`, { query: { tail: true, limit: 131072 } }, '订阅日志');
      log = typeof log === 'string' ? log : (log?.data ?? log);
      return { log };
    }));

  // ── 依赖 dependencies ──────────────────────────────────────
  T.push(def('ql_dep_list',
    '列出依赖（ql dependency list）。type: 0=NodeJs 1=Python3 2=Linux，缺省返回全部 NodeJs。',
    { type: 'object', properties: { type: { type: 'integer', minimum: 0, maximum: 2 } }, additionalProperties: false },
    async (a) => ({ dependencies: await client.data('GET', '/open/dependencies', { query: { type: a.type } }, '依赖列表') })));

  T.push(def('ql_dep_get',
    '按 ID 获取依赖详情及安装日志。',
    { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false },
    async (a) => ({ dependency: await client.data('GET', `/open/dependencies/${a.id}`, {}, '依赖详情') })));

  T.push(def('ql_dep_create',
    '创建依赖（ql dependency create）。items=[{name, type}]，type: 0=NodeJs 1=Python3 2=Linux。',
    {
      type: 'object',
      properties: {
        items: {
          type: 'array', minItems: 1,
          items: {
            type: 'object',
            properties: { name: { type: 'string' }, type: { type: 'integer', minimum: 0, maximum: 2 } },
            required: ['name', 'type'],
            additionalProperties: false,
          },
        },
      },
      required: ['items'],
      additionalProperties: false,
    },
    async (a) => ({ created: await client.data('POST', '/open/dependencies', { body: a.items }, '创建依赖') })));

  T.push(def('ql_dep_delete',
    '删除依赖（按 ID 数组，面板将卸载）。', idsSchema,
    async (a) => ({ deleted: await client.data('DELETE', '/open/dependencies', { body: a.ids }, '删除依赖') })));

  // ── 系统与通用 API ─────────────────────────────────────────
  T.push(def('ql_system_log',
    '面板系统日志（ql 面板 system log），可按时间范围与条数过滤。',
    {
      type: 'object',
      properties: { startTime: { type: 'string' }, endTime: { type: 'string' }, limit: { type: 'integer' } },
      additionalProperties: false,
    },
    async (a) => {
      const r = await client.request('GET', '/open/system/log', { query: { startTime: a.startTime, endTime: a.endTime, limit: a.limit } });
      const text = typeof r.body === 'string' ? r.body : (typeof r.body?.data === 'string' ? r.body.data : JSON.stringify(r.body?.data ?? r.body));
      return { log: tail(text, a.limit ?? 20000) };
    }));

  T.push(def('ql_api',
    '青龙 OpenAPI 通用请求（ql api request）。仅允许 /open/ 前缀；method: GET/POST/PUT/DELETE；query 为对象；body 为 JSON 值。用于本工具集未覆盖的接口。',
    {
      type: 'object',
      properties: {
        method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] },
        path: { type: 'string', description: '如 /open/crons' },
        query: { type: 'object', additionalProperties: true },
        body: {},
      },
      required: ['method', 'path'],
      additionalProperties: false,
    },
    async (a) => {
      const res = await client.request(a.method, a.path, { query: a.query, body: a.body });
      return { status: res.status, response: res.body };
    }));

  return T;
}