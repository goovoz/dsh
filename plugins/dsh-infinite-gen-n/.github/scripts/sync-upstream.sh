#!/usr/bin/env bash
# Guarded hourly upstream sync for goovoz/dsh-infinite-gen-n.
#
# Safety contract:
#   - only fetches upstream main into a private remote-tracking ref;
#   - no-op when upstream is missing, empty, unreachable, or unchanged;
#   - refuses rewritten / non-fast-forward / mass-deletion / gutted upstream trees;
#   - merges accepted commits into main, preserving fork-only commits;
#   - never force-pushes, never deletes branches/tags, never mirrors deletions.
set -Eeuo pipefail
export GIT_TERMINAL_PROMPT=0

UPSTREAM_REPO="${UPSTREAM_REPO:-Minglink/dsh-infinite-gen-n}"
UPSTREAM_BRANCH="${UPSTREAM_BRANCH:-main}"
UPSTREAM_URL="${UPSTREAM_URL:-https://github.com/${UPSTREAM_REPO}.git}"
SYNC_BRANCH="${SYNC_BRANCH:-main}"
STATE_FILE=".github/upstream-sync-state"
TRACK_REF="refs/remotes/upstream-sync/${UPSTREAM_BRANCH}"
MIN_RETAIN_PERCENT="${MIN_RETAIN_PERCENT:-60}"
MAX_DELETE_PERCENT="${MAX_DELETE_PERCENT:-30}"
MIN_BYTES_PERCENT="${MIN_BYTES_PERCENT:-50}"

say() { printf '%s\n' "$*"; }
note() { say "$*"; if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then printf '%s\n' "$*" >> "$GITHUB_STEP_SUMMARY"; fi; }
block() {
  note "❌ BLOCKED: $*"
  printf '::error title=Safe upstream sync blocked::%s\n' "$*" >&2
  exit 2
}

TMP_ERR="$(mktemp)"
trap 'rm -f "$TMP_ERR"' EXIT

# 1. Fetch upstream. A deleted/renamed/private repo or deleted branch is not an
#    instruction to erase anything: log and leave fork main untouched.
fetch_ok=0
for attempt in 1 2 3; do
  if git fetch --no-tags --quiet "$UPSTREAM_URL" "refs/heads/${UPSTREAM_BRANCH}:${TRACK_REF}" 2>"$TMP_ERR"; then
    fetch_ok=1
    break
  fi
  [ "$attempt" -eq 3 ] || sleep $((attempt * 2))
done
if [ "$fetch_ok" -ne 1 ]; then
  note "⚠️ SKIPPED: upstream ${UPSTREAM_REPO}@${UPSTREAM_BRANCH} is unavailable (deleted, renamed, private, branch removed, or network error). Fork ${SYNC_BRANCH} was NOT modified."
  sed -n '1,12p' "$TMP_ERR" >&2 || true
  exit 0
fi
if ! NEW="$(git rev-parse --verify "${TRACK_REF}^{commit}" 2>/dev/null)"; then
  note "⚠️ SKIPPED: upstream fetch returned no commit for ${UPSTREAM_BRANCH}. Fork ${SYNC_BRANCH} was NOT modified."
  exit 0
fi
if ! git cat-file -e "${NEW}^{commit}" 2>/dev/null; then
  note "⚠️ SKIPPED: fetched upstream ref is not a commit: ${NEW}. Fork ${SYNC_BRANCH} was NOT modified."
  exit 0
fi

# 2. Validate the last-synced marker and fork ancestry.
if [ ! -f "$STATE_FILE" ]; then
  block "state file ${STATE_FILE} is missing; refusing to guess a baseline"
fi
LAST="$(tr -d '[:space:]' < "$STATE_FILE")"
[[ "$LAST" =~ ^[0-9a-f]{40}$ ]] || block "state file does not contain a full 40-hex commit SHA"
if ! git cat-file -e "${LAST}^{commit}" 2>/dev/null; then
  block "last-synced commit ${LAST} is not present in this clone"
fi
if ! git merge-base --is-ancestor "$LAST" HEAD 2>/dev/null; then
  block "fork ${SYNC_BRANCH} does not contain last-synced upstream commit ${LAST}; fork history may have been rewritten"
fi
if [ "$NEW" = "$LAST" ]; then
  note "✅ UP TO DATE: ${UPSTREAM_REPO}@${UPSTREAM_BRANCH} is still ${NEW}; nothing to do."
  exit 0
fi
if ! git merge-base --is-ancestor "$LAST" "$NEW" 2>/dev/null; then
  block "upstream rewrote history or reset ${UPSTREAM_BRANCH} (last synced ${LAST} is not an ancestor of ${NEW}); refusing non-fast-forward sync"
