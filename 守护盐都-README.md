# 《守护盐都》ZIGONG GUARDIANS · WRECK ZIGONG（V2.0 精修版）

致敬《守护软件园》（Wreck Chengdu）玩法的自贡版 3D 开放世界沙盒网页游戏。**单文件、纯离线**：双击 `守护盐都.html` 用 Chrome / Edge 打开即可游玩（首次点击"开始探索"后自动锁定鼠标）。

## 玩法与按键

| 操作 | 按键 |
| --- | --- |
| 移动 / 奔跑 / 跳跃 | WASD + Shift + 空格 |
| 开火（脉冲炮 / 裂隙重炮） | 鼠标左键；1 / 2 切换武器 |
| 盐晶震退（范围击退，5 秒冷却） | Q |
| 按住重建周边建筑（半径约 260 米） | E（按住 0.8 秒） |
| 上车 / 下车，或靠近霸王龙骑乘 / 下坐骑 | F |
| 鸣笛 | H |
| 驾驶：油门 / 刹车倒车 / 转向 / **手刹漂移** | W / S / A·D / **空格** |
| 开启 / 停止守城挑战（每 5 波出首领"沉钟盐龙"） | J |
| 打开盐都地图（点击地标直接传送） | M |
| 第一 / 第三人称切换 | V |
| 切换时间：黄昏 → 白天 → 夜晚 | T |
| 暂停菜单 / 释放鼠标 | Esc / L |

玩法目标：拆楼拿"破坏积分"，收集散落全城的 36 盏彩灯；开启守城挑战守住地标。可玩地标：彩灯公园（摩天轮）、自贡盐业历史博物馆、燊海井、自贡恐龙博物馆、方特恐龙王国、中华彩灯大世界、南湖公园、南湖体育中心、老盐场 1957、自流井区政府等，均为程序化建模。触屏设备会自动显示虚拟摇杆与开火 / 互动按钮。

## V2.0 精修内容（对照《守护软件园》开源实现学习后升级）

参考仓库：<https://github.com/Raytto/shrjy>（MIT，已克隆到 `ref/shrjy/` 供对照阅读）。

| 《守护软件园》的做法 | 本作 V2.0 的落地实现 |
| --- | --- |
| `src/render/sky.js`：自定义 ShaderMaterial 天空穹顶（渐变 + 太阳光晕 + 程序化云 + 星空 + 地平线雾） | 重写天空穹顶 Shader：三段渐变、太阳圆盘与光晕、FBM 云层（随风漂移、被夕阳染色）、夜晚月亮与闪烁星空、地平线雾带；时间模式参数化 |
| `src/render/shadows.js`：自建烘焙阴影管线 | 改用 Three.js 实时 `PCFSoftShadowMap`（2048 阴影贴图，正交阴影相机 ±170m 跟随玩家），建筑、地标、车辆、恐龙、树木全部投射并接收阴影 |
| `src/render/windows-and-materials.js`：逐窗随机窗户/亮灯的程序化立面 | `MeshLambertMaterial.onBeforeCompile` 注入 GLSL：按楼型（住宅/公寓/商业/办公/工业/公建/地标）区分窗格密度，包含橱窗玻璃、彩色雨棚、发光招牌、楼层分隔线、窗台、随机窗帘，夜间按格 hash 随机点亮暖光/冷光窗户与商铺霓虹 |
| `src/roadreal.js`：道路细节层 | 道路带 UV 贴图：主干道双黄线 + 车道虚线 + 边线，次干道中心虚线，支路沥青噪点与修补痕；加宽人行道条带、路缘高差；水面加动态波光 shader |
| `src/scenery.js`：行道树、路灯等景观 | InstancedMesh 合批：约 3000+ 棵公园/绿地/林地树木（三色树干、六色树冠、随机大小），主干道两侧交替布置 2000+ 盏路灯（灯杆 + 悬臂 + 灯头 + 夜间光晕） |
| `src/destruction/particles.js`：billboard 粒子（烟、火、尘） | Sprite 池（170 个）实现的火球 / 浓烟 / 尘土粒子 + 瞬时点光源闪光 + 冲击波环；建筑倒塌时楼底翻涌尘土环；车辆漂移轮胎烟 |
| `src/vehicles/dynamics.js`：带侧滑抓地力的车辆动力学 | 街机漂移模型：纵向速度 + 横向侧滑分离，速度相关转向角、手刹降低横向抓地形成甩尾、碰撞反弹；车身侧倾/俯仰、前轮转向枢轴、车轮滚动、刹车灯、尾翼/后视镜/格栅/车灯等精修模型；12 辆 AI 巡航车流沿干道行驶 |
| `src/motion.js`：镜头避障 | 第三人称相机沿视线步进检测建筑，必要时把镜头拉近，避免穿墙 |

