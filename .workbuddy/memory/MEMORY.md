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
- **主文件节点 `JWRpxzTTWGeULRnUqiA5sL`**（2026-12-24 22:20 起，当前账号 Nacht 个人空间 `yYr47YOYYV0s6g5RB5p9fn`，链接 https://www.workbuddy.cn/space/d/JWRpxzTTWGeULRnUqiA5sL ，已含 R10）
- 旧节点 `R19F732FxRdJVdojhEwuWg`（个人空间 `yLX7B8BQY18UfTrvwLD6AX`）属账号 **deck**（uid `eb1912a2-7b57-4e73-aeae-711694219960`），当前账号 myRole=`invalid`，读写均 `12607 permission denied`，自己也改不了协作者；除非用户在 deck 账号下授权，否则不再同步旧节点
- **已在 `workbuddy/进度主文件.md` 顶部与 `workbuddy/README.md` §4-4 留 ⚠️ 给 deck 上线后看**：二选一——① 把 Nacht（uid `72251c4e-c485-4f07-a244-83dd72acb9da`）加为旧节点协作者后把 R10+ 补回旧节点；② 统一改用新节点 `JWRpxzTTWGeULRnUqiA5sL`；并先在 MEMORY.md 本节登记决定（2026-12-24 22:30 用户要求注明）
- 先比对在线 `contentVersion` 与本地文件时间，**条目双向核对**（防单边缺失），以较新者为基底整篇覆盖上传
- **不要整篇回写覆盖本地**：从在线取回的内容会带入 `****` 转义残留与列表项多余空行。正确做法是以 `git show main:workbuddy/进度主文件.md` 为基底、只追加本轮段落

### 双 session 交替工作（2026-12-24 21:22 用户告知）
- 有另一个 workbuddy 同为评审角色，两个 session 会交替；共享 `.workbuddy/memory/` 与 git 是唯一交接面。
- **每次接入先做四件事**：`git status -sb` + `git log --oneline -10`（确认 main、干净、与 origin 同点）→ 读当日日志最后一条与 `进度主文件.md` 末尾 → 读 `下一步开发计划.md` 最新「进度更新」→ `git log` 看是否有未评审的新提交。
- **动手前先确认没有另一 session 正在写同一份产物**（评审轮次号连续递增：下一个是 R12；写 `reviews/评审意见_..._R12.md` 前先 `git pull --rebase` 看是否已被占用）。
- 每次收尾必须写日志（含产物、提交 hash、待办），另一 session 只能靠这些文件接续。

## 取证注意事项（踩过的坑）

- **`git ls-files | grep 中文` 会漏匹配**：`core.quotepath=true` 把中文路径转八进制。必须用 `git -c core.quotepath=false ls-files` 或 node 读
- **`check-ground.mjs` 必须带 `--out <临时路径>`**：否则会覆盖 tracked 的 `tools/ground-result.json`
- **地形复算必须用对角线三角剖分**（`game.js:51`：`u+v<=1` 走 a-b-c，否则 b-d-c）。用双线性插值同一座桥会差 8.5 m
- **perf 基线必须写明来源**：冻结基线是 `zigong-game/baseline/v382/perf-result.json`。`bc5d7ac` 那类临时测量不能当基线；冻结基线自身带 `FAIL bootMs 10391>10000`（后被降级 WARN），"基线"一词在两口径间漂移
- **判"噪声还是真退化"先看有几个机位 p50 变**：p50 落在 144 Hz vsync 量子（6.944 ms）整数倍上。全局负载会打多个机位，只打一个就是真退化
- **"门禁 GATE OK" ≠ 问题解决**：白名单把 FAIL 变 OK 是挂账。核验地标门禁必须先数"实际计入口径的对象数"（`check-ground.mjs:154` 的 `if (!pl && !manual && worst > lmWorst)` 会让有台基/manual 的地标静默退出 1.5 m 口径）
- **"AST 作用域扫描无问题" ≠ 注入正确（R11 教训）**：`check-scope` 把函数形参视为已绑定，查不出「工厂按值捕获顶层 `let` 的 undefined」（`game.js:300` 的 `camera/clock` 在 `createActions({…})` 后才于 `boot()` 赋值）。抽模块复核必须**逐个工厂核对裸传的顶层晚绑定变量必须用 getter 注入**，并实跑「受击、拆楼、击杀、重建」等主循环入口的无头探针，别只靠静态扫描 + 启动/爆炸 smoke。
- **拆楼/受击类探针可直接驱动**：密集建筑点可从 `data/game-data.json.buildings` 算质心密度（如 `-3896,1919.5`）；`?autostart=1&nolock=1&at=x,z` 传送 + `state.freeLook=true; state.weapon=1` + 左键扫射即可拆楼；`page.keyboard.press('j')` 起波后等 ~20–35 s 怪物近战即涉受击。脚本 `.workbuddy/tmp/{hurt_probe,destroy_probe,kill_probe}.mjs`。

