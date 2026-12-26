---
name: zigong-build-verify
description: 《守护盐都》项目的构建、冒烟与无头截图验证流程。改完 src/game.js 或数据后，按本技能做语法检查 → 构建 → 冒烟 → 截图核对；需要调试机位（orbit/cam/at/time/clean）或 puppeteer 截图脚本、处理超时/Chrome 残留时必读。
---

# 守护盐都 · 构建与验证

## 目录约定

- 工程根：`<repo>/zigong-game/`（仓库根按本机位置即可，克隆到任意目录都适用）
- 源码：`src/game.js`（ESM 入口 + 内部 IIFE，约 1,249 行）、`src/core/*.js`、`src/terrain/*.js`、`src/render/*.js`、`src/city/*.js`、`src/world/*.js`、`src/actors/*.js`、`src/fx/*.js`、`src/audio/*.js`、`src/ui/*.js`、`src/gameplay/*.js`、`src/input/*.js`（R14/B1 后 36 个源文件，A5b/2.5b/B4/B5/B6 后共 42 个；`core/{geom,terrain,water,bridge,constants}`、`terrain/{conformal,surface,water-ribbon}`、`render/{textures,materials,facade-material,material-id,shadow-cache,instanced-batch}`、`city/{buildings,cluster-geometry,spatial-index,landmark-helpers,landmark-utils,landmarks(+main1/main2/gongjing-parts/gongjing/east)}`、`world/{terrain-build,scenery}`、`actors/{models,vehicles,peds}`、`fx/effects`、`audio/sfx`、`ui/hud`、`gameplay/{actions,update}`、`input/controls`）、`src/index.html`、`src/style.css`；构建时由 `tools/bundle-game.mjs`（esbuild `bundle/format:iife`）打包为单段脚本，产物仍是单文件
- 新增安全网（R10/R11/B3/B1）：`tools/check-scope.mjs` 未声明引用扫描 + `tools/check-late-bind.mjs` 裸传扫描（覆盖 game.js 全部顶层 let/var，V4.5 B4 后 39 个；均已并入 `npm run verify:build`）；`tools/build-guard.mjs` 的 `assertSourceTree` 扫描 `src/**/*.js` 全量（现 42 个）并检查末行换行；`tools/shadow-ab.mjs --a <旧dist> --b <新dist>` 做 4 机位 freeze+固定种子 A/B 像素回归；`tools/smoke.mjs` 共 8 条（单文件启动 / 静态站爆炸 / 交互回归 静音+长按E+layers+B3阴影缓存+B1车辆批次+建筑 tile/空间索引/frustum 审计断言 / 车辆批次 `?test=car` / 车灯换乘 58 辆 `?test=hop` / 触屏跳跃 / 受击 / 拆楼含隐藏/重建恢复断言）；B3 静态阴影缓存见 `src/render/shadow-cache.js`（`__zgCtl.perf().shadowCache` 可查 `updates/frames/updateRatio/dirtyReason/lastUpdateReason/byReason/currentInterval/followLag`；静止验收以 `updates/s≈5` 为主，`updateRatio` 随帧率变化（60 fps 约 8.3%）；`perf()` 同时返回近 60 帧 `callsAvg/callsMax/trisAvg/trisMax` 及 cached/shadow 三相位，门禁 calls 取 `callsMax`）；B1 批次化见 `src/render/instanced-batch.js` + `actors/vehicles.js` + `world/scenery.js` + `city/cluster-geometry.js` + `city/spatial-index.js`（车辆 23 批次、车灯 2 批次 cap 23 = 18 AI 专用 + 1 玩家共享 + 4 余量（R16 P1 修复）、建筑按 72 m cell / 1,440 m tile 合并；`__zgCtl.carBatches()/buildingBatches()/spatialIndex()/frustumAudit()` 可查，静止车按姿态签名跳过；实测数字与门禁计数快照以 `workbuddy/进度主文件.md` 最近一轮为准）
- **V4.0 序 1 前置小切片工具（2026-12-25，进度 87）**：`tools/flicker-probe-v3.mjs`（A6-1 探针 v3.1-px：10 机位 freeze+固定种子+边缘 2px/高频纹理排除+3 次中位并报 `maxPct`；R19 起用 `__zgCtl.jitterPx` 屏幕空间 0.25 px 纯旋转抖动，旧米制基线作废；基线 `tools/flicker-v3-baseline.json`，`npm run flicker:v3`）；`src/city/components.js` + `tools/check-components.mjs`（A5a 构件模型：4 m 网格 / floor-wall-core-lintel-trim / counts-left / 校验，不改渲染、不进 bundle）；`tools/district-gate.mjs`（C1 街区边界 + 覆盖率/地标/地形离线统计 + `--runtime` 街区俯瞰 perf/errs；`--gate` 只读不写盘（无 `--out` 时），断言建筑≥233/覆盖≥5.3%/均高≥11 m（实测高度口径临时下限，非 C2 长期目标；恢复条件见 `district-gate.mjs` `AVG_HEIGHT_BASELINE`）/≥30 m≥2/道路≥95 条且≥15 km/地形节点≥270/核心 5/5；`npm run verify:district`；`tools/landmarks.mjs` 的 `MODEL_DISTRICT` 为 -3650,830,R520 单一来源，勿与红圈片区混称）。`shadow-ab.mjs` 默认 4 机位 = `spawn_day,oldstreet_day,spawn_dusk,spawn_night`（`cldmuseum_orbit_day` 可选）；R27 P3-1 起 `--gate` 只对同内容 A/B（data.js 签名一致）生效，跨内容（如 r128→r180、A7 数据变化）自动判 `gate N/A`，须用同内容自比基线或人工目检。A7-1 只读报告在仓库根 `A7-1_建筑数据评估报告_2026-12-25.md`。
- **固定机位表（R17 冻结，A6-1 探针 v3 / B2 验收共用）**：`perf` 四机位 `spawn / street / cldmuseum_orbit / top` + `shadow-ab` 四机位 `oldstreet_day / spawn_day / spawn_dusk / spawn_night` + `caideng / far`，共 10 个；B2 主口径 = 主 pass 可见 tris 四机位均值（B1 基线见 `workbuddy/进度主文件.md`；B2a ≥30% / 收口 ≥45% / B4–B7 后 ≥50%），含阴影 tris 均值只报不限；拆块预算新增 Mesh ≤200、总 meshes ≤1,400、calls 相对 B1 同会话 A/B ≤+10%（spawn ≤491/542）；相机可见性不得作用于阴影 caster。
- **B2a 拆块/合批（进度 89）**：新增 `src/render/static-chunks.js`（`chunkStaticMesh()` + `createChunkCuller()`）；`world/terrain-build.js` 的 `CHUNK_PLAN` 当前只拆 7 个（urban-ground/ground/bridge-concrete/road-2 4×4、walk 4×3、green-parks/greens 3×3）→ 92 chunks / 新增 85 Mesh；`?chunk=0` 或 `window.__ZG_CHUNK_OFF__=1` 关闭拆块做 A/B；`window.__zgChunkStat` 查 targets/chunks/newMeshes/cullers；`__zgMergeColorStat` 看纯色地标合批；`__zgCtl.chunkReport(all)` / `frustumAudit(n)` 查按相机可见来源；`bridge-concrete` 为 castShadow 块不注册相机剔除（双可见性分离）。B2a 均值达 ≥30% 首切片门槛、calls 全过，spawn/street 单机位 tris 尚超线待 WB 研判；实测数字以进度主文件为准。
- **V4.5 B4 解析 AA + material-id（2026-12-26）**：道路细标线从 256×128 烘焙贴图移到 `render/materials.js` 的 `makeRoadMaterial`，用 `fwidth` 覆盖率（`zgRoadBand`/`zgRoadSpan`）解析 AA；材质创建时用 `src/render/material-id.js` 打数字 ID（地面/铺装/绿地/人行道/铁轨/桥/水/道路/立面/屋顶/地标/街景…），`__zgCtl.materialId.render()/histogram()/readAt()` 为离屏调试 ID pass（不参与正常帧）。回归探针：`node tools/material-id-probe.mjs [--q high]`（预期 `MATERIAL ID OK`，直方图必须含 facade/roof/urban_pave/walk/道路 + LANDMARK/SCENERY 非零）；B4 设计说明在 `workbuddy/B4设计说明_解析AA与material-id_2026-12-26.md`。
- **V4.5 B7 clip-space 深度偏移（2026-12-26，R30 已通过；P2/P3 已返工）**：`world/terrain-build.js` 给贴地表 1..6 层加 `uZgLayerClip` 顶点偏移（`gl_Position.z -= k*w`，`k=(1+2·level)·2^-23`），默认模式 `clip`；`?bias=po|clip|both|off`、`__zgCtl.layers(mode)`（true→默认/false→off，无参返回当前；非法 mode 返回 false）、`__zgCtl.layerBias()`、`__zgCtl.layerClipBias(level)` 可切换；`off` 时 `setLayerBias`/`layerize` 同步 `renderOrder=0`；`polygonOffset` 保留为 A/B 与回退（`--extra "bias=clip"` / `--extra "bias=po"` 可做同构建 A/B）。`materials.js:makeRoadMaterial` 必带 `customProgramCacheKey='zgRoad|'+cls`（防桥面/地面标线 program 共用）；改此处后必跑 `flicker:v3` 默认与 `shadow-ab --gate`；设计说明在 `workbuddy/B7设计说明_clip-space深度偏移_2026-12-26.md`（§6 为 R30 返工）。
- **V4.5 B5 并行着色器预热（2026-12-26，待 R31 复核）**：`src/render/shader-warmup.js` 在加载条末尾（`setLoad(99)` 后）预热；`KHR_parallel_shader_compile` 用 `renderer.extensions.has()` 探测，可用走 `renderer.compileAsync`（15 s 超时保护），不可用自动降级为 64 对象/批分帧 `compile`（`setTimeout(0)` 让出）；`?warm=auto|parallel|frame|off`，`__zgCtl.warmup()` / `window.__zgWarmup` 查统计。设计说明 `workbuddy/B5B6设计说明_并行预热与MSAA-resolve_2026-12-26.md`。
- **V4.5 B6 MSAA 4× + 自写 selective resolve（2026-12-26，待 R31 复核）**：`src/render/msaa-resolve.js`，high 默认开（`qProfile.msaa=4`），mid/low 惰性不建 RT、切 high 或 `?msaa=4` 才创建 pass；`?msaa=0` 回退旧 `RenderPass`、`?resolve=0` 仅关 selective resolve（保留硬件 MSAA 做 A/B 归因）；`__zgCtl.postfx()` 查 `msaaActive/msaaSamples/resolveStrength/resolveActive/sceneRT`。回归：默认 `flicker:v3` 10/10，`--extra "msaa=0"` / `"resolve=0"` 可对照；设计说明同 B5。新增源文件按 late-bind 规则用 getter 注入、末尾必须有换行。
- 产物：`zigong-game/dist/*`（不入库）+ `<repo>/守护盐都.html`（单文件离线版，入库）
- 依赖：`npm install` 后只有 `esbuild` 与 `puppeteer-core`
- Chrome：`C:\Program Files\Google\Chrome\Application\chrome.exe`

