# 《守护盐都》ZIGONG GUARDIANS · WRECK ZIGONG（V3.1 西扩贡井版）

致敬《守护软件园》（Wreck Chengdu）玩法的自贡版 3D 开放世界沙盒网页游戏。**单文件、纯离线**：双击 `守护盐都.html` 用 Chrome / Edge 打开即可游玩（首次点击"开始探索"后自动锁定鼠标；内嵌浏览器锁不了鼠标时自动切到自由鼠标视角）。

**在线试玩**：<https://schwarzerrammuse.github.io/ZG_DEF_DEMO/>（GitHub Pages，由 GitHub Actions 自动构建部署）。

## V3.1 西扩贡井区（地图 × 2 倍面积 · 贡井三地标）

- **地图范围向西扩到贡井区**：从原来的「自流井—南湖—恐龙馆」主城（约 10.3 km × 9.5 km）扩到 **x −13100..7430、z −11100..8200（约 20.5 km × 19.3 km，面积约 4 倍于最初版本、2 倍于 V3.0）**，覆盖自流井区 + 贡井区全境（贡井街道 / 筱溪街道 / 长土街道 / 舒坪街道 / 凤凰街道 / 艾叶镇）。
  - OSM 抓取改为**分块缓存再合并**（`fetch-osm.mjs`：feat_east + feat_west_r0/r1；`fetch-buildings.mjs`：tile_b 3×3 + tile_w 3×3），`build-data.mjs` 新增矩形裁剪 `CLIP`（Liang–Barsky 逐段裁剪跨边界道路，避免乡村路把包围盒撑到 ±15 km）+ 中心点过滤。
  - 最新数据规模：roads 6373 段 / buildings 5290 / rails 118 / water 173 / parks 180 / greens 1713 / forests 125 / pois 130，`game-data.json` 3.01 MB。
  - 地形网格同步西扩：`fetch-terrain-hires.mjs` → 199×177（步长 110.1 m × 112.5 m，覆盖 x −13600..8200、z −11400..8400）；`process-terrain.mjs` 的 `LANDMARKS` 加入贡井三地标压平区（LM_FLAT 150 m），实测 0–115.3 m 起伏。
- **三处贡井地标（程序化建模，坐标取自 OSM）**：

| 地标 | OSM 来源 | 重建内容 |
|---|---|---|
| 贡井老街（河街历史文化街区） | `city_block` 贡井老街-河街历史文化街区（−9370, 1046） | 三间四柱石牌坊 + 明间额匾「贡井老街」；两侧各 4 栋川南民居（青瓦坡顶、木穿斗、亮窗、檐下红灯笼）；河街盐码头下行石阶、系船桩与两艘盐船 |
| 张家花园（张伯卿公馆） | `attraction` 张伯卿公馆（−8749, 1828） | 围墙门楼「张家花园」；二层灰砖公馆（台基 + 6 跨拱券外廊 + 阳台栏杆 + 两翼 + 四坡顶 + 穹顶小亭）；园林池塘、四角亭、假山、树木、甬道 |
| 艾叶古镇（艾叶滩） | `town` 艾叶镇（取靠旭水河的镇口 −12388, 409，距河 230 m） | 古镇门楼「艾叶滩」+ 两侧各 3 栋街屋 + 码头木船；**古石桥自动对齐最近的宽河段（旭水河 w=26）**并旋转到垂直水流方向横跨河道（石梁桥面 + 栏杆望柱 + 3 桥墩 + 2 孔拱影） |

- **地图 / 内容适配**：大地图投影改为由 `DATA.meta.bounds` 自动推导（`MAP_CX/CZ` 居中、`MAP_SCALE = min(0.15, (3000−130)/max(w,h)) ≈ 0.1398`），全图模式自动装下整幅新范围；POI 列表新增三处贡井地标（共 44 个可点选传送点）；行人目标 360→420 且新增**贡井老街 1.6 km 第二热点**（主城 50% / 贡井 22% / 其余 28%）；停放车 46→58、AI 车流 12→18、彩灯拾取 36→45。
- 校验（无头探针）：启动→游玩→开图→放大 2.6× 居中贡井：三处地标在列表中且地图可见；`__zgPeds` = 行人 420 / 车流 18 / 车 58；控制台 0 报错；冒烟测试 2/2。
- 新增预览图：`preview_v31_map_full.png`（全图新范围，含贡井三地标）、`preview_v31_map_zoom.png`（2.6× 贡井区：贡井老街 / 张家花园 / 艾叶古镇 + 旭水河）、`preview_v31_lm_gongjing.png`、`preview_v31_lm_gongjing_top.png`、`preview_v31_lm_zhangboqing.png`、`preview_v31_lm_aiye.png`。

