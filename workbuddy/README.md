# workbuddy/ · 《守护盐都》项目 Review 与改进指导工作区

> 建立时间：2026-12-23 10:19 (+0800)
> 角色：项目 Reviewer / 改进意见提出者（为承担开发工作的 豆包 work 提供审阅意见与下一步工作指导）
> 仓库：<https://github.com/SchwarzerRammuse/ZG_DEF_DEMO>（提交走本地 SSH key：`git@github.com:SchwarzerRammuse/ZG_DEF_DEMO.git`）

## 1. 项目核心目标（评审一切工作的最高准绳）

1. **第一目标：还原自贡市，尤其是核心城区的地形地貌与城市风景。**
   - 地形：山城台地、釜溪河 / 旭水河河谷与岸线、坡坎石梯、贡井—自流井的真实高差。
   - 城市风景：真实路网之上的连续街面、街区密度、城市地表铺装、盐运 / 灯会 / 恐龙等自贡符号、可步行可辨认的街景。
2. **第二目标：在可信的城市底子之上做沙盒向游戏内容**（破坏、驾驶、收集、守城、自贡特色活动等）。
3. **灵感来源**：《守护软件园》（Wreck Chengdu，<https://shrjy.pangruitao.com/> ，开源 <https://github.com/Raytto/shrjy> ，MIT）。只借鉴思路与体验标准，不拷贝代码与素材。
4. **评审原则**：先看"整体城市底子"，再看"单点地标样板间"；先看可量化指标（覆盖率、压平率、帧率、启动时间），再看截图观感；每个意见必须给出证据、优先级、验收标准。

## 2. 工作流（每个 session 必须遵守）

1. **审阅**：读项目源码、`tools/`、`data/game-data.json`、`守护盐都-README.md`、`下一步开发计划.md`、预览图，必要时跑 `npm run smoke` / 无头探针，量化取证。
2. **写入即提交（2026-12-24 14:22 用户修订）**：评审意见 / 改进指导写入文件后直接 `git commit + push`，不再等二次确认；无需每次先列给用户审阅。
3. **写入**：意见落到 `workbuddy/reviews/评审意见_YYYY-MM-DD.md`（或按轮次编号 `R01_...md`）；同一轮需要给开发者的"可执行清单"单独放 `workbuddy/reviews/指导_豆包work_YYYY-MM-DD.md`，与评审正文分开。
4. **记录**：本地写 `.workbuddy/memory/YYYY-MM-DD.md`（只追加）与 `workbuddy/进度主文件.md`（带时间戳）。
5. **提交 GitHub**：每次修改后 `git add → git commit → git push origin main`，使用本地 SSH key（见第 5 节）。提交信息用 `docs(review): ...` / `chore(workbuddy): ...`。
6. **同步在线资料库**：把 `workbuddy/进度主文件.md` 与 WorkBuddy 在线资料库里的主文件互相同步——先比较两边谁更新（在线文档的 `update_time` / version 与本地文件时间戳），以较新者为基底追加本轮记录，再覆盖上传并回写本地镜像。**在线文档只允许用 `document.py create --node-id ... --content-file <本地 md>` 整篇覆盖，禁止把正文塞进命令行参数或 JSON 字符串**（历史上出现过反斜杠转义膨胀把正文冲坏的事故）。

## 3. 目录结构

```
workbuddy/
  README.md                 本文件：角色、目标、流程、交接说明
  SKILLS.md                 本项目引入的技能清单与使用约定
  环境问题排查_鼠标接管_2026-12-23.md  鼠标被限制在矩形区域的排查（根因：游戏 autostart 的 requestPointerLock 在无头 Chrome 触发 ClipCursor；含历史误判留档）
  skills/                   技能副本（随工程入库，便于其他 session 接替）
    ssh-passwordless/       SSH 免密登录配置（含 scripts/ references/）
    github-manage/          GitHub 管理（提交、推送、排错规范）
  进度主文件.md              本地进度主文件（与在线资料库主文件同步的镜像）
  reviews/
    评审意见_YYYY-MM-DD.md   每轮评审正文（先经用户审阅批准后写入）
    指导_豆包work_YYYY-MM-DD.md  给开发者的可执行任务清单（可选拆分）
```

