# B4 设计说明 · 解析 AA + material-id（2026-12-26）

- 阶段：V4.5 序 5（B4），threes r180 / WebGL2 / 原地改造，不改变正常渲染路径的材质分派范式。
- 落点：`src/render/materials.js`、`src/render/textures.js`、`src/render/facade-material.js`、`src/render/material-id.js`、`src/world/terrain-build.js`、`src/game.js`、`tools/material-id-probe.mjs`。

## 1. 解析 AA（fwidth）

### 1.1 现状与问题

道路标线此前烘焙在 256×128 的 `CanvasTexture` 里：`major` 是 3 px 边线 + 2 px 双黄线 + 3 px 车道虚线，`secondary` 3 px 边线 + 3 px 中心虚线，`local` 2 px 边线。在 8 m 一循环的 UV 下，这些线宽只有 0.06–0.09 m，远距离 minify 后不足 1 像素，采样点落在线内外会跳变，是 v3 远景/中景标线闪烁与锯齿的直接来源。立面窗格/商铺的 `fwidth` AA 已在 R27 落地（`facade-material.js`），本轮补齐地表标线。

### 1.2 做法

- `textures.js` 的 `makeRoadTexture(cls)` 只生成沥青/人行道底纹，不再烘焙细标线；桥面与地面共用同一口径。
- `materials.js` 新增 `makeRoadMaterial(cls)`：`MeshLambertMaterial` + 注入 varying `vRoadUv = uv`，在 `#include <map_fragment>` 之后叠加解析覆盖率：
  - `zgRoadBand(x, c, halfW, w) = clamp((halfW - abs(x - c)) / w + 0.5, 0, 1)`，`w = fwidth(vRoadUv.x/y)`；线宽、alpha 与原画布逐项对齐（0.05/0.95 边线、0.487/0.513 双黄线、0.25/0.75 与 0.5 虚线；虚线沿路跨度 0.046875–0.5078125 / 0.046875–0.40625）。
  - `zgRoadSpan(fu, a, b, w)` 对虚线端点沿路方向做同样的 1 px 覆盖过渡；`fu = fract(vRoadUv.x)` 而 `w` 取自未 `fract` 的连续 `vRoadUv.x`，避免循环接缝处 `fwidth` 突跳。
  - 线宽小于 1 像素时覆盖率平滑收敛到面积占比，等价于解析 box-filter，而不是硬 threshold。
- 地面 `road-0..3`、桥面 `bridge-deck-0..2` 全部改走 `makeRoadMaterial`；`cls=3` 为步道，仍使用原底纹贴图（无水刷标线）。
- **不引入 `textureGrad` 的取舍**：当前道路/立面贴图均为连续 UV + 硬件隐式 mip 导数，没有图集、三平面或 UV 不连续采样，强制 `textureGrad` 不会改善走样。等 C4 立面图集 / C5 三平面地表混色引入不连续 UV 时，再按“显式 dFdx/dFdy 采样 + 接缝处选连续 UV 求导”接入；B4 的实际 AA 工作由 `fwidth` 覆盖率承担。

## 2. material-id 分派骨架

### 2.1 表与打标

`src/render/material-id.js` 定义 `MATERIAL_IDS`：地形 1 / 铺装 2 / 绿地 3 / 人行道 4 / 铁轨 5 / 桥混凝土 6 / 水 7；道路 11–14（major/secondary/local/path）、桥面 15；立面 21 / 屋顶 22 / 地标 23 / 街景 24 / 未分类 254。`tagMaterial(mat, id, partId)` 写入 `mat.userData.zgMatId / zgPartId`；`encodeMaterialId` 以 R=id、G/B=partId 16 位编码，`decodeMaterialId` 反向回读。当前已打标：水面、道路/桥面、立面、屋顶，以及 `terrain-build` 的 `layerize` 按层兜底（pave/green/walk/rail/water）、地形底面、桥混凝土。

