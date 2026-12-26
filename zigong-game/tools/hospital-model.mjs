// R46：自贡市第一人民医院（公园口院区）卫星实景体量单一数据源
// 坐标均为游戏世界坐标（米，x 东为正，z 南为正），取自 refs/C3_L1_模范街区 卫星 z18（0.52 m/px）逐栋量测：
//   · 西侧住院/综合楼群：米色外墙 + 浅蓝金属屋面（W_W）+ 灰色屋面（W_N/W_S/W_E），位于 x -4285..-4205, z 360..465
//   · 东北门诊医技楼群：米色/浅褐屋面多翼组合，位于 x -4195..-4075, z 320..415
//   · 东南侧施工场地：卫星可见裸土/基坑/塔吊（x -4210..-4045, z 496..708），OSM/CBMF 旧轮廓为拆除前残影，统一清除
// 说明：本区在 MODEL_DISTRICT（-3650,830,R520）之外，不改 C1 冻结边界；医院作为第 16 处地标单独建模。
export const HOSPITAL_TITLE = '自贡市第一人民医院';
export const HOSPITAL_SUBTITLE = '三级甲等综合医院 · 公园口院区';
// ry：绕 Y 轴旋转角（度）；与 cluster/check-ground 的矩形约定一致：
// world.x = cx + lx*cos + lz*sin, world.z = cz - lx*sin + lz*cos（lx∈[-w/2,w/2], lz∈[-d/2,d/2]）
export const HOSPITAL_BLOCKS = [
  // ---- 西侧住院/综合楼群（约 32° 顺坡向）----
  { id: 'W_N', x: -4242, z: 378, w: 32, d: 15, ry: 32, h: 34, wall: [0.78, 0.72, 0.60], roof: [0.52, 0.54, 0.56], tone: 'white' },
  { id: 'W_W', x: -4265, z: 403, w: 36, d: 19, ry: 32, h: 38, wall: [0.79, 0.73, 0.61], roof: [0.52, 0.64, 0.73], tone: 'blue' },
  { id: 'W_E', x: -4225, z: 408, w: 34, d: 20, ry: 32, h: 30, wall: [0.78, 0.72, 0.59], roof: [0.32, 0.36, 0.34], tone: 'white' },
  { id: 'W_S', x: -4252, z: 437, w: 54, d: 20, ry: 32, h: 32, wall: [0.82, 0.74, 0.60], roof: [0.57, 0.55, 0.51], tone: 'beige' },
  { id: 'W_SW', x: -4270, z: 452, w: 24, d: 12, ry: 32, h: 16, wall: [0.79, 0.73, 0.61], roof: [0.50, 0.50, 0.48], tone: 'white' },
  // ---- 东北门诊/医技楼群（约 33°）----
  { id: 'N_W', x: -4180, z: 355, w: 21, d: 16, ry: 33, h: 18, wall: [0.82, 0.75, 0.62], roof: [0.54, 0.51, 0.46], tone: 'beige' },
  { id: 'N_C', x: -4149, z: 352, w: 30, d: 54, ry: 33, h: 28, wall: [0.83, 0.76, 0.62], roof: [0.52, 0.44, 0.36], tone: 'beige' },
  { id: 'N_S', x: -4148, z: 389, w: 42, d: 26, ry: 33, h: 22, wall: [0.84, 0.77, 0.63], roof: [0.68, 0.62, 0.50], tone: 'beige' },
  { id: 'N_E', x: -4114, z: 358, w: 46, d: 18, ry: 33, h: 26, wall: [0.82, 0.75, 0.62], roof: [0.66, 0.61, 0.50], tone: 'white' },
  { id: 'N_SE', x: -4100, z: 402, w: 20, d: 24, ry: 33, h: 12, wall: [0.80, 0.73, 0.61], roof: [0.64, 0.48, 0.42], tone: 'beige' },
];
// 施工场地（卫星裸土范围，世界坐标多边形；用于清除拆除前残影轮廓 + 生成裸土/围挡/塔吊）
export const HOSPITAL_SITE_POLY = [
  [-4130, 496], [-4058, 496], [-4055, 560], [-4045, 650], [-4075, 660], [-4080, 708],
  [-4150, 708], [-4210, 702], [-4210, 630], [-4190, 600], [-4160, 568], [-4142, 548], [-4138, 530],
];
export function pointInRing(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c;
  }
  return c;
}
export function pointInBlock(x, z, b, margin = 0) {
  const a = b.ry * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
  const dx = x - b.x, dz = z - b.z;
  const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
  return Math.abs(lx) <= b.w / 2 + margin && Math.abs(lz) <= b.d / 2 + margin;
}
// 需清除的 OSM/CBMF 旧残影（施工场地裸土内、非现状建筑；apply 工具按多边形自动判定并记录 id）
export const HOSPITAL_SITE_EXCLUDE = new Set(['1382511881', '1382511882']);   // 自由路侧现状大门/物业保留
