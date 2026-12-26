# B7 设计说明 · clip-space 深度偏移替代 polygonOffset（2026-12-26）

- 阶段：V4.5 序 5（B7），在 B4 解析 AA + material-id 之后；不改数据、不改材质分派范式。
- 落点：`src/world/terrain-build.js`（主实现）、`src/game.js`（运行时 API + 地标补标）、`src/world/scenery.js`（街景补标）、`src/render/materials.js` / `material-id.js`（P2/P3 注释）、`tools/flicker-probe-v3.mjs`（`--extra`）、`tools/material-id-probe.mjs`（断言）。

## 1. 目标与公式

V3.8.2 S1 以来，贴地表 6 层靠 `polygonOffset`（`factor=-(0.5+0.15·level)`、`units=-(1+2·level)`）与固定 `renderOrder` 避免层间 z-fighting。`polygonOffset` 的偏移量依赖具体 GPU 的深度斜率/格式实现，且与透明/自定义 shader 材质叠加时行为不直观。B7 改为在顶点着色器里直接推开裁剪空间 z：

\[
k(level) = (1 + 2 \cdot level)\cdot 2^{-23}
\]

```
gl_Position.z -= uZgLayerClip * gl_Position.w;
```

- `2^-23 = 1.1920928955078125e-7`，对应 24-bit 深度下 1 个 depth ULP（depth 0..1 的 \(2 \times 2^{-24}\)）。
- 系数与旧 `polygonOffsetUnits=-(1+2·level)` 的 depth ULP 口径逐层一致；level 1..6 = `3.576e-7 / 5.960e-7 / 8.345e-7 / 1.073e-6 / 1.311e-6 / 1.550e-6`（level 6 与参考工程 `1.55e-6` 一致）。
- 层序沿用 `LAYER = { pave 1, green 2, walk 3, road 4, rail 5, water 6 }`；`renderOrder = level`，`off`（含 `?bias=off` / `layers(false)`）时归零（R30 P3-R30-1 返工，见 §6.2）。

## 2. 实现

- `attachClipBias(m, level, on)`：对每个 `layerize` 过的材质包装其**已有** `onBeforeCompile`（保留 B4 道路/水材质的自定义 GLSL 注入），新增 uniform `uZgLayerClip`，并在 `#include <project_vertex>` 之后追加上述位移。
- 程序缓存隔离：B4 的道路/水材质通过闭包向 `onBeforeCompile` 注入不同 GLSL，单纯按 Lambert 参数缓存会让不同路面/水误复用同一 program；因此设置 `customProgramCacheKey = 'zgLayerClip|' + level + '|' + matId + '|' + baseKey`（`baseKey` 取原 `customProgramCacheKey()` 或 `onBeforeCompile` 源），把层号、材质 ID 和原回调一起纳入 key。B4 的 `makeRoadMaterial` 自身也带 `customProgramCacheKey = 'zgRoad|' + cls`（R30 P2-R30-1 返工，见 §6.1），因此地面 key 形如 `zgLayerClip|level|matId|zgRoad|cls`，桥面 key 为 `zgRoad|cls`。
- `layerize`：先 `tagMaterial` 再按当前模式设置：`po` 开 `polygonOffset`（旧 factor/units），`clip` 设 `uZgLayerClip = k`，`both` 同时开，`off` 全关。
- 默认模式 `clip`；保留 `polygonOffset` 作为 A/B 对照与回退。
- 模式来源：URL `?bias=po|clip|both|off`；运行时 `__zgCtl.layers(mode)`（`true` → 默认 clip、`false/null` → off；无参返回当前模式）、`__zgCtl.layerBias()`、`__zgCtl.layerClipBias(level)`。切换只在 `polygonOffset` 状态变化时标 `needsUpdate`；uniform 值切换不触发重编译。
- `materials.js` 的 `cls=3` 说明注释与 `material-id.js` 的 `readAt` 坐标注释见 §4。

## 3. 实测证据（家机 GTX 1050 Ti / ANGLE D3D11 / 1280×720 / high）

