# 项目指令 · GTAZG_DEMO（守护盐都）

> **A1 实测数字单一事实源（2026-12-25 15:35 起）**：具体性能/审计实测数字只写 `workbuddy/进度主文件.md` 最近一轮（机器产物为原始证据）。本文件保留协作约定、踩坑教训与长期遗留；教训中不可分割的局部数字（如同一座桥差 8.5 m、容量 32 病灶）保留，不再新增实测快照，核心重复锚点以引用代替。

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
4. **评审批次随 V4.5 调速（2026-12-25 15:55 用户告知）**：不按每个工作粒度逐片停等评审，改为「只对 P0/P1、争议取舍和阶段节点开评审」；B2 剩余（B2a 余量 + B2b + B2c）合并为一个「B2 收口批次」一次交付一次评审，内部按实测收益排序（超大地标 `LM:zilaostreet` → 建筑 tile LOD → 剩余拆块/小件），每个子项自跑同一组门禁，最终合成一次 WB 评审。**只调粒度与节奏，不降 R17 验收门槛**（B2 均值降 ≥45% / spawn 单机位 cap / calls ≤+10% / meshes ≤1,400 / 双可见性 / 阴影区 A/B 0 差 / check·smoke 全绿）。新顺序：R20 → B2 收口批次 → 序 2.5 引擎升级（r128→r170+，2.5a 预研 + 2.5b 全量）→ A6-2 基线重定 → A7-2 / B4–B7。`ref/shrjy`（MIT）允许移植+适配，须留版权/来源 hash 并过同一组门禁。评审正文仍按 A2：P2 一句话 + 落点留正文，P3 进 `workbuddy/待办清单.md`；实测数字按 A1 只核主文件最近一轮。

### 最小改动约束（2026-12-25 16:00 新增）
- 非必要不新增文档、不改无关文件；文档改动只写落点、不复制实测数字；不为压行数删决策、边界或挂账原因。
- 常驻入口是根目录 `AGENTS.md`（≤100 行「地图」）；现行顺序与门槛是 `workbuddy/现行计划_V4.5.md`；历史过程留在 `下一步开发计划.md`（进度更新 1–91）与 `重构整改计划_V4.0_2026-12-24.md`，**不要为查现状通读长历史文档**。

### 同步在线资料库
- **单一在线主文件（2026-12-25 09:33 用户拍板，已定案）**：**deck 账号节点 `R19F732FxRdJVdojhEwuWg`**（空间 `yLX7B8BQY18UfTrvwLD6AX`，文档名 `守护盐都_工作进度主文件_2026-12-23`，链接 https://www.workbuddy.cn/space/d/R19F732FxRdJVdojhEwuWg ）。Nacht 已在工程里提交添加到 deck 在线资料库的权限请求；**两个 session 今后都同步到 `R19F…`**。
- **授权落地（2026-12-25 09:44 用户确认）**：用户已在 WorkBuddy 界面把 `R19F…` **这份主文件**授权给 Nacht（文档级）。09:40 曾提出「整个资料库/空间 `yLX7B8BQY18UfTrvwLD6AX` 级授权」，实际落地为文档级，空间级未确认；后续若需共用其他文档，按文档逐一授权即可。Reviewer 侧工具没有空间/文档权限管理接口，不代授权。
  - 背景：2026-12-24 22:20–2026-12-25 09:33 期间因权限分叉，Nacht 曾临时使用其个人空间节点 `JWRpxzTTWGeULRnUqiA5sL`（内容停在 R10）；deck session 于 09:38 已把本地 R10–R13 纯追加回填 `R19F…`（94,379 B，`updated:true`）。**`JWR…` 自 2026-12-25 09:33 起停用、不再写入**。
  - **2026-12-25 20:20 实测：Nacht 读 `R19F…` 已成功（101,988 字符，尾部与本地 R21 条目一致）**——deck 文档级授权生效；同步仍按下方「下载在线基底 → 追加本地新段落 → 覆盖上传」执行，写回前先确认用户是否改了在线。
  - 两个 session 同步时都以 `R19F…` 的在线导出为基底（`mcp__space-mount__library_download` file_id `library_R19F732FxRdJVdojhEwuWg`），核对最后一条条目与本地一致后，在其末尾追加本地新段落 → `LibraryUpload` 带 `file_id=library_R19F732FxRdJVdojhEwuWg`、`file_name=守护盐都_工作进度主文件_2026-12-23.md` 覆盖。