## 标准四步（批次/交付收口必做；中间过程按下方“执行效率与验证分级”先用快检）

```powershell
cd C:\Users\laiju\Desktop\GTAZG_DEMO\zigong-game
node --check src/game.js   # A1 起是 ESM，含 import 时 node --check 需按模块；日常用下面的 build-guard 语法自检（esbuild 解析）
npm run build:all          # → dist/app.js、data.js、index.html、style.css；同时写出 守护盐都.html
npm run smoke              # 期望输出 smoke passed: 8/8（约 1.5–2 min，含受击/拆楼/B3 阴影缓存/B1 车辆批次/车灯换乘 58 辆断言）
npm run check              # check-landmarks + check-stats --strict + verify:build（A2 构建安全网：源码+已有产物自检）
npm run perf               # V3.8.1 新增：4 机位真实 rAF 基准（Iris Xe 1280×720 默认 mid），超门槛退出 1；--no-gate 只测
```

- `npm run smoke` 是唯一的自动化回归；**交付/批次收口前必须跑全量并全过**，不能只靠 `node --check`。中间迭代可先做快检，但不得把“快检通过”当作验收通过，详见下方「执行效率与验证分级」。
- **perf 门禁（V4.0 起）**：`minFps` 四机位阈值读 `tools/perf-baseline.json` 的 `shotsMinFps`（不再硬编码）；`calls`（800 / 阴影 1200）与 `meshes`（2000）仍是硬卡；**`bootMs: 10000` 数值未改但降级为 WARN 不计 fail**（干净基线实测 street 10391 已 FAIL，boot 对机器负载敏感，留阶段 B 重定基线）。`npm run perf` 单次约 1–2 分钟（4 机位）；R16 公司机（Iris Xe / mid）新版实测 spawn/street/cldmuseum_orbit/top ≈ **28.6/38.8/43.7/45.3 fps**（旧版 49.9/49.8/53.7/50.3，同机噪声大，不作为门禁；待家中 GTX 1050 Ti / high 干净环境同会话复核），meshes 1183（B1 建筑+车灯批次后；B1 车辆切片时 1319，B1 前 1940/1941）。公司机（Iris Xe / mid）跑 perf 后若覆盖 `tools/perf-result.json` 必须 `git checkout -- tools/perf-result.json` 还原（入库基准仍待家中 GTX 1050 Ti / high 干净环境重跑）。
- 若改的是数据：先 `node tools/process-terrain.mjs` 重算地形，再 `build:all`。
- 改了 `src/index.html` 的版本号 / 初始计数时别忘了重新 `build:all` 让单文件版同步。
- 性能回归：`tools/perf.mjs` 用 puppeteer 启动真实 GPU（`--enable-gpu --use-angle=d3d11 --ignore-gpu-blocklist`）跑 spawn / street / cldmuseum_orbit / top 四机位；注意后台 CPU 高负载会显著拉低 fps 与 bootMs，测量前先确认没有残留 headless Chrome（`Get-CimInstance Win32_Process -Filter "name='chrome.exe'" | Where-Object CommandLine -match headless`）。

