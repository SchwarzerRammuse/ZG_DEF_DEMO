---
name: zigong-landmark-modeling
description: 《守护盐都》three.js 地标与建筑建模约定：src/game.js 的 LM 数组/调度/builder 结构、几何与材质辅助函数（box/cyl/lambert/lmTexMat/makeChineseRoof/makeSign/signPlane/addLandmarkBase）、canonical 地标样例（王爷庙/彩灯博物馆/西秦会馆/贡井老街/穿斗民居 gongjingHouse）、以及"找实景照片→对照建模→orbit 截图迭代"的完整流程。新增或精修任意地标/建筑时读。
---

# 守护盐都 · 地标与建筑建模

## 模型在代码里的位置（`src/game.js`，单 IIFE）

1. **LM 数组**（约 L101–117）：`{ id, name, x, z, desc }`，`id` 就是 `?orbit=<id>` 用的键。**下标与分派强绑定**。
2. **调度行**（约 L6400+）：`buildLandmarkCaideng(LM[0]); … buildLandmarkAiye(LM[11]); buildLandmarkWangyemiao(LM[12]); buildLandmarkCldMuseum(LM[13]); buildLandmarkZiliujingOldStreet(LM[14]);`——增删 LM 条目必须同步这里的下标。
3. **builder**：`function buildLandmarkXxx(lm) { const g = new THREE.Group(); …; addLandmarkBase(lm, g); }`，全部几何体加进 `g`，最后 `addLandmarkBase(lm, g)` 把组放到 `(lm.x, terrSample, lm.z)` 并统一开阴影。**组内坐标都是相对地标中心的世界米**。

## 常用辅助（都在同文件，搜索函数名即可）

| 函数 | 用法 |
| --- | --- |
| `box(w,h,d,mat,x,y,z)` | 长方体，返回 Mesh，原点在中心 |
| `cyl(rt,rb,h,seg,mat,x,y,z)` | 圆柱/圆盘（躺倒用 `rotation.x = Math.PI/2`） |
| `lambert(color, emissive?, intensity?)` | 标准材质；`doubleLambert` 双面；`basicGlow` 自发光 |
| `lmTexMat(key, repX, repY)` | Canvas 程序化纹理材质，key：`plank`(铺板门) `lattice`(木格窗) `woodwall`(横板木壁) `woodrail`(木栏杆) `tripe`(红白螺旋柱) `rail`(绿色花格) `chev`(红白锯齿彩带) `stone`(条石) `roof`(瓦垄) |
| `makeChineseRoof(w,d,h,tileMat,trimMat,{corner,ridge})` | 中式歇山/庑殿顶：原点在檐口底部中心；总高 ≈ 1.05 + h + 1.4；`corner` 为翘角长度（1.0≈一般，1.3–1.4 很翘），四角已是三段上扬弧形；`ridge:0.001` 可压掉正脊（腰檐用） |
| `makeSign(text, sub, w, h, bg?, fg?)` | 悬浮名牌 Sprite（始终朝相机），放在组内合适高度（y≈26–32） |
| `signPlane(text, sub, w, h, bg, fg)` | 朝 +z 的平面匾额，贴建筑立面用 |
| `beamBetween(parent,x1,y1,z1,x2,y2,z2,thick,mat)` / `cylBetween(...)` | 任意两点间拉木梁/圆柱（斜梁、柱子、栏杆常用） |
| `gongjingHouse(g, cx, cz, face, wallM, timberM, tileM, winM, lanternM, ry, y0)` | 川南穿斗二层铺面：W=7.6（沿局部 x，进深）、D=10.4（沿局部 z，面宽）、H≈7.0；`face=±1` 门窗朝 ∓x；`ry` 绕 y 旋转；`y0` 落位高度。旋转公式：想让正面（局部 −x，face=1）朝世界方向 (dx,dz)，取 `ry = atan2(dz, -dx)` |
| `terrSample(x,z)` | 采样地形高度（平地=0） |

## 已精修地标（可直接抄结构）