- 若某侧对 `R19F…` 仍报 `12607 permission denied`，说明协作者权限尚未生效：先告知用户，不要退回写 `JWR…`，避免再次分叉。
- 先比对在线 `contentVersion` / 导出内容末尾与本地条目，**条目双向核对**（防单边缺失），以较新者为基底整篇覆盖上传
- **不要整篇回写覆盖本地**：从在线取回的内容会带入 `****` 转义残留与列表项多余空行。正确做法是：下载在线导出 → 在其末尾只追加本地新段落（`node -e` 拼接，见 `.workbuddy/tmp/online_master_merged.md`）→ `LibraryUpload` 带 `file_id` 覆盖、`file_name` 用节点原名

### 双 session 交替工作（2026-12-24 21:22 用户告知）
- 有另一个 workbuddy 同为评审角色，两个 session 会交替；共享 `.workbuddy/memory/` 与 git 是唯一交接面。
- **每次接入先做四件事**：读根目录 `AGENTS.md`（地图）+ 本文件 + `workbuddy/进度主文件.md` 最近一条 + `workbuddy/现行计划_V4.5.md` → `git status -sb` + `git log --oneline -10`（确认 main、干净、与 origin 同点，看是否有未评审的新提交）→ 读当日日志最后一条与 `workbuddy/reviews/` 最新评审。不再通读 `下一步开发计划.md` 长历史。
- **动手前先确认没有另一 session 正在写同一份产物**（评审轮次号连续递增：R13 已由本 session 写完，下一个是 R14；写 `reviews/评审意见_..._R14.md` 前先 `git pull --rebase` 看是否已被占用）。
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

## 长期遗留（截至 2026-12-25 13:03）

- **序 1「B2 前置小切片」已复核（R19，`8c7e9df`）：主体成立、可进 B2a；4 P2 + 9 P3**
  - A5a `src/city/components.js` 未进 bundle（`dist/app.js` 无 `COMPONENT_GRID_SIZE`），`守护盐都.html` SHA-256 `7bc3aabf…` 不变 → 不改渲染成立；`check-components.mjs` 12 断言、已入 `verify:build`；`check` 全绿（37/37/37 + components）、`smoke` 8/8。
  - A6-1 v3：`tools/flicker-probe-v3.mjs` 10 机位 + `flicker-v3-baseline.json`（spawn 0.0685 / street 0.0997 / cldmuseum_orbit 0.0844 / top 0 / oldstreet_day 0.0997 / spawn_day 0.0685 / spawn_dusk 0.084 / spawn_night 0.0867 / caideng 0.0497 / far 0.0224 %），独立重跑逐位复现；C1 `MODEL_DISTRICT={cx:-3650,cz:830,r:520}` 单源，`district-gate` 233 栋 / 5.36% / 均高 13.3 / 核心 5/5 / 95 路 15.2 km / 274 节点 0–41.5，复跑与入库离线字段相等。
  - **R19 P2（未销）**：① `district-gate --gate` 每次写回已入库 `tools/district-gate.json`（date + runtime→null，工作区变脏）→ `--gate` 不写盘/写 tmp；② 街区门禁仅锁边界/核心地标/有建筑/面积，覆盖率等只打印不判定，C1 原定义 4 维度只落覆盖率+perf（街区内 check-ground、街区内闪烁未落）；③ v3 抖动为固定米数（0.015/0.008/0.010 m）：默认跟随机位 camDist 8.5 m ≈1.06/0.56/0.70 px（合成 ~1.4 px，非亚像素），far 0.004 px，跨机位 ~330× 不可横比；第 1 组抖动方向响应为 run2/3 的 3.2–4.6×（逐位复现）→ A6-2 接门禁前改像素当量或按机位设阈值 + 报 max；④ 文档 3 处不符：shadow-ab 实测 spawn_day max=2/mean 0.0217、oldstreet max=2/mean 0.0013（非 max=0/mean=0）；runtime「tris 2.50M」实为 trisAvg 2,501,538（当帧 2,460,725）；A7-1「96% 不在红圈」无口径 + 「红圈」与 `ZILIUJING_ZONE` 专名冲突。
  - **R19 P3**：8 新文件缺末尾换行；`components.js` 3 边界（floor 默认厚度 `min(w,d)`=8 m、`validate` form.pieceIds 用全局 seenIds 跨 house 漏检、`snapshot()` 活引用）；`check-components` 硬编码 district；`district-gate --runtime` 无 pageerror；入库 JSON 混公司机 runtime；`scenery.js` 注释缩进 + 共享灯条目仍无槽位字段（B2b 须写死）；10 机位 2 对别名（spawn≡spawn_day、street≡oldstreet_day，均值双计权重）；v3 `perf` 为 freeze 单帧口径与 §15.4 不同；计划 345 行 + §15.1 三行滞后、A7-1 报告落根目录非「差异/评估报告」。
  - **下一步**：豆包小修 P2-1/P2-4 + P3-2/P3-9 → WB 快检（不另开评审轮）→ 序 1 收口；B2a 可并行开工（B1 基线见进度主文件；首切片降 ≥30% ≤1,738,476；calls ≤+10% spawn ≤491；meshes ≤1,400；shadow-ab over8=0）。
