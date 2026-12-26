# B5/B6 设计说明 · 并行着色器预热 + MSAA 4× 与自写 selective resolve（2026-12-26）

- 阶段：V4.5 序 5（B5、B6），在 B4 解析 AA + B7 clip-space 之后；不改数据文件、不改地形/建筑生成。
- 落点：`src/render/shader-warmup.js`（新增）、`src/render/msaa-resolve.js`（新增）、`src/game.js`（启动预热接入、`qProfile.msaa`、后处理 pass 切换、运行时 API）。

## 1. B5 并行着色器预热

### 1.1 问题与目标

旧启动流程在加载条结束后才让场景第一次进入渲染循环：首帧一次性编译全部材质 program，阻塞主线程。实测（关 GPU shader disk cache，`warm=off`，两次）首帧阻塞回调 max **2270.5 / 2312.8 ms**、boot 3.5–3.6 s，表现为点「开始探索」或首帧进入时约 2 s 卡死。

B5 在加载条阶段（开机流程末尾、`applyTime/initInput` 之后、`setLoad(99)` 时）提前把场景 program 编译好：支持 `KHR_parallel_shader_compile` 时走 three 的 `compileAsync`（驱动并行编译），不支持时降级为分帧 `compile`，每批 64 个对象并在批间 `setTimeout(0)` 让出主线程，避免预热本身又造成一次长阻塞。

### 1.2 实现要点

- 工厂 `createShaderWarmup({ getRenderer, getScene, getCamera, modeArg })`（按 late-bind 规则用 getter 注入，不裸传 `let` 变量）。
- 扩展探测使用 `renderer.extensions.has('KHR_parallel_shader_compile')`，**不调用 `extensions.get()`**（缺失时 `get()` 会在控制台 warn）。
- `?warm=auto|parallel|frame|off`：
  - `auto`（默认）：有扩展走 `compileAsync` 并加 15 s 超时保护（超时记 `timedOut:true`，不阻塞启动），无扩展自动降级为分帧 `renderer.compile`（`fallback:'no-parallel-extension'`）；
  - `parallel` / `frame`：强制路径（用于回归）；
  - `off`：不预热（对照）。
- 分帧路径：收集场景可渲染对象按 64 个/批切开；每批临时覆盖 `scene.traverse` 只遍历当前批，灯光仍走原 `traverseVisible`，批间 `setTimeout(0)` 让出事件循环，统计 `batches`。
- 结果写入 `window.__zgWarmup`，暴露 `__zgCtl.warmup()`；返回统计含 `requested / mode / fallback / hasParallel / compileAsync / extension / objects / materials / programsBefore / programsAfter / batches / ms / timedOut / error`。
- `game.js` 在开机接近末尾 `setLoad(99)` 后 `await` 预热；`errs/warns` 均为 0。

### 1.3 实测（GTX 1050 Ti / ANGLE D3D11 / 1280×720 / high）

| 模式 | mode / fallback | objects | materials | programs before→after | batches | ms | errs/warns |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 自动（有扩展） | parallel / — | 1224 | 638 | 0 → 33 | 1 | 705–753 | 0 / 0 |
| 强制 `warm=frame` | frame / — | 1224 | 638 | 0 → 33 | 20 | — | 0 / 0 |
| 模拟无扩展（patch `getExtension` 返回 null） | auto → frame / no-parallel-extension | 1224 | 638 | 0 → 33 | 20 | 510.4 | 0 / 0 |
| `warm=off` | off | — | — | 未预热 | — | — | 0 / 0 |

首帧阻塞对照（`--disable-gpu-shader-disk-cache`，各两次）：

- `warm=off`：首帧阻塞回调 max **2270.5 / 2312.8 ms**，boot 3502 / 3584 ms，播放后 programs 42；
- `warm=auto`：首帧阻塞回调 max **382.3 / 416 ms**（p50 4.7 / 4.5 ms、p95 7.2 / 6.6 ms），boot 4271 / 4306 ms，播放后 programs 45（其中预热 33）。
- 结论：以开机加载条多约 0.7 s 换取首帧约 2.3 s 冻结的消除；强制 frame 与无扩展降级路径均无 errs/warns。

## 2. B6 MSAA 4× + 自写 selective resolve

### 2.1 架构与数据流

- 新增 `src/render/msaa-resolve.js`：`MSAA_SAMPLES=4`，工厂 `createMsaaResolvePass({ THREE, getScene, getCamera, width, height, samples, getStrength })`（getter 注入）。
- 自定义 `THREE.Pass`：
  1. 先把场景渲染到 `WebGLRenderTarget({ samples: 4, depthBuffer: true, stencilBuffer: false, RGBA8, LinearFilter })`；three r180 在离开 RT/渲染结束时自动 resolve 到 `sceneRT.texture`。
  2. 再向 composer 当前 `readBuffer` 画全屏 quad，运行自写 selective resolve shader。
