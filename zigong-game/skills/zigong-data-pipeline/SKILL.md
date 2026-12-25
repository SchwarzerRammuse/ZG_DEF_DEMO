---
name: zigong-data-pipeline
description: 《守护盐都》地理数据管线：坐标系换算、data/game-data.json 结构与统计口径、OSM 抓取与 build-data.mjs、沿街填充脚本（infill-ziliujing.mjs 等）、地形高度场（fetch-terrain-hires / process-terrain）以及"本机缺 raw 文件不能直接重建"的避坑说明。改数据、加地标坐标、查某处覆盖/合法性时读。
---

# 守护盐都 · 地理数据管线

## 坐标系

- 原点：`LAT0 = 29.36, LON0 = 104.805`（`tools/build-data.mjs` 顶部）。
- `x = (lon - 104.805) × 111320 × cos(29.36°) ≈ (lon - LON0) × 97000`（向东为正）
- `z = (29.36 - lat) × 110540`（向南为正，即世界 -z 是北）
- 覆盖范围（`meta.bounds`）：x −13100..7430，z −11100..8200（约 20.5 × 19.3 km）。
- 全部 15 处地标坐标（`src/game.js` 约 L101–117 的 `LM` 数组）：彩灯公园 (−3772,451)、盐业历史博物馆 (−3559,911)、燊海井 (−1917,−1866)、自贡恐龙博物馆 (2060,−4330)、方特恐龙王国 (1864,−4866)、中华彩灯大世界 (4108,−1258)、南湖公园 (−2818,4133)、老盐场1957 (−2846,−1418)、自流井区政府 (−2952,2194)、贡井老街 (−9370,1046)、张家花园 (−8749,1828)、艾叶古镇 (−12388,409)、王爷庙 (−3625,1198)、中国彩灯博物馆 (−3759,623)、自流井老街 (−3560,800)。
- 快速把经纬度换世界坐标：`node -e "const L=(lat,lon)=>[Math.round((lon-104.805)*111320*Math.cos(29.36*Math.PI/180)),Math.round((29.36-lat)*110540)];console.log(L(29.35,104.77))"`

## `data/game-data.json`（约 3.3 MB，**入库**）

顶层键：`buildings / roads / rails / water / waters / parks / greens / forests / pois / terrain / meta`。

| 键 | 形态 | 说明 |
| --- | --- | --- |
| `buildings` | `{p:[x,z,x,z…] 足迹、h 高度、t 类型 0 低层 / 1 高层 / 2 商铺、n 名称可空、r 来源 id、hsrc 来源、conf 0–1 置信度}` | 当前 12,761 栋（OSM 4,459 / Overture 段 3,659 / infill 3,781；A7-2 高度合并后 hsrc：cbmf 3,820 / cmab 423 / overture 278 / osm 4,459 / infill 3,781，hsrc2 572）。`r` 为 OSM way id（实测可到 1.57e9！）；程序填充为 `800000000+`（贡井/艾叶，`800,000,000..800,100,000`）、**`1900000000+`（自流井沿街，V3.8 从 900049423+7i 迁来，旧段与 OSM id 重叠）**、`2000000000+`（街坊级填充）、**`1700000000+rawIndex`（Overture 自贡小窗，2026-12-26 新增，避开 2e9 四不压口径）**。规则：程序 id 段一律 ≥1.7e9 且避开 2e9 四不压段；高度合并会改写 OSM/Overture 的 hsrc，**识别来源一律以 r 段为准**（Overture 段 `[1700000000,1710000000)`；OSM = r<1.6e9 且排除 800M 段） |
| `roads` | `{p, w 宽度, c 等级, n 名称, b 桥, tn 隧道}` | 6373 条。`c1/c2` 等为等级；查某条街用 `r.n === '解放路'` |
| `rails` / `water`(线) / `waters`(面) / `parks` / `greens` / `forests` | 同上 flat 数组 | 公园 `parks` 是面多边形，可做点在多边形内判定 |
| `pois` | 130 个 POI | 地图注记 |
| `terrain` | `{x0,z0,dx,dz,nx,nz,hb}`，397×353 网格（~55 m） | `hb` = Int16(0.1 m) 小端 base64（373,712 字符）；`game.js` 加载时解码为 `TERR.h`（Float32，米），`terrSample(x,z)` 运行时双线性采样；兼容旧 `terrain.h` 数组 |
| `meta` | `bounds`, `counts` | 改完 buildings 要同步 `meta.counts.buildings` |

## 脚本一览（`tools/`）