- **R16 返工已复核（R18，`d8388b5` + `12ab2c5`）：P1 清零，B1 收口通过**
  - 修复：车灯 = AI 车流专用槽 18 + 玩家当前车 **1 个共享槽**（`ensurePlayerLightSlot()` 首次 alloc 固定复用；`attachHeadlights(g,type,true)` 只换 `playerLight.model/coneLocal/poolLocal`），`HEADLIGHT_CAP = TRAFFIC_COUNT+1+4 = 23`；`enterCar` 先挂灯再置 `occupied`；`btnPauseRestart` 重置 `cars[].occupied=false`；`?test=hop` 连进 58 辆。
  - 实测：夜间 F 键换乘 **58/58**、pageerror 0、`count` 恒 19 / cap 23、车内 on=19 车外 on=18、共享槽索引恒 18、矩阵误差 ≤4.3e-4；白天 16 辆 0 错 + 第 15 辆重试成功 + 重开可再进；车内切时间 夜 0.13 → 黄昏 0.065 → 白天 off → 夜 on；18 AI 矩阵误差 6.7e-8/3.8e-7；`shadow-ab oldstreet_day` meanAbs 0.0013 / max 2 / over8 0 / errs 0；`smoke` **8/8**；`check` 四道全绿（36/36/37）。
  - 常量收口 `core/constants.js`：`BUILD_CELL=72 / TILE_CELLS=20 / PARKED_CAR_COUNT=58 / TRAFFIC_COUNT=18` 单一来源；文档补正与实测一致（数字见进度主文件）；`12ab2c5` 命名统一（WB R17 = 计划评审，返工复核称「WB 返工复核」，本次记 R18）。
  - **挂账（转 A6-2）**：P2-1 fps 同会话旧/新对比、P2-2 `perf-result.json` 重跑入库（需用户家机 GTX 1050 Ti / high；建议 A6-2 写死责任与期限）；P3-2 auditScene 语义 / P3-4 备份数组 16 MB 留 B2。
  - **R18 P3**：共享槽点亮滞后 1 帧（探针读取间隔需 ≥200 ms，70 ms 会读到瞬态）；`userData.lights` 共享条目无 `coneSlot/poolSlot/shown`（B2 若按 `lights.coneSlot` 剔除会踩空）；`+4` 魔法数；`重构整改计划` 第 8 行头部「待 WB 复核」残留 + 进度 84 历史条目 7/7、app.js 309KB；两项挂账未写责任人/期限；`?test=hop` 走内部 API（建议 smoke 补 F 键换乘或探针入库）。
  - **`639a330`（R17 计划修订）快检**：§15 按 R17 逐条落地（B2a 约 19 个大合并 Mesh 拆块 + 双可见性 → B2b 建筑 tile LOD + 车辆/车灯 → B2c 地标拾取物；前置小切片 = A6-1+A5a+C1+文档数字；10 机位表；B1 基线见进度主文件，门槛 ≤1,738,476/1,365,945/1,241,768；calls ≤491/542；meshes ≤1,400）。仅快检，非独立评审。
  - **下一步**：序 1「B2 前置小切片」（A6-1 探针 v3 + A5a 构件接口 + C1 边界确认 + 文档数字修正；A7-1 只读并行），一次开发一次评审。
