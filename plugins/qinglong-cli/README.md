# dsh-ql-panel v1.1.0 —— 青龙面板 DSH 插件（侧边栏交互面板版）

把 [青龙面板](https://qinglong.online) 的 OpenAPI 接入 DSH：模型可直接查看/创建/运行定时任务、管理环境变量、读写脚本、查日志、管订阅与依赖，命令组与官方远程 CLI（`@whyour/qinglong-cli`，`ql task/env/script/log/subscription/dependency/api`）一一对应。

## 工具面（36 个，`ql_` 前缀）

| 命令组 | 工具 | 对应 OpenAPI |
|---|---|---|
| 认证/配置 | `ql_status` `ql_login` `ql_config` | `/open/auth/token` `/open/system` |

> 与本仓库另一版 `dsh-qinglong-cli`（vendor 官方 CLI + 回环中转 + 4 个通用工具）的关系：那一版为绕过官方 CLI「仅 HTTPS/回环」的传输限制而生；本插件直连面板 HTTP/HTTPS，无中转层，`ql_api` 已覆盖任意 `/open/*` 路由，二选一安装即可。本插件的侧边栏面板吸收了那一版的 locked/ready/保存即探测语义。
| 任务 | `ql_task_list` `ql_task_get` `ql_task_create` `ql_task_update` `ql_task_delete` `ql_task_run` `ql_task_stop` `ql_task_set` `ql_task_logs` `ql_task_preview` | `/open/crons*` |
| 环境变量 | `ql_env_list` `ql_env_get` `ql_env_create` `ql_env_update` `ql_env_delete` `ql_env_set` | `/open/envs*` |
| 脚本 | `ql_script_tree` `ql_script_get` `ql_script_save` `ql_script_delete` `ql_script_rename` `ql_script_run` | `/open/scripts*` |
| 日志 | `ql_log_tree` `ql_log_get` `ql_log_delete` | `/open/logs*` |
| 订阅 | `ql_sub_list` `ql_sub_get` `ql_sub_run` `ql_sub_stop` `ql_sub_set` `ql_sub_logs` | `/open/subscriptions*` |
| 依赖 | `ql_dep_list` `ql_dep_get` `ql_dep_create` `ql_dep_delete` | `/open/dependencies*` |
| 系统/通用 | `ql_system_log` `ql_api` | `/open/system/log` + 任意 `/open/*` |

`ql_task_run` 支持 `wait: true`：轮询任务状态直到结束并回传最新日志。`ql_api` 是 CLI `ql api request` 的等价物，仅放行 `/open/` 前缀。

## 配置

优先级：`apply` 显式 config > 环境变量（`QL_URL` / `QL_CLIENT_ID` / `QL_CLIENT_SECRET`）> 配置文件 `~/.dsh/ql-panel.json` > 内置默认。

内置默认即本机面板：

```json
{
  "url": "http://172.20.0.9:5700",
  "clientId": "QP7F2-O18lfh",
  "clientSecret": "_YXVocPhRnodj50cVDKNjjFj"
}
```

运行期改配置：模型调 `ql_config action=set ...`，写入配置文件并即时重登录。

## 认证机制

- `GET /open/auth/token?client_id=&client_secret=` 换取 Bearer token，内存缓存，`expiration` 前余量 60s 自动续期；
- 任何请求遇 HTTP 401 自动重登一次后重试；
- 面板对 token 接口限流 100 次/15 分钟，异常不会打爆；
- 应用需在面板「系统设置 → 应用设置」勾选对应权限（crons/envs/scripts/logs/subscriptions/dependencies），401 `暂无权限` 即缺 scope。

## 侧边栏交互面板

插件带 web 半区（`client.js`），在 DSH 左侧边栏注册「**青龙面板**」入口（ql 双栏图标），点开是设置页：

- **面板地址（IP + 端口）**、**Client ID**、**Client Secret** 三个输入框，回填真实值（不脱敏）；
- **保存并测试**：写入 `~/.dsh/ql-panel.json` → 热更新内存配置 → 服务端立刻登录探测（登录 + 一次真实任务读取），结果原地显示（耗时 / token 有效期 / 任务接口可达性）；
- **测试连接** / **重新加载**：独立探测、重读配置；
- 字段被环境变量（`QL_URL` / `QL_CLIENT_ID` / `QL_CLIENT_SECRET`）固定时显示「已被环境变量固定」，保存自动忽略被锁字段；
- 顶部「已配置 / 未配置」徽章；底部显示 token 状态与配置文件路径；
- 测试由宿主代发（同源 `/ql-panel/api/*`），无 CORS 问题，凭据不出本机。

宿主路由：`GET|POST /ql-panel/api/config`（读真实值+locked+ready / 保存+探测）、`POST /ql-panel/api/test`、`GET /ql-panel/api/status`。

## 自检（离线，不需要真实面板）

```bash
node tools/selftest.mjs
```

5 个用例：token 登录与刷新、GET config 真实值回填、POST config 保存即探测落盘、env 锁定字段忽略提交值、test 端点不改配置。

## 已知面板侧问题

- 青龙 2.24.0 的 `GET /open/crons/detail`（按 log_path 查询）会 500（面板侧 bug）；本插件的 `ql_task_get` 走 `GET /open/crons/{id}`，不受影响；
- 应用需在面板「系统设置 → 应用设置」勾选所需 scope（crons/envs/scripts/logs/subscriptions/dependencies），缺 scope 时对应请求 401「暂无权限」。

## 安装

```text
DSH → plugin_manager → install_bundle target=<本目录绝对路径>
```

宿主会把包加入 profile（`dsh.profile.bundles`），HMR 开启时立即生效；重启后亦常驻。版本适配：`engines.dsh >=0.3.0-rc.2 <0.5.0-0`。

## 安全边界

- 只放行青龙 OpenAPI（`/open/` 前缀），不触碰面板宿主文件系统；
- 写操作（建/删/改/运行）默认走 DSH 宿主审批策略，插件自身不做任何免审批设定；
- token 仅驻内存，不落盘；配置文件中为应用凭据，权限继承用户目录。