- `merge-building-sources.mjs`：为缺失 `hsrc/conf` 的建筑幂等补齐本地来源（OSM / infill），默认只读、`--write` 写回；`check-building-schema.mjs` 校验每栋 `hsrc/conf` 与署名（挂 `verify:build`）。
- `merge-overture-buildings.mjs`：A7-2 Overture Buildings 自贡小窗（R=1520 m）接入，读 `data/raw_overture_zigong.json`（gitignored）；过滤 <16 m² / 非简单环 / OSM 副本（按 r 段识别，兼容高度合并后 `hsrc=cbmf/cmab` 的 OSM）/ 自身重叠，替换重叠 infill（当前已把重叠 infill 清完，`droppedInfill=0`），生成 `hsrc='overture'`、默认 h=13.3、conf=0.30、`r=1.7e9+rawIndex`；**R27+R28 足迹级保护带**：面积质心/任一顶点/轮廓边与 `data.parks` 公园多边形相交，或足迹任一点/边距任一 `LANDMARKS` 中心 ≤ `r` 的候选跳过（不落盘，但登记为 blocker 防止后被选中的重叠候选侵入），当前 skip small=180 / nonsimple=1 / protected=105（park 77 + landmark 28）/ osmHit=347 / selfOverlap=7，selected=3,659；`isOurs` 仅按 r 段识别。默认只读、`--write` 写回、可重复运行。改完建筑数据后跑 `process-terrain.mjs`；许可/署名见根 `DATA_LICENSE.md`。
- `extract-height-sources.py` → `merge-height-sources.mjs`：A7-2 CMAB v2 / CBMF v2 高度源接入（两源均 CC BY 4.0）。原始包 `data/sichuan.zip`（CMAB，Figshare 27992417）与 `data/raw_cbmf_sichuan.rar`（CBMF，Zenodo 18595960）gitignored，需自行下载；Python 依赖 `pyogrio/geopandas/shapely/pyproj/numpy`（临时 `--target` 安装即可，不进构建链）。`extract-height-sources.py` 先解压/读取压缩包，按面积 8–200,000 m²、Height (1,400]、面积比 0.47–2.12、IoU≥0.38、交集≥小面 62% 匹配（不按高度挑），输出 `data/raw_height_matches.json`（gitignored）；OSM 显式 height/levels（`hsrc=osm` 且 conf≥0.75）不改。`merge-height-sources.mjs`（默认只读、`--write` 写回，幂等）只改 `h/hsrc/conf`（双源命中记 `hsrc2/conf2`）：单源 CBMF=`cbmf` 0.62、CMAB=`cmab` 0.58；双源高度接近（比值 ≤1.25 或差 ≤2 m）几何平均 `cbmf` 0.66 + `hsrc2=cmab`；冲突按 (IoU,交叠面积) 择优。高度限制 4.5–125 m、0.1 m 量化；t 不改。数据顺序：`merge-overture-buildings.mjs --write` → `process-terrain.mjs`（外源轮廓改变 footprint，需重算 `b.y`/台地）→ `merge-height-sources.mjs --write`（重跑 Overture 会重置其默认高度，需再跑高度合并）。当前 12,761 栋中 4,243 栋应用（cbmf 3,820 / cmab 423 / overture 默认 278；双源 572 记 hsrc2/conf2），OSM 显式保留 89 栋。`check-building-schema.mjs` 会条件式校验 `meta.attribution` 的 Overture/CMAB/CBMF/第三方完整署名，并断言 `r` 唯一与 Overture 段占用。当前 `tools/district-gate.json` 快照：523 栋 / 覆盖 11.55% / 均高 11.4 m / ≥30 m 4 栋；avgHeight 11.0 为实测口径临时下限（恢复条件见脚本 `AVG_HEIGHT_BASELINE`）。
- `fetch-osm.mjs` / `fetch-buildings.mjs`：抓 OSM（overpass），写 `data/raw_osm_features.json` / `raw_osm_buildings.json`（**不入库**，gitignored）。
- `build-data.mjs`：raw → `game-data.json`。含 `ZONES` 沿街填充（`gongjing` 贡井、`aiye` 艾叶、`ziliujing` 自流井）与 `NOBUILD` 地标禁建圆。**前提是 `data/` 有完整东西两块 raw 文件**。在缺 raw 的机器上跑会把贡井数据弄丢——先 `git status` 看 `data/game-data.json` 是否被改坏，必要时 `git checkout -- data/game-data.json`。
- `landmarks.mjs`：**15 处地标单一数据源**（`LANDMARKS` id/name/x/z/r(压平半径)/nb(禁建半径)/zone、`LM_BY_ID`、`NOBUILD`、`LANDMARK_XY`、`ZILIUJING_ZONE`）。加地标先改这里；V3.8 起 `process-terrain.mjs`、`build-data.mjs`、`infill-blocks.mjs`、`infill-ziliujing.mjs` 全部 import，`tools/check-landmarks.mjs` 校验与 `game.js` LM 一致（`npm run check:landmarks`）。
- `infill-blocks.mjs`：**街坊级填充**（V3.7 引入，不依赖 raw，幂等：每次先删 `r>=2e9` 再按 seed 20261223 生成）。1 km² 样板区 `BOX={minX:-4250,maxX:-3250,minZ:1250,maxZ:2250}`，PITCH 6 m、巷缝 0.7 m；**逐栋 4 角 + 中心四不压**：距车行道边缘 ≥2.5 m（非隧道路/w≥3.5 + 轨道 hw3.2）、不在 `water`/`greens`/`parks`/`forests`、距 `waters` 中线 ≥w/2+5 m、全在框内，先 `Math.round` 再校验；`--stats` 只统计并打印四不压 audit；当前 placed 926、四不压 0/0/0/0、样板区覆盖 25.97%。
- `infill-ziliujing.mjs`：**不依赖 raw** 的补丁脚本，直接读 `game-data.json` 重建自流井沿街填充 1750 栋（seed 20261223，**V3.8 起幂等**：先删 `r` 在 1.9e9–2e9 或旧序列 `900049423+7i` 的旧批再建）；删掉 OSM 旧「王爷庙」轮廓。
- `check-stats.mjs`：**对外数字的唯一复算口径**——覆盖（BOX / CORE）、四不压（仅 r≥2e9）、水域埋没（`water` 多边形 8 m 采样 h>0.15）、红圈压平率、硬地（复刻 `game.js buildUrbanGround` 的 18 m 栅格，全图 + 红圈分区）；`--strict` 未达标退出码 1；`npm run check` = check-landmarks + check-stats --strict。
- `check-landmarks.mjs`：校验 15 处地标在 `landmarks.mjs` 与 `game.js` LM、各工具脚本 import、`meta.counts` 一致，可进 CI。
- `fetch-terrain-hires.mjs` → `data/raw_terrain_hires.json`（199×177，AWS terrarium，可直连）；`process-terrain.mjs` → 从 raw 重采样到 397×353 并写回 `terrain`（**V4.0 R5 任务 A 口径，2026-12-24**：`BASE_DROP=0`（BASE=河面均值 303.1 m），`natAt=max(0, 平滑DEM−BASE)`、`natT=max(natAt, 河岸 11 m 台地)` 为统一局部自然参考；取消「压平=归零」，主循环混合顺序 **地标 → 路廊 → 建筑**（地标 r 内 natT 中位数、`waterCore` 才算水、非 keepLow 取 `max(LAND_FLOOR 0.8, med)`、王爷庙 keepLow base 0 且区内跳 floor；路廊 = 最近中线点 natT，FLAT 14 / BLEND 52；建筑 = footprint **全部轮廓顶点 + 中心** natT 均值；`LAND_FLOOR` 全图生效；水面 `waterCore` 规则：已抬升整片水面 → `base−LAKE_DEPTH(1.2)`；未抬升水面落在地标平区 `lmW===0` 内 → 取台面 `hp` 填平（nanhu 2 节点）；其余严格在多边形内 → 0 最优先（**2026-12-24 R6/R7 补丁**：`water` 多边形 ≥50% 采样在非 keepLow 地标 r 内时，其全部 `waterCore` 湖床 = `base − LAKE_DEPTH(默认 1.2 m)` 本地水位，对齐 `game.js waterYFor` 规则①；caideng 湖床 31.9 m；nanhu r 100→112（`landmarks.mjs` 与 `game.js LM_R` 同步，覆盖 55 m 网格双线性边界），nanhu 台基 10.98 m 落地；湖外仍 0）、`waterMask` 岸角 `WAT_EDGE=0.1`；输出 15 条 `landmarkPads`+`padStats`、建筑 `b.y` 按 footprint **全部轮廓顶点 + 中心** natT 均值（水掩膜削低 >0.3 m 时写入；不再取 55 m 格点 hPre 双线性）；`ZG_T_LEGACY=1` 可生成隔离基线；环境变量 `ZG_T_*` 可覆盖，`ZG_T_OUT` 先写测试文件、`ZG_T_PAD=0` 关混合；耗时 ~5 s）。15 个基地 base：caideng 33.1 / salt 11 / shenhai 54.8 / dinomuseum 23.2 / fangte 13.3 / lanternworld 7.2 / nanhu 12.7 / laoyan 40.8 / ziliujing 0.8 / gongjing 19.8 / zhangboqing 36.7 / aiye 10.7 / wangyemiao 0 / cldmuseum 23.3 / zilaostreet 8.5（m）。