## V3.0 操作手感修复（鼠标视角 · 跳跃 · 地图缩放）

- **鼠标视角不再依赖指针锁定**：
  - 指针锁定成功时照旧用 `movementX/Y` 转视角（最佳体验）。
  - 新增「自由鼠标视角」`state.freeLook`：直接移动鼠标即可转视角（光标隐藏 `body.freelook #world{cursor:none}`），左键开火。触发方式：① 连续两次 `pointerlockerror`（内嵌 iframe / 豆包内置浏览器 / 无 `requestPointerLock` 的环境）自动切换；② 点击开始后 900 ms 看门狗：仍没有拿到指针锁（部分 WebView 会静默忽略 `requestPointerLock`，既不报错也不锁定）→ 自动切换并 toast 提示；③ 任何时候按 `R` 或暂停菜单「鼠标视角」按钮手动切换；④ `L` 释放鼠标后状态保留，点击画面可重新锁定。
  - **右键拖拽转视角**：任意模式（锁定 / 释放 / 自由）按住右键拖动都能转视角兜底，`contextmenu` 在游玩中屏蔽。
- **跳跃**（此前低帧率下短按空格可能刚好落在两帧之间被吞）：`keydown` 空格直接写入 `player.jumpBuf = 0.18` 输入缓冲，`updatePlayer` 消费缓冲 + 0.12 s 土狼时间；水中跳跃降低到 7.6 m/s；上车 / 下车清空空格键，避免手刹与跳跃串键；触屏跳跃按钮同步写缓冲。实测 15 ms 极短按：最高跳起 1.57 m，正常落地。
- **盐都大地图可缩放 / 平移**（此前是固定全图）：
  - 新增视口 `mapView { zoom, cx, cy }`，`drawBigMapView()` 按视口重绘 3000×3000 底图、POI 标记（屏幕坐标每次重算，放大后圆点与标签放大）、「你在这里」玩家标记；放大 ≥2.2× 叠细网格作参照。
  - 滚轮以光标为焦点缩放（1×~12×）、`+`/`-`/`0` 键盘缩放复位、按住拖动平移、双击放大（最大时复位）、双指捏合缩放（Pointer Events）、右上角 `－ 倍率 ＋ 全图 关闭` 按钮；POI 点击命中按当前视口计算，仍可点选传送。
  - 顺带补上地图界面缺失的「关闭 ✕」按钮（此前只能靠 M / Esc 关闭，触屏无法退出地图）。
- 调试探针 `window.__zgCtl = { state, keys, player, yaw, pitch, dist, t, gh, mapView, clickablePOIs, zoomMapAt, resetMapView }`，供后续自动化验证输入与地图。
- 校验：探针实测 ① 短按空格起跳 1.57 m 落地；② 正常 Chrome 指针锁定 → R 自由视角（鼠标移动 Δyaw −0.33）→ 自由视角左键开火 true/false → R 切回锁定（`pointerLockElement` 恢复）→ L 释放 → 右键拖拽 Δyaw −0.31 → 点击重新锁定；③ 模拟 `requestPointerLock` 静默失效 → 看门狗自动进入自由视角、鼠标移动 Δyaw −0.45、左键开火 true；④ 地图滚轮 1×→1.82×→3.32×（画面像素哈希变化）、拖拽平移 (1500,1500)→(1680,1616)、按钮 / 双击 3.04× / 键盘 4.56× / `0` 复位、放大态点选「彩灯公园」传送并关闭、关闭按钮生效；控制台 0 报错，冒烟测试 2/2。
- 新增预览图：`preview_v30_map_zoom.png`（3.4× 放大的盐都地图：彩灯公园 / 盐业历史博物馆 / 自流井区政府 / 燊海井 / 老盐场1957 与网格）。

## V2.9 夜景照明（路灯光斑 · 车流前照灯）

