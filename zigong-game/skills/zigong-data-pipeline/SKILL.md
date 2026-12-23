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
| `buildings` | `{p:[x,z,x,z…] 足迹、h 高度、t 类型 0 低层 / 1 高层 / 2 商铺、n 名称可空、r 来源 id}` | 当前 8809 栋。`r` 为 OSM way id；程序填充为 `800000000+`（贡井/艾叶）或 `900000000+`（自流井） |
| `roads` | `{p, w 宽度, c 等级, n 名称, b 桥, tn 隧道}` | 6373 条。`c1/c2` 等为等级；查某条街用 `r.n === '解放路'` |
| `rails` / `water`(线) / `waters`(面) / `parks` / `greens` / `forests` | 同上 flat 数组 | 公园 `parks` 是面多边形，可做点在多边形内判定 |
| `pois` | 130 个 POI | 地图注记 |
| `terrain` | 199×177 网格（~110 m） | `terrSample(x,z)` 运行时采样；平地=0 |
| `meta` | `bounds`, `counts` | 改完 buildings 要同步 `meta.counts.buildings` |

## 脚本一览（`tools/`）

- `fetch-osm.mjs` / `fetch-buildings.mjs`：抓 OSM（overpass），写 `data/raw_osm_features.json` / `raw_osm_buildings.json`（**不入库**，gitignored）。
- `build-data.mjs`：raw → `game-data.json`。含 `ZONES` 沿街填充（`gongjing` 贡井、`aiye` 艾叶、`ziliujing` 自流井）与 `NOBUILD` 地标禁建圆。**前提是 `data/` 有完整东西两块 raw 文件**。在缺 raw 的机器上跑会把贡井数据弄丢——先 `git status` 看 `data/game-data.json` 是否被改坏，必要时 `git checkout -- data/game-data.json`。
- `infill-ziliujing.mjs`：**不依赖 raw** 的补丁脚本，直接读 `game-data.json` 追加自流井沿街填充 1750 栋（seed 20261223）并删掉 OSM 旧「王爷庙」轮廓。**注意：当前非幂等，重跑会继续追加**（V3.7 计划改为幂等或合并进 build-data）。
- `fetch-terrain-hires.mjs` → `data/raw_terrain_hires.json`（199×177，AWS terrarium，可直连）；`process-terrain.mjs` → 写回 `terrain`。`LANDMARKS` 数组目前只有 12 处旧地标，**缺王爷庙/彩灯博物馆/自流井老街**（V3.7 计划抽 `tools/landmarks.mjs` 单一数据源）。
- `inspect-features.mjs`：看 raw 要素分布。

## 数据统计的常用口径

```js
// 覆盖率：足迹面积 / bbox；沿街某街的楼；地标半径 N m 内的楼数
const D = JSON.parse(fs.readFileSync('data/game-data.json','utf8'));
const polyArea = p => { let a = 0; for (let i=0,j=p.length-2;i<p.length;j=i,i+=2) a += p[j]*p[i+1]-p[i]*p[j+1]; return Math.abs(a)/2; };
// 建筑足迹合计、核心区（x −4700..−2800, z 120..4650）覆盖率等
```

- 已知基线（V3.6）：建筑 8809 栋、足迹 6.86 km²、占 bbox 1.73%、自流井核心（x −4700..−2800, z 120..4650）9.51%。Reviewer（`workbuddy/reviews/评审意见_2026-12-23.md`）要求 V3.7 把核心覆盖拉到 ≥20–25%、硬地 ≥60%、主城地形压平率 84% → ≤40%。

## 加一个新地标 / 新填充时的检查清单

1. 坐标用上面的投影换算，并和 `LM` 里既有条目比对（别压到河：釜溪河在王爷庙处中心线 local x≈−34、宽 26 m）。
2. 新地标要同时登记到：`src/game.js` 的 `LM` 数组 + 调度行 + builder；`tools/process-terrain.mjs` 的 `LANDMARKS`；`tools/build-data.mjs` 的 `NOBUILD`（及 `infill-*.mjs` 里的 NOBUILD）。
3. 改完 buildings：同步 `meta.counts.buildings`；重跑 `process-terrain.mjs`；`build:all` + `smoke`。
4. 新加/修改的脚本写完先 `node --check`，能重跑两次验证幂等再入库。