## 数据统计的常用口径

```js
// 覆盖率：足迹面积 / bbox；沿街某街的楼；地标半径 N m 内的楼数
const D = JSON.parse(fs.readFileSync('data/game-data.json','utf8'));
const polyArea = p => { let a = 0; for (let i=0,j=p.length-2;i<p.length;j=i,i+=2) a += p[j]*p[i+1]-p[i]*p[j+1]; return Math.abs(a)/2; };
// 建筑足迹合计、核心区（x −4700..−2800, z 120..4650）覆盖率等
```

- 已知基线（V3.8.1，2026-12-23，`node tools/check-stats.mjs --strict`）：建筑 9735 栋（874 栋带 `b.y`）；原型区（BOX 1 km²）25.97%；自流井核心 11.70%；四不压 0/0/0/0；水域 h>0.15 占比 0.1%（最高 5.39 m；0 重 / 3 部分 / 170 正常）；陆地节点相对隔离基线降幅 >1 m = 0（对已提交 V3.7 hb 20 个，附口径）；零高度干地 7.98 km² / 水域 6.68 km² = 1.19×；地标 r40 最大高差 0.00 m；建筑基底降幅 >1 m = 0 栋；压平率新口径（排除水域，陆地节点 h<1.0）红圈 33.5%（旧口径 h<0.05 为 3.8%）；硬地全图 49.76 km²、红圈 4.87 km²/9.43 km² = 51.7%。注意：V3.7 文档的 13.36% / 6.06% 为面积函数少算，已撤回；V3.8 前置的「压平率 10.4% 达标」「0.8 m 驳岸基座」「waters 中线 40 m 走廊」已由 V3.8.1 修正/撤回。Reviewer（R2/R3）目标：核心覆盖 ≥20%、红圈硬地 ≥60%、街墙率 ≥80%、性能门槛见 `tools/perf-baseline.json`；标准见根目录 `红圈片区城市设计导则.md`。