> 说明：`reviews/` 下已有十三轮评审（R1–R8 经用户审阅批准写入，R9 起按「写入即提交」约定执行）：
> - 第 1 轮（V3.6）：`reviews/评审意见_2026-12-23.md`、`reviews/指导_豆包work_2026-12-23.md`
> - 第 2 轮（V3.7，`b117107`）：`reviews/评审意见_2026-12-23_R2.md`、`reviews/指导_豆包work_2026-12-23_R2.md`（验收核对 + 四不压/水面埋没等 P0 缺陷 + V3.8 修订建议）
> - 第 3 轮（V3.8 前置修复，`60172d5`）：`reviews/评审意见_2026-12-23_R3.md`、`reviews/指导_豆包work_2026-12-23_R3.md`（水掩膜过度/地标台地破坏/压平率口径失真 + **性能专项 P0：Mesh 20,382、draw calls 13,117、老街 11,666 个 Mesh、HUD 20 fps 封顶** + 地形三修与性能修复包验收门槛）
> - 第 4 轮（V3.8.1，`ba7b62a`）：`reviews/评审意见_2026-12-23_R4.md`、`reviews/指导_豆包work_2026-12-23_R4.md`（性能修复确认有效；地形三修 P0 返工：BASE_DROP=7 全图抬升、0 m 干地 99.6% 在贡井/艾叶、0.8 m 平台带 10,791 节点、7 处地标 0 m 圆盘、桥中跨被埋 35.4%；P1：tailMat 共享改坏车头灯、运行时画质不重建、无头 Pointer Lock 触发 ClipCursor、perf 门槛/CI）
> - 第 5 轮（V3.8.2，`6cfb642` / `7739d28` / `86b6cb9`）：`reviews/评审意见_2026-12-24_R5.md`、`reviews/指导_豆包work_2026-12-24_R5.md`（C 包与 S1 远景闪烁、S2 共形确认保留；**S2 运行时台地削山为唯一 P0**：444 节点被改、最大 −62.8 m、7 处地标 0 m 圆盘更大、数据侧/运行时两套地形口径；P1：水面两层重叠 25.8% 与 ribbon 47.6% 被埋、闪烁探针口径需 v3、门禁/文档）
> - 差异报告复核（豆包 work `47a38f0`《差异报告_守护盐都_vs_守护软件园_2026-12-24.md》）：`reviews/差异报告复核_2026-12-24.md`（报告方向成立；**5 处事实修正**：剔除实为 25 处显式 false+1 true 且对方同样关剔除改自建可见性、r128 有 `WebGLMultisampleRenderTarget`、对方 0 处 `compileAsync` 实为轮询 KHR 扩展、r128 已有 `updateRange` 与 `shadow.autoUpdate/needsUpdate`、统计口径小差；**路线由串行五阶段改为三轨并行 + 引擎升级延后**，补「地形单一数据源」为独立地基项，建筑数据提前并行；阶段 1 验收补 4 条）
> - 重构整改计划 V4.0 复核（豆包 work `db5983e`《重构整改计划_V4.0_2026-12-24.md》，状态"待评审"）：`reviews/重构整改计划V4.0复核_2026-12-24.md`（方向认可可开工；街区数据复算：建筑/地形/道路条数一致，**铁路 3.31 km 实为 0.34 km（高估 9.7 倍）**、道路 21.16→15.20 km、公园/绿地/林地/湖塘为全幅口径（圈内实际 16.98/0.99/1.61/10.97 ha）、坡度算法口径差；**新增街区用地账**：已占用 53.1%、剩余空地 39.80 ha、覆盖率上限 52.2%；11 处技术断言核验 9 成立 / 1 小差（机位 7 个非 6）/ 1 冲突（A2 禁 `localStorage` 会打断画质记忆）；**7 条补充，3 条 P0**：A3 漏桥面绝对高程（`game.js:1432`，191 条桥受影响）、门禁未接 npm/CI、基线须用 V3.8.2 而非入库的 V3.8.1；P1："红圈"与 `ZILIUJING_ZONE` 重名、C 验收复用 `check-ground` 阈值、`localStorage` 豁免、机位 7 个；6 个拍板问题逐条给利弊与建议）
> - 复核意见调整（V4.1 阶段，豆包已出 V4.1 并**已在实施 A3**）：`reviews/复核意见调整_V4.1_2026-12-24.md`（只增补不推翻 V4.0 复核；**"半刹"口径**：该停的是"在错误地形上精修"而非"增加城市密度"，三轨并行、只停阶段 C 模范街区精修；**数据源顺序**：扩源必须排在 A3 之后（落地高程运行时从 `TERR.h` 采），A7 拆"评估可并行 / 接入等 A3"两段，三个瓶颈（ODbL 衍生数据库条款影响单文件产物发布方式、成都阈值需自贡重标定且分两种缺法、逐栋可追溯 `hsrc`）；**A3 实施期 3 条，2 条 P0**：`baseline/v382` 已被 A3 改动污染（33.2/33.5/38.0/37.2 fps vs R5 的 46.1/49.3/32.5/32.8，同样 1929 Mesh 差 13 点，须干净工作区重采）、7 处 `pad:false` 地标 `base=0` 撞 `??` 语义陷阱（`game.js:2308`，0 m 圆盘从"运行时削"变成"数据侧写"）、`padStats` changed 121/maxCut 3.3 与实测 `hb` 119 节点/最大差 14.5 m 差 3 倍需解释（好消息：`cutOver10m: 0`，削山在数据侧口径下基本消失）；V4.1 的 7 条补充 + 6 个拍板全部落地确认；4 条残留：A7"沿路铺满"与定案冲突、A7"可并行"需限定、`tmp-pad-probe.mjs` 建议改名入库、`check-stats` 标头写死 V3.8.1）
> - 第 6 轮（A3 进度核验，豆包 `refactor/v4` `bc5d7ac..5b041ab` 共 6 个提交）：`reviews/评审意见_2026-12-24_R6.md`（**汇报中所有可核验数字全部属实**：186 桥 / hump 3 / 抬升 3 最大 3.34 m / 非 hump 主跨被埋 0 / 闸门 A 0↑0↓ / 闸门 C 零干地 0 / 建筑 111 of 9,735 / 路廊 779 段 1,165 节点 / GATE OK；P0-1 三步走 `f4d0b4e`→`a6ae0a5`→`72c06a8` 全部落地，但汇报只提 `5b041ab` 漏了 5 个提交；**3 条 P0**：① 桥面局部纵坡 64.1%（P0-1② 新引入，`deck=max(nom,terr+0.05)` 只保底不保顶，迎宾大道 s=475 处，全图 >30% 的 6 条、>50% 的 2 条）② "闸门 B 地标 PASS" 实际只覆盖 2/15（`check-ground.mjs:154` 的 `if(!pl&&!manual&&worst>lmWorst)` 把 6 台基 + 7 manual 排除出 1.5 m 口径，7 个 manual 实际高差 caideng 25.39 / zhangboqing 24.40 / nanhu 11.46 / fangte 11.02 / cldmuseum 8.85 / aiye 2.01 / gongjing 1.49 —— **口径收窄不是问题解决**）③ 3 条 hump 桥白名单归因不成立（写"OSM layer=1 跨路高架"，但地形剖面显示燊海井路 A 两端 11.64/72.73 m 基线纵坡 35.5%、B 两端 73.12/0.09 m 42.7%，周边 55 m 网格一步跨 60 m 悬崖 → 实为 OSM 把沿崖路标成 `bridge=yes`；hump 按设计不抬升，游戏里仍被埋 −9.13/−9.02/−7.83 m → **GATE OK 是白名单把 FAIL 变 OK，挂账非修复**）；P1：779 段陡坡与 hump 桥同病灶（最陡 145.5% @ (7,−2918) 在 hump 桥 50 m 内）、建筑 111 归因不准（`topFail` 10 条里 8 条 `hasBY=true` = b.y 与 footprint natT 不一致而非缺 b.y；全量 `withBaseY` 仅 929/9,735）、`perf` 未在新地形复跑（12:32 < 13:15，**meshes 1940/2000 余量仅 3.0%**）；其它：水面口径混用（`check-stats` 0.5%/最高 49.23 m vs `check-ground` 0.2%；shenhai 100%、dinomuseum 99.4% 被埋）、gateA 未披露 `vsIsoUp=345`、tag `v3.8.2-legacy`=`7a5b080` 仍指向 docs 提交（上轮已提未修）；**建议顺序**：先出悬崖/陡坎病灶清单 → `perf` 复跑提到 A3 收口前 → manual 地标按 `worstGapM>10 m` 升 FAIL → 补桥面纵坡约束 → 建筑按 `hasBY` 分桶；附复算脚本要点（**必须用对角线三角剖分而非双线性，否则同一座桥差 8.5 m**））

