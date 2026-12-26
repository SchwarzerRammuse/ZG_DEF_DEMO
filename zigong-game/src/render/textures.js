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
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 4;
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
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(520, 520); t.anisotropy = 4;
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
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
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
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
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

  return { makeCanvas, makeFacadeTextures, makeGroundTexture, makeGreenTexture, makeSignTexture, makeRoadTexture, makeUrbanTexture, makeGlowTexture, makeBeamTexture };
}