- selective resolve 规则：只处理**严格局部极值**像素（中心相对 8 邻域全部更亮/更暗出阈值且 8 邻域自身平坦），向其邻域均值轻微混合；中心亮窗/高光（`max(r,g,b)` 高于亮窗阈值）受保护；线状标线因沿走向邻格同亮、不构成严格极值而自然保护。
- 收紧后的默认参数：**strength 0.30 / uThreshold 0.20 / uSpread 0.035 / uBright 0.68**。
- `game.js`：
  - `qProfile`：high 默认 `msaa:4, fxaa:true`；mid 默认 `msaa:0, fxaa:false`；low `post:false, msaa:0`。即 MSAA 4× + selective resolve 是 high 画质默认路径。
  - `?msaa=0` 回退旧 `RenderPass`（完全不建 MSAA RT）；`?msaa=4` 强制开启；`?resolve=0` 只关 selective resolve（保留硬件 MSAA，用于 A/B 归因）。
  - `initPostFX` 创建基础 `renderPass` 与**惰性** `ensureMsaaResolve()`：mid/low 不分配 MSAA RT；切到 high 或 `?msaa=4` 时才创建/插入 MSAA pass，并用启用/禁用两个 pass 切换，不重建整条 composer；`resizePostFX` 同步 `msaaResolve.setSize`。
  - `__zgCtl.postfx()` 返回 `quality / post / postAllowed / msaaOption / msaaSupported / msaaActive / msaaSamples / resolveStrength / resolveActive / sceneRT / fxaa / cap(maxSamples, samples, supported)`。

### 2.2 运行时探针（GTX 1050 Ti / ANGLE D3D11 / 1280×720 / high）

- 默认 high（`?msaa` 不传，auto）：`msaaSupported:true`、`msaaOption:'auto'`、`msaaActive:true`、`msaaSamples:4`、`sceneRT 1280×720 samples 4`、`resolveStrength:0.30`、`resolveActive:true`、`fxaa:true`、`cap.maxSamples:8`、errs/warns=0。
- `?msaa=0&resolve=0`：`msaaActive:false`、`msaaSamples:0`、`resolveActive:false`，走旧 `RenderPass`。
- `?msaa=4&resolve=0`：`resolveStrength:0`、`resolveActive:false`，MSAA 仍开。
- 画质切换（`?q=mid` 起步）：mid 时 `msaaActive:false, sceneRT:null, fxaa:false`；`setQuality('high')` 后惰性创建成功 `msaaActive:true, msaaSamples:4, sceneRT 1280×720 samples 4, resolveActive:true, fxaa:true`；切 `low` 后 `post:false, msaaActive:false, resolveActive:false`；再切回 high 仍 active、fps 恢复 60、errs/warns=0。

### 2.3 flicker:v3 归因（同一构建三组）

| 机位 | MSAA+resolve（默认）max% | 旧管线 `msaa=0` max% | 仅硬件 MSAA `resolve=0` max% | 基线 +0.1pp |
| --- | --- | --- | --- | --- |
| spawn | 0.1095 | 0.136 | 0.1095 | 0.266 |
| street | 0.2128 | 0.2499 | 0.2128 | 0.4066 |
| cldmuseum_orbit | 0.1242 | 0.2256 | 0.1242 | 0.4534 |
| top | 0 | 0 | 0 | 0.1 |
| oldstreet_day | 0.2128 | 0.2499 | 0.2128 | 0.4066 |
| spawn_day | 0.1095 | 0.136 | 0.1095 | 0.266 |
| spawn_dusk | 0.1594 | 0.1714 | 0.1594 | 0.3117 |
| spawn_night | 0.0995 | 0.1077 | 0.0995 | 0.2476 |
| caideng | 0.1493 | 0.221 | 0.1493 | 0.6072 |
| far | 0.226 | 0.6125 | 0.226 | 0.8827 |

- 三组均 10/10 PASS、全 errs=0；MSAA+resolve 对全部非零机位都优于旧管线（far 0.6125→0.226，约降 63%；caideng 0.221→0.1493）。
- `resolve=0` 与默认几乎一致，`resolve=0` 与 `msaa=0` 之间的巨大改善说明 **v3 的改善几乎全部来自硬件 MSAA 4×**；自写 selective resolve 只在极端孤立峰做轻微平滑（不承担抗锯齿主任务）。
- 最终收紧参数后默认 `npm run flicker:v3` 10/10 PASS（0.1095 / 0.2128 / 0.1242 / 0 / 0.2128 / 0.1095 / 0.1594 / 0.0995 / 0.1493 / 0.226 %，全 errs=0；基线未重出）。早期三组对照的 temp JSON 为 `%TEMP%\zigong-flicker-v3-b56-default.json` / `-msaa0.json` / `-resolve0.json`。