- **计划 V4.4 已评审（R17，`1a92acb`）：方向正确；2 条 P1 修订后开工**
  - **P1-1 B2 范围错配**：R16 实测建筑 tile 已 `frustumCulled=true`（占比小），真正大头是 **unculled 大型合并 Mesh 永远全量提交**（实测数字见进度主文件 R16/R17 条目）；要求 B2a = 大合并 Mesh 拆 72 m cell 分块 + 自建视锥剔除、B2b = 建筑 tile LOD + 车辆/车灯、B2c = 地标细件/拾取物。
  - **P1-2 §15 未纳入 R16 结论**：序 0 应为「R17 返工复核（车灯 P1）」；A4 数字与 calls 口径统一以进度主文件最近一轮为准；「文档数字以最近一轮复核实测为唯一来源」。
  - **P2**：C1 提前（A5b 序 4 依赖序 7 的 C1）；A6-1+A5a+C1+文档修正合并「B2 前置小切片」（A6-1 作为 B2 开工前置；A7-1 只读并行）；**B2 硬约束：相机视锥剔除不得作用于阴影 caster**（静态阴影缓存 10–15% 刷新、光源视锥≠相机视锥；r128 无 per-pass layers）；拆块 vs calls 冲突 → 新增 Mesh ≤200、总 ≤1,400、calls ≤+10%；B4 设计须说明 B7 clip-space 替代是否依赖 material-id；A5a 验收 A/B 0 差、A5b 独立 Group + 校验和断言。
  - **B2 验收数字（R17 拍板）**：主口径主 pass 可见 tris（cached 帧）四机位均值，B1 基线见进度主文件 15:34 条目；B2a ≥30%（≤1,738,476）、B2 收口 ≥45%（≤1,365,945）、B4–B7 后汇总 ≥50%（≤1,241,768）；含阴影 tris 同步报不设门槛；calls 同会话 A/B 允许 ≤+10%（spawn ≤491/542）；shadow-ab 阴影区 A/B 0 差。
  - **修订后顺序**：0 R17 返工复核 → 1 B2 前置小切片（A6-1+A5a+C1+文档；A7-1 并行）→ 2 B2 → 3 A5b + A6-2 → 4 A7-2 首片（C2 前）→ 5 B4→B7→B5→B6 → 6 阶段 C → 7 阶段 D。
- **B1 收口切片已复核（R16，`f574a2a`）：建筑批次 + A4 成立；车灯批次容量 P1 → B1 暂不收口，进一处小返工**
  - 建筑：72 m cell → 1,440 m tile → 基础 Mesh 合并（结构统计见进度主文件）；单栋 index 区间 `hideBuilding/restoreBuilding` + `flushBaseUpdates()` updateRange；受损存活走 72 m cell overlay，全毁仅隐藏；`resetBuildingBatches()` 重开恢复。实测炸楼 hidden 2 / overlay 1（20 tris）、zeroTri 68；长按 E 重建与重开校验和 `29,450,294,611` 逐位恢复。
  - A4：`city/spatial-index.js` 72 m cell 统计 + `auditScene` frustumCulled 审计（实测数字见进度主文件；R16 曾发现文档写 1,046 与实测不符）。
  - A/B（925cd4e vs f574a2a，固定种子 freeze=1）：`oldstreet_day` max 2/over8 0、`car_rear` 0、`origin_night`（18 组车灯叠加）max 2/over8 0、`cldmuseum_orbit_day` 54 px（0.006%）、spawn 三机位 4.1–5.0% 全为恐龙确定性朝向轮廓；new-new max 2/over8 0。→ 合批类改造 A/B 口径：车体/建筑/灯体 0 差异 + 同版本 0 差 + 残差可归因。
  - perf 本机 Iris Xe mid：callsAvg spawn 578→446（−22.8%）、street 317→218（−31.2%）、cldmuseum 284→256、top 256→240；trisAvg 2.683M→2.750M（+2.5%）；meshes 1319→1183、carMeshes 36→0、inst 33；交替 4 轮 fps spawn 旧中位 42.1 vs 新 32.7（本机噪声大，需开发机同会话交替 old/new 复核）。
  - **P1（阻塞 B1 收口）**：`world/scenery.js:11 HEADLIGHT_CAP=32` + `game.js:602 enterCar()` 对每辆首次进入的停放车 `attachHeadlights` 永久占 1 槽不回收（`exitCar` 不回收）→ 18 AI + 14 辆停放车后耗尽，第 15 辆不同停放车起抛 `InstancedBatch car:headCone 容量耗尽 (32)`、`inCar=false`，且 `car.occupied=true`（`:601`）已置位 → 本局永久卡死（`btnPauseRestart` 不恢复）；白天/夜晚均复现（`r16_headlight/r16_stuck`）。修法：玩家车共用 1 槽（推荐）或 exitCar 回收/容量 76 + attach 先于 occupied + 重开重置 occupied + smoke 补换乘 ≥20 辆回归。
  - **R16 挂账**：P2-1 本机交替 fps 方向性下降（汇报未列 fps 前后）；P2-2 `tools/perf-result.json` 仍未重跑入库（旧 schema、meshes 1941）；P2-3 进度 84/SKILL 数字与实测不符（frustumAudit 1,046 vs 1,128、15 个/170 万 tris vs 19 个/1.53M、geo 282 vs 312–326、SKILL fps 45/44/47/46 vs 28.6/38.8/43.7/45.3）；P3 `shadow-ab.mjs` 无末尾换行 + 固定 sleep 不等 play/shadow 帧、`auditScene` 语义与 InstancedMesh tris 未 ×count、BUILD_CELL/CLUSTER 两份 72、`_base` 备份数组约 16 MB、`enterCar` occupied 先置位。
  - 教训：**InstancedMesh 批次化时「按需分配槽位、从不回收」的入口（上车挂灯）必须按最坏情况算容量或做回收/共享槽**；R15 已提醒「容量硬编码 128/512」是 P3，本次车灯仍硬编码 32 且不足。
