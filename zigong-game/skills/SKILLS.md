# zigong-game/skills/ · 开发侧技能清单

> 面向《守护盐都》开发 session（豆包 work）的技能库：**自有技能**沉淀本项目自己的流程与约定，**引入技能**放在 `external/`。所有文本均随工程入库，其他电脑/session 接手时直接读本文件即可。
> Reviewer（WorkBuddy）的技能在 `workbuddy/skills/`，清单见 `workbuddy/SKILLS.md`。

## 1. 自有技能（按本项目实践沉淀）

| 技能 | 位置 | 什么时候读 |
| --- | --- | --- |
| **zigong-build-verify** 构建与验证 | `skills/zigong-build-verify/SKILL.md` | 改完代码/数据要构建、跑 smoke / check / perf、无头截图与探针时（调试 URL 参数 `orbit/cam/at/time/clean/nolock/freeze/conform/pad/carve`、常驻工具 `tools/shots.mjs` / `tools/check-flicker.mjs` / `tools/check-ground.mjs`、**V4.0 A3 新增** `tools/pad-probe.mjs`（数据侧台地）/ `tools/landmark-probe.mjs`（台基与线性地标诊断）/ `tools/bridge-probe.mjs`（桥面净空 P0-1，`__zgBridges.stat`）/ `tools/bridge-water-qc.mjs`（桥标签 vs 水体距离离线质检）/ `tools/bridge-tag-diagnose.mjs`（hump 桥 OSM 标签诊断）/ `tools/pad-diff-probe.mjs`（运行时 vs 数据侧地形差分负向验证）/ `tools/nat-eng-gate.mjs`（R5 口径 NAT/ENG 分类 + 双向高程闸门）/ `tools/bridge-whitelist.json`（P0-1③ 跨山脊白名单）/ `tools/district-map.mjs`（模范街区图）、`pad` 三态语义、`__zgPads`/`__zgPlinthStat`/`zgLandmark.fullRange`、冻结基线 `baseline/v382` 与重采方法、`__zgCtl.jitter·layers·clip·terr·drape`、`__zgSceneRef`/`__zgPadClusters`、**无头必须带 `&nolock=1` 否则会锁住用户鼠标**、超时处理、**区间替换代码误删函数的坑**、**worktree 不要 junction 共享 node_modules 的坑**） |
| **zigong-data-pipeline** 地理数据管线 | `skills/zigong-data-pipeline/SKILL.md` | 坐标系换算（LAT0 29.36 / LON0 104.805）、`game-data.json` 结构、15 地标单一数据源 `landmarks.mjs`、`build-data` / `infill-ziliujing` / `infill-blocks` / `process-terrain` 用法与"缺 raw 不能重建"的坑、**统一复算口径 `check-stats.mjs`** 与 `check-landmarks.mjs` |
| **zigong-landmark-modeling** 地标建模 | `skills/zigong-landmark-modeling/SKILL.md` | 新增/精修地标或建筑：`LM` 数组与下标调度、`box/cyl/lambert/lmTexMat/makeChineseRoof/makeSign/addLandmarkBase/gongjingHouse` 等辅助、已精修样例、实景照片→建模→orbit 截图迭代流程 |
| **zigong-git-handover** 交接与 Git 纪律 | `skills/zigong-git-handover/SKILL.md` | 新 session/换电脑接手、SSH `ProxyCommand=none`、本机 git 怪癖、提交推送、**每次任务后必做的 md 文档清单**、与 WorkBuddy 协作约定 |

## 2. 引入的开源技能（`skills/external/`）

来源：GitHub [gamedev-skills/awesome-gamedev-agent-skills](https://github.com/gamedev-skills/awesome-gamedev-agent-skills)（Apache-2.0），提交 `2edd54a2`（2026-12-21）浅克隆后按目录原样复制，未改动内容（仅在此登记）。

| 技能 | 原分类 | 本项目用途 |
| --- | --- | --- |
| `threejs-scene-setup` | web-engines | three.js 场景/渲染器/相机/循环的基础设置排查 |
| `threejs-materials-lighting` | web-engines | 材质发黑/过曝、阴影 acne、tone mapping、EffectComposer 变暗的排查 |
| `shader-programming` | disciplines | 自写 Shader（天空、水面、后处理 FILMIC_GRADE）参考 |
| `performance-optimization` | disciplines | 首屏 35–60 s、8800 栋建筑 + 数千棵树 + 2600 路灯的 InstancedMesh / 分级构建优化 |
| `procedural-gen` | disciplines | 街坊级填充、院落/小区两种生成模式、确定性种子 |
| `level-design` | disciplines | 「红圈片区城市设计导则」、1 km 连续步行街区的度量与验收 |
| `save-systems` | disciplines | V4.1 存档（localStorage）与设置面板 |
| `web-game-playtest` | web-engines | 无头浏览器试玩测试、每地标 orbit 截图 0 error 的回归思路 |

> 用法：先读对应 `SKILL.md` 再动手；它们是通用引擎经验，与本项目冲突时以自有技能和 `workbuddy/reviews/` 的约束为准（例如本项目硬约束"零外部贴图、单文件离线"，不引入 gltf/外部模型）。

## 3. 新 session 上手顺序

1. 本文件 → `zigong-git-handover` → `zigong-build-verify`（先把工程跑起来：`npm install` → `npm run build:all` → `npm run smoke`）。
2. 读 `../下一步开发计划.md` 顶部「最新现状总览」+ 末尾最新「进度更新」→ 读 `workbuddy/reviews/` 最新评审与指导。
3. 按计划开工时再按需读 `zigong-data-pipeline` / `zigong-landmark-modeling`。
4. 收尾按 `zigong-git-handover` 的「每次任务收尾必做」执行。