- **路灯光斑**：2600 根路灯在灯头正下方各铺一块 11.5 m 贴地渐变光斑（`InstancedMesh` + `AdditiveBlending`，`fog:false`，1 次 draw call）；高度取 `terrSample(hx, hz) + 0.16` 贴合山城地形；强度随时段变化（白天 0 / 黄昏 0.15 / 夜晚 0.3，白天整组 `visible=false` 零开销）；被撞倒的路灯（V2.8 `knockLamp`）光斑实例矩阵清零同步熄灭。
- **车辆前照灯**：`attachHeadlights()` 给每辆车（46 停放 + 12 车流）挂上「锥形光束（13 m，带 顶点亮→远端淡出 渐变贴图）+ 车头 7.2×11.5 m 地面光斑」；`updateCarLights()` 每帧按当前时段切换——白天全部隐藏，黄昏 0.5 倍、夜晚 1 倍；只点亮 **AI 车流（`lights.always`）+ 玩家当前驾驶的车**，停放车默认熄灭。
- 与既有的建筑立面夜窗（`facadeNight`）、地标自发光（`glowRefs`）、路灯头光晕（`lampGlowMat` Points）叠加成完整夜景。
- 校验：夜晚 `traffic[0].lights.cone.visible === true`、默认停放车 `false`；白天车流/停放车全部 `false`；控制台 0 报错，冒烟测试 2/2 通过。
- 新增预览图：`preview_night_street.png`（夜晚五星街：路灯头光晕 + 地面光斑 + 亮灯楼群）、`preview_night_car.png`（夜晚出租车前照灯光束 + 车头光斑 + 路灯光斑）。
## V2.8 交通行为升级（车让人 · 车流互避 · 撞倒路灯）

**车流前方感知（`updateTraffic`）**

- 每辆 AI 车（12 辆）每帧对前方 26 m、横向 ±(半宽+1.5 m) 的锥形区扫描四类目标：玩家（步行 / 驾车）、其它 AI 车、46 辆停放车、360 个行人；
- 跟车：动态目标给 13 m 缓冲减速（净距 < 5.5 m 时降到 3% 爬行），前车明显更慢（< 65% 车速）时借道绕行；
- **车让人**：行人进入前方 13 m、横向 2 m 内即减速让行，并往另一侧打方向绕过；
- 绕行保持 1.8 s（`avoidHold`）避免临界抖动；横向偏移上限 ±(路宽/2 − 1.1 m)，可临时压中线超车停放车；
- 防堵死：低速（< 0.6 m/s）累计 4.5 s → 2.5 s「ghost」无视静态障碍通过；
- 绕行失败蹭到停放车：把停放车顶开（kvx/kvz/kspin + 尘烟 + thud）；车速 > 2.5 m/s 撞到行人 → 撞倒（不计分）；
- 调试：`traffic[i].curSpd / avoid / stuckT / ghostT`。

**撞倒路灯（`knockLamp` / `updateLamps`）**

- 2600 根路灯注册进 `LAMPS` + 3 个 InstancedMesh 引用（`lampMeshes`）；
- 玩家车（车头 / 车身中 / 车尾三点，速度 > 4 m/s）或被撞滑行的停放车，在「0.5 m + 车宽/2」半径内命中 → 路灯绕底座倒向撞击方向（0.9 s 平滑倒伏 86°）；
- 碰撞点尘烟 + 碎屑 + 音效（> 8 m/s 为 `boom`）+ 震屏，+150 分并提示「撞倒路灯 ×N」；倒下的路灯熄灭（光晕顶点 y 置 -999）；
- 探针：`window.__zgLamps = { count: 2600, list, meshes, knock }`。

**实测**：前方 11 m 放停放车 → 车速 10.97 → 7.86 m/s、avoid 0.68；前方 9 m 放行人 → 车速 11.98 → 7.92、avoid 1.2；`knock()` 返回 true、灯杆实例矩阵变化、光晕 y = -999、`fallT` 推进到 done。新增预览图 `preview_lamp_down.png`（被撞倒的路灯横在路边）。冒烟测试 2/2 通过，控制台 0 报错。
## V2.7 行人系统 + 车-车碰撞

**行人（`spawnPeds` / `updatePeds` / `writePedMatrices`）**

- 360 个低模行人沿主干道 / 次干道（c ≤ 1、宽 ≥ 7 m、非隧道）两侧人行道游走：位置 = 路中线向行进方向右侧偏移（路宽/2 + 1.15 m），与道路缎带的人行道带吻合；生成时排除建筑 / 水域 / 隧道内；优先投放在彩灯公园 2.6 km 内的城区道路，约 1/3「结伴」跟在同一路段的已有行人前后 4~22 m，形成街头小群。
- 渲染：单个 `InstancedMesh`（1×1×1 Box + MeshLambertMaterial + instanceColor），每行人 6 个实例 = 左腿 / 右腿 / 躯干 / 头 / 左臂 / 右臂（共 2160 实例，1 次 draw call）；腿绕髋部前后摆动、手臂反相摆、躯干随步态起伏 + 奔跑前倾；身高 0.9~1.06 倍随机，上衣 9 色 / 裤子 4 色 / 头肤色 4 色；矩阵每帧重算（DynamicDrawUsage）。
- 状态机：`walk`（1.15~2.0 m/s 沿路折返）→ `flee`（`explode()` 调 `panicPeds()`：半径 max(3.4r, 42 m) 内行人改向远离爆点、5.8 m/s 奔跑，3.2~5.6 s 后恢复）→ `down`（被车撞倒：滑出 2~4 m、躺地 1.5 s 后爬起逃跑 3~4.5 s）；撞倒 +30 分 / 人。
- 探针：`window.__zgPeds = { count, mesh, list, traffic, cars, collide, hit, panic, gh }`。