### 3.1 同构建 A/B（stamp `68eb59608cf08aa1`，同一份构建分别加 `?bias=clip` 与 `?bias=po`）

`node tools/flicker-probe-v3.mjs --extra "bias=clip"` 与 `--extra "bias=po"`（均 10/10 PASS、全 errs=0；基线未重出）：

| 机位 | clip max / median % | po max / median % | 结论 |
| --- | --- | --- | --- |
| spawn | 0.1411 / 0.115 | 0.1443 / 0.1174 | clip 更优 |
| street | 0.259 / 0.1937 | 0.259 / 0.2134 | max 持平，median 更优 |
| cldmuseum_orbit | 0.2221 / 0.191 | 0.2728 / 0.2146 | clip 更优 |
| top | 0 / 0 | 0 / 0 | 持平 |
| oldstreet_day | 0.259 / 0.1937 | 0.259 / 0.2134 | 同 street（别名） |
| spawn_day | 0.1411 / 0.115 | 0.1443 / 0.1174 | clip 更优 |
| spawn_dusk | 0.1853 / 0.1362 | 0.1905 / 0.14 | clip 更优 |
| spawn_night | 0.1173 / 0.0878 | 0.119 / 0.0909 | clip 更优 |
| caideng | 0.2222 / 0.2116 | 0.2322 / 0.2217 | clip 更优 |
| far | 0.606 / 0.3917 | 0.62 / 0.3994 | clip 更优 |

同一会话冻结机位 po vs clip 截图差分（全部 errs=0）：spawn_day mean 0.0623 / max 174（>0 2,860 px、>8 1,365 px、>32 514 px）；oldstreet_day mean 0.3801 / max 172（>8 6,704 px）；spawn_dusk mean 0.046 / max 150（>8 1,169 px）；spawn_night mean 0.0427 / max 145（>8 1,142 px）；far mean 0.3869 / max 161（>8 9,441 px）。差异集中在建筑/地表/道路边缘，目检 oldstreet_day 与 far 无块状退化或层错。据此把默认值从 `po` 收敛为 `clip`。

### 3.2 最终构建（默认 clip，stamp `e1bba5b805b82b5b`）

- `npm run check` 全绿（A2 源码 40 模块 / scope 40 / late-bind 39；schema 12,761 栋、r 唯一 12761/12761；components PASSED；gate hygiene 46 工具、活挂账 1 H-003）。
- `npm run smoke` **8/8 PASS**。
- `npm run perf -- --q high`：四机位 **60 fps PASSED**；meshes 1,223；calls cached 406/208/275/240、max 466/216/283/299；tris cached 1,880,047 / 1,761,390 / 1,538,855 / 1,345,305；boot 3.4/3.3/3.1/3.4 s；与 B4 持平（无回归）。
- 默认 `npm run flicker:v3` **10/10 PASS**、全 errs=0：spawn 0.1411 / street 0.259 / cldmuseum_orbit 0.2221 / top 0 / oldstreet_day 0.259 / spawn_day 0.1411 / spawn_dusk 0.1853 / spawn_night 0.1173 / caideng 0.2222 / far 0.606 %（与 3.1 的 clip 行逐位一致）。
- `node tools/shadow-ab.mjs --a dist --b dist --gate` 同内容自比 PASSED（签名 `9b4d0a6584a388de`，四机位 mean=0 / max=0 / over8=0 / over32=0、errs=0）。
- `npm run verify:data`：DISTRICT GATE OK（523 栋 / 11.55% / 均高 11.4 m / ≥30 m 4）；`npm run verify:ground`：GATE OK（既有 gongjing/aiye/zilaostreet 与 3 条主跨净空 0.05 m 软 WARN，未新增）。测后已还原 `perf-result.json`、`bridge-water-qc.json`、`bridge-tag-diagnose.json`、`water-lift.json`。
- 运行时状态抽检（无头）：默认 `layerBias()='clip'`；`road-0` 材质 id=11、`polygonOffset=false/factor=0/units=0`、`uZgLayerClip=1.0728836059570312e-6`；`water-river` id=7、`uZgLayerClip=1.5497207641601562e-6`；切 `po` 后 `polygonOffset=true/factor=-1.1/units=-9`、clip=0；`both` 两者同开；`off` 两者全关；`layers(true)`→`clip`、`layers(false)`→`off`；errs=[]。