### 2.2 离屏 ID pass（只调试/回归，不参与正常帧）

`createMaterialIdPass({ THREE })`：
- 只在调用 `__zgCtl.materialId.render()` 时执行；按当前 drawingBuffer 尺寸建 `WebGLRenderTarget`（RGBA/UnsignedByte、Nearest、带深度），临时把可渲染的不透明 Mesh（含 InstancedMesh）替换成输出原始字节 ID 的 `ShaderMaterial`，写入 `gl_Position = projectionMatrix * modelViewMatrix * instancedPos`；天空（`zgExcludeMatId`）、透明叠加特效、点/线/精灵与蒙皮网格不参与，背景透明清 0。
- `try/finally` 完整恢复每个对象的材质/可见性、renderTarget、autoClear、clearColor/Alpha、shadowMap.autoUpdate / xr；ID 材质用完即 dispose。
- 回读接口：`readAt(x,y)`、`readNdc(nx,ny)`、`histogram()`；`__zgCtl.materialId` 暴露 `ids / encode / decode / render / readAt / readNdc / histogram`。
- 无头探针 `node tools/material-id-probe.mjs [--q high]`：先做编解码往返（11/42/77、FACADE+part65535、254+part1234），再在真实 spawn 机位断言直方图包含 facade/roof/urban_pave/walk/道路 ID、readAt 与直方图一致、pageerror=0。实测（high / 1280×720）：`swapped=695/777`，ID 像素 876,507；`facade=236,679 / roof=53,000 / urban_pave=92,478 / walk=49,517 / road_secondary=238,657 / green=6,949 / water=55 / ground=695`，`readAt(640,100)=2`。

## 3. 与 B7 的关系（计划要求的明确回答）

**B7 的 clip-space 替代不依赖 material-id。** 理由：

1. B7 要做的是在贴地表材质的顶点着色器里按图层写入 `gl_Position.z -= k_layer * gl_Position.w`（参考工程 `groundInstanceClip` 思路），只需要每层一个 uniform/常量 + 顶点注入点，与片元阶段的材质 ID 输出无关。
2. 现有的 `LAYER = { pave 1, green 2, walk 3, road 4, rail 5, water 6 }` 与 `layerOffset(level)` 已是单一图层表；B7 可直接把 `factor/units` 换算成 clip-space 系数注入同一批 `layerize` 材质，不需要 material-id pass 参与。
3. material-id 只在**验证侧**有帮助：B7 后可用 ID pass 直方图核对各层是否仍被正确覆盖/未被错误遮挡；它是 QA 工具，不是运行时前置条件。

因此 B7 可以独立推进（先保留 `polygonOffset` 做 A/B，拿到替代方案与 v3 数字后再决定收敛），不需要等 material-id 扩展到地标/街景全部材质。

## 4. 回归与回滚

- 正常渲染帧不调用 ID pass；道路标线 shader 改动只作用于 `road-0..3`/`bridge-deck-*`，无额外 draw call/tri。回滚点：`materials.js` / `textures.js` / `terrain-build.js` 三个文件可整体 revert 回烘焙贴图；`material-id.js` 为新增独立模块，删除引用即回退。
- 验收跑：`build:all`、`check`、`smoke` 8/8、`perf --q high`、`flicker:v3` 10/10、`verify:data`、`verify:ground`、`material-id-probe`、`shadow-ab --gate` 同内容自比；实测数字统一记录在 `workbuddy/进度主文件.md` 本轮条目。
- 同批交付的 R28 P3 清理：`merge-overture-buildings.mjs` 保护带改足迹相交（面积质心/任一顶点/轮廓边与公园相交，或足迹任一点/边到地标中心 ≤ r）；`game.js` 暂停信息与 `index.html` 开始页/地图署名改纯文本指向随仓库分发的 `DATA_LICENSE.md`，不再生成单文件内相对链接。