**车-车碰撞（`collidePlayerCar` / `_crashFx` / `updateLooseCars`）**

- 玩家车 vs AI 车流（12 辆）：圆半径 `(len1+len2)×0.33` 检测 → 沿法线施加冲量：AI 车获得 `ovx/ovz` 偏移 + 自旋 `spin` + 1.8 s 失控（速度 ×0.1），偏移指数衰减后回正车道；玩家车沿法线反弹、掉 50% 相对速度。
- 玩家车 vs 停放车（46 辆）：被撞车获得 `kvx/kvz/kspin`，`updateLooseCars()` 做滑行 + 摩擦衰减 + 撞建筑反弹，模型同步位置/朝向/贴地，仍可上车。
- 碰撞反馈：相对法向速度 vn > 3 触发音效（>9 为 `boom`，否则 `thud`）+ 镜头震动 + 尘烟；>9 追加碎屑与黑烟；提示「猛烈碰撞 · 撞车 N」；积分 +20+6·vn；撞到行人走 `hitPeds`。
- 实测（探针）：22 m/s 撞车流 → AI 车 ovz -16.5 / spin -2.15 / stun 1.8，玩家车 22→11 m/s；20 m/s 撞停放车 → 被撞车 kvx 16.4 / kspin -2.3 滑出；`hitPeds` 返回 1、行人状态 down；`panicPeds` 范围内行人全部 flee。
- 新增预览图：`preview_ped_street.png`（五星街人行道行人近景）、`preview_ped_group.png`（仁和路路口行人簇）。冒烟测试 2/2 通过，控制台 0 报错。
## V2.6 隧道（OSM tunnel 标签 → 隧道罩 · 洞门 · 灯带 · 洞内压暗）

把 47 条 `tunnel=*` 道路里的 **27 条可通行车行隧道（约 6.86 km）** 建成真隧道：大安寨隧道（双洞 942 m / 934 m）、汇柴口隧道、富台山隧道（双洞 320 m）、方特恐龙大道隧道（双洞 360 m）、龙汇街、龙汇隧道、簸米湾隧道等。

- **建模（`src/game.js` → `buildTunnels()`）**：
  - 平面按 ≤6 m 加密采样，沿程生成「隧道罩」：内侧壁（暗灰 38,40,44）+ 洞顶棚（深灰 24,26,30，法线朝下不受日光）+ 外壁（混凝土 98,96,90）+ 覆土顶板（暗绿 100,116,92，出挑 0.3 m 盖住墙顶）；
  - 截面：内净宽 = 车道宽 + 0.4 m，净高 5.0 / 4.6 / 4.2 m（按主干道 / 次干道 / 支路），顶板厚 0.55 m；
  - **U 形洞门**：两端门柱 + 翼墙（外延 2.6 m）+ 门楣 + 红褐色铭牌横条，总高 = 净高 + 1.7 m；
  - **顶灯带**：每约 22 m 一条暖白自发光条（MeshBasicMaterial，不受光照）贴顶棚中线，共 314 条；
  - **洞内压暗层**：沿隧道罩内铺一层半透明黑（opacity 0.46，depthWrite=false），让洞内的路面/标线明显变暗，与洞外阳光形成对比。
- **配套**：
  - `buildRoads` 对隧道段只画路面（不再铺人行道）；隧道罩内的绿化/林地由 `drapeCut`/覆盖遮挡；`buildScenery` 用 `inTunnel()`（TN_SEGS 原始折线段判定）在隧道范围内不种树；
  - 双洞隧道（如大安寨、富台山、方特恐龙大道）顶板按奇偶错开 7 cm、洞门错开 9 cm，避免双洞重叠面共面闪烁；
  - `window.__zgTunnels = { ways, len, lamps }`（27 / 6857 m / 314）。
