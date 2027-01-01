/* dsh-ql-panel 侧边栏面板（web 半区）：青龙面板地址 / Client ID / Client Secret 设置 + 连通测试。
   v1.1.0：locked 环境变量锁定标记、保存即探测（服务端单次返回）、ready 状态。
   与宿主半区经同源 /ql-panel/api/* 通信，凭据不出本机。 */
(() => {
  try {
    window.__ModuleLoader__.load({
      id: "dsh-ql-panel",
      factory: (require) => {
        var react = require("react");
        var el = react.createElement;
        var useState = react.useState;
        var useEffect = react.useEffect;
        var useCallback = react.useCallback;

        var PANEL_ID = "ql-panel-view";
        var TAB_LABEL = "青龙面板";
        var API = "/ql-panel/api";
        var ENV_NAMES = { url: "QL_URL", clientId: "QL_CLIENT_ID", clientSecret: "QL_CLIENT_SECRET" };

        var S = {
          wrap: { display: "flex", flexDirection: "column", gap: 14, padding: 18, height: "100%", overflow: "auto", boxSizing: "border-box", fontFamily: "inherit", fontSize: 13.5, color: "var(--dsw-alias-label-primary, #1f2328)" },
          card: { border: "1px solid var(--dsw-alias-border-l1, #d0d7de)", borderRadius: 12, padding: 16, background: "var(--dsw-alias-bg-layer-1, #ffffff)" },
          h1: { margin: "0 0 2px", fontSize: 16, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 },
          badge: { fontSize: 11.5, padding: "2px 8px", borderRadius: 999, border: "1px solid var(--dsw-alias-state-success-primary, #16a34a)", color: "var(--dsw-alias-state-success-primary, #16a34a)", background: "rgba(34,197,94,0.10)", fontWeight: 600 },
          badgeOff: { fontSize: 11.5, padding: "2px 8px", borderRadius: 999, border: "1px solid var(--dsw-alias-border-l2, #8b949e)", color: "var(--dsw-alias-label-secondary, #57606a)" },
          sub: { margin: 0, fontSize: 12.5, color: "var(--dsw-alias-label-secondary, #57606a)", lineHeight: 1.55 },
          label: { display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 13, fontWeight: 500, color: "var(--dsw-alias-label-primary, #1f2328)", margin: "10px 0 4px" },
          lockHint: { fontSize: 11.5, fontWeight: 400, color: "var(--dsw-alias-state-warn-primary, #9a6700)" },
          input: { width: "100%", boxSizing: "border-box", padding: "8px 10px", borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #8b949e)", background: "var(--dsw-alias-bg-layer-2, #f6f8fa)", color: "var(--dsw-alias-label-primary, #1f2328)", fontSize: 14, fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", outline: "none" },
          inputLocked: { color: "var(--dsw-alias-label-secondary, #57606a)", opacity: 0.75, cursor: "not-allowed" },
          row: { display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" },
          btn: { padding: "8px 14px", borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #8b949e)", background: "var(--dsw-alias-bg-layer-2, #f6f8fa)", color: "var(--dsw-alias-label-primary, #1f2328)", fontSize: 13.5, fontWeight: 500, cursor: "pointer" },
          btnDisabled: { opacity: 0.55, cursor: "not-allowed" },
          btnPrimary: { background: "var(--dsw-alias-brand-primary, #2563eb)", borderColor: "var(--dsw-alias-brand-primary, #2563eb)", color: "#ffffff" },
          status: { marginTop: 12, padding: "10px 12px", borderRadius: 8, fontSize: 13, lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-all" },
          ok: { background: "rgba(34,197,94,0.12)", border: "1px solid var(--dsw-alias-state-success-primary, #16a34a)", color: "var(--dsw-alias-state-success-primary, #15803d)" },
          fail: { background: "rgba(239,68,68,0.10)", border: "1px solid var(--dsw-alias-state-error-primary, #dc2626)", color: "var(--dsw-alias-state-error-primary, #b91c1c)" },
          busy: { background: "rgba(37,99,235,0.10)", border: "1px solid var(--dsw-alias-brand-primary, #2563eb)", color: "var(--dsw-alias-brand-primary, #1d4ed8)" },
          mono: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: 12, color: "var(--dsw-alias-label-secondary, #57606a)", marginTop: 8, whiteSpace: "pre-wrap", wordBreak: "break-all" },
        };

        function fmtExp(sec) {
          if (!sec) return "—";
          try { return new Date(sec * 1000).toLocaleString(); } catch { return String(sec); }
        }

        function fmtRemain(sec) {
          var ms = sec * 1000 - Date.now();
          if (!(ms > 0)) return "，已过期";
          var day = Math.floor(ms / 86400000);
          var hour = Math.floor((ms % 86400000) / 3600000);
          if (day >= 1) return "，剩余 " + day + " 天 " + hour + " 小时";
          var min = Math.max(1, Math.floor(ms / 60000));
          return "，剩余 " + min + " 分钟";
        }

        async function api(path, opts) {
          var r = await fetch(API + path, Object.assign({ headers: { "content-type": "application/json" } }, opts || {}));
          var j = null;
          try { j = await r.json(); } catch { j = { ok: false, error: "HTTP " + r.status }; }
          if (!r.ok && j && !j.error) j.error = "HTTP " + r.status;
          return j;
        }

        function StatusLine(props) {
          var st = props.st;
          if (!st || st.kind === "idle") return null;
          var cls = st.kind === "ok" ? S.ok : st.kind === "fail" ? S.fail : S.busy;
          return el("div", { style: Object.assign({}, S.status, cls) }, st.text);
        }

        function Field(props) {
          var locked = props.locked;
          return el("div", null,
            el("label", { style: S.label },
              el("span", null, props.title),
              locked ? el("span", { style: S.lockHint }, "已被环境变量固定（" + ENV_NAMES[props.name] + "）") : null,
            ),
            el("input", {
              style: locked ? Object.assign({}, S.input, S.inputLocked) : S.input,
              type: props.secret ? "password" : "text",
              value: props.value,
              placeholder: props.placeholder,
              disabled: locked,
              onChange: function (e) { props.onChange(e.target.value); },
            }),
          );
        }

        function QlPanel() {
          var cfgState = useState({ url: "", clientId: "", clientSecret: "" });
          var lockState = useState({ url: false, clientId: false, clientSecret: false });
          var stState = useState(null);
          var busyState = useState(false);
          var tokState = useState(null);
          var metaState = useState({ configFile: "", ready: false });
          var cfg = cfgState[0], setCfg = cfgState[1];
          var locked = lockState[0], setLocked = lockState[1];
          var st = stState[0], setSt = stState[1];
          var busy = busyState[0], setBusy = busyState[1];
          var token = tokState[0], setTok = tokState[1];
          var meta = metaState[0], setMeta = metaState[1];

          var refresh = useCallback(function () {
            api("/config").then(function (j) {
              if (j && j.ok && j.config) {
                setCfg({ url: j.config.url || "", clientId: j.config.clientId || "", clientSecret: j.config.clientSecret || "" });
                setLocked(j.locked || { url: false, clientId: false, clientSecret: false });
                setMeta({ configFile: j.configFile || "", ready: Boolean(j.ready) });
              }
            }).catch(function (e) { setSt({ kind: "fail", text: "读取配置失败: " + e }); });
            api("/status").then(function (j) { if (j && j.ok) setTok(j); }).catch(function () {});
          }, []);
          useEffect(refresh, [refresh]);

          var applyProbe = useCallback(function (pr) {
            if (pr && pr.ok) {
              setSt({ kind: "ok", text: "✔ 连接成功\n耗时: " + pr.ms + " ms\ntoken 有效期至: " + fmtExp(pr.expiration) + "\n任务接口: " + (pr.cronsReachable ? "可达" : "不可达（可能缺 crons 权限）") });
            } else {
              setSt({ kind: "fail", text: "✘ 连接失败\n" + ((pr && pr.message) || "未知错误") });
            }
          }, []);

          var doSave = useCallback(function () {
            if (!/^https?:\/\//.test((cfg.url || "").trim())) { setSt({ kind: "fail", text: "✘ 面板地址需以 http:// 或 https:// 开头" }); return; }
            if (!cfg.clientId.trim() || !cfg.clientSecret.trim()) { setSt({ kind: "fail", text: "✘ Client ID 与 Client Secret 不能为空" }); return; }
            setBusy(true); setSt({ kind: "busy", text: "正在保存并连接 " + cfg.url + " …" });
            api("/config", { method: "POST", body: JSON.stringify(cfg) }).then(function (j) {
              if (j && j.ok) {
                setCfg({ url: j.config.url, clientId: j.config.clientId, clientSecret: j.config.clientSecret });
                setLocked(j.locked || {});
                setMeta({ configFile: j.configFile || meta.configFile, ready: Boolean(j.ready) });
                applyProbe(j.probe);
              } else {
                setSt({ kind: "fail", text: "✘ 保存失败: " + ((j && j.error) || "未知错误") });
              }
              return api("/status");
            }).then(function (j) { if (j && j.ok) setTok(j); setBusy(false); }).catch(function (e) {
              setBusy(false); setSt({ kind: "fail", text: "✘ 保存异常: " + e });
            });
          }, [cfg, meta, applyProbe]);

          var doTest = useCallback(function () {
            setBusy(true); setSt({ kind: "busy", text: "正在连接 " + cfg.url + " …" });
            api("/test", { method: "POST" }).then(function (j) {
              applyProbe(j);
              return api("/status");
            }).then(function (j) { if (j && j.ok) setTok(j); setBusy(false); }).catch(function (e) {
              setBusy(false); setSt({ kind: "fail", text: "✘ 请求异常: " + e });
            });
          }, [cfg, applyProbe]);

          return el("div", { style: S.wrap },
            el("div", { style: S.card },
              el("h1", { style: S.h1 },
                "青龙面板",
                el("span", { style: meta.ready ? S.badge : S.badgeOff }, meta.ready ? "已配置" : "未配置"),
              ),
              el("p", { style: S.sub }, "设置面板地址与应用凭据；保存后立即生效并探测连通，模型工具与面板共用同一配置。"),

              el(Field, { name: "url", title: "面板地址（IP + 端口）", value: cfg.url, locked: locked.url, placeholder: "http://172.20.0.9:5700", onChange: function (v) { setCfg(Object.assign({}, cfg, { url: v })); } }),
              el(Field, { name: "clientId", title: "Client ID", value: cfg.clientId, locked: locked.clientId, placeholder: "面板「应用设置」中的 Client ID", onChange: function (v) { setCfg(Object.assign({}, cfg, { clientId: v })); } }),
              el(Field, { name: "clientSecret", title: "Client Secret", value: cfg.clientSecret, locked: locked.clientSecret, secret: true, placeholder: "面板「应用设置」中的 Client Secret", onChange: function (v) { setCfg(Object.assign({}, cfg, { clientSecret: v })); } }),

              el("div", { style: S.row },
                el("button", { style: Object.assign({}, S.btn, S.btnPrimary, busy ? S.btnDisabled : null), disabled: busy, onClick: doSave }, busy ? "处理中…" : "保存并测试"),
                el("button", { style: Object.assign({}, S.btn, busy ? S.btnDisabled : null), disabled: busy, onClick: doTest }, "测试连接"),
                el("button", { style: Object.assign({}, S.btn, busy ? S.btnDisabled : null), disabled: busy, onClick: refresh }, "重新加载"),
              ),

              el(StatusLine, { st: st }),

              el("div", { style: S.mono },
                "token: " + (token && token.hasToken ? "已持有（有效期至 " + fmtExp(token.expiration) + fmtRemain(token.expiration) + "）" : "未获取") +
                (token && token.url ? "\n面板: " + token.url : "") +
                (meta.configFile ? "\n配置文件: " + meta.configFile : "")
              ),
            ),
          );
        }

        function apply(ctx) {
          try {
            ctx.slots.inject("sidebar.panellist", function () {
              return ctx.slots.register(
                { name: "sidebar.panellist", id: PANEL_ID, order: 56, label: function () { return TAB_LABEL; } },
                function () {
                  return el("svg", { width: 16, height: 16, viewBox: "0 0 16 16", fill: "currentColor" },
                    el("path", { d: "M1.5 2h13v3.2h-1.4V3.4H8.7v9.2h2.6V14H4.7v-1.4h2.6V3.4H2.9v1.8H1.5V2z" }),
                    el("path", { d: "M10.6 6h3.9v1.4h-2.5v4.2h2.5V13h-3.9V6z" })
                  );
                }
              );
            });
          } catch (e) { try { console.warn("[ql-panel] sidebar slot:", e); } catch {} }
          try {
            ctx.slots.inject("main", function () {
              return ctx.slots.register({ name: "main", key: PANEL_ID }, function (props) {
                return el(QlPanel, props);
              });
            });
          } catch (e) { try { console.warn("[ql-panel] main slot:", e); } catch {} }
        }

        var module = { exports: {} };
        var exports = module.exports;
        Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

        exports.name = "dsh-ql-panel";
        exports.inject = ["slots"];
        exports.apply = apply;
        return module.exports;
      },
    });
  } catch (e) {
    try { console.error("[ql-panel] client load failed:", e); } catch {}
  }
})();
