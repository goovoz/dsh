#!/usr/bin/env bash
# dsh-infinite-gen-n 安装后置（web profile）：
#  1) 补回被上游 package.json#files 过滤掉的文件（index.js 需要 lib/host-patch/core.js）；
#  2) 预设行依赖：v2.9.0 起 preset-rows.js 自己判定可选包（office/document/cordis/schedule），能解析才启用、缺了只是 disabled。
#     这里只把「启用行」需要的包从镜像全局安装软链进 profile，不再对已下架的 dsh-tool-office 联网补装
#     （registry 上它只到 0.2.2-rc.x，装不进 0.3.0；0.3.0 的文档工具是 dsh-tool-document，镜像已内置）；
#  3) 只补装「启用但缺失」的包；过滤仍然解析不到的启用行（disabled 行原样保留，幂等）。
set -uo pipefail
PROFILE_DIR=${PROFILE_DIR:?需要 PROFILE_DIR}
PROFILE=${PROFILE:-web}
PLUGIN_DIR=${PLUGIN_DIR:-/opt/plugins/dsh-infinite-gen-n}
export DSH_PROFILE_DIR="$PROFILE_DIR"
export DSH_INSTALL_DIR="${DSH_INSTALL_DIR:-/usr/local/lib/node_modules/@deepseek-ai/dsh}"
name=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['name'])" "$PLUGIN_DIR/package.json" 2>/dev/null || basename "$PLUGIN_DIR")
target="$PROFILE_DIR/node_modules/$name"
if [ ! -d "$target" ]; then echo "[gen-n] 找不到安装副本 $target" >&2; exit 1; fi

# ---- 1) 完整源码覆盖（补 lib/ 等被 files 过滤掉的文件）
cp -a "$PLUGIN_DIR/." "$target/"
echo "[gen-n] 已补全安装副本：$target"

