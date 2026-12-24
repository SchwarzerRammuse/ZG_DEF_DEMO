# V3.8.2 冻结基线（干净工作区重采）

- **采集时间**：2026-12-24 11:31–11:35（+0800）
- **采集方式**：`git worktree add` 在**仓库外**（`%TEMP%\zg-base-v382`）检出 tag `v3.8.2-legacy`，detached HEAD
  `7a5b0808d31219d50b26ddb59d9e2a454532053f`；**不触碰主工作区**。
- **工作区干净声明**：采集前 `git status --porcelain` 行数 = **0**（见 `workspace.txt`）。
- **dist 构建时间戳**（`tools/perf.mjs` 读的是 `dist/index.html`，只记 commit 不够）：见 `dist-timestamps.txt`
  （`app.js` 11:31:27 / `data.js` 11:31:26 / `index.html` 11:31:26 / `three.min.js` 11:31:14）。
- **工具与环境**：node v22.23.2；Chrome `C:\Program Files\Google\Chrome\Application\chrome.exe`（headless new）；
  GPU `ANGLE (Intel Iris Xe Graphics, D3D11)`，tier=mid；采集期间**不并行**其他浏览器探针（本机空闲内存 ≈ 1 GB）。

## 结果

| 项目 | 结果 | 文件 |
| --- | --- | --- |
| `npm run check`（check-landmarks + check-stats --strict） | **STRICT OK** | `check.txt` |
| `npm run smoke` | **2/2**（15.5 s / 13.1 s） | `smoke.txt` |
| `node tools/check-ground.mjs --gate` | **GATE OK**（地标 0.6r 最大高差 0 m；水域多边形被埋 0.1%） | `check-ground.txt` / `ground-result.json` |
| `node tools/shots.mjs --prefix baseline_v382` | 7 机位 | `shots/` / `shots.txt` |
| `node tools/perf.mjs` | **FAIL：bootMs 10391 > 10000**（见下） | `perf.txt` / `perf-result.json` |
| `node tools/check-flicker.mjs` | 见 `flicker.txt` / `flicker-result.json` | — |

### perf 明细（本次干净重采）

| 机位 | fps | p50 | p95 | calls | meshes | tris | bootMs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| spawn | 34.8 | 27.8 ms | 41.7 ms | 818 | 1929 | 3,006,908 | 8236 |
| street | 33.1 | 27.8 ms | 41.8 ms | 468 | 1929 | 2,934,032 | **10391** |
| cldmuseum_orbit | 42.6 | 20.9 ms | 34.7 ms | 299 | 1929 | 2,624,978 | 9625 |
| top | 45.8 | 20.9 ms | 28.0 ms | 303 | 1929 | 2,621,135 | 7506 |

**门禁 FAIL 原因**：`perf-baseline.json` 的 `bootMs: 10000` 在 street 机位被 10391 ms 超出。
计划里记录的"boot 余量 24%"在本次实测中**为负**——boot 时间对机器负载敏感（本机空闲内存 ≈ 1 GB），
这条阈值需要在阶段 B 重定基线时一并处理，不能当作稳定余量。

### 与历史值对照（同一版本、同样 1929 Mesh）

| 来源 | spawn | street | cldmuseum_orbit | top |
| --- | --- | --- | --- | --- |
| **本次干净重采（11:31）** | 34.8 | 33.1 | 42.6 | 45.8 |
| 11:12 采集（`v382_1112_suspect`） | 33.2 | 33.5 | 38.0 | 37.2 |
| R5 复跑 V3.8.2（历史值） | 46.1 | 49.3 | 32.5 | 32.8 |

**结论**：spawn / street 在两次本地采集中稳定在 **33–35 fps**，R5 的 46.1 / 49.3 **在当前机器条件下不可复现**，
应标注为"不同负载条件下的历史值"，不与本基线并列比较；cldmuseum_orbit / top 在 37–46 fps 间随负载波动。
后续 A3 / 阶段 B 的 perf 对比**一律以本目录为基准**。

## 与旧采集的关系

- 旧采集保留在 `../v382_1112_suspect/`（11:12 采，非干净工作区）。
- WorkBuddy 曾判其"可能已被 A3 污染"，复核后**已撤回**：`tools/perf.mjs:13` 读的是 `dist/index.html`，
  而 A3 那一段没有跑 `build:all`，因此 11:12 采的也是冻结时的干净 dist。
- 但旧归档**无法自证干净**（无 commit hash / 无 dist 时间戳 / 无干净声明），故按 P0-3 重采并保留旧目录备查。