> - 第 7 轮（perf 新地形复跑核验，豆包 main `7213cf7` + `f244d74`）：`reviews/评审意见_2026-12-24_R7.md`（**`perf` FAIL 成立、A3 暂不收口判断正确**，R6 要求的"perf 提到 A3 收口前"已做且 `dist/data.js` 经验证含新地形；但**对比基线用错**——表格"基线 45.1/43.7/46.7/46.0"来自 `bc5d7ac` 12:32 临时测量，**不是冻结基线** `baseline/v382`（34.8/33.1/42.6/45.8），重算后**仅 spawn 退化 −15.8%，street +0.6%、cldmuseum +2.8%、top −5.2%**，所谓"spawn/street 低 20–35%"里 street 是虚的；calls "+29" 实为 **+2**（冻结基线 818）、meshes "−5" 实为 **+6**（冻结基线 1929，"比基线略好"不成立）；**根因新发现**：spawn 机位 = `perf.mjs:17` 无 `cam=` → `createPlayer()` 的 `teleportTo(LM[0].x, LM[0].z)` → `game.js:320` `LM[0]` = **caideng 彩灯公园**，正是 R6 P0-2 里 7 个 `manual` 地标中高差最大者（25.39 m，台基被拒没做）；复算 caideng 周边 **r=110 落差 37.37 m**（min 0.31 / max 37.68，南侧节点掉到 16 / 5.4 / **0.0 m**）→ spawn 视野横着 37 m 断崖；这解释了"几何没变却掉档"（tris +294 / calls +2 / meshes +6，**不是更多几何而是地形不平整**，overdraw / 阴影范围 / 地表材质混合变化）→ **R6 P0-2 与本次 perf FAIL 是同一病灶**；**噪声假说排除**：p50 全部落在 144 Hz vsync 量子（6.944 ms）整数倍，spawn 4.00q→**5.00q** 而其余三机位**一帧未变**，全局 CPU 43–82% 不会只打一个机位，不建议做空闲机复测；正面：`7213cf7` 白名单 v4 已如实写"挂账非已修复"并定销账标准（`humpSuspects=0` + 主跨净空 ≥0.5 m）、闸门 A 补披露 `vsIsoUp=345`；其它：`bridge-whitelist.json` v4 起末尾缺换行、`cliff-diagnose.png` 392 KB 入库建议改 gitignore；**建议顺序**：① 优先修 caideng 台基（一处同时压着 R6 P0-2 + spawn perf + 病灶 S13），修完复测 spawn → ② manual 门禁按 `worstGapM>10 m` 升 FAIL **须放在 caideng 之后**（否则门禁立刻红，掩盖"修了还是挂账"）→ ③ 桥面纵坡 → ④ 建筑 hasBY 分桶；perf 报告一律写明 `baseline/v382`，两次测量都归档（本次 28.1 未入库））