# ---- 2) 预设行依赖：先求值 preset-rows.js，拿到启用行真正需要的包
GLOBAL_NM=/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules
DEST_NM="$PROFILE_DIR/node_modules"
mkdir -p "$DEST_NM/@deepseek-ai"
# 清掉旧版补装失败/升级残留的悬空软链（例如 dsh-tool-office：0.3.0 已从镜像移除）
for l in "$DEST_NM"/@deepseek-ai/*; do
  [ -L "$l" ] && [ ! -e "$l" ] && rm -f "$l"
done
cat > /tmp/gen-n-needs.mjs <<'JS'
import { createRequire } from 'node:module'
const file = process.argv[2]
const mod = await import(new URL('file://' + file).href + '?v=' + Date.now())
const rows = Array.isArray(mod.ROWS) ? mod.ROWS : []
const SELF = 'dsh-infinite-gen-n'
const needs = new Set(); const optionalOff = new Set()
for (const row of rows) {
  const name = row && row.name
  if (!name || String(name).startsWith('cordis:')) continue
  const pkg = name.startsWith('@') ? name.split('/').slice(0, 2).join('/') : name.split('/')[0]
  if (pkg === SELF || pkg === 'dsh-infinite-gen-n') continue
  if (!pkg.startsWith('@deepseek-ai/')) continue
  if (row.disabled) { optionalOff.add(pkg); continue }
  needs.add(pkg)
}
console.log(JSON.stringify({ needs: [...needs], optionalOff: [...optionalOff] }))
JS
needs_tsv=$(cd "$target" && node /tmp/gen-n-needs.mjs "$target/preset-rows.js" 2>/dev/null || true)
pick() { printf '%s' "$needs_tsv" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s)['$1'].join(' '))}catch{console.log('')}})"; }
needs=$(pick needs)
optional_off=$(pick optionalOff)
[ -z "$optional_off" ] || echo "[gen-n] 可选行保持 disabled（平台专属或宿主未内置，如 0.3.0 已移除的 dsh-tool-office）：$optional_off"
# 2a) 软链镜像全局包里已有、且启用行需要的包（比联网安装快两个数量级；版本与核心一致）
linked=0
for pkg in $needs; do
  if (cd "$target" && node --input-type=module -e "import('$pkg').then(()=>process.exit(0),()=>process.exit(1))" >/dev/null 2>&1); then continue; fi
  base=${pkg#@deepseek-ai/}
  src="$GLOBAL_NM/@deepseek-ai/$base"
  dst="$DEST_NM/@deepseek-ai/$base"
  [ -d "$src" ] || continue
  rm -rf "$dst" 2>/dev/null
  ln -s "$src" "$dst" 2>/dev/null && linked=$((linked+1))
done
[ "$linked" = 0 ] || echo "[gen-n] 已软链 $linked 个预设依赖（来自镜像内置包，无需联网安装）"
missing=""
for pkg in $needs; do
  if (cd "$target" && node --input-type=module -e "import('$pkg').then(()=>process.exit(0),()=>process.exit(1))" >/dev/null 2>&1); then continue; fi
  missing="$missing $pkg"
done
if [ -n "$missing" ]; then
  dsh_v=$(dsh --version 2>/dev/null | tail -1)
  installed=0; failed=0
  for pkg in $missing; do
    resolved=$(node /opt/dsh/scripts/resolve-extras.mjs "$pkg" "$dsh_v" 2>/dev/null || true)
    ver=${resolved%% *}
    if [ -z "$ver" ]; then echo "[gen-n] 跳过 $pkg（无可用版本）"; continue; fi
    if dsh plugin --profile "$PROFILE" add "$pkg@$ver" >/dev/null 2>&1; then
      echo "[gen-n] 补装预设依赖 $pkg@$ver"; installed=$((installed+1))
    else
      echo "[gen-n] 补装失败 $pkg@$ver"; failed=$((failed+1))
    fi
  done
  echo "[gen-n] 预设依赖：补装 ${installed} 个，失败 ${failed} 个"
else
  echo "[gen-n] 预设依赖已齐（启用行 $(( $(printf '%s\n' $needs | wc -l) )) 个包）"
fi

# ---- 3) 过滤加载不到的 preset 行（只处理启用行；disabled 是插件自己判定的可选包缺位，原样保留）
cat > /tmp/gen-n-filter.mjs <<'JS'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const file = process.argv[2]
const requireFrom = createRequire(file)
const mod = await import(new URL('file://' + file).href + '?v=' + Date.now())
const rows = Array.isArray(mod.ROWS) ? mod.ROWS : []
const SELF = 'dsh-infinite-gen-n'
const keep = []; const dropped = []
for (const row of rows) {
  const rowName = row && row.name
  if (!rowName || String(rowName).startsWith('cordis:')) { keep.push(row); continue }
  if (row.disabled === true) { keep.push(row); continue }
  if (rowName === SELF) { keep.push(row); continue }
  try { requireFrom.resolve(rowName); keep.push(row) } catch { dropped.push(rowName) }
}
if (dropped.length) {
  fs.writeFileSync(file, 'export const ROWS = ' + JSON.stringify(keep, null, 2) + '\n')
}
console.log(JSON.stringify({ kept: keep.length, dropped }))
JS
# createRequire 以 preset-rows.js 为基准解析，与 cwd 无关
filtered=$(cd "$target" && node /tmp/gen-n-filter.mjs "$target/preset-rows.js" 2>/dev/null || true)
echo "[gen-n] preset 行过滤：${filtered:-skipped}"
# 期望行数用 node 求值（preset-rows.js 里 Windows 专属行在 Linux 上不导出，静态 grep 会多算）
src_enabled=$(cd "$target" && node -e "import('./preset-rows.js').then(m=>console.log((m.ROWS||[]).filter(r=>r&&r.name&&r.disabled!==true).length)).catch(()=>console.log(0))" 2>/dev/null)
kept_rows=$(printf '%s' "$filtered" | sed -n 's/.*"kept":\([0-9]\+\).*/\1/p')
if [ -n "$kept_rows" ] && [ -n "$src_enabled" ] && [ "$src_enabled" != "0" ] && [ "$kept_rows" -lt "$src_enabled" ]; then
  echo "[gen-n] 警告：启用行只保留 $kept_rows / 有效 $src_enabled，可能有必需依赖缺失" >&2
fi
exit 0