## 长期遗留（截至 2026-12-25 00:30）

- **A1 收口通过（R12，`02e707e`）→ 下一步 B3→B1**：R11 的 2 条 P0（`actions.js` `camera/clock` 按值捕获 undefined）已改 getter 注入，真实入口探针（拆楼 `destroyed=1` / 受击 `hp=0,lastHurt=50.38,dead=true` / 击杀 `kills=1`）均 `pageerrors=[]`；`smoke` 6/6；`check` 四道全绿（含新增 `tools/check-late-bind.mjs`）
- **A1 遗留 P2（B3 顺手）**：`check-late-bind.mjs:38` 跳过带初值 `let/var`，只覆盖 18/36 顶层变量；7 处裸传可变数组（`landmarkGroups/rideableDinos/pickups` → `createLandmarkHelpers/createActorModels/createEffects/createHud/createUpdate`）当前只因「只原地 push、无重新赋值」而安全，将来若 `pickups = []` 重置会静默失效。建议扩到全部 36 个或改 getter
- **A1 遗留 P3**：rework2 后未复跑 `perf`/`check-flicker`（仅读值方式改动，并入 B3 首检）
- **git tag 已恢复**：`v3.8.2-legacy` 本地+远端指 `86b6cb9`（R10 P2 销账）；R10 其它 P2（残留 `_a1-*` 脚本、计划总览/目录表）也已销账
- **R10/R11/R12 三轮共同根因**：抽模块后「游戏状态注入契约」失守 5 处（3 作用域泄漏 + 2 按值 undefined）。教训：AST 作用域扫描（check-scope）查不到按值捕获 undefined，需 `check-late-bind` + 真实入口探针（受击/拆楼/击杀/重建）双保险
- 文档小缺口：进度 78 已改门禁模式并写明基线来源（销账）
- `bridge-whitelist.json` 3 条 hump 桥挂账、caideng manual 25.39 m、tag 指错 等 R6–R9 挂账：A3 已销账（hump 0 / manual 仅 gongjing 1.49 + aiye 2.01 / 白名单 v5 空 / caideng 2.13）
- `nat-eng-gate --gate` 仍为已知 FAIL（建筑 15 栋 max 5.53 m、路廊 8,778 采样 / 778 段 / 1,165 / 2,989，最大 167.5%）= A3 已归因移交 C5，**不是回归**
- `进度主文件.md` 只记评审 session 条目（开发进度写在 `下一步开发计划.md` 与 `重构整改计划`），A1 进度 51–77 没进主文件属正常，不是缺口

### 复核 A1 的可复用手法（2026-12-24 R10）
- **esbuild 不报未声明变量、产物 vm.Script 也合法**：抽模块后必须做 AST 作用域检查（esbuild transform→esprima→作用域链，原型 `.workbuddy/tmp/scope_check.mjs`），别只信 build+smoke
- 无头探针可直接验证交互路径：`__zgCtl.layers(true)`、`?autostart=1` 持 `e` 1.6 s、`?touch=1` 对 `#tJump` 派发 `touchstart`、`#btnMute.click()`（脚本 `.workbuddy/tmp/{a1_probe,mute_probe}.mjs`）
- `pad-diff-probe --mode data` 会改写 tracked `tools/pad-diff-data.json` 的 `date`；`nat-eng-gate --gate` 会改写 `tools/nat-eng-gate.json` 的 `date` → 复算后 `git checkout --`