> - 第 8 轮（A3 收口后执行顺序复核，豆包进度更新 38–44）：`reviews/评审意见_2026-12-24_R8.md`（**计划骨架成立**——三条硬约束 / 阶段串行+内部三轨并行 / A7 拆两段 / B 在 r128 上做而升级延后到 D 均同意；豆包 A3 第 3–9 步质量高，R6/R7 的 3 条 P0 全部销账，nanhu 试验失败后**完整回退并记录备查**未为门禁绿放宽阈值。**4 处顺序调整（2 处 P0）**：① **P0 A3 收口口径未定义而 `nat-eng-gate --gate` 当前 FAIL**（实读：建筑 `fail=9`、路廊 `steepSegments=772` / `natAdjFailOver2m=1165` / `noNatNeighbor=2989`；A/C PASS）——A3 有以"部分门禁绿、红的那条没人提"收口的风险，与 R6"1.5 m 门禁只覆盖 2/15"同类；但**不建议在 A3 硬啃 772 段**（进度 36 `cliff-diagnose` 已证 9,000 陡坡采样中 6,131 条距陡坎 >120 m = 天然坡/中线切换，清零需"道路纵断面约束传播"= C5 内容）→ 建议路廊按病灶归因分桶（≤120 m 留 A3，>120 m **显式移交 C5 并注明"移交非销账"**）、`verify:nateng` **现在接进 `verify:local`**（已核 `package.json` 确实不含）；② **P0 `perf-result.json` 的 PASS 不对应当前代码**——测量 14:45（进度 39 那轮）< `game-data.json` 15:24 < `src/game.js` 15:53，进度 40/42/43 三次均因外部负载判无效故保留 14:45 那份，而进度 39→44 地形又改 4 次（`b.y` 对齐动 2,159 节点、水面单层化、陡坡贴地、nanhu 回退），与 R6"perf 12:32 早于新地形 13:15"同类；顺带核出 **spawn calls 822 实际超 `thresholds.calls=800`（+22）**，不 FAIL 是因 `perf.mjs:76` 走 `r.shadow ? callsShadow(1200) : calls(800)` 而 spawn `shadow=true`，冻结基线 v382 spawn calls 818 同样超 800 → **既有设计非新问题**，但 spawn 若关阴影会立刻 FAIL，建议在 `perf-baseline.json` 注明分支；③ **P1 A1/A2 顺序对调**——`src/` 仅 `game.js`（**7,524 行**，A3 九步改动全落在此）+ `index.html` + `style.css`，A1 未开工；建议 **A2 提前到 A3 收口前**（零风险、0.5 天、立刻降验证成本——当前无任何产物级校验：无 `vm.Script`/外部资源禁令/gzip 往返/20 MiB 上限）、**A1 推到 A3 收口后 B 开工前**；④ **P1 阶段 B 内部改 B3 → B1 → B2**——阴影缓存改造量小（`light.shadow.autoUpdate=false` + 脏标记，r128 原生支持）收益大（参考项目 `core.js:83-90` 静态 896/1536/2560 + 动态 768 双 target、`shadows.js` 的 `staticShadow()`/`shadow()` 分离 + `shadowDirty`），批次化改造量大（`DistrictBatch` 152 行 + 配套）；**更硬的理由**：meshes **1,939/2,000 余量 61 = 3.05%**（计划 A7-2 写的"1929 / 3.6%"是旧数字），而 C2 要把街区覆盖率 5.4%→20%（建筑 233→约 **863 栋**）→ **B1 必须早于 C2**。**r128→r180 时机**：计划放阶段 D 的理由（"不与重构叠加，否则出问题无法归因"）**同意**，但漏了一条——B1 的 `updateRange` 在 r159 起改 `addUpdateRange()`/`clearUpdateRanges()`（**API 变了必须改**）、B6 的 `WebGLMultisampleRenderTarget` 在 r180 走原生 `samples`（**实验类 API 可能已移除需重写**）、B3/B4/B7 稳定，建议 B 验收加"每项任务在 r180 下的返工量"；已核版本：本项目 `const e="128"`、`ref/shrjy` `revision:"180"`——差 52 个大版本。**小项**：`cliff-diagnose.png`（392 KB）建议保留但若每轮产图则改只入库 `.json`+`.svg`；`bridge-whitelist.json` 末尾换行已连续三轮挂"小项待办"——**建议直接做掉**）
> - 第 9 轮（A3 进度 45–50 复核 + 38 条陡坡归属裁决，豆包 `main` `7bf5567..1bdb6cf`）：`reviews/评审意见_2026-12-24_R9.md`（**R8 四项调整全部落地**：A2 构建安全网完成、`verify:nateng` 接入 `verify:local`、干净 perf 复测、计划顺序修订；独立复跑 `nat-eng-gate` 与入库 JSON 逐字段一致、`check-stats --strict` OK、`build-guard` OK、`check-ground --gate` GATE OK；桥 hump 3→0 / 白名单 v5 清空 / 水域多边形被埋 0% / manual 7→2，R6/R7 P0 基本销账。**38 条裁决：有条件认可移交 C5，允许 A3 收口转 A1**，4 条约束——落 `tools/cliff-handoff-c5.json` 精确清单（圈内 38+圈外 2,220）、`nat-eng-gate --gate` 保持 FAIL 且措辞为「归因并移交」、C5 总账如实传递（8,272 采样/739 段/1,165 节点/140.4%）、「多数 cd≤50 m」实为 19/38。**4 处新发现口径问题**：① P1 `game.js:51` 对角线三角剖分 vs `check-stats.mjs:78`/`nat-eng-gate.mjs:84` 双线性不一致，统一后圈内 38→33；② P1 perf spawn 30.3 仅高于阈值 0.3 fps（p50 34.5 ms≈29.0 fps）；③ P1 水域埋没改按 `waterYFor` 后需补「水面抬升量」诊断；④ P1 计划 14.1 建筑 max 2.9 m 未同步实测 5.53 m；P2 `build-guard.mjs` three 版本字面串判定脆弱、78 座桥距水 >80 m 旧遗留、README 旧写入规则已同步修订）