fi

# 3. Sanity-check the candidate upstream tree before touching main.
guard_candidate() {
  local rev="$1" base_count new_count deleted_count base_bytes new_bytes p
  for p in package.json index.js client.js cordis.patch.yml lib prompts; do
    if ! git cat-file -e "${rev}:${p}" 2>/dev/null; then
      block "candidate ${rev:0:12} is missing required path: ${p}"
    fi
  done
  if ! git show "${rev}:package.json" | node -e '
    let s = "";
    process.stdin.on("data", d => s += d);
    process.stdin.on("end", () => {
      try {
        const j = JSON.parse(s);
        if (j.name !== "dsh-infinite-gen-n" || typeof j.version !== "string" || !j.version.trim()) process.exit(1);
      } catch { process.exit(1); }
    });
  '; then
    block "candidate ${rev:0:12} has an invalid package.json identity/version"
  fi
  base_count="$(git ls-tree -r --name-only "$LAST" | wc -l | tr -d ' ')"
  new_count="$(git ls-tree -r --name-only "$rev" | wc -l | tr -d ' ')"
  deleted_count="$(git diff --diff-filter=D --name-only "$LAST" "$rev" | wc -l | tr -d ' ')"
  base_bytes="$(git ls-tree -r -l "$LAST" | awk '$2 == "blob" { s += $4 } END { printf "%d", s + 0 }')"
  new_bytes="$(git ls-tree -r -l "$rev" | awk '$2 == "blob" { s += $4 } END { printf "%d", s + 0 }')"
  if [ "$new_count" -lt 1 ]; then
    block "candidate ${rev:0:12} has no tracked files"
  fi
  if [ "$base_count" -gt 0 ] && [ $((new_count * 100)) -lt $((base_count * MIN_RETAIN_PERCENT)) ]; then
    block "candidate ${rev:0:12} keeps only ${new_count}/${base_count} files (below ${MIN_RETAIN_PERCENT}% retention floor)"
  fi
  if [ "$base_count" -gt 0 ] && [ $((deleted_count * 100)) -gt $((base_count * MAX_DELETE_PERCENT)) ]; then
    block "candidate ${rev:0:12} deletes ${deleted_count}/${base_count} files (above ${MAX_DELETE_PERCENT}% deletion ceiling)"
  fi
  if [ "$base_bytes" -gt 0 ] && [ $((new_bytes * 100)) -lt $((base_bytes * MIN_BYTES_PERCENT)) ]; then
    block "candidate ${rev:0:12} retains only ${new_bytes}/${base_bytes} bytes (below ${MIN_BYTES_PERCENT}% content floor)"
  fi
  SYNC_STATS="files ${base_count}->${new_count}, deleted=${deleted_count}, bytes ${base_bytes}->${new_bytes}"
}
guard_candidate "$NEW"

# 4. Merge only. No rebase/reset/force/mirror. Fork-only commits stay in history.
MERGE_MSG="chore(sync): merge upstream ${UPSTREAM_REPO}@${NEW:0:12}"
if ! git merge --no-ff --no-commit "$NEW" >"$TMP_ERR" 2>&1; then
  git merge --abort >/dev/null 2>&1 || true
  note "❌ BLOCKED: merging ${NEW:0:12} conflicts with fork-owned commits; aborted. Fork ${SYNC_BRANCH} was NOT modified."
  sed -n '1,30p' "$TMP_ERR" >&2 || true
  exit 2
fi

# Record the upstream head in the same merge commit.
printf '%s\n' "$NEW" > "$STATE_FILE"
git add -- "$STATE_FILE"
if ! git commit -m "$MERGE_MSG" -m "Upstream-Synced-Rev: ${NEW}" >"$TMP_ERR" 2>&1; then
  git merge --abort >/dev/null 2>&1 || true
  block "failed to create merge commit; merge aborted"
fi

# 5. Ordinary non-force push. A concurrent update rejects the push; remote stays intact.
if ! git push origin "HEAD:refs/heads/${SYNC_BRANCH}" >"$TMP_ERR" 2>&1; then
  note "❌ PUSH REJECTED: origin/${SYNC_BRANCH} moved or refused the update; nothing was forced. Remote branch is unchanged; next hourly run will retry."
  sed -n '1,24p' "$TMP_ERR" >&2 || true
  exit 1
fi

SHORT_NEW="${NEW:0:12}"
note "✅ SYNCED: ${UPSTREAM_REPO}@${UPSTREAM_BRANCH} ${SHORT_NEW} merged into ${SYNC_BRANCH}. (${SYNC_STATS})"