- **B1 首切片已复核（R15，`925cd4e`）：车辆批次化成立、可收下；B1 整体未收口**
  - 76 辆车 → 23 个 `InstancedMesh`（`src/render/instanced-batch.js` 新增 78 行：单段 `updateRange` + 可选 `instanceColor` + `frustumCulled=false`）；`meshes 1941→1319`、`carMeshes 681→36`、`inst 8→31`、`callsAvg 772→580`（−24.9%）、`callsMax 825→632`（−23.4%）、`trisAvg 2.668M→2.696M`（+1.1%，不宣称下降）；`check` 四道全绿（35 模块）、`smoke` 7/7。
  - 跨版本 A/B（pre-B1 `6b54d0f` vs 当前，固定种子、`freeze=1`、1280×720；同版本对照 0 差）：`car_rear` 1.544% / `car_front` 2.508% / `spawn_day` 5.115% / `oldstreet_day` 1.805% / `cldmuseum_orbit_day` 0.911% / `spawn_dusk` 4.269% / `car_rear+q=low` 0.600%；差异全在路面标线（黄↔灰互换）、车顶灯箱交界、车身轮廓边、阴影边缘，**车体内部 0 差异**（draw order 改变令历史共面 z-fighting 胜者变化 + 阴影刷新时序）。→ 合批类改造的 A/B 预期：允许非车体共面几何与阴影边缘残差，验收以「车体内部 0 差异 + 同版本 0 差 + 差异可归因」为准。
  - **B1 挂账（R15）**：P2-1 `syncCarBatches()` 每帧 76 车（含 58 静止）全量同步 + 23 次 `flush()`，fps 36.5 vs 39.8 噪声内未见提升 → 静止车跳过/脏标记 + 开发机干净环境 perf 入库；P2-2 `Math.random` 调用序列偏移 15,180 次（266,252→251,072），恐龙位置/姿态变化 → 定位随机源并决定接受或重播种；P2-3 剩余范围（建筑 cluster 268 个 / 66.9 万 tris、地标、拾取物、车灯 36 mesh、B2）；P3：`instanced-batch.js` 末尾缺换行（连续第三轮）、`finishAlloc()` 无调用、`capacity` 硬编码 128/512、`roleOfMaterial` 按 hex 硬编码、`headMat` 代理 no-op、`_matClose` 容差 2e-3。
  - **B1 剩余安排（R15 裁决）**：可一次评审，但定成「一次切片」——建筑 cluster（按 72 m cell 分桶，含破坏重建 `markClusterDirty/flushDirtyClusters` 回归）+ A4 空间索引（同轮并入）+ 车灯/拾取物 + 首检挂账（late-bind 18→36、3 处数组 getter、`tools/shadow-ab.mjs` 入库、perf-result 重跑）合并一次开发一次评审；B2 单独评审；A6-2 放 B1/B2 收口后。