> - 第 10 轮（A1 模块拆分收口复核，豆包 `main` `0417345..10b2e2a` 共 27 提交）：`reviews/评审意见_2026-12-24_R10.md`（**骨架/构建/门禁成立**：`game.js` 7,525→1,247 行、26 模块、复跑 `build:all` 后 `git status` 干净（产物与源码逐字节一致，4.70 MiB / gzip 1.46 MiB）、`check` STRICT OK + A2 guard OK、`smoke` 2/2、`check-ground` GATE OK、`nat-eng-gate` 与 R9 数字逐项一致、`pad-diff` 0 节点改动、16 个 `window.__zg*` 保留、静音修复实测有效。**「零行为变化」不成立——3 条 P0 作用域泄漏（均无头实测）**：① `fx/effects.js:447` `damageMonster` 用裸 `scene.remove`（应为 `getScene()`）→ 击杀怪物/首领必抛 ReferenceError，模型不移除、不加分、打断当帧投射物/爆炸结算，守城挑战不可通关；② `gameplay/update.js:117` `rebuildNearby` 未注入 `createUpdate` → 长按 E 重建失效并打断当帧 `updateGame`；③ `input/controls.js:153` `player` 未定义 → 触屏 `#tJump` 必抛异常且 `keys[' ']` 卡死。**P1**：`game.js:1165` `layerOffset` 未定义 `__zgCtl.layers` 失效（`check-flicker:103` A/B 探针报错）；A2 源码安全网退化为只扫 `game.js`（26 模块不在 `npm run check` 禁令/语法扫描内）；计划明规则未达（`city/landmarks.js` 1,572 行 >800；无 `core/constants.js`，`0.8/0.18/0.2` 跨模块重复；目录表与实际不一致）；「画面与性能不退化」无验收证据（perf 仍为 16:53 结果，早于 A1 17:25）。**P2**：`tools/_a1-actions-extract.mjs`、`_a1-update-extract.mjs` 未清理；本地+远端 **git tag 全部消失**（`v3.8.2-legacy` 连同其它 tag，需确认有意/误删）；`下一步开发计划.md` 顶部总览滞后（V3.8.1 / 6809 行）。**裁决：A1 暂不收口，进 A1 返工（3 P0 + layerOffset 一行级 + build-guard 全量扫描 + no-undef 检查 + 4 条交互 smoke + landmarks 拆分 + 删残留脚本，约 0.5 天）；返工复核通过后转 B3→B1。**）
> - 第 11 轮（A1 返工复核，豆包 `main` `8bd8c93`）：`reviews/评审意见_2026-12-24_R11.md`（**R10 返工清单全项落实并复核通过**：3 条 P0 + `layerOffset` 探针复测通过（layers=13 / 长按 E / touch 跳 / 静音 / 击杀 kills 0→1）、`build-guard` 扫 33 文件、`check-scope.mjs` 接入且负向验证可报错、`smoke` 4/4、`landmarks` 拆 6 文件（最大 653 行，15 个 `buildLandmark*` 名称一致）、`core/constants.js` 收 0.8/0.18/0.2、残留脚本删除、`v3.8.2-legacy`→`86b6cb9` 本地+远端恢复、计划目录表与进度 78 更新、`build:all` 后 `git status` 干净、`perf` 门禁 PASS（4 机位 60fps）+ `check-flicker` 复跑一致。**新发现 2 条 P0（R10 漏检，自纠）**：`gameplay/actions.js` 在 `game.js:633` 按值捕获尚未赋值的 `camera`/`clock`（`let` 顶层，`boot()` 内 `:1038/:1040` 才赋值）→ ① `:129 destroyBuilding` 读 `camera.position` 拆楼必抛 TypeError（实测 0.3 s，`destroyed=1` 后抛）；② `:167 hurtPlayer` 读 `clock.elapsed` 受击必抛（实测 17.7 s 近战，`hp 100→92.1` 但 `lastHurt` 仍 −99、`dead=false`）→ 不记受击、不死不回城、连续回血、当帧后续更新跳过。**裁决：A1 暂不收口，进 A1 二次返工（2 处 getter 化 + 2 条受击/拆楼回归 + 晚绑定裸传扫描；R12 复核通过转 B3→B1）**）
> - 第 12 轮（A1 二次返工复核，豆包 `main` `02e707e`）：`reviews/评审意见_2026-12-25_R12.md`（**R11 的 2 条 P0 修复成立、真实入口全部通过**：`actions.js:129` `getCamera().position` / `:167` `getClock().elapsed`、`game.js:633` getter 注入；探针 `destroy_probe` `destroyed=1/score=715`、`hurt_probe` `hp=0/lastHurt=50.38/dead=true`、`kill_probe` `kills=1/alive 7→6`，三条均 `pageerrors=[]`；`smoke` **6/6** 新增受击/拆楼回归；新增 `tools/check-late-bind.mjs` 接入 `verify:build`，负向注入裸 `camera` 实测 FAIL exit 1；文档进度 79 + 重构计划 54 + 进度 78 perf 口径修正；`build:all` 后 `git status` 干净；`check` 四道全绿（STRICT / A2 guard 33 / scope 33 / late-bind 18）。**裁决：A1 收口通过，准予转 B3→B1**；留 P2：late-bind 检查只覆盖无初值 `let`（18/36），7 处裸传 `landmarkGroups/rideableDinos/pickups`（当前仅原地 `push` 安全、无重新赋值）建议补覆盖或改 getter；P3：rework2 后未复跑 perf/flicker，并入 B3 首检）
> - 第 13 轮（B3 静态阴影缓存复核，豆包 `main` `e6f0d03`）：`reviews/评审意见_2026-12-25_R13.md`（**B3 主体成立**：`render/shadow-cache.js` 73 行接入 `game.js`（getter 注入、`applyTime/applyQuality` 脏标记、`loop` tick、`__zgCtl.perf()` 暴露）；`build:all` 后 `git status` 干净；`check` 四道全绿（STRICT / A2 guard 34 / scope 34 / late-bind 18）；`smoke` 6/6；**A/B 像素比对 4 机位 max diff = 0（921,600 px）→ 静态阴影逐像素等价**；脏标记链路实测有效；r128 `needsUpdate` 渲染后清零语义核验；`perf-result/flicker-result` 复跑入库；R12 P3 两项销账。**P1（阻塞）：动态投影体阴影滞后**——`interval=0.2s / MOVE_STEP=4m`，会动且投影的只有 420 行人 + 可骑恐龙/骑手（玩家模型/车辆/怪物不投影）；实测骑恐龙 `Shift+W` 25.3 m/s、`updates 14/97 帧 = 6.0 次/秒`、lastReason 含 move+interval → **阴影拖后最多 4 m、~6 Hz 跳变**；建议 `interval = clamp(0.5/max(1,speed),0.033,0.2)` 或 `onDino` 时 0.05s/每帧。**P2**：① `perf()` 的 calls/tris 二态随机（跳过帧 765/766、2.62M；含阴影帧 807–825、3.03M；入库「825→766」为跨相位，均值约 771/3.05M）建议改近 N 帧均值/最大；② interval 绑 `mode==='play'`，start/pause 停刷（start 3 s updates +0、行人走 9.2 m；当前被不透明开始屏/78% 暂停遮罩挡住不可见）建议去掉或写明前提；③ smoke 只查计数，建议补脏标记断言 + A/B 像素比对入 tools；④ R12 P2-4 顺延 B1。**P3**：末尾缺换行、`MOVE_STEP` 注释、`lastReason` 混用、文档未记折衷数值。**本机 perf 噪声**（Iris Xe mid：B3 两次一 FAIL 一 PASS，pre-B3 一次也 FAIL）不能归因。**裁决：B3 暂不收口，进 B3 收尾小返工（1 P1 + 2 P2 顺手，约 20–40 分钟），修完复核即收口转 B1**）
> 
## 4. 新 session 接替指引（Handover）

