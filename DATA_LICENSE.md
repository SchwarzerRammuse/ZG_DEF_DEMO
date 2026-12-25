# 数据许可与署名（Data License & Attribution）

本仓库的**代码**（`zigong-game/src/`、`tools/`、构建脚本等）按根目录 [`LICENSE`](LICENSE) 的 **MIT License** 授权。

本仓库中的**地理数据库及其衍生数据**——包括 `zigong-game/data/game-data.json`、构建生成的 `zigong-game/data.js`、静态站 `zigong-game/dist/` 内嵌数据，以及单文件版 `守护盐都.html` 内嵌的同一份数据——按 **Open Database License (ODbL) v1.0** 授权（许可全文：<https://opendatacommons.org/licenses/odbl/1-0/>）。这些数据属于 ODbL 意义上的衍生数据库（Derivative Database），应整体继续按 ODbL 1.0 共享；代码的 MIT 许可不改变数据部分的 ODbL 条款。游戏截图、录像等属于 ODbL 定义的 Produced Work，不受数据库 share-alike 约束，但保留下列署名。

## 数据来源与署名

1. **OpenStreetMap**
   - 署名：© OpenStreetMap contributors
   - 许可：ODbL 1.0（<https://www.openstreetmap.org/copyright>）
   - 用途：自贡市基础路网、建筑轮廓、水系、绿地、铁路、POI 等；经投影到游戏本地坐标、裁剪、筛选与程序化补充。

2. **Overture Maps Foundation — Buildings**
   - 署名：© Overture Maps Foundation（<https://overturemaps.org>；<https://docs.overturemaps.org/attribution/>）
   - 数据版本：Buildings theme，release `2026-12-16.0`，自贡 bbox 切片（访问日期 2026-12-26）
   - 许可：ODbL 1.0（Buildings theme）
   - 修改说明：按自贡 bbox 截取、WGS84 投影到游戏本地坐标、丢弃面积 <16 m² 与非简单环、跳过与 OSM 重叠的副本、跳过面积质心/任一顶点/轮廓边与公园多边形相交、或足迹任一点/边距地标中心 ≤ r 的候选（足迹级保护带，避免外源楼侵入公园/景观核心区）、与程序生成填充楼冲突时以 Overture 轮廓替换、无高度字段的建筑使用 13.3 m 默认高度；详见 `zigong-game/tools/merge-overture-buildings.mjs`。
   - Overture Buildings 的第三方来源署名（Overture 官方 attribution 页）：
     - © OpenStreetMap contributors，ODbL 1.0
     - Esri Community Maps contributors，CC BY 4.0
     - Global ML Building Footprints（Microsoft），ODbL 1.0
     - Google Open Buildings，CC BY 4.0
     - USGS 3D Elevation Program
     - Qian Shi, Jiajun Zhu, Zhengyu Liu, Haonan Guo, Mengxi Liu, Zihong Liu, Xiaoping Liu (2023), *A first high-quality vector data of buildings in East Asian countries based on a comprehensive large-scale mapping framework*, <https://doi.org/10.5281/zenodo.8174931>，CC BY 4.0
     - Work derived from BTN 2024 ign.es，CC BY 4.0
     - Contains information licensed under the Open Government Licence – Vancouver

3. **CMAB v2 — 建筑高度**
   - 署名：Yecheng Zhang、Huimin Zhao、Ying Long，CMAB v2（2025），<https://doi.org/10.6084/m9.figshare.27992417.v2>
   - 许可：CC BY 4.0（<https://creativecommons.org/licenses/by/4.0/>）
   - 用途与修改：读取四川包（`sichuan.zip`）中与自贡游戏范围相交的切片，按 WGS84 投影到游戏本地坐标；按面积比 0.47–2.12、IoU ≥ 0.38、交集 ≥ 小面 62% 与已有建筑轮廓匹配，仅将其 `Height` 作为模型估高建议值（`hsrc=cmab`，conf 0.58）；不复制其轮廓；与 CBMF 双源命中时按规则合并或择优。详见 `zigong-game/tools/extract-height-sources.py`、`zigong-game/tools/merge-height-sources.mjs`。

4. **CBMF v2 — 建筑高度**
   - 署名：Yue Zheng、Xucai Zhang、Geng Liu、Yangzi Che、Youli Zeng、Yan Yi、Caigang Zhuang、Xiaoping Liu，CBMF v2（2026），<https://doi.org/10.5281/zenodo.18595960>；高度字段来自 3D-gloBFP（<https://doi.org/10.5281/zenodo.11397014>）
   - 许可：CC BY 4.0（<https://creativecommons.org/licenses/by/4.0/>）
   - 用途与修改：读取四川包（`Sichuan.gdb.rar`）`sichuan_result` 图层，按自贡游戏范围裁剪并投影到游戏本地坐标；以相同几何规则匹配已有建筑轮廓，采用其 `Height` 作为模型估高建议值（`hsrc=cbmf`，conf 0.62）；高度限制在 4.5–125 m 并量化到 0.1 m。详见 `zigong-game/tools/extract-height-sources.py`、`zigong-game/tools/merge-height-sources.mjs`。

5. **地形高程**：AWS Terrain Tiles（terrarium，Mapzen/Amazon Web Services），仅用于生成游戏地形高度场。

## 如何获取对应的源数据库

- 仓库内已包含完整可读的 `zigong-game/data/game-data.json`（UTF-8 JSON），单文件版与静态站内嵌的数据由它构建而来；获取仓库该文件即获得对应数据库的可机器读取形式。
- 构建/数据合并脚本：`zigong-game/tools/`（如 `merge-building-sources.mjs`、`merge-overture-buildings.mjs`、`merge-height-sources.mjs`、`process-terrain.mjs`、`build.mjs`、`build-dist.mjs`）；高度匹配原始脚本 `extract-height-sources.py`。
- 原始 OSM/Overture/CMAB/CBMF 数据可从各自官方公开渠道按 `A7-1_建筑数据评估报告_2026-12-25.md` 与上列 DOI 重新下载；`raw_*` 与压缩原始包不入库。

## 已逐栋记录的来源字段

`game-data.json` 的每栋建筑带 `hsrc`（`osm` / `overture` / `cmab` / `cbmf` / `infill` 等）与 `conf`（0–1 高度置信度）；双源命中时以成对 `hsrc2` / `conf2` 记录另一来源。用于区分 OSM 原始轮廓、Overture 补充轮廓、CMAB/CBMF 模型估高与程序生成填充；`meta.attribution` 同步写入本文件要求的核心署名（CMAB/CBMF 为 CC BY 4.0，其余数据库部分按 ODbL 1.0 共享）。