# 守护盐都 · Agent 入口地图

> 本文件只做「地图」：什么存在、去哪找、少数几条硬规则。详细内容按需加载，不在此复制。
> 项目：OSM 自贡市底图的单文件离线 3D 沙盒（Three.js **r180** 现行，序 2.5b 已完成）；`main` 单分支。

## 分层与按需加载

| 层级 | 文件 | 何时读 |
| --- | --- | --- |
| 常驻地图 | `AGENTS.md`（本文件，≤100 行） | 每次接入 |
| 协作约定 / 踩坑教训 | `.workbuddy/memory/MEMORY.md`（约 101 行） | 每次接入；写文件前 |
| 现行计划与顺序 | `workbuddy/现行计划_V4.5.md` | 开工 / 排期 / 评审前 |
| 实测数字唯一汇总权威 | `workbuddy/进度主文件.md`（按时间追加，读最近一轮 + 长期遗留） | 核数字、写汇报前 |
| 评审索引与裁决 | `workbuddy/README.md` + `workbuddy/reviews/` | 查历史裁决 / 写新评审 |
| P3 待办 / 活挂账 | `workbuddy/待办清单.md` / `zigong-game/tools/hang-list.json` | 认领或销账 |
| 命令与工具手册 | `zigong-game/skills/zigong-build-verify/SKILL.md` | 跑门禁、复现探针 |
| 历史过程 | `下一步开发计划.md`（进度更新 1–96）、`守护盐都-README.md`、`重构整改计划_V4.0_2026-12-24.md` | 只在追溯历史时读，**不为查现状通读** |
| 在线主文件 | `https://www.workbuddy.cn/space/d/R19F732FxRdJVdojhEwuWg` | 每轮同步 |

## 五条硬规则

1. **A1 单一事实源**：实测性能/审计数字只写 `workbuddy/进度主文件.md` 最近一轮；机器产物是原始证据；其余文档只留目标门槛与指针。
2. **写入即提交**：评审 / 指导 / 进度写入 `workbuddy/` 后立即 `commit + push origin main`，不等二次确认；每轮同步在线主文件（先双向核对条目，以本地干净基底整篇覆盖）。
3. **评审节奏（V4.5）**：只对 P0/P1、争议取舍与阶段节点开评审；P2 留评审正文（一句话 + 落点），P3 进待办清单；不降 R17 验收门槛。
4. **门禁只读保护**：`verify:ground` / `verify:nateng` 无 `--out` 时只读、不刷新入库 JSON；重出证据显式带 `--out`（命令见 SKILL.md）。`verify:nateng` 当前 FAIL 属既有挂账，非回归。
5. **最小改动约束**：非必要不新增文档、不改无关文件；文档只写落点、不复制实测数字；不为压行数删决策、边界或挂账原因。

## 代码地图（`zigong-game/src`，43 个 JS/MJS）

| 目录 | 职责 |
| --- | --- |
| `game.js` | 启动 IIFE、主循环、全局状态与 `__zgCtl` 调试口 |
| `core/` | 常量、地形 / 水面 / 桥 / 几何纯函数（单一数据源） |
| `city/` | 建筑批次、cluster 几何、地标（16 处；`landmark-hospital.js` 为自贡市第一人民医院）、A4 空间索引、A5a 构件接口 |
| `render/` | InstancedMesh 批次、材质 / 贴图 / 立面、B2 静态拆块与剔除、B3 阴影缓存 |
| `terrain/` | 地表共形、水 ribbon |
| `actors/` | 车辆批次与 AI、行人、模型 |
| `gameplay/` `input/` `ui/` `fx/` `audio/` `world/` | 玩法动作与逐帧更新、键鼠触屏、HUD / 地图、特效、音效、场景装点 |

产物：`守护盐都.html`（根目录单文件，构建生成并入库）、`zigong-game/dist/`（不入库；`build-dist.mjs` 写入 `zg-dist-stamp`，`perf`/`smoke` 启动前断言新鲜度，改 `src/` 后必须先 `npm run build:all`）。数据：`zigong-game/data/game-data.json`（OSM + Overture Buildings 自贡小窗 + CMAB v2 / CBMF v2 建筑高度，逐栋 `hsrc/conf`（双源记 `hsrc2/conf2`），单一数据源；许可与署名见根 `DATA_LICENSE.md`）。

## 门禁速查（在 `zigong-game/` 下）

`npm run check`（A2 guard / scope / late-bind / components / gate hygiene）· `npm run build:all` · `npm run smoke` · `npm run verify:district` · `npm run verify:ground` · `npm run verify:nateng`（已知 FAIL）· `node tools/shadow-ab.mjs` · `npm run flicker:v3`。`perf`/`smoke` 会占用/比对 `dist`，`perf` 默认覆盖 `tools/perf-result.json`，临时验证后记得 `git checkout -- tools/perf-result.json`。A6-2 起：`flicker:v3` 默认按 `tools/flicker-v3-baseline.json` 做 `maxPct+0.10pp` 门禁并输出到临时文件（重出基线用 `--out tools/flicker-v3-baseline.json --no-gate`）；`perf` fps 硬门槛仅基线 GPU GTX 1050 Ti 生效、其他 GPU 仅 WARN；`shadow-ab --gate` 按容差判定，跨版本仍须人工目检；dist stamp 单一实现为 `tools/dist-stamp.mjs`（含 `tools/landmarks.mjs`）。A5b 样板楼：`?a5b=1` 或 `__zgCtl.sampleHouse.enable()/stats()/demolish()/rebuild()`（默认延迟创建、不入 scene，不影响现有画面）。详口径见 `workbuddy/进度主文件.md` 最新条目。

## 接手最少步骤

1. 读本文件 + `MEMORY.md` + `进度主文件.md` 最近一条 + `现行计划_V4.5.md`。
2. `git status -sb` + `git log --oneline -10` + `workbuddy/reviews/` 最新评审正文。
3. 独立 Reviewer 不直接改 `src/` 业务代码（用户明确要求时除外）。