- **新增预览图**：`preview_tunnel_entry.png`（大安寨隧道双洞入口）、`preview_tunnel_inside.png`（洞内视角：暗顶棚 + 灯带 + 压暗路面）、`preview_tunnel_fangte.png`（方特恐龙大道隧道 + 城市路口）、`preview_tunnel_aerial.png`（大安寨隧道与山体远景）。
- 冒烟测试 2/2 通过，控制台 0 报错。

## V2.5.1 桥梁细节修订（桥面人行道 · 桥头穿插清理 · 双幅合缝）

- **桥面加宽：外挑人行道 + 护栏**：桥面两侧各外挑 1.3 m 混凝土人行道（内路缘立面 / 顶面 / 外缘边梁立面 + 梁底），护栏立在人行道外缘、压顶高出桥面 0.85 m；外缘边梁一直落到桥面下 1.05 m，兼作箱梁侧板。桥面视觉宽度 = 车道宽 + 2.6 m（水涯居大桥约 16.6 m）。
- **双幅桥合缝**：解放桥两幅桥（各 11 m）净距 0.7 m，外挑人行道后两幅自然拼合，中央只剩一道护栏压顶，不再露出地面绿色。
- **桥头 / 引道穿插清理**：
  - boot 顺序改为先 `buildBridges()` 再 `buildRoads()`，贴地要素构建时桥面段已登记进 `BR_GRID`；
  - 新增 `drapeCut(x,z,base)`：绿地 / 林地贴地顶点若位于桥面投影下且桥面离地 < 1.5 m（桥头引道、低桥），顶点下沉 2.5 m 让三角形斜穿地形被遮挡，不再与桥面 z-fight；高架桥下（净空 > 1.5 m）保持原样；
  - 桥面投影内不种树；普通道路 / 步道缎带不裁剪，保持在桥下原标高（桥面 0.12 m 起跳，略高于 0.09 m 的路面）。
- **新增预览图**：`preview_bridge_head.png`（水涯居桥头交叉口俯拍）、`preview_bridge_deck.png`（桥面近景：车道 + 人行道 + 护栏）；并重拍 `preview_bridge_shuiya.png`、`preview_bridge_park.png`、`preview_bridge_jiefang.png`、`preview_bridge_fuxi.png`。
- 冒烟测试 2/2 通过，控制台 0 报错。

## V2.5 桥梁与高架（OSM bridge 标签 → 真桥面 + 纵断面 + 桥墩）

把"跨河/跨路直接铺平路"补成真正的桥：全城 146 座可通行桥（约 25 km）拥有抬高的桥面、缓坡引道、连续护墙和水中桥墩，人、车、霸王龙、怪物都能走上桥面。

- **数据管线**：`tools/fetch-osm.mjs` 重抓原始要素（含 `bridge=*` / `tunnel=*` 标签）；`tools/build-data.mjs` 给桥梁道路写 `b:1`、隧道写 `tn:1`（轨道 `rails` 同样标记），已过滤 `proposed`/`construction` 等在建路段；`data/game-data.json` 含 234 条桥梁道路（其中可通行车行桥 150 条、约 25.2 km，最长 574 m）、47 条隧道、16 条轨道桥。重建后需重跑 `node tools/process-terrain.mjs` 以写回 `terrain` 字段。
- **桥梁建模（`src/game.js` → `buildBridges()`）**：
  - 平面按 ≤4 m 加密采样，沿程弧长做纵断面：`0.12 + H·min(1, s/ramp, (L−s)/ramp)`，`H` 按道路等级取 3.0 m（主干道 ≥14 m 宽）/ 2.4 / 2.0 / 1.4，`ramp = min(22, 30% 桥长)`，即两端缓坡引道、中间抬高主跨；
  - 桥面逐段贴道路标线纹理（复用 `makeRoadTexture` 的 0/1/2 等级），不再走普通路面缎带（`buildRoads` 跳过 `b:1` 的车行桥）；
  - 两侧连续护墙条带（外立面 / 内立面 / 压顶三面），外加深护墙下缘的箱梁侧板；
  - 主跨按约 26 m 间距布置薄壁桥墩（`obox` 定向盒），墩顶没入桥面板下方 1.05 m，`if (top−bot<1.2)` 自动跳过矮引道段。
