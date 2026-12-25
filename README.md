# 守护盐都 · ZIGONG GUARDIANS（WRECK ZIGONG）

> 以 **OpenStreetMap 自贡市地理数据** 为底图的 3D 开放世界沙盒网页游戏：**单文件、纯离线**，双击 `守护盐都.html` 用 Chrome / Edge 打开即玩。
> 玩法致敬 [《守护软件园》Wreck Chengdu](https://shrjy.pangruitao.com/)（开源仓库 [Raytto/shrjy](https://github.com/Raytto/shrjy)，MIT），只借鉴思路与体验标准，不拷贝代码与素材。

**在线试玩**：<https://schwarzerrammuse.github.io/ZG_DEF_DEMO/>（GitHub Pages，CI 自动构建部署）
**当前版本**：V3.8.2 返工包（C① 无头指针锁豁免 + S1 贴图闪烁治理 + S2 坡地高程一致性） · **构建产物**：单文件 HTML 约 4.6 MB（three.js 已内联，零运行时依赖）

![红圈片区河谷台地](zigong-game/preview_v37_terrain_overview.png)
![街坊级填充样板区街景](zigong-game/preview_v37_block_street.png)

## 这是什么

- **地图**：OSM 自贡核心区 + 贡井 / 艾叶，世界范围约 20.5 km × 19.3 km（x −13100..7430，z −11100..8200），6373 条道路（含 186 座桥、31 条隧道共 7345 m）、118 段轨道、釜溪河 / 旭水河水系与 1713 片绿地。
- **城市**：9735 栋建筑（OSM 真实轮廓 + 贡井 / 艾叶 / 自流井沿街程序化填充 3520 栋 + 街坊级原型填充 926 栋，四不压 0 违规）+ 15 处带悬浮名牌的地标；397×353 高程网格（约 55 m 间距，参数化压平 + 沿河 11 m 台地剖面 + 水面掩膜 + 0.8 m 陆地台面）驱动的"山城台地"地形，173 片水域完整可见；18 m 栅格建成区地表全图 49.76 km²（红圈 4.87 km²，占 51.7%）。
- **画面**：Shader 天空（云 / 太阳 / 月亮 / 星空）、PCFSoft 实时阴影、后处理 Bloom + ACES 调色 + FXAA、标线道路 + 人行道、动态水面、约 5200 棵树 + 2600 盏路灯（夜间光斑）与车流前照灯。
- **玩法**：拆楼破坏积分、45 盏彩灯收集、守城挑战（5 波 + 首领"沉钟盐龙"）、盐晶震退、按 E 重建周边建筑；步行 / 打车（手刹漂移）/ 骑霸王龙；18 辆 AI 车流（车让人、互避绕行）、420 名行人；M 键大地图点地标传送、T 切换黄昏 / 白天 / 夜晚、V 切换视角。触屏自动显示虚拟摇杆。

## 操作

| 操作 | 按键 |
| --- | --- |
| 移动 / 奔跑 / 跳跃 | W A S D + Shift + 空格 |
| 开火（脉冲炮 / 裂隙重炮），切换武器 | 鼠标左键；1 / 2 |
| 盐晶震退（5 秒冷却） | Q |
| 按住重建周边建筑（约 260 m） | E（按住 0.8 秒） |
| 上车 / 下车、骑乘 / 下霸王龙 | F |
| 鸣笛 | H |
| 驾驶：油门 / 刹车倒车 / 转向 / 手刹漂移 | W / S / A·D / 空格 |
| 开启 / 停止守城挑战 | J |
| 盐都地图（点地标传送） | M |
| 第一 / 第三人称、切换时间 | V / T |
| 暂停 / 释放鼠标 | Esc / L |

## 版本进度

| 版本 | 主题 |
| --- | --- |
| V2.x | 对照实景照片重做 9 大地标、真实地形、桥梁隧道、后处理、行人车流、夜景 |
| V3.0 | 操作手感修复（鼠标视角 / 跳跃 / 地图缩放）+ 盐都大地图 |
| V3.1–V3.5 | 地图西扩贡井区、艾叶古镇、贡井老街：穿斗铺面 / 吊脚楼 / 南华宫 / 陈家祠堂 / 独脚天车 / 陡岩与瓦垄屋面 |
| **V3.6** | **自流井区街景（上）**：沿街填充 1750 栋、王爷庙、中国彩灯博物馆、自流井老街穿斗铺面街、西秦会馆翘角与金脊精修 |
| **V3.7** | **红圈片区城市底子 I**：地形参数化压平（红圈压平率 96%→36.9%）+ 河谷台地剖面 + 建成区地表铺装 + 1 km² 街坊级填充原型（覆盖率 26.37%）+ `tools/landmarks.mjs` 地标单一数据源 + [`红圈片区城市设计导则.md`](红圈片区城市设计导则.md) |
| **V3.8 前置** | **采纳 Reviewer 第 2 轮评审的 P0 修复**：填充四不压（压路/压水/压绿/越界 = 0）+ 水面掩膜（水域 h>0.15 占比 49.5%→0.0%）+ 铺装排除 `DATA.water` + `__zgUrban` 红圈分区 + `check-stats.mjs` 复算脚本 + `check-landmarks.mjs` 单一数据源收尾；V3.8 主体（铺开红圈 / 整片铺装 / 街道化）进行中 |
| **V3.8.1** | **采纳 R3 评审：地形三修 + 性能修复包**：删河道 40 m 清水走廊、水掩膜改为水域单元 + 岸角 0.1 m、基准面抬升 7 m、建筑基底 `b.y` 堡坎 874 栋；陆地降幅 >1 m = 0、零高度干地 1.19×、压平率新口径 33.5%；静态地标按材质合批 + 车/街景合批与阴影白名单 + 画质三档 + 真实 HUD fps（Mesh 20,382→1,853，draw calls 峰值 13,117→775，spawn 4.6→38–39 fps@Iris Xe 空闲；`npm run perf` 基准脚本） |
| **V3.8.2** | **返工包（进行中）**：C① 无头自动化不再锁用户鼠标（`requestPointerLock` 豁免）；S1 贴地层深度分层 + 相机裁剪面 + 闪烁探针 v2（远景地面闪烁 0.836% → 0.080%）；**S2 坡地高程一致性**：铺装 / 绿地 / 道路 / 人行道 / 铁轨与地形严格共形（层间穿插 16.7%–59.5% → 0%）、地标局部台地（15 处地标 0.6r 高差 7.06 m → 0 m）、路灯行道树落地（最大高差 39.25 m → 0.15 m）、湖面随地形（地标旁湖面被埋 100% → 0%）、新增 `tools/check-ground.mjs` 门禁 |
| **V4.0** | **结构/渲染底座重构（进行中）**：A1 模块拆分收口（`game.js` 7,526 → 约 1,250 行，36 个 ESM 模块）+ A3 地形单一数据源 + B3 静态阴影缓存 + **B1 批次化**（车辆 76 辆 → 23 个 InstancedMesh 批次；9,735 栋建筑按 72 m cell / 1,440 m tile 合并为 166 Mesh，损伤走 72 m cell overlay；车灯 2 批次，R16 P1 返工后玩家车共享 1 槽 cap 23；A4 空间索引与 frustum 审计、B1 批次化与 B2a 首切片已落地（`src/render/static-chunks.js` 拆块 + 紧致 AABB 相机剔除、地标纯色合批、A6-1 探针 v3、A5a 构件接口、C1 街区只读门禁探针、A7-1 报告）；B1 经 R18 收口通过，B2a 均值达 ≥30% 首切片门槛、单机位 tris 尚超线待 WB 研判；**实测数字与门禁计数快照一律以 `workbuddy/进度主文件.md` 最近一轮为准**；详见进度更新 84–89） |
| V3.8 → V4.2 | 街道化（街墙 / 树 / 家具）→ 地标补全精修 → 贡井台地 → 玩法与系统 → 工程拆分（详见 `下一步开发计划.md`） |

### 已对照实景照片精修的地标

- **自流井（V3.6）**：王爷庙（釜溪河石矶条石高台 + 重檐翘角楼阁 + 黄桷树）、中国彩灯博物馆（阶梯方体块 + 圆盘花窗 + 红褐挑檐框 + 大台阶前广场）、自流井老街（解放路 / 中华路穿斗铺面）、盐业历史博物馆 / 西秦会馆（四重檐黑瓦金脊 + 三段上扬翘角）。
- **贡井（V3.1–V3.5）**：贡井老街（牌坊 + 穿斗街 + 河街吊脚楼 + 陡岩大石梯 + 南华宫 / 陈家祠堂 / 大公井 / 顺岩井独脚天车 / 千佛寺）、张家花园券廊洋楼、艾叶古镇。

> 所有模型均为游戏化演绎的程序化建模（Canvas 材质，零外部贴图），不是测绘级复原；实景参照来自自贡网、贡井区政府、图虫等公开照片，已在 `守护盐都-README.md` 逐版注明来源。

<p>
  <img src="zigong-game/preview_v36_wangyemiao.png" width="49%" />
  <img src="zigong-game/preview_v36_cldmuseum.png" width="49%" />
</p>
<p>
  <img src="zigong-game/preview_v38_river_visible.png" width="49%" />
  <img src="zigong-game/preview_v38_overview.png" width="49%" />
</p>

其余 70+ 张各版本预览图在 `zigong-game/preview_*.png`。

## 直接游玩 / 本地构建

```powershell
# 直接玩：双击仓库根目录的 守护盐都.html（Chrome / Edge）

cd zigong-game
npm install          # 只有 esbuild 和 puppeteer-core 两个 devDependencies
npm run build:all    # 产出 dist/（静态站点版）并重新生成根目录 守护盐都.html
npm run smoke        # 无头 Chrome 冒烟测试（单文件版启动 / dist 版启动+爆炸，期望 2/2）
```

调试 URL 参数（单文件版或 `dist/index.html` 后追加）：`?autostart=1&clean=1&time=1`（0 黄昏 / 1 白天 / 2 夜晚）、`?orbit=<地标id>,dx,dy,dz,ty`、`?cam=x,y,z,tx,ty,tz`、`?at=x,z`、`?map`、`?post=0`。地标 id：`caideng / salt / shenhai / dinomuseum / fangte / lanternworld / nanhu / laoyan / ziliujing / gongjing / zhangboqing / aiye / wangyemiao / cldmuseum / zilaostreet`。

## 目录结构

```
GTAZG_DEMO/
├─ AGENTS.md                 常驻地图（≤100 行：分层、硬规则、代码地图、门禁速查）
├─ README.md                 本文件（GitHub 首页）
├─ 守护盐都-README.md         按版本倒序的详细改动史（含实景参照来源）
├─ 下一步开发计划.md           现状总览 + 每轮「进度更新」历史（现行顺序见 workbuddy/现行计划_V4.5.md）
├─ 守护盐都.html              单文件离线成品（由构建生成，入库）
├─ zigong-game/
│  ├─ src/                    game.js（单 IIFE，Three.js 场景/物理/玩法/地标）、index.html、style.css
│  ├─ data/game-data.json     OSM 处理后的地理数据（约 3.3 MB，入库）；raw_* 原始抓取不入库
│  ├─ tools/                  fetch-*（OSM / 地形）、build-data、infill-ziliujing、process-terrain、build、smoke、perf、shots（常驻截图）、check-flicker（闪烁探针 v2）、check-ground（坡地高程一致性体检 + 门禁）等
│  ├─ dist/                   静态站点构建产物（不入库，由 CI 生成）
│  ├─ preview_*.png           各版本预览截图
│  └─ skills/                 开发侧技能库（自有 4 个 + external/ 8 个开源 gamedev 技能，见 skills/SKILLS.md）
├─ workbuddy/                 Review 助手（WorkBuddy）工作区：现行计划_V4.5.md、reviews/ 评审意见、进度主文件、待办清单、skills/
├─ ref/shrjy/                 《守护软件园》参考仓库（不计入版本管理）
└─ .github/workflows/         CI：构建 + 冒烟 + GitHub Pages 自动部署
```

## 数据与致谢

- 地理数据来自 **© OpenStreetMap contributors**（ODbL 1.0）与 **© Overture Maps Foundation** Buildings `2026-12-16.0`（ODbL 1.0；含 Esri Community Maps、Microsoft Global ML Building Footprints、Google Open Buildings、USGS 3DEP、Qian Shi et al. 2023、BTN 2024 ign.es、City of Vancouver 等来源署名）；建筑高度补充来自 **CMAB v2**（Zhang、Zhao、Long，2025，CC BY 4.0）与 **CBMF v2**（Zheng et al.，2026，CC BY 4.0）；地形高程来自 AWS Terrain Tiles（terrarium）。数据许可、逐项署名与修改说明见 [`DATA_LICENSE.md`](DATA_LICENSE.md)。
- 灵感来源：**《守护软件园》Wreck Chengdu**（MIT）——<https://github.com/Raytto/shrjy>。
- 开源技能：`zigong-game/skills/external/` 下 8 个技能引自 [gamedev-skills/awesome-gamedev-agent-skills](https://github.com/gamedev-skills/awesome-gamedev-agent-skills)（Apache-2.0）。

## 协作约定

- **Review**：`workbuddy/` 由独立 Review 助手维护，每轮产出 `reviews/评审意见_*.md` 与 `reviews/指导_豆包work_*.md`；开发计划需采纳其意见（见 `下一步开发计划.md` 顶部修订后的 V3.7→V4.2 表）。
- **交接**：新 session / 新电脑接手，先读根目录 `AGENTS.md`（≤100 行地图，指向 `.workbuddy/memory/MEMORY.md`、`workbuddy/现行计划_V4.5.md`、`workbuddy/进度主文件.md` 与命令手册），再按需要读 `workbuddy/reviews/` 最新评审。
- **纪律**：遵守 `AGENTS.md` 的五条硬规则（A1 单一事实源、写入即提交、V4.5 评审节奏、门禁只读保护、最小改动约束）；非必要不新增文档、不复制实测数字；每次交付给出「实测数字（只写进度主文件）+ 截图 + `npm run check` / `smoke` 通过」。

## License

- 代码：[MIT](LICENSE)
- 地理数据库及衍生数据（`game-data.json`、`data.js`、`dist/` 与单文件版内嵌数据）：[ODbL 1.0](DATA_LICENSE.md)