## 4. R29 P2 / P3 处置

### P2-R29-1（cls=3 步道边线）

**核对结论：不存在边线被静默删除，R29 前提与旧树不符。** `git show 8a58f2e:zigong-game/src/render/textures.js` 第 82–95 行显示 `makeRoadTexture(cls)` 开头即 `if (cls === 3) { ...仅绘制灰色地砖网格/噪点... return t; }`，从未执行第 125–127 行 `else { line(0.04...); line(0.96...) }`；0.04/0.96 两条 2 px 边线只是 `cls===2`（local）的 else 路径。因此 B4 删除的是烘焙标线中原本就不存在于 `cls=3` 的部分，当前 `c===3` 保持原底纹、无水刷标线是延续既有外观，不是回归。已在 `src/render/materials.js` 对应位置加注释说明；未给步道新增边线（避免改变 1,041 条步道现有观感）。如 WB 仍希望给步道加同款边线，可作为独立视觉调整另排并重跑 v3/shadow-ab。

### P3-R29-1（ID 表未全覆盖）

- `src/world/scenery.js`：树干/树冠、灯杆/灯臂、灯头材质打 `SCENERY=24`。
- `src/game.js`：15 个地标 build 完成后遍历 `landmarkGroups`，对未打标且不透明（`!transparent && depthWrite !== false`）的材质打 `LANDMARK=23`；记录 `window.__zgLandmarkTag = { materials, groups }`（实测 121 材质 / 15 组）。
- `src/render/material-id.js` 头部注明适用范围：显式打标覆盖地形/铺装/绿地/人行道/铁轨/桥/水/道路/立面/屋顶/地标/街景；车辆/行人/角色等动态对象与少量辅助件仍记 254，不能把 254 当单一地物。
- `tools/material-id-probe.mjs`：`EXPECT` 增 `SCENERY=24`，`need` 增 `LANDMARK` 与 `SCENERY`，防止回归。
- 最终实测（`node tools/material-id-probe.mjs --q high`，`MATERIAL ID OK`，1280×720，swapped=695/777，pixels=876,519）：`{"1":695,"2":92478,"3":6949,"4":49517,"7":55,"12":238657,"13":13,"14":80,"21":236679,"22":53000,"23":11226,"24":14786,"254":172384}`；地标 11,226 px、街景 14,786 px 已出现，254 由 R29 的 198,384 px 降至 172,384 px（22.6%→19.7%，剩余为车辆/行人/角色等动态对象）。

### P3-R29-2（readAt 坐标原点）

`src/render/material-id.js` 的 `readAt` 注释注明：与 `readRenderTargetPixels` 一致，原点在渲染目标左下角、y 向上；若使用屏幕/截图坐标（左上原点），传 `(x, rh - 1 - y)`，`rh` 取 `info().h`。

## 5. 回归口径与回滚

- `tools/flicker-probe-v3.mjs` 新增 `--extra "<query>"`：去掉前导 `?&` 后拼到 `BASE_PARAMS&q=...&<extra>&<cam.qs>`，并在输出 `params.extra` 记录；默认空不改原口径。B7 用它做同构建 A/B。
- 回滚：代码回滚到 B4 提交 `6bc64f2` 即可恢复纯 `polygonOffset`；或保留代码仅把 `LAYER_BIAS_DEFAULT` 改回 `'po'` 重新 `build:all`；数据文件未改动，无需数据管线回滚。运行时可临时用 `?bias=po` 或 `__zgCtl.layers('po')` 验证/回退。
- 验收复跑命令：`npm run build:all`、`npm run check`、`npm run smoke`、`npm run perf -- --q high`、`npm run flicker:v3`、`npm run verify:data`、`npm run verify:ground`、`node tools/material-id-probe.mjs --q high`、`node tools/shadow-ab.mjs --a dist --b dist --gate`；`perf` / `verify:data` 产生的 tracked JSON 测后按 `git checkout --` 还原。实测汇总见 `workbuddy/进度主文件.md` 本轮条目。

