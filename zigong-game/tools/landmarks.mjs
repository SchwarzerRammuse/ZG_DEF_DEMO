// 地标单一数据源（V3.7 抽自 src/game.js 的 LM / process-terrain.mjs 的 LANDMARKS / build-data.mjs 与 infill-*.mjs 的 NOBUILD）
// 字段：id 与 game.js 的 LM / ?orbit= 一致；name 中文名；x,z 世界坐标（米）；r 地形压平保护半径；nb 程序填充禁建半径；zone 所属片区。
// 注意：新增/移动地标只改这里，并确保 src/game.js 的 LM 数组与之同名同坐标（可用 node tools/check-landmarks.mjs 校验）。
export const LANDMARKS = [
  { id: 'caideng', name: '彩灯公园', x: -3772, z: 451, r: 110, nb: 72, zone: '主城' },
  { id: 'salt', name: '盐业历史博物馆', x: -3559, z: 911, r: 74, nb: 62, zone: '主城' },
  { id: 'shenhai', name: '燊海井', x: -1917, z: -1866, r: 64, nb: 54, zone: '主城' },
  { id: 'dinomuseum', name: '自贡恐龙博物馆', x: 2060, z: -4330, r: 104, nb: 96, zone: '主城' },
  { id: 'fangte', name: '方特恐龙王国', x: 1864, z: -4866, r: 134, nb: 126, zone: '主城' },
  { id: 'lanternworld', name: '中华彩灯大世界', x: 4108, z: -1258, r: 150, nb: 140, zone: '主城' },
  { id: 'nanhu', name: '南湖公园', x: -2818, z: 4133, r: 112, nb: 84, zone: '主城' },
  { id: 'laoyan', name: '老盐场1957', x: -2846, z: -1418, r: 88, nb: 82, zone: '主城' },
  { id: 'ziliujing', name: '自流井区政府', x: -2952, z: 2194, r: 78, nb: 72, zone: '自流井' },
  { id: 'gongjing', name: '贡井老街', x: -9370, z: 1046, r: 96, nb: 74, zone: '贡井' },
  { id: 'zhangboqing', name: '张家花园', x: -8749, z: 1828, r: 72, nb: 68, zone: '贡井' },
  { id: 'aiye', name: '艾叶古镇', x: -12388, z: 409, r: 72, nb: 62, zone: '贡井' },
  { id: 'wangyemiao', name: '王爷庙', x: -3625, z: 1198, r: 58, nb: 52, zone: '自流井' },
  { id: 'cldmuseum', name: '中国彩灯博物馆', x: -3759, z: 623, r: 56, nb: 46, zone: '自流井' },
  { id: 'zilaostreet', name: '自流井老街', x: -3560, z: 800, r: 48, nb: 38, zone: '自流井' },
  // R46 实景还原：第 16 处地标 · 自贡市第一人民医院（公园口院区），坐标/体量见 tools/hospital-model.mjs
  { id: 'hospital', name: '自贡市第一人民医院', x: -4200, z: 420, r: 150, nb: 140, zone: '自流井' },
];
export const LM_BY_ID = Object.fromEntries(LANDMARKS.map((l) => [l.id, l]));
// 旧接口兼容：[x, z, nbRadius] 列表
export const NOBUILD = LANDMARKS.map((l) => [l.x, l.z, l.nb]);
// 旧接口兼容：{ id: [x, z] }
export const LANDMARK_XY = Object.fromEntries(LANDMARKS.map((l) => [l.id, [l.x, l.z]]));
export const ZILIUJING_ZONE = { minX: -4750, maxX: -2700, minZ: 100, maxZ: 4700 };
// V4.0 C1 冻结：模范街区 MODEL_DISTRICT（2026-12-24 用户确认「差不多，就按这个」；与 ZILIUJING_ZONE 红圈片区不是同一概念，勿混称红圈）
export const MODEL_DISTRICT = { id: 'model-district', name: '模范街区', cx: -3650, cz: 830, r: 520 };
