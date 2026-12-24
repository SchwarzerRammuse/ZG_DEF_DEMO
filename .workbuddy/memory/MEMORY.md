# 项目指令 · GTAZG_DEMO（守护盐都）

## 协作流程约定

### 写入即提交（2026-12-24 用户明确要求）
评审正文写入 `workbuddy/` 后**立即提交并推送 GitHub**，不要再等用户二次确认。
- 适用范围：评审意见、复核意见、指导文件、进度主文件、README 索引、工作日志
- 不适用：用户明确说"先给我看看"的草稿
- 提交内容一次打包：评审正文 + `workbuddy/进度主文件.md` 新条目 + `workbuddy/README.md` 评审索引（含"已有 N 轮"计数）+ `.workbuddy/memory/YYYY-MM-DD.md` 当日日志
- 推送前必须确认 `git branch --show-current` 为 `main`（2026-12-24 起项目为单分支）

### 评审流程
1. 独立核验，不采信汇报数字（解码数据自建复算、实跑门禁、逐个 `git show`）
2. 评审正文先在对话里给用户看结论摘要
3. 用户说"写入" → 写入 + 提交 + 推送 + 同步在线资料库（一次做完，不分步等确认）

### 同步在线资料库
- 主文件节点 `R19F732FxRdJVdojhEwuWg`（个人空间 `yLX7B8BQY18UfTrvwLD6AX`）
- 先比对在线 `contentVersion` 与本地文件时间，**条目双向核对**（防单边缺失），以较新者为基底整篇覆盖上传
- **不要整篇回写覆盖本地**：从在线取回的内容会带入 `****` 转义残留与列表项多余空行。正确做法是以 `git show main:workbuddy/进度主文件.md` 为基底、只追加本轮段落

### 双 session 交替工作（2026-12-24 21:22 用户告知）
- 有另一个 workbuddy 同为评审角色，两个 session 会交替；共享 `.workbuddy/memory/` 与 git 是唯一交接面。
- **每次接入先做四件事**：`git status -sb` + `git log --oneline -10`（确认 main、干净、与 origin 同点）→ 读当日日志最后一条与 `进度主文件.md` 末尾 → 读 `下一步开发计划.md` 最新「进度更新」→ `git log` 看是否有未评审的新提交。
- **动手前先确认没有另一 session 正在写同一份产物**（评审轮次号连续递增：下一个是 R10；写 `reviews/评审意见_..._R10.md` 前先 `git pull --rebase` 看是否已被占用）。
- 每次收尾必须写日志（含产物、提交 hash、待办），另一 session 只能靠这些文件接续。

## 取证注意事项（踩过的坑）

- **`git ls-files | grep 中文` 会漏匹配**：`core.quotepath=true` 把中文路径转八进制。必须用 `git -c core.quotepath=false ls-files` 或 node 读
- **`check-ground.mjs` 必须带 `--out <临时路径>`**：否则会覆盖 tracked 的 `tools/ground-result.json`
- **地形复算必须用对角线三角剖分**（`game.js:51`：`u+v<=1` 走 a-b-c，否则 b-d-c）。用双线性插值同一座桥会差 8.5 m
- **perf 基线必须写明来源**：冻结基线是 `zigong-game/baseline/v382/perf-result.json`。`bc5d7ac` 那类临时测量不能当基线；冻结基线自身带 `FAIL bootMs 10391>10000`（后被降级 WARN），"基线"一词在两口径间漂移
- **判"噪声还是真退化"先看有几个机位 p50 变**：p50 落在 144 Hz vsync 量子（6.944 ms）整数倍上。全局负载会打多个机位，只打一个就是真退化
- **"门禁 GATE OK" ≠ 问题解决**：白名单把 FAIL 变 OK 是挂账。核验地标门禁必须先数"实际计入口径的对象数"（`check-ground.mjs:154` 的 `if (!pl && !manual && worst > lmWorst)` 会让有台基/manual 的地标静默退出 1.5 m 口径）

## 长期遗留（截至 2026-12-24）

- `tag v3.8.2-legacy` = `7a5b080` 指向 docs 提交，不是 V3.8.2 末次代码提交 `86b6cb9`（连续多轮未修）
- `bridge-whitelist.json` 3 条 hump 桥挂账中，游戏内主跨仍被埋 −9.13 / −9.02 / −7.83 m
- caideng 彩灯公园 manual 地标高差 25.39 m，与 spawn 机位 perf FAIL 是同一病灶