- **B3 收口通过（R14，`ef93707`）→ 下一步 B1（批次化/剔除，对齐 `ref/shrjy` `DistrictBatch`）**
  - R13 P1 已销账：`render/shadow-cache.js` 自适应间隔（速度差分 + 0.7/0.3 平滑，`speed≥20 → 1/60`，否则 `clamp(0.5/max(1,speed),1/60,0.2)`）、去掉 `mode==='play'` 门槛；`game.js` 近 60 帧 `perfWindow` 三相位字段；`perf.mjs` 门禁改 `callsMax`；`smoke.mjs` 时间脏标记断言。实测：骑恐龙 rAF 逐帧采样 `updates 57/59 = 0.97`、`maxLag 0.36 m`；A/B 像素 4 机位 **max diff = 0**；`check` 四道全绿（34 模块）、`smoke` 6/6、`build:all` 后 `git status` 干净。
  - **B1 首检挂账（R14 P2/P3，不阻塞）**：① `shadow-cache.js` 末尾仍缺换行（`wc -l` 114 vs 115 行；进度 81 称已补不实）；② `SHADOW_LAG_BUDGET=0.5 m` 瞬态超预算（突变 0→25 m/s maxLag **0.83 m**、0.6 s 加速 0.53 m，平滑 0.7/0.3 所致）→ 改 0.5/0.5 或取 `max(smoothed, raw)`，或文档写明稳态/瞬态；③ 入库 `perf-result.json` 仍是旧 schema（无 `callsAvg/callsMax/shadowFrames`）而门禁已切 `callsMax`；`perf()` 顶层 `calls/tris` 仍末帧二态随机 → 开发机干净环境复跑入库并令 `calls = callsAvg`；④ `updateRatio` 依赖帧率（5/s 固定：60Hz 8.3% / 30Hz 16.7% / 低帧率 21–26%）→ 验收写「`updates/s ≈5` 且 60 fps ≤10%」；⑤ `perf.mjs:73 maxCalls` 死变量；⑥ A/B 像素比对工具未入 `tools/`（建议 B1 开头补 `tools/shadow-ab.mjs`）；⑦ R12 late-bind 18/36、3 处裸传数组（`landmarkGroups/rideableDinos/pickups`）顺延 B1。
  - **B1 验收锚点建议**：4 机位 `callsAvg/callsMax/trisAvg` 相对 B3 基线（start 静置实测 `callsAvg 756 / callsMax 807 / trisAvg 2.68M`；入库 GTX 待复跑）可复现下降；A/B 像素回归（合批允许 draw call 变化，不得丢物件）；无新 pageerror；`check`/`smoke` 全绿。
  - **本机与开发机不同**：当前机器 Intel Iris Xe（`tier=mid`，无头 11–38 fps 波动），入库 perf 来自开发机 GTX 1050 Ti（high）。本机 perf 噪声大（R13 两次一 FAIL 一 PASS、pre-B3 一次也 FAIL）→ 本机 perf 不能归因，只用单元仿真/探针验证逻辑。
- **A1 收口通过（R12，`02e707e`）**：R11 的 2 条 P0（`actions.js` `camera/clock` 按值捕获 undefined）已改 getter 注入，真实入口探针（拆楼 `destroyed=1` / 受击 `hp=0,lastHurt=50.38,dead=true` / 击杀 `kills=1`）均 `pageerrors=[]`；`smoke` 6/6；`check` 四道全绿（含新增 `tools/check-late-bind.mjs`）；R12 P3 两项（flicker/perf 复跑、SKILL 本机路径）已随 B3 销账
- **A1 遗留 P2（顺延 B1）**：`check-late-bind.mjs:38` 跳过带初值 `let/var`，只覆盖 18/36 顶层变量；7 处裸传可变数组（`landmarkGroups/rideableDinos/pickups`）当前只因「只原地 push、无重新赋值」而安全，将来若 `pickups = []` 重置会静默失效。建议扩到全部 36 个或改 getter
- **git tag 已恢复**：`v3.8.2-legacy` 本地+远端指 `86b6cb9`（R10 P2 销账）；R10 其它 P2（残留 `_a1-*` 脚本、计划总览/目录表）也已销账
- **R10/R11/R12 三轮共同根因**：抽模块后「游戏状态注入契约」失守 5 处（3 作用域泄漏 + 2 按值 undefined）。教训：AST 作用域扫描（check-scope）查不到按值捕获 undefined，需 `check-late-bind` + 真实入口探针（受击/拆楼/击杀/重建）双保险
- **A/B 像素比对要固定随机种子**：游戏里 `spawnRideableDino`/`spawnMonster`/车流等用 `Math.random()`，两次加载画面自不相同；用 `page.evaluateOnNewDocument` 注入 mulberry32 种子后，再比「缓存构建 vs `autoUpdate=!0` 对照构建」才干净（`.workbuddy/tmp/b3_ab.mjs`）。
- **阴影缓存的坏帧要先看“谁在动且投影”**：`grep -rn castShadow src/` 分清单个 Mesh 与 `traverse` 批量赋值；本作玩家模型/车辆/怪物都不投影，只有行人 InstancedMesh 与可骑恐龙/骑手投影 → 动态滞后问题要按速度×刷新间隔算拖影（25 m/s × 0.2 s = 5 m，被 4 m 步长截到 4 m）。
- **`__zgCtl.perf()` 的 calls/tris 只反映最后一帧**：开启阴影缓存后一帧含/不含阴影 pass 是两个相位（本机 766/2.62M vs 824/3.03M），采样随机；比较前后版本或连续复跑时要取近 N 帧均值/最大。
- 文档小缺口：进度 78 已改门禁模式并写明基线来源（销账）
- `bridge-whitelist.json` 3 条 hump 桥挂账、caideng manual 25.39 m、tag 指错 等 R6–R9 挂账：A3 已销账（hump 0 / manual 仅 gongjing 1.49 + aiye 2.01 / 白名单 v5 空 / caideng 2.13）
- **挂账账本 `tools/hang-list.json` 核销（2026-12-25 21:00）**：6 → **2 open**；H-001/H-002/H-004/H-006 置 `status=closed`（保留条目 + `closedAt/closeEvidence`，门禁只计 open）；仍 open = H-003（C5 移交未回填）、H-005（`perf-result.json` 未重跑入库；`perf.mjs` 无 `--out`，跑完直接覆盖 save）
- `nat-eng-gate --gate` 仍为已知 FAIL（建筑 15 栋 max 5.53 m、路廊 8,778 采样 / 778 段 / 1,165 / 2,989，最大 167.5%）= A3 已归因移交 C5，**不是回归**
- **`进度主文件.md` 自 2026-12-25 15:35 起是实测数字唯一人工汇总权威**（机器产物为原始证据），不再只是「评审 session 条目」；计划/README/SKILL 只留目标门槛与指针；A1 进度 51–77 没进主文件属历史，不是缺口

