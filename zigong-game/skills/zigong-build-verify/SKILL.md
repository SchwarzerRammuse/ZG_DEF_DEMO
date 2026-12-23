---
name: zigong-build-verify
description: 《守护盐都》项目的构建、冒烟与无头截图验证流程。改完 src/game.js 或数据后，按本技能做语法检查 → 构建 → 冒烟 → 截图核对；需要调试机位（orbit/cam/at/time/clean）或 puppeteer 截图脚本、处理超时/Chrome 残留时必读。
---

# 守护盐都 · 构建与验证

## 目录约定

- 工程根：`<repo>/zigong-game/`（本机：`C:\Users\laiju\Desktop\GTAZG_DEMO\zigong-game`）
- 源码：`src/game.js`（单 IIFE，约 6500+ 行）、`src/index.html`、`src/style.css`
- 产物：`zigong-game/dist/*`（不入库）+ `<repo>/守护盐都.html`（单文件离线版，入库）
- 依赖：`npm install` 后只有 `esbuild` 与 `puppeteer-core`
- Chrome：`C:\Program Files\Google\Chrome\Application\chrome.exe`

## 标准四步（每次改完必做）

```powershell
cd C:\Users\laiju\Desktop\GTAZG_DEMO\zigong-game
node --check src/game.js
npm run build:all          # → dist/app.js、data.js、index.html、style.css；同时写出 守护盐都.html
npm run smoke              # 期望输出 smoke passed: 2/2（单文件版约 20 s，dist 版约 20 s）
npm run check              # check-landmarks + check-stats --strict（地形/四不压/硬闸）
npm run perf               # V3.8.1 新增：4 机位真实 rAF 基准（Iris Xe 1280×720 默认 mid），超门槛退出 1；--no-gate 只测
```

- `npm run smoke` 是唯一的自动化回归；改动后必须跑，不能只靠 `node --check`。
- 若改的是数据：先 `node tools/process-terrain.mjs` 重算地形，再 `build:all`。
- 改了 `src/index.html` 的版本号 / 初始计数时别忘了重新 `build:all` 让单文件版同步。
- 性能回归：`tools/perf.mjs` 用 puppeteer 启动真实 GPU（`--enable-gpu --use-angle=d3d11 --ignore-gpu-blocklist`）跑 spawn / street / cldmuseum_orbit / top 四机位；注意后台 CPU 高负载会显著拉低 fps 与 bootMs，测量前先确认没有残留 headless Chrome（`Get-CimInstance Win32_Process -Filter "name='chrome.exe'" | Where-Object CommandLine -match headless`）。

## 调试 URL 参数（`守护盐都.html?` 或 `dist/index.html?`）

| 参数 | 作用 |
| --- | --- |
| `autostart=1` | 跳过开始菜单直接进游戏（无头截图必须） |
| `clean=1` | 隐藏 HUD，截图干净 |
| `time=0/1/2` | 0 黄昏 / 1 白天 / 2 夜晚 |
| `orbit=<lmid>,dx,dy,dz,ty` | 相机围绕地标中心。`lmid` 取值：`caideng/salt/shenhai/dinomuseum/fangte/lanternworld/nanhu/laoyan/ziliujing/gongjing/zhangboqing/aiye/wangyemiao/cldmuseum/zilaostreet` |
| `cam=x,y,z,tx,ty,tz` | 绝对机位 + 注视点（世界坐标，单位 m） |
| `at=x,z` | 出生点 |
| `map` | 打开大地图 |
| `post=0` | 关闭后处理（回退直接渲染，怀疑 Bloom/FXAA 问题或提速时用） |
| `q=low/mid/high` | V3.8.1 画质档覆盖（默认按 GPU 自动分档：集显 mid，NVIDIA/RTX 等 high；也可在暂停菜单切换并存 localStorage `zg_quality`） |
| `probe` | 开启 `window.__probe` 无头探针模式 |
| `nolock=1` | **V3.8.2 C① 新增**：不调用 `requestPointerLock()`、直接走自由视角。无头/自动化环境必须带（见下方「鼠标被锁」坑）。`navigator.webdriver === true` 或 UA 含 `HeadlessChrome` 时也会自动豁免 |
| `freeze=1` | **V3.8.2 S1 新增**：冻结全部动态内容（车流/行人/水面/云/时间/环境光），仅用于闪烁探针 `tools/check-flicker.mjs` |