## 执行效率与验证分级（V4.5，所有 session 共用）

> 目标：把时间留给编码和问题定位，不反复付全量验证与文档重写的成本；**验证门槛不降，只是把全量验证移到批次/交付收口**。

### 1. 验证阶梯：先快后慢

1. **每轮改动后的快检（秒级–分钟级）**：`npm run check`（build-guard / scope / late-bind / components / gate hygiene，编译+静态安全网）；改了数据先跑离线快速工具（`bridge-probe`、`bridge-water-qc`、`pad-probe` 等），不要动辄跑 5–10 分钟的 `check-ground`。
2. **定向验证（只测受影响面）**：单机位/单用例优先，用工具已有的过滤参数（如 `flicker-probe-v3` / `shots` / `landmark-probe` 的 `--only`）或专用探针（闪烁单机位约 3–5 分钟，`bridge-probe` 约几十秒）；不做与改动无关的全机位扫描。
3. **批次/交付收口全量（不得省略）**：`npm run build:all` → `npm run check` → `npm run smoke`（8/8）→ `npm run perf`（按门槛，对照可用 `--no-gate`）→ `node tools/shadow-ab.mjs --a <旧dist> --b <新dist> --out <目录>`；涉及闪烁/材质/AA 改动加 `npm run flicker:v3`；涉及地形/数据/水面/桥改动才加 `check-ground --gate` 与 `nat-eng-gate --gate`。
4. **全量只跑一次为主**：同一批次内先攒住改动、合并构建再跑全量；若中途失败，先定位修复再重跑对应失败项，不每改一行重生一整轮。

### 2. 耗时命令后台化

- `check-ground`（5–10 分钟）、`flicker:v3`、`check-flicker`、`shots` 批量、`smoke`（约 1.5–2 分钟）、`perf`（约 1–2 分钟）优先用后台任务运行，结束后取输出；前台单次超时会拖死流程。
- **不要并行跑两个浏览器探针**（会互相拖慢、fps 数据失真）；等待后台验证时只做只读检查或文档草稿，不改正在被构建/测试读取的源码。
- 跑 `perf` / `flicker:v3` 若会覆盖 `tools/perf-result.json` / `tools/flicker-v3-baseline.json` 等 tracked 文件，结束后按 SKILL 还原，除非任务就是显式重出证据（重出时用 `--out` 或明确入库）。

### 3. 文档一次收口

- 过程不边做边重写多份文档；任务/批次结束时**一次统一同步**：`workbuddy/进度主文件.md`（实测数字唯一人工汇总权威）、`下一步开发计划.md`、`重构整改计划`（仅目标门槛/顺序，不抄实测数字）、必要时 README/SKILL，并 `git commit + push origin main`、按约定同步在线主文件。
- 实测数字只写 `workbuddy/进度主文件.md` 最近一轮或机器产物；其他文档只写指针，遵守 A1。

### 4. 上下文与并行边界

- 接手先读：`AGENTS.md` → `.workbuddy/memory/MEMORY.md` → `workbuddy/进度主文件.md` 最近一轮 → `workbuddy/现行计划_V4.5.md` → 最新评审；历史计划只在追溯时按需读，不通读。
- 主线保持单写入者：`src/`、产物、计划/进度、tracked JSON 同一时间只由主线改。
- 可并行出去的只读/独立任务：`ref/shrjy` 模块盘点、r170+ 迁移清单、只读数据评估、独立 `tools/` 小工具；使用独立 worktree 时按 lockfile `npm ci`，**禁止 junction 共享 `node_modules`**；结果由主线统一合并、统一跑全量门禁并提交。

## 调试 URL 参数（`守护盐都.html?` 或 `dist/index.html?`）