### 复核 A1 的可复用手法（2026-12-24 R10）
- **esbuild 不报未声明变量、产物 vm.Script 也合法**：抽模块后必须做 AST 作用域检查（esbuild transform→esprima→作用域链，原型 `.workbuddy/tmp/scope_check.mjs`），别只信 build+smoke
- 无头探针可直接验证交互路径：`__zgCtl.layers(true)`、`?autostart=1` 持 `e` 1.6 s、`?touch=1` 对 `#tJump` 派发 `touchstart`、`#btnMute.click()`（脚本 `.workbuddy/tmp/{a1_probe,mute_probe}.mjs`）
- `pad-diff-probe --mode data` 会改写 tracked `tools/pad-diff-data.json` 的 `date` → 复算后 `git checkout --`；**`nat-eng-gate --gate` / `check-ground --gate` 自 2026-12-25 15:43 B2 只读保护起不再写盘**（无 `--out` 只读），重出入库证据须显式带 `--out`（见方案 10.5 / SKILL.md）

### R22（2026-12-25 20:40）：B2 代码独立审核（维持收口通过，P0/P1=0）
- **P2-1 真缺陷（未修）**：`src/city/cluster-geometry.js:139-140` 建筑 LOD 双坡屋顶法线写反，`(vx*ez/nl, rh/nl, vz*ez/nl)` 应 `(vx*rh/nl, ez/nl, vz*rh/nl)`；实测 117,754 LOD tris 中 20,456 个坡顶 tris ny≈0.24（应≈0.95）。
- **P2-2 工具链坑（必记）**：`tools/perf.mjs` / `tools/smoke.mjs` 读 gitignored `dist/` 且不校验新鲜度；12-25 00:46 旧 dist 上 perf 输出旧口径（spawn 3,022,300、trisAvgCached undefined）却 `perf PASSED`。**跑 perf/smoke 前必须 `npm run build:all`**；perf 总是覆盖 `tools/perf-result.json`（先备份 `cp` 后还原）。
- **更正 R21**：`buildHouseLodMesh` 的 `N(rh/nl,0,ex/nl)` 法线公式正确（N 第三参是 y）；`landmarkLod` 8 chunks 全 `castShadow=false`，withShadowCasters 缺口当前不触发。新增 P3-R22-1/2/3，清单未关闭 17 条。
- **R22 数据**：GTX 1050 Ti `--q mid`：1,448,861 / 1,370,180 / 1,145,531 / 993,052，均值 1,239,406（−50.09%），callsMax 463/215/282/298，smoke 8/8。

### R23（2026-12-25 21:10）：2.5a 预研报告通过（P0/P1=0，进入 2.5b）
- 5 个隔离探针逐位复现；legacy(CM off + LinearSRGB) + 旧 9 postfx 组合实测成立（40.57/50.30/60.03，glErr 0），无需为亮度切官方 addons。
- **P2-1 关键点**：r180 PointLight 衰减公式相对 r128 非参数等价（d=10/30/50 仅 2.9%/0.71%/0.46%），2.5b 须重定 `src/fx/effects.js:147` 闪光强度/衰减。
- `detectThreeRevision` 对 r180 IIFE 返回 null（vm 只查 ctx.THREE，产物写 window.THREE）；包体 701,049/180,657 B 可内联，无 `</script`。