- **行走/行驶贴地**：`BR_SEGS`（桥面段）+ 64 m 网格分桶 `BR_GRID`，`bridgeDeckAt(x,z)` 只需查 3×3 格；`groundH(x,z) = max(terrSample, bridgeDeckAt)`，玩家步行/重力、车辆俯仰与抓地、AI 车流、霸王龙、怪物、拾取物、弹道落点、爆炸、相机防钻、传送等全部改用 `groundH`。
- **调试数据**：`window.__zgBridges = { ways, segs }`（当前 146 / 数千段）。
- **新增预览图**：`preview_bridge_shuiya.png`（水涯居大桥俯拍）、`preview_bridge_park.png`（彩灯公园—水涯居大桥远景）、`preview_bridge_jiefang.png`（解放桥双幅）、`preview_bridge_fuxi.png`（釜溪河大桥 + 立交）。

## V2.4 真实地形（SRTM 高程 → 山城台地高度场）

把"摊平的 2D 城市"升级为有真实丘陵起伏的自贡：

- **数据来源**：`tools/fetch-terrain-hires.mjs` 拉取 AWS Terrain Tiles（terrarium 编码公开瓦片，约 17 m/像素），自带 PNG 解码，重采样为覆盖全图的 **151 × 177 高程网格（约 110 m 间距）**，写入 `data/raw_terrain_hires.json`（不入库）；旧的 OpenTopoData 低清版 `fetch-terrain.mjs` 保留备用。
- **山城台地遮罩**（`tools/process-terrain.mjs`）：以釜溪河河面平均高程（约 291 m）为基准，叠合真实地形与城市平整度遮罩——九大地标广场、建筑周边、主次干道走廊、水系岸线压平为 0，其余空地保留 0~127 m 的真实起伏与丘峰；同时把 151×177 高度场写入 `data/game-data.json` 的 `terrain` 字段（约 100 KB）。
- **运行时贴地**（`src/game.js`）：
  - `terrSample(x, z)` 与地形网格三角剖分完全一致的高度采样；`buildGround()` 生成带顶点色渐变（坡地偏黄绿）的地形网格并外扩两圈防露边；
  - 道路/步道/铁轨缎带逐顶点贴地（`buildRibbonGeometry(..., drape=true)`）；公园/绿地/林地多边形按 55 m 阈值递归细分贴地；树木按地形高度抬升；
  - 每栋建筑按轮廓 + 中心地面高程取最高角落地，坡地建筑自动加一圈**混凝土基座裙脚**补到最低角以下（全城仅 7 栋中心高程 >0.5 m，其余均在压平走廊内）；
  - 玩家步行/跳跃、车辆（含上下坡俯仰）、AI 车流、霸王龙、盐晶怪、彩灯拾取物、爆炸/弹道落点、第三人称相机（防钻山）、太阳阴影灯、地标底座全部跟随地形高度。
- **新调试参数**：`?cam=x,y,z,tx,ty,tz` 自由机位截图。新增预览图 `preview_terrain_hill.png`、`preview_terrain_forest.png`、`preview_terrain_top.png`。
- **自检数据**：49130 个道路顶点中仅 6 个（0.01%）脚下插值高度 >2 m；4727 栋建筑中 4720 栋落在压平后的 0 m 台地上。冒烟测试 2/2 通过。

## V2.3 后处理画面增强（Bloom + ACES 电影调色 + FXAA）

引入 Three.js r128 官方示例后处理链路（`vendor/postfx/`，MIT，打包时与游戏脚本合并，单文件离线形态不变）：

- **HDR 风格辉光（UnrealBloomPass）**：亮度阈值以上的像素产生多级高斯模糊辉光。夜晚的窗灯、路灯、彩灯公园摩天轮与地标灯组会自然“发光晕开”；白天只保留极轻微的柔光。
- **ACES 电影级调色（自写着色器 `FILMIC_GRADE_SHADER`）**：Narkowicz ACES 近似 S 曲线（压暗阴影、卷收高光、保留白点）+ 饱和度 + 对比度 + 暗角，画面更通透有层次。
- **FXAA 抗锯齿**：替代原先直接渲染依赖的 MSAA，边缘平滑且兼容后处理。
- **分时段参数**（`POSTFX_MODES`）：黄昏 / 白天 / 夜晚各自独立的 Bloom 强度、扩散半径、阈值、曝光、饱和度、对比度、暗角；随 `T` 键切换时间自动生效。
- **可随时开关**：暂停菜单新增「后处理：开/关」按钮，或 URL 参数 `?post=0` 强制关闭（关闭后回退为原直接渲染管线，零损失）；窗口缩放自动同步后处理缓冲与 FXAA 分辨率。
- 新增预览图：`preview_night_street.png`、`preview_night_caideng.png`（夜景辉光），并重拍 `preview_street.png`、`preview_top_dusk.png`、`preview_lm_lantern.png`、`preview_lm_dino.png`、`preview_lm_caideng.png`。