- **王爷庙** `buildLandmarkWangyemiao`（~L2440）：条石台基 `lmTexMat('stone',4,2)` + 压面石 + 临水方洞 + 望柱栏板 + 东侧 7 级石阶 → 一层白墙 + 红柱 + `plank` 铺板门 + `lattice` 木格窗 + 匾 → 腰檐 `makeChineseRoof(...,{corner:1.05,ridge:0.001})` → 二层木构 box + 2.8 m 挑廊（木栏杆 + 廊柱）→ 主屋顶 `makeChineseRoof(18.6,13.2,3.4,roof,trim,{corner:1.35})`（`rotation.y=π/2` 调朝向）→ 红灯笼 + `treeAt` 黄桷树。正面朝 −x 对河。
- **中国彩灯博物馆** `buildLandmarkCldMuseum`（~L2525）：`disc(x,y,z,r)` 金环 + 深色圆盘（环 z−0.04、盘 z+0.06 防 z-fighting）；`cap(w,d,x,yTop,z,fh)` 红褐挑檐方框；前广场铺地 `box(66,0.2,46,stoneL,0,0.0,-4)` 必须盖住台阶下草地；8 级大台阶 + 两侧石墩；三层退台 + 两翼 + 角楼。
- **西秦会馆 / 盐业历史博物馆** `buildLandmarkSalt`（~L1850）：四重檐门楼，瓦 `0x23262c`、脊饰 `0x8a6c34`、`corner` 1.35–1.4、三条金色额枋。
- **贡井老街群** `buildLandmarkGongjing`（~L3015）：`buildNanhuaGong`（南华宫）、`buildChenjiaci`、`buildDagongjing`、`buildShunyanjing` 独脚天车、`buildQianfusi`，加 `buildLandmarkGongjing` 的陡岩 / 石梯；河街用 `diaojiaolou(g,cx,cz,...,ry,y0)` 吊脚楼；`gongjingHouse` 为穿斗铺面原型。
- **自流井老街** `buildLandmarkZiliujingOldStreet`（~L2620 附近）：运行时读 `DATA.roads`（`/^(解放路|中华路)/`、非桥非隧道、`w≥6`）沿两侧以 10.7 m 开间调用 `gongjingHouse`，用建筑质心 + parks/waters 多边形 + 56 m 地标半径判空；数量写到 `window.__zgOldStreet`。
- **其余老地标**：`buildLandmarkCaideng`（彩灯公园 · 摩天轮）、`buildLandmarkGov`、`buildLandmarkZhangGarden`、`buildLandmarkAiye`、`buildLandmarkShenhai` 等 9 处。

## 实景对照流程（用户要求"还原"）

1. 用 `image_search` 查实景照片（关键词如「自贡 王爷庙 釜溪河」「西秦会馆 门楼」），选 3–6 张多角度图，记下形体特征（屋顶层数 / 翘角 / 台基 / 材质 / 配色 / 周边树）。
2. 先对照 `data/game-data.json` 里该处的 OSM 轮廓与河道位置确定尺度和朝向（临河就面向河，沿街就面向街）。
3. 复用现有材质和辅助函数拼模型，**不要引入外部贴图**（单文件离线是硬约束）。
4. `build:all` → 用 `orbit` 正/侧/俯 + `cam` 街景各截 1–2 张 → Read 看图 → 至少迭代一轮修遮挡、比例、z-fighting、悬空/穿地。
5. 收尾：`npm run smoke`、更新 `守护盐都-README.md` 与 `下一步开发计划.md`（每轮都要）、临时截图清理或改名 `preview_v<版本>_*.png`、commit/push。

## 当前已知待精修（来自 workbuddy 评审）

彩灯公园（湖面/摩天轮/园路）、南湖公园（湖面/环湖步道/体育馆）、龙凤山公园、桓侯宫、法藏寺、自流井区政府大楼、西秦会馆专项；名牌 `makeSign` 过大过亮（建议缩小、降透明、近距显示）；树冠做黄桷树/香樟/银杏三型。