#!/usr/bin/env bash
# 容器入口：校验并规范化 PUBLIC_HOST -> 装 extras ->（可选）装插件 -> 起 gateway -> 守护 dsh web
set -uo pipefail

PROFILE="${DSH_PROFILE_NAME:-web}"
export PROFILE
export PROFILE_DIR="${DSH_HOME}/profiles/${PROFILE}"
# 插件 v2.9.0 的 preset-rows.js 用这两个变量判定可选工具包是否真的可加载：
#   document / cordis / schedule 在镜像全局安装里（0.3.0 起 tool-office 已移除，由 tool-document 取代）。
# dsh CLI 自己不导出它们，这里补上；否则可选行会被误判为缺包而 disabled。
export DSH_PROFILE_DIR="${PROFILE_DIR}"
export DSH_INSTALL_DIR="${DSH_INSTALL_DIR:-/usr/local/lib/node_modules/@deepseek-ai/dsh}"
mkdir -p "${DSH_HOME}" "${DSH_WORKSPACE}" /run/dsh

PORT="${DSH_PORT:-8899}"
PLACEHOLDER='192.168.1.1'

hint_ips() {
  echo "  提示：PUBLIC_HOST 必须是宿主机上、浏览器能访问到的地址（host[:port]）。"
  local gw
  gw="$(ip route 2>/dev/null | awk '/^default/{print $3; exit}')"
  [ -n "${gw}" ] && echo "    - 容器默认网关（宿主机在 docker 网桥上的地址，仅作参考）: http://${gw}:${PORT}/"
  echo "    - 宿主机局域网 IP：在宿主机执行 ip addr / ifconfig 查，再填 http://<IP>:${PORT}/"
  echo "    - 走反代/域名时填域名（可带 scheme）：app.example.com 或 https://app.example.com"
  echo "    - 本机自测：PUBLIC_HOST=127.0.0.1:${PORT} DSH_ALLOW_LOOPBACK=1 make up"
}

fail() {
  echo "[entrypoint] ✗ PUBLIC_HOST 未正确设置：$1" >&2
  echo "[entrypoint]   PUBLIC_HOST 必须等于浏览器实际访问的 host[:port]，例如 192.168.1.10:${PORT} 或 app.example.com" >&2
  hint_ips >&2
  # 配合 restart: unless-stopped：先停一会儿再退出，避免 1 秒一次的重启 + 日志刷屏。
  # DSH_CONFIG_HOLD=0 时保持原来的「立刻 exit 64」行为（CI 的就地校验依赖它）。
  if [ "${DSH_CONFIG_HOLD:-0}" = "1" ]; then
    echo "[entrypoint] 5 分钟后重试；改好配置后执行: docker compose up -d --force-recreate" >&2
    sleep 300
  fi
  exit 64
}

# 规范化：允许 https://host:port/ 这种完整 URL，拆成 scheme + host[:port]
RAW_HOST="${PUBLIC_HOST:-}"
SCHEME='http'
case "${RAW_HOST}" in
  https://*) SCHEME='https'; RAW_HOST="${RAW_HOST#https://}" ;;
  http://*)  SCHEME='http';  RAW_HOST="${RAW_HOST#http://}" ;;
esac
RAW_HOST="${RAW_HOST%%/*}"
PUBLIC_HOST="${RAW_HOST}"

case "${PUBLIC_HOST}" in
  '') fail "为空（required）" ;;
  ${PLACEHOLDER}|${PLACEHOLDER}:*) fail "还是占位默认值 ${PUBLIC_HOST}（占位地址永远不接受，请换成宿主机 IP 或域名；本机自测用 127.0.0.1:${PORT} 并设 DSH_ALLOW_LOOPBACK=1）" ;;
  127.*|localhost|localhost:*|0.0.0.0|0.0.0.0:*|'[::1]'|'[::1]':*)
    if [ "${DSH_ALLOW_LOOPBACK:-0}" = "1" ]; then
      echo "[entrypoint] ⚠ PUBLIC_HOST=${PUBLIC_HOST} 是回环地址（DSH_ALLOW_LOOPBACK=1 已放行，仅本机可用）"
    else
      fail "是回环地址 ${PUBLIC_HOST}，其它机器访问不到"
    fi
    ;;
esac

PUBLIC_URL="${SCHEME}://${PUBLIC_HOST}/"
INTERNAL_AUTHORITY="${DSH_INTERNAL_AUTHORITY:-${PUBLIC_HOST}}"
export INTERNAL_AUTHORITY

echo "[entrypoint] dsh $(dsh --version 2>/dev/null | head -1) | home=${DSH_HOME} | profile=${PROFILE} | 访问地址=${PUBLIC_URL}"