| 参数 | 作用 |
| --- | --- |
| `autostart=1` | 跳过开始菜单直接进游戏（无头截图必须） |
| `clean=1` | 隐藏 HUD，截图干净 |
| `time=0/1/2` | 0 黄昏 / 1 白天 / 2 夜晚 |
| `orbit=<lmid>,dx,dy,dz,ty` | 相机围绕地标中心。`lmid` 取值：`caideng/salt/shenhai/dinomuseum/fangte/lanternworld/nanhu/laoyan/ziliujing/gongjing/zhangboqing/aiye/wangyemiao/cldmuseum/zilaostreet` |
| `cam=x,y,z,tx,ty,tz` | 绝对机位 + 注视点（世界坐标，单位 m） |
| `at=x,z` | 出生点 |
| `map` | 打开大地图 |
| `post=0` | 关闭后处理（回退直接渲染，怀疑 Bloom/FXAA 问题或提速时用） |
| `q=low/mid/high` | V3.8.1 画质档覆盖（默认按 GPU 自动分档：集显 mid，NVIDIA/RTX 等 high；也可在暂停菜单切换并存 localStorage `zg_quality`） |
| `probe` | 开启 `window.__probe` 无头探针模式 |
| `nolock=1` | **V3.8.2 C① 新增**：不调用 `requestPointerLock()`、直接走自由视角。无头/自动化环境必须带（见下方「鼠标被锁」坑）。`navigator.webdriver === true` 或 UA 含 `HeadlessChrome` 时也会自动豁免 |
| `freeze=1` | **V3.8.2 S1 新增**：冻结全部动态内容（车流/行人/水面/云/时间/环境光），仅用于闪烁探针 `tools/check-flicker.mjs` |
| `conform=0` | **V3.8.2 S2 新增**：关闭贴地 ribbon（道路/人行道/铁轨）的裁剪式共形，用于 A/B 对比三角面与穿插 |
| `pad=0` | **V4.0 A3 起语义变更**：`pad` 现在是三态——缺省 = `data`（读数据侧 `DATA.landmarkPads`，运行时**不改地形**）、`pad=runtime` = 旧的运行时台地（**仅负向验证用**，实测 `__zgPads=446`）、`pad=0` = 完全不处理（与旧数据做 A/B）。数据侧台地默认关闭（`ZG_T_PAD` 未设时 `data/landmarkPads` 不存在） |
| `carve=1` | **V3.8.2 S2 新增（实验，默认关）**：把小水面（湖/塘）湖床压到水面以下。55 m 格距下会连带压低地标台地，仅做 A/B 用 |

运行时控制句柄：`window.__zgCtl`（`state, keys, player, yaw, pitch, dist, t, gh(x,z), mapView, clickablePOIs, zoomMapAt, resetMapView, setQuality(q), gpu(), perf()`，**V3.8.2 S1 新增** `jitter(x,y,z)` 相机微抖动（传 `null` 关闭）、`layers(mode)` 地表分层深度模式（B7：`po/clip/both/off`，`true`→默认、`false`→off，无参返回当前；另有 `layerBias()`、`layerClipBias(level)`）、`clip(near,far)` 相机裁剪面切换——后三个是闪烁探针的 A/B 开关；**V3.8.2 S2 新增** `terr(x,z)` 纯地形采样、`drape(x,z,base)` 绿地贴地参照（含桥下让位））；`perf()` 返回 `{fps,calls,shadow,directMeshes,childGroups,inst,caster,carMeshes,grpMeshes,tris,meshes,geo,tex,pr,post,quality,mergeRemoved}`，用于 `tools/perf.mjs` 与人工核查；`window.__zgGPU` / `window.__zgBooted` / `window.__zgMergeStat` / `window.__zgBridges`（`{ways, segs, stat}`，`stat` 为 V4.0 P0-1 桥面净空统计，见 `tools/bridge-probe.mjs`）可查。`t` 是游戏内已运行秒数，截图脚本用它判断已加载；`window.__zgOldStreet` 是自流井老街运行时摆放的穿斗铺面数量。**S2 另暴露**：`window.__zgSceneRef`（scene 对象，探针遍历网格用）、`window.__zgPads`（**V4.0 A3 起返回对象**：`{changed, pads, noPad}`，`changed === 0` 即"运行时不改地形"的证据）、`window.__zgPadMode`（`data` / `runtime` / `off`）、`window.__zgPadClusters`（地标台地簇 `{x,z,r,base,ids}`）、`window.__zgPlinthStat`（每个地标的台基统计：`rawW/rawD/cap/w/d/terrMin/terrMax/top/bottom/hgt/placeY/plinth/manual/bboxOutlier/fullRange/offenders`）；网格 `userData` 标记 `zgLayer`（1 铺装/2 绿地/3 人行道/4 道路/5 铁轨/6 水域）、`zgGround`（贴地实例）、`zgLandmark`（地标组 `{id,name,x,z,r,padBase,plinth,manual,bboxOutlier,fullRange}`；`plinth` = 台基 `{top,bottom,w,d,terrMin,terrMax}`，`manual` = 台基超 12 m 上限被生成时拒绝，`fullRange` = 线性地标全范围地形与悬空/被埋量化）、`zgWater`（`poly` 水域多边形 / `river` 河道 ribbon）。

## 常驻工具脚本（V3.8.2 起，勿再写临时截图脚本）