## 加一个新地标 / 新填充时的检查清单

1. 坐标用上面的投影换算，并和 `LM` 里既有条目比对（别压到河：釜溪河在王爷庙处中心线 local x≈−34、宽 26 m）。
2. 新地标要同时登记到：`tools/landmarks.mjs`（单一数据源，先改这里）；`src/game.js` 的 `LM` 数组 + 调度行 + builder；`tools/build-data.mjs` 的 `NOBUILD`（尚未 import landmarks，注意同步）。
3. 改完 buildings：同步 `meta.counts.buildings`；重跑 `process-terrain.mjs`；`build:all` + `smoke`。
4. 新加/修改的脚本写完先 `node --check`，能重跑两次验证幂等再入库。

- **进度 47 地形/水面口径（2026-12-24）**：`process-terrain.mjs` 对 <80,000 m² 且自然高程极差 ≤2 m、最低点 >2 m 的高处小塘（34 片）跳过 `waterMask`（不再被 cell 模式削成 ~150 m 的 0.1 m 假坑）；`game.js waterYFor` ② 极差阈值同步 2.0 m，`buildNature` 贴地条件为 `mx-mn>4 || mn>WATER_Y+1.5`。结果：路廊陡坡 8,920→8,417、圈内陡坡 298→141、hump 3→0、主跨被埋 0、水域被埋 0.4%。

- **进度 48（2026-12-24）**：台地湖床岸角统一——lakeBed 同时写 waterMask 岸角节点（跳过其他地标 r 内）；路廊陡坡 8,345 / 圈内 49、cldmuseum 台基恢复（hgt 7.25，不再 manual）、lanternworld 湖被埋 20%→10.4%；manual 只剩 gongjing/aiye + zilaostreet 线性 WARN。

- **进度 49（2026-12-24）**：大湖（≥80,000 m²，nanhu）也纳入 lakeBed（minFrac 0.15 → 整湖床 11.5 m，岸角同步），nanhu 湖被埋 73.6%→0%；check-stats 水域被埋改按实际水面高程（复刻 waterYFor ①②③）判定，保留原始 h>0.15 参考；圈内陡坡 49→38、近陡坎 2,258、陡坡 8,272（739 条路），GATE OK。


- **进度 51（2026-12-24，R9 落地）**：	ools/cliff-handoff-c5.mjs 生成 C5 移交清单（323 段 / 103 way；圈内 38 = caideng29/zilaostreet6/cldmuseum2/salt1，圈外 2,173）；
at-eng-gate.mjs 与 check-stats.mjs 采样改对角线三角剖分（gate 建筑 15、max 5.53 m；路廊 8,778/778 段；圈内仍 38）；	ools/water-lift.mjs 水面抬升诊断（WARN 5 片，最大 lanternworld 7.35 m）接入 erify:data；build-guard 用 THREE.REVISION 并校验全部内联脚本；perf 仍为进度 49 边缘 PASS（spawn 30.3，余量 0.3 fps）。