## V2.2 工程基建与在线试玩

- **静态站点版（`zigong-game/dist/`）**：同一份源码同时产出「单文件离线版」和「拆分缓存版」——`index.html` + `style.css`（压缩 13 KB）+ `three.min.js`（589 KB）+ `data.js`（2.5 MB 地图数据，独立缓存）+ `app.js`（esbuild 压缩后仅 120 KB，源码改动后用户只需重新下载这一小块）。数据以 `data.js` 形式加载，本地 `file://` 直接打开 `dist/index.html` 也能玩。
- **零依赖单文件版保持不变**：`node tools/build.mjs` 仍可直接生成 3.27 MB 的 `守护盐都.html`，不需要 `npm install`；只有压缩版构建与冒烟测试才用到 devDependencies（`esbuild`、`puppeteer-core`）。
- **冒烟测试（`npm run smoke`）**：用本机 Chrome / Edge 无头模式（puppeteer-core 驱动，不下载浏览器）自动打开两种产物，校验启动完成、无控制台报错/未捕获异常，并跑一次「爆炸拆除」用例（`__zgBooted` / `__zgTestOk` 探针）。
- **CI 与自动部署（`.github/workflows/ci-pages.yml`）**：推送到 `main` 或 PR 时自动 `npm ci → 构建单文件版 → 构建 dist → 冒烟测试 → 上传产物`；`main` 分支随后自动发布到 GitHub Pages。
- **开源许可**：新增 `LICENSE`（MIT，含 Three.js 与 OSM/ODbL 第三方声明）。

## V2.1 建筑与地标精修（对照卫星影像与实景照片）

**通用建筑（全城 4727 栋，程序化生成，不增加手工模型）**

- 矩形足印的低层住宅/公建改为**双坡瓦屋顶**（川南青灰瓦 / 红瓦，带出檐、山墙、屋脊与脊兽），替代原来的平顶盒子。
- 平屋顶建筑补齐**女儿墙**；按楼型生成屋顶附属物：住宅/公寓的**楼梯间出屋面、屋顶不锈钢/蓝桶水箱、空调外机**；商业/办公的**屋顶广告牌、空调机组**；工业厂房的**屋顶通风器与风管**；36 米以上高楼的**收分塔冠、玻璃顶冠与避雷桅杆**（最高 125 米）。
- 立面着色器升级：墙面大尺度色斑与雨痕、近檐口压暗、**檐口线**、住宅/公寓每层**阳台栏板与扶手线**、窗侧**空调外机与滴水污痕**；窗灯发光避开阳台栏板。

**九大地标全部重做（对照实景照片与航拍）**

| 地标 | 参考要点 | 重建内容 |
| --- | --- | --- |
| 盐业历史博物馆（西秦会馆） | 重檐歇山山门、飞檐翘角、金匾、石狮、红栅栏、两厢一殿 | 三段跌落翼檐的牌楼式门楼 + 凹曲四坡屋顶、金饰与馆名匾、一对石狮与红栏、两侧廊柱厢房与重檐正殿 |
| 燊海井 | 木制天车（木束井架 + 横箍 + 缆绳）、木构井棚、盐锅灶房 | 34 米四组圆木收分天车、8 层横撑与 X 撑、顶部天轮与四向缆绳、双坡井棚、卷扬大车、四口盐锅与烟囱 |
| 自贡恐龙博物馆 | 老馆波浪壳体石建筑 + 新馆两枚白色"恐龙蛋"穹顶 | 非对称波浪壳体（Extrude 曲面）+ 拱廊与石柱、裂缝玻璃带、蛋形穹顶与顶部环、恐龙蛋化石雕塑、霸王龙铜像、景观水池 |
| 方特恐龙王国 | 白/青/蓝/紫叠环塔群 + 两只长颈龙 + 入口柱廊 | 6 座叠环塔（圆盘环带、穹顶、尖顶）、柱廊雨棚与门楼、逐节放样的长颈蜥脚类恐龙、中心标志牌 |
| 中华彩灯大世界 | 金红鎏光的巨型门楼 + 走马大灯鼓 | 47 米三重檐主门楼 + 两侧递降楼阁、两座 13 米红灯笼鼓、22 盏环绕灯球、烫金匾额 |
| 南湖体育中心 | 椭圆体育场、红跑道绿茵场、东西两片白色膜结构屋盖 | 椭圆看台与外立面、绘有跑道/草皮/球线的场地贴图、白色膜结构屋盖与桁架柱、四角灯塔 |
| 老盐场1957 | 土黄水泥厂房 + 黄色粗管道 + 红砖大烟囱 + 锥顶砖仓 + 钢塔 | 锯齿屋顶车间、红柱外廊、弯头黄色管廊、50 米红砖烟囱、四座锥顶圆仓、钢格构塔架 |
| 自流井区政府 | 柱廊式办公楼 + 广场 | 主楼与两翼、竖向壁柱、玻璃窗带、四柱门廊、红色横幅与匾牌、升旗台 |
| 彩灯公园 | 摩天轮 + 湖 + 八角蓝瓦塔 | 保留彩灯广场与摩天轮，新增八角六层蓝瓦彩灯塔、环绕灯树 |