# 先把网关起来：首次启动要装 extras/插件的几十个依赖（几分钟），
# 这期间容器若能通过 healthcheck，编排器（1Panel / compose）就不会把它当成启动失败。
# 网关此时会把 / 302 到 dsh 的 token 页，dsh 起来之前访问会短暂 502，属正常。
node /opt/dsh/gateway.mjs &
GATEWAY_PID=$!
trap 'kill -TERM "${GATEWAY_PID}" 2>/dev/null' EXIT

if [ "${DSH_EXTRAS:-1}" = "1" ]; then
  /opt/dsh/scripts/install-extras.sh || echo "[entrypoint] extras 安装失败（继续启动）"
fi

# DSH_PLUGINS: all | 1 | 逗号列表 = 安装；none | 0 | 空 = 跳过
case "$(printf '%s' "${DSH_PLUGINS:-0}" | tr 'A-Z' 'a-z')" in
  0|none|'')
    echo "[entrypoint] 第三方插件未启用（DSH_PLUGINS=${DSH_PLUGINS:-0}）" ;;
  *)
    echo "[entrypoint] 第三方插件: ${DSH_PLUGINS}"
    /opt/dsh/scripts/install-plugins.sh || echo "[entrypoint] 插件安装失败（继续启动）" ;;
esac

/opt/dsh/scripts/profile-version-guard.sh || echo "[entrypoint] profile 版本检查失败（继续启动）"
# 首次启动先初始化 profile（dsh plugin list 会按模板落地 profiles/<name>/，含 cordis.patch.yml）
if [ ! -f "${PROFILE_DIR}/package.json" ]; then
  echo "[entrypoint] 初始化 profile ${PROFILE}"
  dsh plugin --profile "${PROFILE}" list >/dev/null 2>&1 || true
fi

# 破甲补丁：web/Linux 下 dsh 跑的是镜像里的全局安装，插件默认只扫 profile，
# 这里在启动前把补丁幂等应用到全局 base（+ profile base），否则 48 条补丁一直是 pending。
if [ "${DSH_ARMOR_AUTOAPPLY:-1}" = "1" ] && [ -d /opt/plugins/dsh-infinite-gen-n ]; then
  node /opt/dsh/scripts/armor-boot-apply.mjs || echo "[entrypoint] 破甲补丁应用失败（继续启动）"
fi
# 清理已退役插件残留的 profile 行（dsh-armor-gen5 的 preset-armor 会与 gen-n 抢同名预设）
/opt/dsh/scripts/prune-retired-rows.sh || echo "[entrypoint] 清理退役 profile 行失败（继续启动）"

# 模型图片输入能力（幂等）：模型没声明 input 时 DSH 认为它只收文本，发图会被拒
/opt/dsh/scripts/enable-vision.sh || echo "[entrypoint] vision 补丁失败（继续启动）"

mkdir -p "${DSH_HOME}/logs"
# 连续快速崩溃时退避，避免日志洪泛与 CPU 打满
BACKOFF=3
while true; do
  STARTED_AT=$(date +%s)
  # profile 可能是本次启动才创建的，每轮再补一次（幂等、开销很小）
  /opt/dsh/scripts/enable-vision.sh >/dev/null 2>&1 || true
  echo "[entrypoint] starting: dsh --profile ${PROFILE} --host 127.0.0.1 --port ${DSH_WEB_PORT} --public-url ${PUBLIC_URL} --trusted-host ${INTERNAL_AUTHORITY}"
  dsh --profile "${PROFILE}" \
      --host 127.0.0.1 \
      --port "${DSH_WEB_PORT:-3080}" \
      --no-open \
      --public-url "${PUBLIC_URL}" \
      --trusted-host "${INTERNAL_AUTHORITY}" "${INTERNAL_AUTHORITY%%:*}" "${PUBLIC_HOST}" "${PUBLIC_HOST%%:*}" 127.0.0.1 "127.0.0.1:${DSH_WEB_PORT:-3080}" \
      2>&1 | tee -a "${DSH_HOME}/logs/dsh.log" | node /opt/dsh/capture.mjs
  code=${PIPESTATUS[0]}
  RAN_FOR=$(( $(date +%s) - STARTED_AT ))
  if [ "${RAN_FOR}" -ge 60 ]; then BACKOFF=3; fi
  echo "[entrypoint] dsh exited (code=${code}, ran ${RAN_FOR}s); restarting in ${BACKOFF}s"
  rm -f /run/dsh/launch-token
  sleep "${BACKOFF}"
  BACKOFF=$(( BACKOFF * 2 > 60 ? 60 : BACKOFF * 2 ))
done