运行时控制句柄：`window.__zgCtl`（`state, keys, player, yaw, pitch, dist, t, gh(x,z), mapView, clickablePOIs, zoomMapAt, resetMapView, setQuality(q), gpu(), perf()`，**V3.8.2 S1 新增** `jitter(x,y,z)` 相机微抖动（传 `null` 关闭）、`layers(on)` 地表分层 polygonOffset/renderOrder 开关、`clip(near,far)` 相机裁剪面切换——后三个是闪烁探针的 A/B 开关）；`perf()` 返回 `{fps,calls,shadow,directMeshes,childGroups,inst,caster,carMeshes,grpMeshes,tris,meshes,geo,tex,pr,post,quality,mergeRemoved}`，用于 `tools/perf.mjs` 与人工核查；`window.__zgGPU` / `window.__zgBooted` / `window.__zgMergeStat` 可查。，`t` 是游戏内已运行秒数，截图脚本用它判断已加载；`window.__zgOldStreet` 是自流井老街运行时摆放的穿斗铺面数量。

## 常驻工具脚本（V3.8.2 起，勿再写临时截图脚本）

- `node tools/shots.mjs [--prefix preview_vXXX] [--only a,b] [--time 1] [--q high] [--wait 2500]`：按内置机位表（overview / river / oldstreet / caideng / gongjing / trench / far）批量出图到 `zigong-game/<prefix>_<name>.png`，URL 自带 `&nolock=1`。
- `node tools/check-flicker.mjs [--frames 4] [--th 16] [--sth 20] [--passes on,off,layers,clip] [--only a,b] [--out tools/flicker-xxx.json]`：贴地贴图闪烁量化探针 v2。做法：`freeze=1` 冻结动态内容 + 相机亚像素微抖动（1~1.5 cm）+ 只统计「平坦区」（上一帧 3×3 亮度极差 ≤ `--sth`）内的相邻帧变化像素；`--passes` 可拆分归因（`on`=分层+near1/far12000，`off`=全关，`layers`=仅分层，`clip`=仅裁剪面）。单次 7 机位约 5 分钟，超过 300 s 前台等待会被移到后台，用 `TaskOutput` 取结果。
- 闪烁基线：`tools/flicker-before.json`（v1 口径，已废弃：固定机位下相邻帧差分被车流/水面动画污染）、`tools/flicker-s1.json`（v2 口径，S1 改后 on/off 对比）、`tools/flicker-s1-attr.json`（分层 vs 裁剪面归因）。

## 无头截图（临时脚本，用完删除）

puppeteer-core 启动参数（没它 swiftshader 起不来）：

```
--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --no-sandbox --disable-dev-shm-usage
```

模板见 `external/web-game-playtest/` 的 Playwright 思路，本项目用 puppeteer-core：

```js
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: [...上面五项] });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
await page.goto(`file:///C:/Users/laiju/Desktop/GTAZG_DEMO/守护盐都.html?autostart=1&clean=1&${q}`);
await page.waitForFunction(() => window.__zgCtl && window.__zgCtl.t > 1.2, { timeout: 180000 });
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: name });
```

- 截图清单存 `tools/_shots_tmp.json`（`[{name,q}]`），图输出到 `zigong-game/`。
- **单次 PowerShell 超时上限 300 s，每张约 40–60 s → 每批 ≤4 张**；超时后先 `Get-Process chrome | Stop-Process -Force` 再续跑剩余机位。
- 每批截完用 Read 看图核对，再决定是否重拍。
- 收尾：需要入库的按 `preview_v<版本>_<名字>.png` 放进 `zigong-game/`（不要用 `_` 开头），临时脚本/临时图一律删掉（`cmd /c del /f /q`）。
- WSL/无头模式下默认是软件渲染，FPS 数字不代表真实显卡表现，仅作参考。

## 常见坑

- **鼠标被锁 / 鼠标瞬移 + 长方形边框（V3.8.2 已定位并修复）**：`autostart=1` 会走 `startGame() → requestLock() → canvas.requestPointerLock()`，在**无头 Chrome 里也会真实生效**，Chrome 调 Windows `ClipCursor` 把系统鼠标裁进无头窗口矩形并移到中心——表现就是用户鼠标瞬移、被一个长方形边框限制操作。修复：`NO_LOCK = navigator.webdriver || /HeadlessChrome/ || ?nolock` 时 `requestLock()` 直接 return，`startGame()` 走 `enableFreeLook(true)` 且不启 900 ms 看门狗。**所有无头 URL 必须带 `&nolock=1`**（perf/smoke/shots/check-flicker 已加）。另外按用户长期偏好：任何任务都不得使用桌面接管类工具（omni_device_use / computer_use / pipControl），网页测试一律 headless。
- 改 `src/game.js` 若出现 `xxx is not defined`，优先怀疑 LM 下标错位（`LM[12]/LM[13]/LM[14]` 与数组顺序强绑定）或改名后漏改调度行（约 6410 行附近）。
- 无头 Chrome 偶尔因上次超时残留进程导致新脚本卡死：先杀 chrome 再重试。
- 截图是白天 `time=1` 时阴影/颜色最稳定，对比实景照片统一用 `time=1`。