> 注：所有模型均为游戏化演绎的程序化建模，不是测绘级复原；OSM 数据本身不含这些建筑的精细轮廓。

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

玩法目标：拆楼拿"破坏积分"，收集散落全城的 45 盏彩灯；开启守城挑战守住地标。可玩地标：彩灯公园（摩天轮）、自贡盐业历史博物馆、燊海井、自贡恐龙博物馆、方特恐龙王国、中华彩灯大世界、南湖公园、南湖体育中心、老盐场 1957、自流井区政府、贡井老街、张家花园、艾叶古镇等，均为程序化建模。触屏设备会自动显示虚拟摇杆与开火 / 互动按钮。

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
  LICENSE                    # MIT（含第三方声明）
  .github/workflows/ci-pages.yml  # CI + GitHub Pages 自动部署
  zigong-game/
    package.json / package-lock.json  # 仅构建与测试用 devDependencies
    tools/fetch-osm.mjs         # 拉取 OSM 道路/水系/绿地/POI 原始数据（需联网）
    tools/fetch-buildings.mjs   # 3×3 分块拉取全部建筑轮廓（需联网）
    tools/build-data.mjs        # 投影 + 清洗，输出 data/game-data.json
    tools/build.mjs             # 内联 Three.js + 地图数据 + 源码 → 单文件 HTML（零依赖）
    tools/build-dist.mjs        # 生成 dist/ 静态站点包（esbuild 压缩 CSS/JS）
    tools/smoke.mjs             # 无头 Chrome 冒烟测试（单文件版启动 + dist 版启动并爆炸）
    src/index.html / style.css / game.js
    vendor/three.min.js         # Three.js r128 (MIT)
    vendor/postfx/              # Three.js r128 官方示例后处理（EffectComposer / UnrealBloomPass / FXAA 等，MIT）
    data/game-data.json         # 清洗后的游戏数据（已入库，离线可直接重建）
    data/raw_*.json, tile_*.json# OSM 原始下载与瓦片（体积大，不入库，可用上面脚本重拉）
    dist/                       # 构建产物（不入库，由 CI 发布到 Pages）
  ref/shrjy/                    # 《守护软件园》参考仓库本地克隆（MIT，不入库，仅作对照）
```

重建命令（需 Node ≥ 18）：

```powershell
cd zigong-game
node --check src/game.js
node tools/build.mjs           # 单文件版 → ..\守护盐都.html（零依赖）

npm install                    # 仅首次：装 esbuild + puppeteer-core
npm run build:dist             # 静态站点版 → dist/
npm run smoke                  # 无头 Chrome 冒烟测试（可用 CHROME_PATH 指定浏览器）
npm run build:all              # 两个版本一起构建
node tools/build-data.mjs      # 仅在改了原始数据时需要
```

调试参数：`?autostart=1`、`time=0|1|2`（黄昏/白天/夜晚）、`top=1`（鸟瞰）、`at=x,z`（传送）、`map=1`、`probe=1`（控制台车辆探针）、`test=boom|wave|car|dino`、`orbit=<地标id>,dx,dy,dz[,ty]`（固定机位环绕拍摄地标，如 `orbit=shenhai,56,30,86,17`）、`clean=1`（隐藏 HUD 截图）、`post=0`（关闭后处理）。

## 许可与致谢

- 本作代码以 MIT License 开源（见 `LICENSE`）。
- 地图数据 © OpenStreetMap contributors（ODbL 1.0）。
- 渲染引擎 Three.js r128（MIT License）。
- 玩法致敬《守护软件园》/ Wreck Chengdu（作者 PP，<https://shrjy.pangruitao.com/> ，开源地址 <https://github.com/Raytto/shrjy> ，MIT）；V2.0 的天空、立面、粒子、车辆动力学等实现思路参考了该仓库并针对本作架构重写，未直接拷贝其代码；本作代码、模型与文案均为独立实现。