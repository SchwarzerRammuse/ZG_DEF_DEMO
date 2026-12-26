// V4.0 A1 模块拆分 · render/textures：程序化 Canvas 贴图生成（仅依赖 THREE.CanvasTexture 与 document）
// 从 src/game.js 迁出 makeCanvas / makeFacadeTextures / makeGroundTexture / makeSignTexture / makeRoadTexture / makeUrbanTexture；
// 像素绘制、随机分布与 CanvasTexture 参数逐字保持一致；V4.5 B4 起道路标线从贴图移到解析 AA 材质。
export function createTextures({ THREE, document }) {
  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  function makeFacadeTextures() {
    const W = 256, H = 256;
    const a = makeCanvas(W, H), ae = a.getContext('2d');
    const e = makeCanvas(W, H), ee = e.getContext('2d');
    // wall base (multiplied by vertex color)
    ae.fillStyle = '#f2f2f2'; ae.fillRect(0, 0, W, H);
    // subtle floor seams
    ae.fillStyle = 'rgba(0,0,0,.07)';
    for (let f = 0; f < 2; f++) ae.fillRect(0, f * 128, W, 5);
    ee.fillStyle = '#000'; ee.fillRect(0, 0, W, H);
    const lit = [1, 0, 1, 1, 0, 1];
    for (let f = 0; f < 2; f++) {
      for (let c = 0; c < 3; c++) {
        const x = c * 85 + 22, y = f * 128 + 36, w = 44, h = 68;
        // frame
        ae.fillStyle = '#c9ced4'; ae.fillRect(x - 3, y - 3, w + 6, h + 6);
        // glass
        const g = ae.createLinearGradient(x, y, x + w, y + h);
        g.addColorStop(0, '#2c3e52'); g.addColorStop(0.55, '#22303f'); g.addColorStop(1, '#41586e');
        ae.fillStyle = g; ae.fillRect(x, y, w, h);
        ae.fillStyle = 'rgba(190,220,245,.28)'; ae.beginPath(); ae.moveTo(x, y + h * 0.55); ae.lineTo(x + w, y + 6); ae.lineTo(x + w, y + 22); ae.lineTo(x, y + h * 0.78); ae.fill();
        ae.fillStyle = '#c9ced4'; ae.fillRect(x + w / 2 - 1.5, y, 3, h); ae.fillRect(x, y + h * 0.45 - 1.5, w, 3);
        // emissive
        const on = lit[(f * 3 + c) % lit.length];
        ee.fillStyle = on ? (c === 1 && f === 0 ? '#ffe9b0' : '#ffcf7d') : '#14110a';
        ee.fillRect(x, y, w, h);
        ee.fillStyle = 'rgba(0,0,0,.45)';
        ee.fillRect(x + w / 2 - 1.5, y, 3, h); ee.fillRect(x, y + h * 0.45 - 1.5, w, 3);
        if (on) { ee.fillStyle = 'rgba(0,0,0,.28)'; ee.fillRect(x, y + h * 0.62, w, h * 0.38); }
      }
    }
    const map = new THREE.CanvasTexture(a);
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
    const em = new THREE.CanvasTexture(e);
    em.wrapS = em.wrapT = THREE.RepeatWrapping;
    return [map, em];
  }

  function makeGroundTexture() {
    const c = makeCanvas(256, 256), x = c.getContext('2d');
    x.fillStyle = '#34413a'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      const g = 34 + Math.random() * 46 | 0;
      x.fillStyle = `rgba(${g},${g + 14},${g + 5},${0.18 + Math.random() * 0.28})`;
      const s = 2 + Math.random() * 7;
      x.fillRect(Math.random() * 256, Math.random() * 256, s, s);
    }
    for (let i = 0; i < 40; i++) {
      x.strokeStyle = `rgba(20,28,24,${0.12 + Math.random() * 0.12})`; x.lineWidth = 1;
      x.beginPath(); x.moveTo(Math.random() * 256, Math.random() * 256); x.lineTo(Math.random() * 256, Math.random() * 256); x.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(520, 520); t.anisotropy = 8;
    return t;
  }

  // C3-A R38：绿地/公园贴地程序化地表（中性浅色底，乘顶点色后成草地；含草簇/枯草/落叶/土斑）
  // R39：种子化程序化地表（周期 7 m，可复现；大斑块按 256 环绕绘制避免接缝）
  function makeGreenTexture(seed) {
    let s = ((seed === undefined ? 20261239 : seed) >>> 0) || 1;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const c = makeCanvas(256, 256), x = c.getContext('2d');
    x.fillStyle = '#c4c2ad'; x.fillRect(0, 0, 256, 256);
    // 大尺度色块（草皮/枯黄/林下土斑/落叶层）
    for (let i = 0; i < 90; i++) {
      const gx = rnd() * 256, gy = rnd() * 256, r = 10 + rnd() * 34;
      const k = rnd();
      const col = k < 0.42 ? '76,104,54' : k < 0.68 ? '132,126,74' : k < 0.88 ? '96,84,58' : '58,78,42';
      const al = 0.16 + rnd() * 0.18;
      for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
        if (gx + ox + r < 0 || gx + ox - r > 256 || gy + oy + r < 0 || gy + oy - r > 256) continue;
        const grd = x.createRadialGradient(gx + ox, gy + oy, 1, gx + ox, gy + oy, r);
        grd.addColorStop(0, `rgba(${col},${al})`); grd.addColorStop(1, `rgba(${col},0)`);
        x.fillStyle = grd; x.fillRect(gx + ox - r, gy + oy - r, r * 2, r * 2);
      }
    }
    // 草叶细笔触
    for (let i = 0; i < 3200; i++) {
      const g = 54 + rnd() * 78 | 0;
      x.strokeStyle = `rgba(${g},${g + 20},${Math.max(24, g - 12)},${0.22 + rnd() * 0.3})`;
      x.lineWidth = 0.8 + rnd() * 0.8;
      const px = rnd() * 256, py = rnd() * 256, a = rnd() * Math.PI, L = 2 + rnd() * 4;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * L, py + Math.sin(a) * L); x.stroke();
    }
    // 落叶/土粒/小石子
    for (let i = 0; i < 380; i++) {
      const k = rnd();
      x.fillStyle = k < 0.45 ? 'rgba(118,94,54,.34)' : k < 0.8 ? 'rgba(50,62,34,.32)' : 'rgba(150,142,118,.26)';
      x.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2.2, 1 + rnd() * 1.8);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    return t;
  }

  // C4 立面图集（4×2 = 8 主题，每格 256²）：RGB = 墙面/窗框材质底色，A = 玻璃掩膜（0=玻璃，1=墙体）
  // 主题：0 灰白抹灰 1 暖色住宅涂料 2 蓝灰幕墙 3 红砖厂房 4 老街木构铺面 5 米色公建石材 6 现代玻璃塔楼 7 川南穿斗木墙
  function makeFacadeAtlas() {
    const W = 1024, H = 512;
    const cv = makeCanvas(W, H), x = cv.getContext('2d');
    let s = 20261241;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const themes = [
      { wall: '#ece7dc', frame: '#b9b7b0', glass: '#52738f', frameW: 9, win: [0.20, 0.26, 0.80, 0.80] },
      { wall: '#e8dcc6', frame: '#b9ad98', glass: '#4c6e8c', frameW: 8, win: [0.20, 0.24, 0.80, 0.78] },
      { wall: '#b9c6d4', frame: '#7f93a8', glass: '#41618a', frameW: 4, win: [0.05, 0.10, 0.95, 0.90] },
      { wall: '#c9b7a4', frame: '#8f8378', glass: '#4f6378', frameW: 7, win: [0.30, 0.42, 0.70, 0.78] },
      { wall: '#d8c7aa', frame: '#7c5b3e', glass: '#3f5b73', frameW: 10, win: [0.10, 0.30, 0.90, 0.82] },
      { wall: '#e6dfcf', frame: '#b5a98f', glass: '#4a6783', frameW: 8, win: [0.22, 0.26, 0.78, 0.80] },
      { wall: '#aab9c9', frame: '#6e8198', glass: '#3c5c85', frameW: 3, win: [0.02, 0.06, 0.98, 0.92] },
      { wall: '#b99e7d', frame: '#5b4632', glass: '#3a5268', frameW: 11, win: [0.24, 0.28, 0.76, 0.80] },
    ];
    for (let ti = 0; ti < themes.length; ti++) {
      const th = themes[ti];
      const ox = (ti % 4) * 256, oy = Math.floor(ti / 4) * 256;
      // 墙体底（alpha=1 不透明）
      x.save(); x.beginPath(); x.rect(ox, oy, 256, 256); x.clip();
      x.fillStyle = th.wall; x.fillRect(ox, oy, 256, 256);
      // 材质纹理：砖缝 / 拉毛 / 竖向分缝 / 木纹（每主题不同）
      if (ti === 3) {
        x.strokeStyle = 'rgba(120,74,58,.32)'; x.lineWidth = 2;
        for (let r = 0; r < 16; r++) { const yy = oy + r * 16 + 0.5; x.beginPath(); x.moveTo(ox, yy); x.lineTo(ox + 256, yy); x.stroke(); for (let c = 0; c < 8; c++) { const xx = ox + ((c + (r % 2) * 0.5) * 32); x.beginPath(); x.moveTo(xx, yy); x.lineTo(xx, yy + 16); x.stroke(); } }
      } else if (ti === 7 || ti === 4) {
        x.strokeStyle = 'rgba(66,48,32,.28)'; x.lineWidth = 3;
        for (let c = 0; c < 16; c++) { const xx = ox + c * 16 + 0.5; x.beginPath(); x.moveTo(xx, oy); x.lineTo(xx, oy + 256); x.stroke(); }
      } else if (ti === 2 || ti === 6) {
        x.strokeStyle = 'rgba(40,58,80,.28)'; x.lineWidth = 2;
        for (let c = 0; c < 8; c++) { const xx = ox + c * 32 + 0.5; x.beginPath(); x.moveTo(xx, oy); x.lineTo(xx, oy + 256); x.stroke(); }
        for (let r = 0; r < 8; r++) { const yy = oy + r * 32 + 0.5; x.beginPath(); x.moveTo(ox, yy); x.lineTo(ox + 256, yy); x.stroke(); }
      } else {
        for (let i = 0; i < 900; i++) {
          const g = 150 + rnd() * 80 | 0;
          x.fillStyle = `rgba(${g},${g},${g - 8},${0.05 + rnd() * 0.08})`;
          x.fillRect(ox + rnd() * 256, oy + rnd() * 256, 2 + rnd() * 8, 1 + rnd() * 4);
        }
        x.strokeStyle = 'rgba(90,88,82,.18)'; x.lineWidth = 1.5;
        for (let r = 0; r < 8; r++) { const yy = oy + r * 32 + 0.5; x.beginPath(); x.moveTo(ox, yy); x.lineTo(ox + 256, yy); x.stroke(); }
      }
      // 窗洞：玻璃区域 alpha=0（供着色器作玻璃掩膜），窗框 alpha=1
      const w = th.win, wx = ox + w[0] * 256, wy = oy + w[1] * 256, ww = (w[2] - w[0]) * 256, wh = (w[3] - w[1]) * 256;
      x.fillStyle = th.frame; x.fillRect(wx - th.frameW, wy - th.frameW, ww + th.frameW * 2, wh + th.frameW * 2);
      x.clearRect(wx, wy, ww, wh);
      // 玻璃内反射/斜向高光（alpha 仍 0，避免破坏掩膜）
      x.save(); x.globalCompositeOperation = 'source-over';
      const grd = x.createLinearGradient(wx, wy, wx + ww, wy + wh);
      grd.addColorStop(0, th.glass); grd.addColorStop(0.55, 'rgba(34,52,72,0)'); grd.addColorStop(0.56, 'rgba(180,208,232,0.22)'); grd.addColorStop(0.68, 'rgba(34,52,72,0)'); grd.addColorStop(1, th.glass);
      // 用 source-over 在透明像素上写入颜色但保持 alpha=0 不可行（Canvas 预乘），改用低 alpha 保留玻璃掩膜约定：
      // alpha < 0.35 均视为玻璃；高光用 alpha 0.15 绘制
      x.fillStyle = 'rgba(120,160,200,0.16)'; x.fillRect(wx, wy, ww, wh);
      x.fillStyle = 'rgba(200,224,244,0.18)'; x.beginPath(); x.moveTo(wx, wy + wh * 0.62); x.lineTo(wx + ww, wy + wh * 0.2); x.lineTo(wx + ww, wy + wh * 0.36); x.lineTo(wx, wy + wh * 0.8); x.fill();
      x.restore();
      // 窗棂横竖（alpha=1 → 墙体/框）
      x.fillStyle = th.frame;
      x.fillRect(wx + ww * 0.49, wy, Math.max(2, ww * 0.025), wh);
      x.fillRect(wx, wy + wh * 0.48, ww, Math.max(2, wh * 0.035));
      x.restore();
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.userData = { themes: themes.length, cols: 4, rows: 2, size: W + 'x' + H };
    return t;
  }

  // C4 真实招牌图集（R46 扩为 4×8 = 32 幅，每幅 512×128）：
  // 索引 0–9 盐帮菜/老街商铺、10–13 公交站牌、14–15 地标名牌、16–31 百度全景实拍到的自由路/解放路/滨江路/中华路真实店铺招牌
  const ZG_SIGN_LIST = [
    ['盐帮菜', '冷吃兔 · 鲜锅兔 · 火边子'],
    ['自贡冷吃兔', '老街总店 · 盐都味道'],
    ['鲜锅兔', '现杀现煮 · 麻辣鲜香'],
    ['火边子牛肉', '百年老字号 · 薄如蝉翼'],
    ['自贡老街', '川南穿斗铺面 · 石板路'],
    ['龚扇工艺', '自贡三绝 · 非遗手工'],
    ['扎染布艺', '蓝白之间 · 盐都非遗'],
    ['彩灯工坊', '天下第一灯 · 自贡灯会'],
    ['盐都茶馆', '盖碗茶 · 川剧坐唱'],
    ['釜溪河码头', '盐运古道 · 水陆码头'],
    ['彩灯公园站', '公交 · 2路 / 5路 / 8路'],
    ['自流井老街站', '公交 · 1路 / 3路 / 旅游专线'],
    ['檀木林站', '公交 · 6路 / 11路 / 夜班1路'],
    ['五星街站', '公交 · 4路 / 7路 / 9路'],
    ['自流井区', '自贡市 · 老城核心'],
    ['彩灯公园', '中国彩灯博物馆 · 盐都灯城'],
    // ---- R46 百度全景实拍店铺（16–31）----
    ['富安娜家纺', '家纺床品 · 专柜'],
    ['富华家私', '实木家具 · 全屋定制'],
    ['悠优家居馆', '家居生活 · 软装'],
    ['唯听助听器', '听力验配中心'],
    ['金大福珠宝', '黄金钻石 · 翡翠'],
    ['聚佛阁', '素食 · 茶艺'],
    ['亿家西门子家电', '自贡专卖店'],
    ['天立视眼镜', '验光配镜 · 太阳镜'],
    ['铭扬婚庆', '婚庆策划 · 婚纱礼服'],
    ['滨江茶楼', '盖碗茶 · 棋牌'],
    ['自贡名小吃', '冷吃兔 · 燃面'],
    ['灯会纪念品', '彩灯文创'],
    ['盐都特产', '井盐 · 调味'],
    ['便民药房', '24小时药店'],
    ['福盛房产', '房屋租售 · 中介'],
    ['老街茶馆', '川剧坐唱 · 盖碗茶'],
  ];
  function makeSignAtlas() {
    const CW = 512, CH = 128, cols = 4, rows = 8, W = CW * cols, H = CH * rows;
    const cv = makeCanvas(W, H), x = cv.getContext('2d');
    x.fillStyle = '#101820'; x.fillRect(0, 0, W, H);
    for (let i = 0; i < ZG_SIGN_LIST.length; i++) {
      const [title, sub] = ZG_SIGN_LIST[i];
      const ox = (i % cols) * CW, oy = Math.floor(i / cols) * CH;
      const isBus = i >= 10 && i <= 13;
      const isLand = i >= 14 && i <= 15;
      const isReal = i >= 16;
      if (isReal) {
        // R46：实拍商业店招（红/金/蓝/粉/黑底白字高对比，标题自适应字号）
        const rpal = [
          ['#a31f4b', '#ffe9f1'], ['#8a1c18', '#ffe4b8'], ['#1f5a5b', '#e9fffb'], ['#1c4f8f', '#f2f8ff'],
          ['#9b1a16', '#ffe7a8'], ['#3a2a1c', '#f6dfa8'], ['#132c57', '#f2f7ff'], ['#1a6aa6', '#ffffff'],
          ['#b3222a', '#fff2d8'], ['#1d4a38', '#ffe9b0'], ['#7a2a12', '#ffe6b0'], ['#6b1f56', '#ffe5fb'],
          ['#5b3a1f', '#fff0cf'], ['#1d6b3f', '#ffffff'], ['#274569', '#eaf2ff'], ['#3f2c1c', '#ffe9be'],
        ][(i - 16) % 16];
        x.fillStyle = '#0e1014'; x.fillRect(ox + 3, oy + 3, CW - 6, CH - 6);
        x.fillStyle = rpal[0]; x.fillRect(ox + 7, oy + 7, CW - 14, CH - 14);
        const grd = x.createLinearGradient(ox, oy, ox, oy + CH);
        grd.addColorStop(0, 'rgba(255,255,255,.14)'); grd.addColorStop(0.45, 'rgba(255,255,255,0)'); grd.addColorStop(1, 'rgba(0,0,0,.16)');
        x.fillStyle = grd; x.fillRect(ox + 7, oy + 7, CW - 14, CH - 14);
        x.strokeStyle = rpal[1]; x.lineWidth = 3; x.globalAlpha = 0.55; x.strokeRect(ox + 13, oy + 13, CW - 26, CH - 26); x.globalAlpha = 1;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillStyle = rpal[1];
        const ts = title.length >= 8 ? 42 : (title.length >= 7 ? 46 : 54);
        x.font = `900 ${ts}px "Microsoft YaHei UI","PingFang SC",sans-serif`;
        x.fillText(title, ox + CW / 2, oy + 47);
        x.fillStyle = 'rgba(255,246,228,.92)'; x.font = '600 22px "Microsoft YaHei UI",sans-serif';
        x.fillText(sub, ox + CW / 2, oy + 98);
      } else if (isBus) {
        // 公交站牌：蓝底白字 + 线路色条
        x.fillStyle = '#e9f0f6'; x.fillRect(ox + 6, oy + 6, CW - 12, CH - 12);
        x.fillStyle = '#1b5fa8'; x.fillRect(ox + 6, oy + 6, CW - 12, 44);
        x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.font = '900 38px "Microsoft YaHei UI","PingFang SC",sans-serif';
        x.fillText(title, ox + CW / 2, oy + 28);
        x.fillStyle = '#17324f'; x.font = '700 27px "Microsoft YaHei UI",sans-serif';
        x.fillText(sub, ox + CW / 2, oy + 78);
        x.fillStyle = '#d8e2ea'; x.fillRect(ox + 22, oy + 102, CW - 44, 5);
      } else if (isLand) {
        // 地标名牌：深褐底 + 金边金字
        x.fillStyle = '#2a1b10'; x.fillRect(ox + 6, oy + 6, CW - 12, CH - 12);
        x.strokeStyle = '#e8b64c'; x.lineWidth = 5; x.strokeRect(ox + 13, oy + 13, CW - 26, CH - 26);
        x.fillStyle = '#ffe7ae'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.font = '900 48px "Microsoft YaHei UI","PingFang SC",sans-serif';
        x.fillText(title, ox + CW / 2, oy + 48);
        x.fillStyle = '#f0cc7f'; x.font = '700 24px "Microsoft YaHei UI",sans-serif';
        x.fillText(sub, ox + CW / 2, oy + 95);
      } else {
        const pal = [
          ['#7a1f18', '#ffd77a'], ['#1f3f66', '#fff0c8'], ['#a62b1f', '#fff3d6'], ['#5b2c1a', '#ffe2a6'],
          ['#26343f', '#ffd98a'], ['#2c4a3a', '#f8e7b0'], ['#3d2b5a', '#f4e4ff'], ['#8a1f24', '#ffe08a'],
          ['#4b3422', '#ffdda0'], ['#1f4a4f', '#e9ffe9'],
        ][i % 10];
        x.fillStyle = pal[0]; x.fillRect(ox + 4, oy + 4, CW - 8, CH - 8);
        x.strokeStyle = pal[1]; x.lineWidth = 4; x.strokeRect(ox + 10, oy + 10, CW - 20, CH - 20);
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillStyle = pal[1]; x.shadowColor = pal[1]; x.shadowBlur = 8;
        x.font = '900 56px "Microsoft YaHei UI","PingFang SC",sans-serif';
        x.fillText(title, ox + CW / 2, oy + 46);
        x.shadowBlur = 0;
        x.fillStyle = '#f4ead2'; x.font = '600 23px "Microsoft YaHei UI",sans-serif';
        x.fillText(sub, ox + CW / 2, oy + 94);
      }
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.userData = { signs: ZG_SIGN_LIST.length, cols, rows, list: ZG_SIGN_LIST.map((s) => s[0]) };
    return t;
  }

  function makeSignTexture(text, sub, bg, fg) {
    const W = 1024, H = 256;
    const c = makeCanvas(W, H), x = c.getContext('2d');
    x.fillStyle = bg || 'rgba(14,26,40,.92)';
    const r = 40;
    x.beginPath();
    x.moveTo(r, 0); x.lineTo(W - r, 0); x.quadraticCurveTo(W, 0, W, r); x.lineTo(W, H - r); x.quadraticCurveTo(W, H, W - r, H);
    x.lineTo(r, H); x.quadraticCurveTo(0, H, 0, H - r); x.lineTo(0, r); x.quadraticCurveTo(0, 0, r, 0); x.fill();
    x.strokeStyle = fg || '#ffbc34'; x.lineWidth = 8; x.stroke();
    x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '900 108px "Microsoft YaHei UI","PingFang SC",sans-serif';
    x.shadowColor = fg || '#ffbc34'; x.shadowBlur = 22;
    x.fillText(text, W / 2, sub ? 106 : H / 2 + 4);
    x.shadowBlur = 0;
    if (sub) { x.fillStyle = fg || '#ffbc34'; x.font = '700 40px "Microsoft YaHei UI",sans-serif'; x.fillText(sub, W / 2, 196); }
    const t = new THREE.CanvasTexture(c);
    return t;
  }

  function makeRoadTexture(cls) {
    const W = 256, H = 128;
    const c = makeCanvas(W, H), x = c.getContext('2d');
    if (cls === 3) {
      // 人行道 / 步道：灰色地砖
      x.fillStyle = '#8c8a82'; x.fillRect(0, 0, W, H);
      x.strokeStyle = 'rgba(54,52,46,.42)'; x.lineWidth = 2;
      for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, H); x.stroke(); }
      for (let j = 0; j <= 2; j++) { x.beginPath(); x.moveTo(0, j * 64); x.lineTo(W, j * 64); x.stroke(); }
      for (let i = 0; i < 700; i++) { const g = 104 + Math.random() * 46 | 0; x.fillStyle = `rgba(${g},${g - 4},${g - 12},${0.10 + Math.random() * 0.18})`; x.fillRect(Math.random() * W, Math.random() * H, 3 + Math.random() * 8, 2 + Math.random() * 5); }
      const t = new THREE.CanvasTexture(c);
      t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8;
      return t;
    }
    // 沥青底
    x.fillStyle = cls === 0 ? '#33383f' : cls === 1 ? '#3a3f46' : '#43484e';
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 1600; i++) {
      const g = 40 + Math.random() * 46 | 0;
      x.fillStyle = `rgba(${g},${g + 3},${g + 8},${0.10 + Math.random() * 0.2})`;
      x.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2.5, 1 + Math.random() * 2.5);
    }
    // 轻微大块色差（修补痕迹）
    for (let i = 0; i < 6; i++) {
      x.fillStyle = `rgba(${Math.random() < 0.5 ? '16,18,22' : '84,88,94'},${0.06 + Math.random() * 0.06})`;
      x.fillRect(Math.random() * W, Math.random() * H, 30 + Math.random() * 70, 18 + Math.random() * 40);
    }
    if (cls <= 1) {
      x.fillStyle = 'rgba(14,16,20,.18)';
      x.fillRect(0, H * 0.24, W, H * 0.1); x.fillRect(0, H * 0.66, W, H * 0.1);
      x.fillStyle = 'rgba(14,16,20,.10)';
      x.fillRect(0, H * 0.44, W, H * 0.12);
    }
    // V4.5 B4：标线不再烘焙进 256px 贴图（细线 minify 后锯齿/闪烁），改由 render/materials.js
    // makeRoadMaterial 用 fwidth 解析覆盖率叠加；本贴图只保留沥青底纹/修补色差，桥面与地面共用同一口径。
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8;
    return t;
  }

  function makeUrbanTexture() {
    const c = makeCanvas(256, 256), x = c.getContext('2d');
    x.fillStyle = '#9d9992'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1500; i++) {
      const g = 120 + Math.random() * 70 | 0;
      x.fillStyle = `rgba(${g},${g - 3},${g - 7},${0.10 + Math.random() * 0.22})`;
      const s = 1 + Math.random() * 5;
      x.fillRect(Math.random() * 256, Math.random() * 256, s, s);
    }
    x.strokeStyle = 'rgba(70,66,60,.20)'; x.lineWidth = 1.2;
    for (let k = 0; k <= 4; k++) { const p = k * 64 + 0.5; x.beginPath(); x.moveTo(p, 0); x.lineTo(p, 256); x.moveTo(0, p); x.lineTo(256, p); x.stroke(); }
    for (let i = 0; i < 30; i++) {
      x.fillStyle = `rgba(60,58,56,${0.06 + Math.random() * 0.12})`;
      x.fillRect(Math.random() * 256, Math.random() * 256, 14 + Math.random() * 46, 10 + Math.random() * 30);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    return t;
  }

  function makeGlowTexture() {
    const c = makeCanvas(64, 64), x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,240,210,.75)');
    g.addColorStop(0.6, 'rgba(255,210,150,.22)');
    g.addColorStop(1, 'rgba(255,180,100,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  function makeBeamTexture() {
    const c = makeCanvas(32, 128), x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,246,224,0.95)');
    g.addColorStop(0.25, 'rgba(255,240,210,0.5)');
    g.addColorStop(1, 'rgba(255,236,200,0)');
    x.fillStyle = g; x.fillRect(0, 0, 32, 128);
    const t = new THREE.CanvasTexture(c);
    return t;
  }

  return { makeCanvas, makeFacadeTextures, makeFacadeAtlas, makeSignAtlas, ZG_SIGN_LIST, makeGroundTexture, makeGreenTexture, makeSignTexture, makeRoadTexture, makeUrbanTexture, makeGlowTexture, makeBeamTexture };
}