- `node tools/shots.mjs [--prefix preview_vXXX] [--only a,b] [--time 1] [--q high] [--wait 2500]`：按内置机位表（overview / river / oldstreet / caideng / gongjing / trench / far）批量出图到 `zigong-game/<prefix>_<name>.png`，URL 自带 `&nolock=1`。
- `node tools/check-flicker.mjs [--frames 4] [--th 16] [--sth 20] [--passes on,off,layers,clip] [--only a,b] [--out tools/flicker-xxx.json]`：贴地贴图闪烁量化探针 v2。做法：`freeze=1` 冻结动态内容 + 相机亚像素微抖动（1~1.5 cm）+ 只统计「平坦区」（上一帧 3×3 亮度极差 ≤ `--sth`）内的相邻帧变化像素；`--passes` 可拆分归因（`on`=分层+near1/far12000，`off`=全关，`layers`=仅分层，`clip`=仅裁剪面）。单次 7 机位约 5 分钟，超过 300 s 前台等待会被移到后台，用 `TaskOutput` 取结果。
- 闪烁基线：`tools/flicker-before.json`（v1 口径，已废弃：固定机位下相邻帧差分被车流/水面动画污染）、`tools/flicker-s1.json`（v2 口径，S1 改后 on/off 对比）、`tools/flicker-s1-attr.json`（分层 vs 裁剪面归因）、`tools/flicker-s2.json`（S2 共形后复测）、`tools/flicker-s2-pad0.json`（`--extra pad=0` 归因：证明台地与水面抬升不是近景闪烁回升的原因）。
- 探针支持 `--extra <query>`（**V3.8.2 S2 新增**）追加任意调试参数做归因，例如 `--extra pad=0`、`--extra conform=0`；配合 `--only a,b --passes on` 可把单次耗时压到 3–5 分钟。
- **S2 后的闪烁结论（别再重复踩）**：层间几何穿插已降到 0%，但近景平坦区闪烁没有随之下降（oldstreet 0.081% → 0.1784%、wangyemiao 0.040% → 0.069%），只有远景 far_city 保持 S1 的 −89%。剩余嫌疑是共形网格的 T-junction 缝隙与近景掠射角下的 `polygonOffset`，下一步 S2b 处理。
- `node tools/check-ground.mjs [--out tools/ground-result.json] [--gate]`：**V3.8.2 S2 新增**，地表层共形度 + 模型落地体检。① 逐三角形 7 点采样比较「层平面高度 − 地形高度」，统计各贴地层的穿插面积与起伏幅度（绿地层用 `drapeCut` 作参照；gap < −3 m 的三角形单列为「非贴地要素」）；② 地标组在 0.6r 处与地形的高差（V4.0 A3：带台基地标改校验台基覆盖，`manual`/`bboxOutlier` 为 WARN）；③ 行道树/路灯实例底面与 `groundH`（地形或桥面取大）的高差，并单列「站在桥面上」的数量；④ 水域被埋面积占比（**水域多边形与河道 ribbon 分开统计**，河道固定水位属设计）；⑤ **V4.0 P0-1 新增**：「桥面净空 / 被埋」段 —— 读 `window.__zgBridges.stat`，打印主跨段 / 中跨点 / 全线三口径的净空（`deckY − terrSample`，负 = 被埋），**只 WARN 不计 FAIL**（第 ② 步改 `deckY` 后才转硬门禁）。`--gate` 在「铺装穿插 >0.5% / 地标高差 >1.5 m / 实例高差 >1.5 m / 水域多边形被埋 >1%」时退出 1。单次约 5–10 分钟（遍历约 90 万三角形），**必须后台跑 + `TaskOutput` 取结果**。
- **`node tools/bridge-probe.mjs [--json] [--q extra]`（V4.0 P0-1 新增）**：无头启动后快速打印 `window.__zgBridges.stat`（几十秒，替代跑完整 check-ground 看桥面数字）。`stat.mode` 现为 `relative`（P0-1②：桥面已改相对地形）。桥面语义：基线 = 两端地形线性插值 + `0.12 + H·prof(s)`；全线采样最大欠量 `needLift ≤ 5 m` → 桥面 = `max(基线纵断面, 地形+0.05)`（抬升 19 条、最大 5.05 m，端点仍贴地）；`needLift > 5 m` → `humpSuspect` 跨山脊疑似误标、不抬升（12 条，列在 `humpSuspects`）。桥墩底 `min(-2.4, 地形-1.5)`。字段：`ways / skippedShort / samples`；`liftedWays / maxLiftM / humpSuspect / humpSuspects`；`spanBuried / spanLow / spanMinClearM / spanMaxBuryM`（**主跨段** `s∈[ramp, L−ramp]`，引道两端贴地属设计不计）；`midBuried / midLow`（中跨点 `s=L/2`）；`buriedWays / zeroWays / minClearM / maxBuryM`（全线含引道）；`midBuriedList`（按中跨净空升序）。实测：改前主跨被埋 58/186 → 改后 **12/186（全是 humpSuspect）**；改前基线 186 条可建桥（数据 191，5 条 `L<14 m` 跳过）。
- **P0-1③ 桥面净空硬门禁 + 白名单**：`check-ground --gate` 计入 FAIL 的只有两条——**非 hump 桥主跨最小净空 < 0（被埋）**（`stat.spanBuriedList` 非空）、**`humpSuspect` 未在 `tools/bridge-whitelist.json` 登记**（按 `(x,z)` ±5 m 与 `humpSuspects` 匹配）。WARN 不计 FAIL：非 hump 主跨净空 <0.5 m（`spanLowList`，当前 18 条，最小 0.05 m）、中跨点被埋、白名单失效（已不是 humpSuspect，提示销账）。`brStat` 新增 `spanBuriedNonHump / spanLowNonHump / spanBuriedList / spanLowList / spanMinClearNonHumpM / spanMinClearNonHumpName`。白名单每项 `{x,z,reason,ticket}`；当前 12 条 = 3 条 `0m-dryland` + 9 条 `osm-bridge-tag`。改桥面地形成功后若 `humpSuspect` 减少，要同步删白名单条目（否则 WARN）。负向验证法：临时移走 whitelist 文件跑 `--gate` 应 GATE FAIL 退出 1，恢复后 GATE OK。
- **P0-1 R6 桥面局部纵坡硬门禁（2026-12-24）**：`buildBridges` 短桥坡道 `ramp=min(22, L*0.5)`（短桥主跨 = 坡顶 ±2 m）；非 hump 桥面由逐点 `max` 改为**斜率 ≤28% 的最小上包络**（McShane 双向传播，仍保 ≥ 地形+0.05）；`brStat` 新增 `gradeOver30 / gradeOver30NonHump / gradeList / gradeWarnList / maxGradeNonHumpPct / maxGradeNonHumpName`。`check-ground --gate` 新增**非 hump 桥局部纵坡 >30% → FAIL**；hump 桥 >30% 保留 WARN（白名单挂账）。当前：非 hump 最大 28% @ 迎宾大道（原 64.1%），>30% 只剩 2 条白名单 hump（燊海井路 49.2%/56.4%）。`cliff-diagnose.mjs` 复算同口径。
- **水面单层化 + 陡坡小水面贴地（进度 43/44）**：`game.js buildWaterRibbon` 按 8 m 细分河道 ribbon，段中点落在任一 `DATA.water` 多边形内即跳过（bbox 粗筛 + `pointInPoly`），多边形内由水面多边形独占，消除两层重叠（改前 19.9%）；`buildNature` 对 <80,000 m²、`waterYFor` 回落河道水位、顶点高差 >4 m 的水面改 `buildConformalPolygons(..., 0.06, ..., waterMat)` 贴地（shenhai/dinomuseum/fangte 被埋清零）。`check-ground` 水域多边形被埋 0.4%（lanternworld 20% / nanhu 73.6% 遗留）；ribbon 面积约 1.97M m²（剩余 99.1% 被埋属山谷支流固定水位遗留）；tris +0.7%+贴地水面。
- **A2 构建安全网（进度 45 已完成）**：`tools/build-guard.mjs`（`npm run verify:build`）在 `build.mjs` / `build-dist.mjs` 构建时强制校验：`vm.Script` 语法、禁 `eval`/`fetch`/`XMLHttpRequest`/`sourceMappingURL`、`localStorage` 仅 `zg_quality`、three.js 锁定 r128、单文件 20 MiB 上限（12 MiB 预警）、gzip 往返一致、产物外部资源禁令；已接入 `npm run check`。
- **`node tools/bridge-water-qc.mjs [--json] [--out tools/bridge-water-qc.json] [--thr 80]`（离线、纯数据、秒级）**：OSM `bridge` 标签 vs 水体距离质检。桥候选口径同 `buildBridges`（`b && c<=2 && w>=6 && !tn && L>=14`），沿折线每 ≤4 m 采样，水体 = `DATA.water` 多边形 + `DATA.waters` 河道中线±`w/2`，`dWaterM` = 采样点到水体最小距离（0 = 压在水面）。实测：186 条中压水面 82、≤20 m 88、≤80 m 108、>80 m 78；12 条 humpSuspect 里 11 条不跨水（1 条 `(-7267,2811)` 跨水 0 m）。输出写入 `tools/bridge-water-qc.json`（tracked），hump 交叉表用于白名单销账。
- **`node tools/bridge-tag-diagnose.mjs [--json] [--all]`（离线，秒级）**：hump 目标关联原始 OSM way 打印 `bridge/layer/highway/oneway` 标签，并检沿线 ±8 m 斜交（≥25°，排除续接/双幅并行）的下穿道路/铁轨。⚠ 原始 OSM 必须取 `raw_osm_features.json ∪ feat_east/feat_west_r0/feat_west_r1.json`（`raw_osm_features.json` 与 `feat_west_r0.json` 不同步：贡井 bridge way 1036453628/629/630/631 只在 feat_west_r0）；投影 `M_PER_LAT=110540`（同 build-data，不是 111320）。当前 12 条 hump：11 `likely-overpass`（layer=1 跨路高架 / tertiary_link 匝道 / 汇园路跨铁路）+ 1 `cross-water`（`(-7267,2811)` 跨河但 needLift 6.16 m，水面被埋同源）；结论不是 OSM 误标，是 DEM 无路堑/下穿断面。输出 `tools/bridge-tag-diagnose.json`。
- **`node tools/pad-diff-probe.mjs [--mode data|runtime|off] [--out tools/pad-diff-<mode>.json] [--json]`（V4.0 A3 负向验证探针，无头 ~40 s）**：用 `__zgCtl.terr(x,z)` 对 397×353=140,141 个地形节点逐点反采样，与 `game-data.json.terrain.hb` 逐节点差分。`--mode runtime`（`?pad=runtime` 旧运行时台地）应复现 R5：`|Δ|>0.01` = 444 节点（`__zgPads.changed`=446、`|Δ|>0.05`=406）、`|Δ|>3 m` 0.601 km²、降幅 >10 m 49 / ≥20 m 23、最大 −62.8 m @ (-2039,-1894)（75.9→13.1）、7 处 0 m 圆盘；`--mode data`（缺省）应为 0 节点被改（当前 `landmarkPads` 为空）。报告见仓库根 `负向验证报告_A3台地_2026-12-24.md`；`npm run verify:pad` = `--mode data`（纳入 `verify:local`）。
- **`node tools/nat-eng-gate.mjs [--gate] [--data <path>] [--json] [--out tools/nat-eng-gate.json]`（V4.0 A3 离线只读诊断，~4 s）**：R5 口径 NAT/ENG 节点分类 + 三闸门（A 自然层 / B 设计层地标·建筑·路廊 / C 0 m 干地与 LAND_FLOOR）。分类口径与 `process-terrain` 同参数。闸门 A 主口径 = NAT 节点 vs `natAt`（平滑 DEM − 303.1 m；另附 vs iso 对照 `vsIsoUp/Down`，iso 含旧 BASE_DROP=7 偏差不可作 hRef）；闸门 B hRef 用 `natT=max(natAt, 台地 11 m)`（地标 = 非 waterCore 节点中位数；建筑 = **全部轮廓顶点 + 中心** natT 均值，输出 `buckets.hasBY/noBY` 与 topFail 200 条）；闸门 C 分区优先 王爷庙 300 m → 红圈 → 贡井/艾叶 → 其它。**基线（2026-12-24，进度 42）**：A PASS（NAT 95,473，0↑0↓，均值 +0.1）；B 地标 PASS（15/15 Δ≤2，最大 lanternworld 1.5，base 全 >0.5）；B 建筑 FAIL **9/9,735**（hasBY 0/928、noBY 9/8807 最大 2.9 m @ (4223,-1275)；b.y 已与 footprint natT 均值对齐）；B 路廊 FAIL（纵坡 >8% 段 / 核心 vs 相邻 NAT >2 m 节点未清零；**R8 起带 `cliffAttr` 陡坎距离分桶**：陡坎边 = 单格 55 m 落差 ≥15 m，≤120 m 留 A3、>120 m 显式移交 C5 且移交非销账。当前陡坡采样 near 2,862 / far 6,058，其中近陡坎仅 298 在地标影响圈（r+150 m）内、2,564 为圈外普通山路（移交 C5）；陡坡道路 near 224 / far 548（带 bridge 标签 5、隧道 4）；核心超限节点 near 62 / far 1,103。原型证实数据侧按 8% 限坡硬压需改 1.6 万节点、最大 ±60 m 且仍剩 5,555 陡坡，已否决）；C PASS（0 m 干地 0 节点）。`--gate` 未全过退出 1（`npm run verify:nateng`，**已接入 `verify:local`**；未清零前本地全量 verify 会因 nateng FAIL 红，属预期）。
- **`node tools/cliff-diagnose.mjs [--min 15] [--out ...] [--svg ...]`（V4.0 A3 收口诊断，离线只读 ~4 s；`npm run diagnose:cliff`）**：陡坎边 = 单格（55 m）落差 ≥15 m，连通聚类 + ≤250 m 合并病灶区；同口径统计陡坡采样（w≥5、≤10 m、纵坡 >8%）、hump 桥（复算 buildBridges：needLift>5）、桥面局部纵坡 >30%、manual 地标。产物 `tools/cliff-diagnose.json` + `.svg`（Chrome 无头截 `.png`）。**当前基线（新地形）**：陡坎边 1767（≥20m 1292 / ≥30m 798 / ≥50m 340）聚类 930；陡坡采样 9000（779 段路，6131 条无线索归属）；病灶 S1(-18,-2814) 两条燊海井路 hump + 145.5%@(7,-2918)（距陡坎 15 m）、S72(-2204,5644) 迎宾大道 hump、S13(-3629,585) caideng/cldmuseum manual；`bridge-whitelist.json` v4 = 挂账（非修复），销账验收 humpSuspects=0 + 白名单空 + 主跨净空 ≥0.5 m。
- **npm 验证脚本（P0-2）**：`verify:data`（check-landmarks + check-stats --strict + bridge-water-qc + bridge-tag-diagnose，离线，已进 CI）、`verify:ground`（check-ground --gate）、`verify:pad`（pad-diff-probe --mode data）、`verify:nateng`（nat-eng-gate --gate，已进 verify:local）、`verify:perf`（perf）、`verify:build`（build-guard 源码+产物自检，已进 check）、`verify:local`（data + smoke + ground + pad + nateng + perf，本地全量）。`perf-baseline.json` 的 `notes` 写明 calls 按 shot.shadow 分支（spawn shadow=true 用 1200，基线 v382 spawn 818 也超 800），bootMs 仅 WARN。CI（`.github/workflows/ci-pages.yml`）只跑 `verify:data` + build + smoke；GPU 类门禁不进 CI。**B2 只读保护（进度 90）**：`verify:ground` / `verify:nateng` 带 `--gate` 且无 `--out` 时只读、不刷新入库 JSON（`tools/ground-result.json` / `tools/nat-eng-gate.json`），终行打印「未写盘」；需重出入库证据时显式执行 `node tools/nat-eng-gate.mjs --out tools/nat-eng-gate.json`（~4 s）或 `node tools/check-ground.mjs --out tools/ground-result.json`（5–10 min，后台跑 + `TaskOutput`），临时证据把 `--out` 指向临时路径。`verify:nateng` 当前 FAIL 属闸门 B 建筑/路廊既有挂账（入库基线 `pass=false`），非 B2 改动引入。
- **离线复算口径**：必须用与运行时 `terrSample` 相同的**对角线三角剖分**（`u+v ≤ 1` 走 a-b-c，否则 b-d-c），不是双线性（同一座汇园路中跨：双线性 10.1 m vs 三角剖分 18.6 m，差 8.5 m）。数据侧 `terrain.hb` 为 int16（÷10），`x0/z0/dx/dz/nx/nz`。