### R24（2026-12-25 21:25）：2.5b 全量引擎升级验收通过（P0/P1/P2=0，进入 A6-2）
- `vendor/three.min.js` 已为 r180 IIFE（701,245 B / sha256 12e14cff…2a8b），`build-guard` 锁 r180 并兼容 `window.THREE`；legacy 兼容层在 `src/game.js:39-56`（CM off + LinearSRGB + 主光×π + `lights_pars_begin` 恢复 r128 点光衰减），`effects.js:243` 点光 ×π。
- 透明双面材质 56/56 锁 `forceSinglePass:true` 抵消 r180 双 pass；`dist/index.html` 写 `zg-dist-stamp`，`perf`/`smoke` 启动前断言新鲜度（三处 computeDistStamp 逐字一致，当前抽公共模块待办 P3-R24-3）。
- shadow-ab r128→r180 有 2.43%–6.163% over8 非零差（目检无退化，根因 Lambert 顶点光改片元光），A6-2 应建 r180 自比基线并定容差（P3-R24-1）。

### R25（2026-12-25 21:50）：A6-2 通过（P0/P1/P2=0，H-005 销账，进入 A5b）
- `tools/perf-result.json` 已为干净家机 GTX 1050 Ti / high 基线（trisAvgCached 1,770,920/1,690,233/1,465,447/1,304,860，均值 1,557,865）；R17 mid 门槛口径仍独立，勿与 high 基线混用。
- `flicker:v3` 默认 maxPct+0.10pp 门禁并输出临时文件；`perf-baseline.json` 新增 fpsGate（仅 GTX 1050 Ti 硬门槛，其他 GPU 仅 WARN）；`shadow-ab --gate` 容差 meanAbs≤2.0/max≤130/over8≤7%/over32≤0.3%；`tools/dist-stamp.mjs` 为 stamp 单一实现。
- **取证纠正**：`verify:ground --gate` 只读（`WRITE=!(GATE&&!argv.includes('--out'))`）；刷新 3 个桥/水诊断 JSON 仅 date 的是 `npm run verify:data`，不要误归因。

### R26（2026-12-25 22:45）：A5b 构件样板楼通过（P0/P1/P2=0，进入 A7-2）
- `src/city/sample-house.js` 用 A5a 接口生成 3 层 38 件样板楼，独立 Group 7 Mesh / 456 tris，默认延迟创建不入 scene；`?a5b=1` 或 `__zgCtl.sampleHouse.*` 开启，demolish/rebuild 靠 index 备份恢复 + FNV checksum（dc20183f/3f7b699f）。
- 落点 `(-3650,850)`：最近道路 57.30 m（中华路）、最近建筑边界 46.00 m；文档原写「57 m 内无道路无建筑」精度略泛（P3-R26-1）。
- R25 P3×4 已销账；`hang-list.json` 仅剩 H-003（C5 移交）；待办清单实点 21 条（R26 校正自 R23 沿用的「20 条」少计 1 条偏差）。

### R27（2026-12-26 01:55）：A7 暂不通过（P1 ×1 阻塞——spawn 闪烁回归）
- 三批 A7-2 提交 `9ad4ee0`/`025fb6e`/`73d27cc`：本地 `hsrc/conf` 9,735 栋 → Overture 小窗 +3,763 栋 → CMAB/CBMF 高度 4,339 栋，现 12,865 栋（覆盖 12.97% / 均高 11.3 m / ≥30 m 4）；`DATA_LICENSE.md` 与 schema 条件署名门禁成立。
- **P1-R27-1**：`flicker:v3` 默认门禁 4 机位 FAIL（spawn_night 4.4962% vs 0.2476%，稳定复现 median 3.6451%），根因外源高楼贴近出生点触发 `src/render/facade-material.js` 硬边窗格 aliasing；A7 交付说明漏跑 flicker。须出生点保护带 + `fwidth` 抗锯齿，10/10 PASS 后再复核，禁止重出基线掩盖。
- **取证必跑**：A7 后每次评审必跑 `flicker:v3`（不能只跑 build/check/smoke/perf/verify）；`shadow-ab --gate` 跨内容 FAIL 属预期（原 r128→r180 容差口径），须注明或重出 r180 自比基线。
- P2：`MIN.avgHeight` 13.0→11.0 与 A7-1 目标（20% / 15–18 m / 5–8 栋）脱节；`merge-overture-buildings.mjs` 按 `hsrc==='overture' && r段` 识别旧产物，高度合并改 hsrc 后重跑报 3,477 栋冲突（须按 merge-overture→extract-height→merge-height 顺序）；新增 Overture 落彩灯公园 35 栋（A7 前 0）。
