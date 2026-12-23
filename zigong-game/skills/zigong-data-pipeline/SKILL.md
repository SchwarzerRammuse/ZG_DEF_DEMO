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
| `buildings` | `{p:[x,z,x,z…] 足迹、h 高度、t 类型 0 低层 / 1 高层 / 2 商铺、n 名称可空、r 来源 id}` | 当前 9771 栋。`r` 为 OSM way id（实测可到 1.57e9！）；程序填充为 `800000000+`（贡井/艾叶）、`900000000+`（自流井沿街）、**`2000000000+`（街坊级填充，绝不能低于 1.6e9）** |
| `roads` | `{p, w 宽度, c 等级, n 名称, b 桥, tn 隧道}` | 6373 条。`c1/c2` 等为等级；查某条街用 `r.n === '解放路'` |
| `rails` / `water`(线) / `waters`(面) / `parks` / `greens` / `forests` | 同上 flat 数组 | 公园 `parks` 是面多边形，可做点在多边形内判定 |
| `pois` | 130 个 POI | 地图注记 |
| `terrain` | `{x0,z0,dx,dz,nx,nz,hb}`，397×353 网格（~55 m） | `hb` = Int16(0.1 m) 小端 base64（373,712 字符）；`game.js` 加载时解码为 `TERR.h`（Float32，米），`terrSample(x,z)` 运行时双线性采样；兼容旧 `terrain.h` 数组 |
| `meta` | `bounds`, `counts` | 改完 buildings 要同步 `meta.counts.buildings` |

## 脚本一览（`tools/`）

- `fetch-osm.mjs` / `fetch-buildings.mjs`：抓 OSM（overpass），写 `data/raw_osm_features.json` / `raw_osm_buildings.json`（**不入库**，gitignored）。
- `build-data.mjs`：raw → `game-data.json`。含 `ZONES` 沿街填充（`gongjing` 贡井、`aiye` 艾叶、`ziliujing` 自流井）与 `NOBUILD` 地标禁建圆。**前提是 `data/` 有完整东西两块 raw 文件**。在缺 raw 的机器上跑会把贡井数据弄丢——先 `git status` 看 `data/game-data.json` 是否被改坏，必要时 `git checkout -- data/game-data.json`。
- `landmarks.mjs`：**15 处地标单一数据源**（`LANDMARKS` id/name/x/z/r(压平半径)/nb(禁建半径)/zone、`LM_BY_ID`、`NOBUILD`、`LANDMARK_XY`、`ZILIUJING_ZONE`）。加地标先改这里；`process-terrain.mjs` 已 import，`build-data.mjs`/`infill-*.mjs` 仍持旧表（待切换）。
- `infill-blocks.mjs`：**街坊级填充**（V3.7，不依赖 raw，幂等：每次先删 `r>=2e9` 再按 seed 20261223 生成）。1 km² 样板区 `BOX={minX:-4250,maxX:-3250,minZ:1250,maxZ:2250}`，沿最近路成排 3–8 栋，避让路 3.4 m / 水系公园林地 / 地标 nb / 既有建筑 0.9 m；`--stats` 只统计不写盘；当前 placed 962、样板区覆盖 13.36%。
- `fetch-terrain-hires.mjs` → `data/raw_terrain_hires.json`（199×177，AWS terrarium，可直连）；`process-terrain.mjs` → 从 raw 重采样到 397×353 并写回 `terrain`（参数化压平 ROAD 14/52、BLD 9/40、WAT 6/22、LM 按 `r`/70 + 沿河 11 m 台地剖面 VALLEY_H/VALLEY_IN/VALLEY_PEAK/VALLEY_OUT/VALLEY_END + 桥梁 130 m 抑制；环境变量 `ZG_T_*` 可覆盖；耗时 ~4.6 s）。

## 数据统计的常用口径

```js
// 覆盖率：足迹面积 / bbox；沿街某街的楼；地标半径 N m 内的楼数
const D = JSON.parse(fs.readFileSync('data/game-data.json','utf8'));
const polyArea = p => { let a = 0; for (let i=0,j=p.length-2;i<p.length;j=i,i+=2) a += p[j]*p[i+1]-p[i]*p[j+1]; return Math.abs(a)/2; };
// 建筑足迹合计、核心区（x −4700..−2800, z 120..4650）覆盖率等
```

- 已知基线（V3.7 第一轮，2026-12-23）：建筑 9771 栋；自流井核心（x −4700..−2800, z 120..4650）覆盖率 6.06%（旧 4.89%；Reviewer 口径旧值 9.51%——口径不同，引用时注明）；样板区（x −4250..−3250, z 1250..2250）13.36%；红圈地形 h<0.05 占 36.9%（旧 ~96%）。Reviewer（`workbuddy/reviews/评审意见_2026-12-23.md`）目标：核心覆盖 ≥20–25%、硬地 ≥60%、压平率 ≤40%；标准见根目录 `红圈片区城市设计导则.md`。

## 加一个新地标 / 新填充时的检查清单

1. 坐标用上面的投影换算，并和 `LM` 里既有条目比对（别压到河：釜溪河在王爷庙处中心线 local x≈−34、宽 26 m）。
2. 新地标要同时登记到：`tools/landmarks.mjs`（单一数据源，先改这里）；`src/game.js` 的 `LM` 数组 + 调度行 + builder；`tools/build-data.mjs` 的 `NOBUILD`（尚未 import landmarks，注意同步）。
3. 改完 buildings：同步 `meta.counts.buildings`；重跑 `process-terrain.mjs`；`build:all` + `smoke`。
4. 新加/修改的脚本写完先 `node --check`，能重跑两次验证幂等再入库。