### 2.4 截图差分与目检（收紧参数后）

- 默认 resolve vs `resolve=0`（spawn 日景）：n8=29,686（3.22%）、n16=1,926、max 33/255、mean 0.421、brightChg 11、darkChg 39，绝大多数差 9–15/255；夜景 `night2`：n8=39,517、n16=7,115、max34、mean0.573、**brightChg=0**（亮窗/亮标线完全未动）、darkChg 412。
- MSAA+resolve vs `msaa=0`（spawn 日景）：n8=128,683（13.96%）、n16=12,060、max126、mean0.89；`bridge1` n8=73,492、max144、pct8 7.97。
- 目检 spawn 日景、night2、bridge-deck-1/deck-2 无块状退化，亮窗/亮标线对比保留；自写 resolve 效果克制，不抹除细亮线。

### 2.5 性能、回归与构建（最终构建 stamp `3b9079dab92e5ca7`）

- `node tools/perf.mjs --q high` **PASSED**（GTX 1050 Ti / ANGLE D3D11）：四机位 fps 全 60；p95 16.7 / 16.8 / 16.8 / 16.7 ms；calls cached 407 / 209 / 276 / 241、max 467 / 217 / 284 / 300；tris cached 1,880,050 / 1,761,391 / 1,538,856 / 1,345,306、max 2,556,961 / 2,257,087 / 2,034,552 / 2,022,127；meshes 1,223；shadowCache 34/395、33/393、33/393、33/393；boot 4184 / 3512 / 3294 / 3285 ms。相对 B7 的 cached calls 406/208/275/240、max 466/216/283/299 仅 +1（resolve 全屏 pass），cached tris +1~3，无 fps 回退。
- `node tools/shadow-ab.mjs --a dist --b dist --out %TEMP%\zg-b56-ab --gate` 同内容 PASSED（签名 `9b4d0a6584a388de`；spawn_day mean0/max1、oldstreet_day mean0/max0、spawn_dusk mean0/max0、spawn_night mean0/max2，over8/over32=0、errs=0）。
- `npm run check` 全绿（A2 **42 模块** / scope **42 文件** / late-bind / schema 12,761 / components PASSED / gate hygiene 46 工具、--gate 3、活挂账 1）；`npm run smoke` **8/8 PASS**；`npm run verify:data` DISTRICT GATE OK（523 栋 / 11.55% / 均高 11.4 m / ≥30 m 4）；`npm run verify:ground` GATE OK（既有 gongjing/aiye/zilaostreet 与 3 条主跨净空 0.05 m 软 WARN，未新增）；`node tools/material-id-probe.mjs --q high` **MATERIAL ID OK**（1280×720、swapped=695/777、pixels=876,570；直方图含 LANDMARK 11,283 / SCENERY 14,800 / UNCLASSIFIED 184,384）。测后已还原 `perf-result.json`、`bridge-water-qc.json`、`bridge-tag-diagnose.json`、`water-lift.json`。
- 单文件 `守护盐都.html` 5.52 MB / gzip 1.61 MB；`dist` app.js=366KB / data.js=4333KB / three.min.js=685KB。

## 3. 兼容、回退与验收口径

- `?msaa=0`：high 也回退旧 `RenderPass`（不建 MSAA RT），等价 B7 管线；`?resolve=0`：仅保留硬件 MSAA、关闭自写 resolve；`?warm=off`：关闭预热；`?warm=frame` / `parallel`：强制预热路径。
- 回退代码：B5 为独立模块，可从 `game.js` 去掉 `createShaderWarmup` 调用并删 `shader-warmup.js`；B6 可从 `game.js` 去掉 MSAA pass 分支、恢复只启 `renderPass` 并删 `msaa-resolve.js`。数据无需回滚。
- 独立验收建议：`npm run build:all` → `npm run check` → `npm run smoke` → `perf --q high` → 默认 `flicker:v3`（并可用 `--extra "msaa=0"` / `--extra "resolve=0"` 复测归因）→ `shadow-ab --gate` → `verify:data` / `verify:ground` / `material-id-probe`；`perf`/`verify:data` 写盘的 tracked JSON 测后 `git checkout --` 还原。