其他细节：角色/霸王龙模型重新设计（更接近真实霸王龙比例，带骑手坐姿模型），彩灯公园广场铺装，远景 POI 列表过滤掉碑刻类条目。

## 地理数据来源

- 底图数据来自 **© OpenStreetMap contributors**，遵循 ODbL 1.0 许可。
- 抓取范围：自贡市核心区 bbox `29.305,104.745 → 29.415,104.865`，通过 Overpass API（openstreetmap.fr 为主，maps.mail.ru 备份）拉取。
- 进入游戏的要素：5302 条道路（4 个等级）、107 段轨道、140 片水面（含釜溪河水系）、171 个公园、1477 片绿地、112 片林地、4727 栋建筑轮廓、112 个 POI。
- 投影：以 `(29.36°N, 104.805°E)` 为原点的等距圆柱投影（1 单位 = 1 米，x 向东、z 向南），游戏世界约 15.6 km × 18.6 km。
- 建筑高度、地标造型、招牌与配色为游戏化演绎，**不可作为实地导航依据**。

## 工程结构与重建

```
GTAZG_DEMO/                     （仓库：https://github.com/SchwarzerRammuse/ZG_DEF_DEMO）
  守护盐都.html              # 单文件成品（约 3.2 MB，纯离线）
  守护盐都-README.md
  下一步开发计划.md          # 现状问题清单与后续迭代路线
  zigong-game/
    tools/fetch-osm.mjs         # 拉取 OSM 道路/水系/绿地/POI 原始数据（需联网）
    tools/fetch-buildings.mjs   # 3×3 分块拉取全部建筑轮廓（需联网）
    tools/build-data.mjs        # 投影 + 清洗，输出 data/game-data.json
    tools/build.mjs             # 内联 Three.js + 地图数据 + 源码 → 单文件 HTML
    src/index.html / style.css / game.js
    vendor/three.min.js         # Three.js r128 (MIT)
    data/game-data.json         # 清洗后的游戏数据（已入库，离线可直接重建）
    data/raw_*.json, tile_*.json# OSM 原始下载与瓦片（体积大，不入库，可用上面脚本重拉）
  ref/shrjy/                    # 《守护软件园》参考仓库本地克隆（MIT，不入库，仅作对照）
```

重建命令（需 Node ≥ 18，无需安装任何 npm 依赖；`data/game-data.json` 已随仓库提供）：

```powershell
cd zigong-game
node tools/build-data.mjs      # 仅在改了原始数据时需要
node --check src/game.js
node tools/build.mjs           # 输出 ..\守护盐都.html
```

调试参数：`?autostart=1`、`time=0|1|2`（黄昏/白天/夜晚）、`top=1`（鸟瞰）、`at=x,z`（传送）、`map=1`、`probe=1`（控制台车辆探针）、`test=boom|wave|car|dino`。

## 许可与致谢

- 地图数据 © OpenStreetMap contributors（ODbL 1.0）。
- 渲染引擎 Three.js r128（MIT License）。
- 玩法致敬《守护软件园》/ Wreck Chengdu（作者 PP，<https://shrjy.pangruitao.com/> ，开源地址 <https://github.com/Raytto/shrjy> ，MIT）；V2.0 的天空、立面、粒子、车辆动力学等实现思路参考了该仓库并针对本作架构重写，未直接拷贝其代码；本作代码、模型与文案均为独立实现。