## V4.0 A3 相关工具（2026-12-24 新增）

- `node tools/pad-probe.mjs`：**纯数据**（不起浏览器），打印 `data/game-data.json` 里 `landmarkPads` 的 `pad / r / base / maxDelta / 中心高程 / 水占比 / 陆地高程范围`。用于验证数据侧台地（`ZG_T_PAD=1 node tools/process-terrain.mjs` 生成；默认关闭，此时 `landmarkPads` 不存在）。
- `node tools/landmark-probe.mjs [--only id1,id2] [--q pad=runtime] [--json]`：**无头启动**游戏并打印 `window.__zgPlinthStat`（台基统计 + 线性地标的全范围地形/悬空/被埋/口径外面积 + 合并前的 offender 构件清单）。`--q pad=runtime` 可做旧口径 A/B（**已用它证明线性地标失配是 V3.8.2 就存在的**）。
- `node tools/district-map.mjs [--cx --cz --r --out]`：模范街区边界确认图（红圈 R=520 m + 地标 + 建筑/道路/水/公园），输出 `zigong-game/district_v40_proposed.png`。
- **线性地标已知失配**：zilaostreet / gongjing / aiye 是沿街/沿河模型，范围远超台地与门禁口径（口径外面积 84.7%–98.6%，最大被埋 19–35 m）。门禁只 WARN 不 FAIL，修复见任务卡 #24（建议阶段 C）。
- **冻结基线**：`zigong-game/baseline/v382/`（干净 worktree 重采，含 `README.md`：commit hash、dist 构建时间戳、干净声明）；旧采集保留在 `baseline/v382_1112_suspect/`。重采方法：`git worktree add <仓库外目录> v3.8.2-legacy` → 在 worktree 里 `build:all / check / smoke / check-ground --gate / shots / perf / check-flicker` → 拷回 `baseline/v382/`。
  **坑（已踩）**：**不要用 junction 把主仓库 `node_modules` 链进 worktree**——`git worktree remove --force` 会沿 junction 删掉主仓库 `node_modules` 内容（`npm ci` 可按 lockfile 恢复）。

