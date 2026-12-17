# 上游自动同步（安全版）

- 工作流：`.github/workflows/sync-upstream.yml`，每小时的第 17 分钟运行，也可手动 `workflow_dispatch`。
- 同步目标：只同步上游 `Minglink/dsh-infinite-gen-n` 的 `main` 到本 fork 的 `main`，不碰其他分支和标签。
- 方式：只做普通三方合并，保留 fork 自己的提交；**从不 force push、不 reset --hard、不 mirror、不删除任何分支或标签**。

## 保护规则

1. 上游仓库被删除、改私密、改路径或 `main` 分支消失/抓取失败：本次直接跳过（退出码 0），fork 完全不动。
2. 上游历史被强推改写、分支被回退、或新提交与上次同步点没有祖先关系：拒绝同步并标红，fork 完全不动。
3. 新上游树缺少核心文件（`package.json`、`index.js`、`client.js`、`cordis.patch.yml`、`lib`、`prompts`）、`package.json` 身份/版本非法：拒绝。
4. 新上游相对上次同步点保留文件数低于 60%、删除文件数超过 30%、或总内容大小低于 50%：拒绝。
5. 上游改动与 fork 自有文件冲突：中止合并（`git merge --abort`），不推送、不留下冲突标记。
6. 推送是普通非强制 push；若远端在此期间被别人更新而被拒，不改写历史，下一小时重试。

## 状态与恢复

`.github/upstream-sync-state` 保存最近一次成功合并的上游 commit SHA。正常同步时它与合并提交一起更新。
若上游进行了合法的大重构而触发保护：先人工核对上游内容，再手动合并并更新该文件为已合并的上游 SHA。
若上游换库/改名，需要修改 workflow 里的 `UPSTREAM_REPO`（或手动 dispatch 时由仓库变量指定前请先改 env）后重新触发。