## 6. R30 返工（P2-R30-1 + P3-R30-1/2）

### 6.1 P2-R30-1 桥面三材质共用标线 program

- 根因：`bridge-deck-0/1/2` 被 `tagMaterial(..., ROAD_BRIDGE_DECK)` 覆写为 partId=15，且未进入 `LAYERED` 未经 `attachClipBias`，three 默认 `customProgramCacheKey()` 退化为 `onBeforeCompile.toString()`，三个桥面材质 key 相同、共用一个 cls=0 的 `zgRoadBand` 程序。
- 修复：`src/render/materials.js` 的 `makeRoadMaterial(cls, ...)` 增加 `m.customProgramCacheKey = () => 'zgRoad|' + c;`，让道路/桥面材质按自身标线类别独立缓存；地面经 `attachClipBias` 后仍拼成 `zgLayerClip|level|matId|zgRoad|cls`。
- 探针实测（无头，挂 `WebGL2RenderingContext.shaderSource/linkProgram` 统计带 `zgRoadBand` 的程序）：roads 相关 program 共 7 个（含 `zgRoad|3` 步道底纹），带 `zgRoadBand` 的程序由 4 个变为 **6 个** = `clip|cls0/1/2` 各 1 + `noclip|cls0/1/2` 各 1；桥面材质 key 实测为 `zgRoad|0`、`zgRoad|1`、`zgRoad|2`（matId 15，tris 9,940 / 5,862 / 366）；`deck-1` / `deck-2` 的 GLSL 分类正确。桥面截图：`deck-1` 为次干道单中心虚线，`deck-2` 只见淡边线、无中心线/虚线，目检无异常。

### 6.2 P3-R30-1 `off` 模式 renderOrder 与 layers 返回值

- `src/world/terrain-build.js:layerize` 初始 `mesh.renderOrder = biasMode === 'off' ? 0 : level`；`setLayerBias` 对每个 `LAYERED` 同步 `renderOrder = mode === 'off' ? 0 : L.level`，使 `?bias=off` / `layers(false)` 与旧 S1-off 诊断口径一致（旧 `layers(on)` 会把 renderOrder 归零）。
- `__zgCtl.layers(mode)` 改为 `return setLayerBias(mode) ? LAYERED.length : false`，非法 mode 不再丢弃 false 返回 13。运行时探针：`before='clip'`、`bogus=false`、`off=13`、`on=13`、`before` 恢复 `'clip'`；`off` 后由 `setLayerBias` 遍历 `LAYERED` 将 `renderOrder` 归零（探针完整数组输出被截断，未逐项抄录，以代码与 layers 返回值断言为准）；无头 errs=0。

### 6.3 P3-R30-2 高坡/桥头掠射机位备注（保留 po 回退）

- clip 常量偏移不含 polygonOffset 的 slope factor 项；现有 10 个固定机位 clip 全部 max ≤ po、非零 median 全优于 po，但高坡/桥头掠射场景未单设机位覆核。本项按备注保留：`polygonOffset` 回退路径继续保留（`?bias=po` / `__zgCtl.layers('po')`），后续如新增高坡或桥头机位，先做同构建 `bias=po` vs `bias=clip` A/B，再决定是否调 k 或保留回退；不阻塞 B5/B6/B7 收口。

### 6.4 R30 返工后最终验证

- 返工后（含 B5/B6 最终代码，stamp `3b9079dab92e5ca7`）`npm run check` 全绿（42 模块 / scope 42 / schema 12,761 / components PASSED / gate hygiene 52 工具）、`npm run smoke` 8/8 PASS。
- 桥面 program、`bias=off` renderOrder 与 `layers` 返回值探针均在返工代码上通过；后续 B5/B6 的默认 `flicker:v3` 10/10 PASS、`perf --q high` 60 fps、`shadow-ab --gate` 同内容 PASSED，见 `workbuddy/B5B6设计说明_并行预热与MSAA-resolve_2026-12-26.md` 与本轮进度主文件条目。