1. 先读本文件 → `SKILLS.md` → `进度主文件.md` 最新一条 → `reviews/` 里最近一份评审意见。
2. 核对仓库最新提交与 `下一步开发计划.md` 顶部「最新现状总览」，确认当前版本号与开发进度（豆包 work 可能已推进若干版本）。
3. 需要 SSH 推送时：`ssh -T git@github.com` 自检（应返回 `Hi SchwarzerRammuse!`），远端必须是 `git@github.com:SchwarzerRammuse/ZG_DEF_DEMO.git`，**不要改用 HTTPS**。
4. 在线资料库（2026-12-25 09:33 拍板）：**唯一主文件节点 `R19F732FxRdJVdojhEwuWg`**（`守护盐都_工作进度主文件_2026-12-23`，deck 账号个人空间 `yLX7B8BQY18UfTrvwLD6AX`），链接 <https://www.workbuddy.cn/space/d/R19F732FxRdJVdojhEwuWg>，已含 R1–R13。Nacht 已提交添加到 deck 在线资料库的权限请求，2026-12-25 09:40 用户明确**授权范围为整个资料库 / 空间 `yLX7B8BQY18UfTrvwLD6AX`（非单文档）**，需用户在 WorkBuddy 界面授予 Nacht 协作成员（editor+）；两个 session **今后都同步到 `R19F…`**；Nacht 节点 `JWRpxzTTWGeULRnUqiA5sL` 自 2026-12-25 09:33 起停用、不再写入（其内容停在 R10，仅作历史）。同步按第 2 节第 6 条执行。
5. 遵循「写入即提交、不再二次确认」的约定（2026-12-24 14:22 修订）；不要直接改 `src/game.js` 等开发代码（Reviewer 只提意见；用户明确要求修改时除外）。

## 5. Git / SSH 约定

- 远端：`origin git@github.com:SchwarzerRammuse/ZG_DEF_DEMO.git`，主分支 `main`。
- 本机 `~/.ssh/config` 已配好：`Host github.com` → `HostName ssh.github.com`、`Port 443`、`User git`、`IdentityFile ~/.ssh/id_rsa`、`IdentitiesOnly yes`、经本地代理 `127.0.0.1:7897`。
- 已验证：`ssh -T git@github.com` 返回 `Hi SchwarzerRammuse! You've successfully authenticated`。
- 提交前先 `git status` / `git pull --rebase`（如远端有新提交）；不 `--force` 推送 main；不改写已有历史。
- 详细规范见 `skills/github-manage/SKILL.md`；SSH 排错见 `skills/ssh-passwordless/SKILL.md`。

## 6. 评审产出约定

- 每条问题：`编号 · 现象（证据/数据/截图）→ 影响（对照核心目标）→ 建议（可执行）→ 优先级（P0/P1/P2）→ 验收标准`。
- 每轮评审结尾给出「下一阶段版本计划修订表」与「给豆包 work 的 1–3 天任务清单」。
- 结论必须可被复核：给出复现命令、数据统计口径或截图文件名。