## 无头截图（临时脚本，用完删除）

puppeteer-core 启动参数（没它 swiftshader 起不来）：

```
--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --no-sandbox --disable-dev-shm-usage
```

模板见 `external/web-game-playtest/` 的 Playwright 思路，本项目用 puppeteer-core：

```js
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: [...上面五项] });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
await page.goto(`file:///C:/Users/laiju/Desktop/GTAZG_DEMO/守护盐都.html?autostart=1&clean=1&${q}`);
await page.waitForFunction(() => window.__zgCtl && window.__zgCtl.t > 1.2, { timeout: 180000 });
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: name });
```

- 截图清单存 `tools/_shots_tmp.json`（`[{name,q}]`），图输出到 `zigong-game/`。
- **单次 PowerShell 超时上限 300 s，每张约 40–60 s → 每批 ≤4 张**；超时后先 `Get-Process chrome | Stop-Process -Force` 再续跑剩余机位。
- 每批截完用 Read 看图核对，再决定是否重拍。
- 收尾：需要入库的按 `preview_v<版本>_<名字>.png` 放进 `zigong-game/`（不要用 `_` 开头），临时脚本/临时图一律删掉（`cmd /c del /f /q`）。
- WSL/无头模式下默认是软件渲染，FPS 数字不代表真实显卡表现，仅作参考。

## 常见坑

- **鼠标被锁 / 鼠标瞬移 + 长方形边框（V3.8.2 已定位并修复）**：`autostart=1` 会走 `startGame() → requestLock() → canvas.requestPointerLock()`，在**无头 Chrome 里也会真实生效**，Chrome 调 Windows `ClipCursor` 把系统鼠标裁进无头窗口矩形并移到中心——表现就是用户鼠标瞬移、被一个长方形边框限制操作。修复：`NO_LOCK = navigator.webdriver || /HeadlessChrome/ || ?nolock` 时 `requestLock()` 直接 return，`startGame()` 走 `enableFreeLook(true)` 且不启 900 ms 看门狗。**所有无头 URL 必须带 `&nolock=1`**（perf/smoke/shots/check-flicker 已加）。另外按用户长期偏好：任何任务都不得使用桌面接管类工具（omni_device_use / computer_use / pipControl），网页测试一律 headless。
- 改 `src/game.js` 若出现 `xxx is not defined`，优先怀疑 LM 下标错位（`LM[12]/LM[13]/LM[14]` 与数组顺序强绑定）或改名后漏改调度行（约 6410 行附近）。
- 无头 Chrome 偶尔因上次超时残留进程导致新脚本卡死：先杀 chrome 再重试。
- **整块替换代码时会把夹在中间的函数一起删掉（S2 踩过）**：用 `s.indexOf(起点) → s.indexOf(终点)` 做区间替换时，起点与终点之间如果还有别的函数，会被一并删掉——本轮把 `waterYFor` 一直替换到 `const LM = [`，结果把 `applyLandmarkPads` 删了，`node --check` 仍然通过（语法合法），但启动时 `applyLandmarkPads is not defined`，表现为**探针一直等不到 `__zgBooted`、看起来像卡死**。替换前先 `Select-String` 确认区间内只有一个目标函数；替换后立刻 `Select-String -Pattern "function 目标名"` 复核。
- **探针「卡住」先怀疑启动异常，而不是等超时**：`waitForFunction('window.__zgBooted === true')` 在启动抛异常时不会立刻失败，页面 CPU 接近 0 就是征兆；此时应先在页面里抓 console error（或直接看 `node --check` 之外的运行时错误），别盲目重跑。
- **本机内存紧张时探针极慢**：free 内存 ~1 GB 时，一次 `check-ground` 要 5–10 分钟，perf 数字不可信；**不要并行跑两个浏览器探针**，会互相拖死。
- 截图是白天 `time=1` 时阴影/颜色最稳定，对比实景照片统一用 `time=1`。

- **进度 47（2026-12-24）**：高处小塘 noMask 后 `bridge-whitelist.json` v5 清空（`allow: []`，hump 3→0 全部销账）；`check-ground --gate` 主跨被埋 0、>30% 纵坡 0（非 hump 最大 28%），仅 3 条主跨净空 <0.5 m WARN（最小 0.05）；水域多边形被埋 0.4%（dinomuseum 0%），perf PASSED 38/42.7/45.1/51.8 fps。

- **进度 48（2026-12-24）**：台地湖床岸角统一——lakeBed 同时写 waterMask 岸角节点（跳过其他地标 r 内）；路廊陡坡 8,345 / 圈内 49、cldmuseum 台基恢复（hgt 7.25，不再 manual）、lanternworld 湖被埋 20%→10.4%；manual 只剩 gongjing/aiye + zilaostreet 线性 WARN。

- **进度 49（2026-12-24）**：大湖（≥80,000 m²，nanhu）也纳入 lakeBed（minFrac 0.15 → 整湖床 11.5 m，岸角同步），nanhu 湖被埋 73.6%→0%；check-stats 水域被埋改按实际水面高程（复刻 waterYFor ①②③）判定，保留原始 h>0.15 参考；圈内陡坡 49→38、近陡坎 2,258、陡坡 8,272（739 条路），GATE OK。


- **进度 51（2026-12-24，R9 落地）**：	ools/cliff-handoff-c5.mjs 生成 C5 移交清单（323 段 / 103 way；圈内 38 = caideng29/zilaostreet6/cldmuseum2/salt1，圈外 2,173）；
at-eng-gate.mjs 与 check-stats.mjs 采样改对角线三角剖分（gate 建筑 15、max 5.53 m；路廊 8,778/778 段；圈内仍 38）；	ools/water-lift.mjs 水面抬升诊断（WARN 5 片，最大 lanternworld 7.35 m）接入 erify:data；build-guard 用 THREE.REVISION 并校验全部内联脚本；perf 仍为进度 49 边缘 PASS（spawn 30.3，余量 0.3 fps）。
