import { REBUILD_HOLD_SEC } from '../core/constants.js';
// HUD / 小地图 / 大地图：createHud({...})
export function createHud({ DATA, LM, TAU, clamp, makeCanvas, $, getPlayer, cars, monsters, getPickups, TIME_MODES, state, nearestCar, getRideableDinos, closeMap, teleportTo, getCamYaw }) {
  let bigMapCanvas;
// =====================================================================
//  HUD / MINIMAP / MAP
// =====================================================================
const MAP_SIZE = 3000;
// 地图投影中心 / 比例由数据实际包围盒推导（V3.1 西扩到贡井区后自动适配；当前约 x -13100..7600, z -11100..8200）
const _MB = DATA.meta.bounds;
const MAP_CX = (_MB[0] + _MB[2]) / 2, MAP_CZ = (_MB[1] + _MB[3]) / 2;
const MAP_SCALE = Math.min(0.15, (MAP_SIZE - 130) / Math.max(_MB[2] - _MB[0], _MB[3] - _MB[1], 1));
function w2m(x, z) { return [(x - MAP_CX) * MAP_SCALE + MAP_SIZE / 2, (z - MAP_CZ) * MAP_SCALE + MAP_SIZE / 2]; }

function renderBigMap() {
  bigMapCanvas = makeCanvas(MAP_SIZE, MAP_SIZE);
  const x = bigMapCanvas.getContext('2d');
  x.fillStyle = '#0f1a26'; x.fillRect(0, 0, MAP_SIZE, MAP_SIZE);
  const path = (p) => { x.beginPath(); for (let i = 0; i < p.length; i += 2) { const [mx, mz] = w2m(p[i], p[i + 1]); if (i === 0) x.moveTo(mx, mz); else x.lineTo(mx, mz); } };
  // water
  x.fillStyle = '#1c4d6b';
  for (const poly of DATA.water) { path(poly.p); x.closePath(); x.fill(); }
  x.strokeStyle = '#2a6c93'; x.lineCap = 'round'; x.lineJoin = 'round';
  for (const w of DATA.waters) { path(w.p); x.lineWidth = w.w * MAP_SCALE * 0.8; x.stroke(); }
  // green
  for (const [arr, col] of [[DATA.parks, '#2c5a3c'], [DATA.greens, '#305c40'], [DATA.forests, '#244c34']]) {
    x.fillStyle = col;
    for (const poly of arr) { path(poly.p); x.closePath(); x.fill(); }
  }
  // rails
  x.strokeStyle = '#2b313a'; x.lineWidth = 0.9;
  for (const r of DATA.rails) { path(r.p); x.stroke(); }
  // roads by class (minor first)
  const cols = ['#ffbc34', '#b8c8d8', '#7d8b99', '#5f6c79'];
  for (let c = 3; c >= 0; c--) {
    x.strokeStyle = cols[c];
    for (const r of DATA.roads) {
      if (r.c !== c) continue;
      path(r.p);
      x.lineWidth = Math.max(c === 3 ? 0.4 : 0.55, r.w * MAP_SCALE * (c === 0 ? 0.95 : c === 1 ? 0.82 : c === 2 ? 0.55 : 0.35));
      x.stroke();
    }
  }
  // border frame glow
  x.strokeStyle = 'rgba(255,188,52,.25)'; x.lineWidth = 6; x.strokeRect(3, 3, MAP_SIZE - 6, MAP_SIZE - 6);
}

const clickablePOIs = [];
// 大地图视口：zoom=1 为全图，zoom 越大越近；cx/cy 是视口中心在 bigMapCanvas（3000×3000）里的像素坐标
const mapView = { zoom: 1, cx: MAP_SIZE / 2, cy: MAP_SIZE / 2, drag: null };
let mapCtlReady = false;
const MAP_ZOOM_MIN = 1, MAP_ZOOM_MAX = 12;
function mapSpan() { return MAP_SIZE / mapView.zoom; }
function clampMapView() {
  mapView.zoom = clamp(mapView.zoom, MAP_ZOOM_MIN, MAP_ZOOM_MAX);
  const half = mapSpan() / 2;
  mapView.cx = clamp(mapView.cx, half, MAP_SIZE - half);
  mapView.cy = clamp(mapView.cy, half, MAP_SIZE - half);
}
function drawBigMapView() {
  const c = $('bigMap'); if (!c) return;
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  clampMapView();
  const span = mapSpan(), k = W / span;
  const sx = mapView.cx - span / 2, sy = mapView.cy - span / 2;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(bigMapCanvas, sx, sy, span, span, 0, 0, W, H);
  // 放大后叠一层细网格做空间参照（原生 3000px: 25px≈167m, 12.5px≈83m）
  if (mapView.zoom >= 2.2) {
    const step = mapView.zoom >= 5 ? 12.5 : 25;
    ctx.strokeStyle = 'rgba(190,220,255,.08)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = Math.floor(sx / step) * step; gx <= sx + span; gx += step) { const px = (gx - sx) * k; ctx.moveTo(px, 0); ctx.lineTo(px, H); }
    for (let gy = Math.floor(sy / step) * step; gy <= sy + span; gy += step) { const py = (gy - sy) * k; ctx.moveTo(0, py); ctx.lineTo(W, py); }
    ctx.stroke();
  }
  // POI 标记（屏幕坐标每次重算，点击命中直接用 p.px / p.pz）
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const p of clickablePOIs) {
    const [mx, mz] = w2m(p.x, p.z);
    p.px = (mx - sx) * k; p.pz = (mz - sy) * k;
    if (p.px < -30 || p.px > W + 30 || p.pz < -30 || p.pz > H + 30) continue;
    const zf = 1 + Math.min(0.75, (mapView.zoom - 1) * 0.16);
    const rr = (p.major ? 8 : 5) * (p.major ? zf : Math.min(1.4, zf));
    ctx.beginPath(); ctx.arc(p.px, p.pz, rr, 0, TAU);
    ctx.fillStyle = p.major ? '#ffbc34' : '#93f5d6'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#0d1822'; ctx.stroke();
    if (p.major) {
      ctx.font = '800 15px "Microsoft YaHei UI",sans-serif';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(6,12,20,.9)'; ctx.strokeText(p.name, p.px, p.pz - 17);
      ctx.fillStyle = '#fff2c8'; ctx.fillText(p.name, p.px, p.pz - 17);
    }
  }
  // 玩家位置标记
  const plx = getPlayer().inCar ? getPlayer().inCar.x : getPlayer().pos.x, plz = getPlayer().inCar ? getPlayer().inCar.z : getPlayer().pos.z;
  const [pmx, pmz] = w2m(plx, plz);
  const ppx = (pmx - sx) * k, ppy = (pmz - sy) * k;
  if (ppx > -24 && ppx < W + 24 && ppy > -24 && ppy < H + 24) {
    ctx.beginPath(); ctx.arc(ppx, ppy, 7, 0, TAU); ctx.fillStyle = '#ff5a4a'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.font = '700 12px "Microsoft YaHei UI",sans-serif';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(6,12,20,.85)'; ctx.strokeText('你在这里', ppx, ppy + 20);
    ctx.fillStyle = '#ffd9d3'; ctx.fillText('你在这里', ppx, ppy + 20);
  }
  const zl = $('mapZoomLabel'); if (zl) zl.textContent = mapView.zoom < 1.05 ? '全图' : mapView.zoom.toFixed(1) + '×';
}
// 以画布坐标 (cx, cy) 为焦点缩放；不传则用画布中心
function zoomMapAt(factor, cx, cy) {
  const c = $('bigMap');
  const W = c.width, H = c.height;
  const fx = clamp((cx === undefined ? W / 2 : cx) / W, 0, 1), fy = clamp((cy === undefined ? H / 2 : cy) / H, 0, 1);
  const span0 = mapSpan();
  const mx = mapView.cx - span0 / 2 + fx * span0, my = mapView.cy - span0 / 2 + fy * span0;
  const nz = clamp(mapView.zoom * factor, MAP_ZOOM_MIN, MAP_ZOOM_MAX);
  if (Math.abs(nz - mapView.zoom) < 1e-6) return;
  mapView.zoom = nz;
  const span1 = mapSpan();
  mapView.cx = mx + (0.5 - fx) * span1;
  mapView.cy = my + (0.5 - fy) * span1;
  drawBigMapView();
}
function resetMapView() {
  mapView.zoom = 1; mapView.cx = MAP_SIZE / 2; mapView.cy = MAP_SIZE / 2;
  drawBigMapView();
}
function initMapCtl() {
  if (mapCtlReady) return;
  mapCtlReady = true;
  const c = $('bigMap');
  const ptrs = new Map();
  let pinchD = 0;
  const toCanvas = (ev) => {
    const r = c.getBoundingClientRect();
    return [(ev.clientX - r.left) * (c.width / r.width), (ev.clientY - r.top) * (c.height / r.height)];
  };
  c.addEventListener('wheel', (ev) => {
    if (state.mode !== 'map') return;
    ev.preventDefault();
    const [cx, cy] = toCanvas(ev);
    const d = ev.deltaY * (ev.deltaMode === 1 ? 0.05 : ev.deltaMode === 2 ? 0.5 : 0.0015);
    zoomMapAt(Math.exp(-clamp(d, -0.6, 0.6)), cx, cy);
  }, { passive: false });
  c.addEventListener('dblclick', (ev) => {
    if (state.mode !== 'map') return;
    ev.preventDefault();
    if (mapView.zoom >= MAP_ZOOM_MAX - 0.1) { resetMapView(); return; }
    const [cx, cy] = toCanvas(ev);
    zoomMapAt(1.9, cx, cy);
  });
  c.addEventListener('pointerdown', (ev) => {
    if (state.mode !== 'map') return;
    if (ev.button === 2) return;
    try { c.setPointerCapture(ev.pointerId); } catch (e) {}
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (ptrs.size === 1) {
      mapView.drag = { x: ev.clientX, y: ev.clientY, cx: mapView.cx, cy: mapView.cy, moved: 0 };
    } else if (ptrs.size === 2) {
      const a = [...ptrs.values()];
      pinchD = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      mapView.drag = null;
    }
  });
  c.addEventListener('pointermove', (ev) => {
    if (state.mode !== 'map' || !ptrs.has(ev.pointerId)) return;
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (ptrs.size === 2) {   // 双指捏合缩放
      const a = [...ptrs.values()];
      const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      if (pinchD > 0 && d > 0 && Math.abs(d - pinchD) > 0.5) {
        const r = c.getBoundingClientRect();
        const mxp = (a[0].x + a[1].x) / 2, myp = (a[0].y + a[1].y) / 2;
        zoomMapAt(d / pinchD, (mxp - r.left) * c.width / r.width, (myp - r.top) * c.height / r.height);
      }
      pinchD = d;
      return;
    }
    const d = mapView.drag; if (!d) return;
    const r = c.getBoundingClientRect();
    const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
    d.moved = Math.max(d.moved, Math.hypot(dx, dy));
    if (d.moved > 4) {
      if (mapView.zoom <= 1) return;   // 全图时无需平移
      mapView.cx = d.cx - dx * mapSpan() / r.width;
      mapView.cy = d.cy - dy * mapSpan() / r.height;
      clampMapView(); drawBigMapView();
    }
  });
  const endPtr = (ev) => {
    if (!ptrs.has(ev.pointerId)) return;
    ptrs.delete(ev.pointerId);
    if (ptrs.size === 1) {   // 捏合结束剩一指：重置拖拽基准
      const p = [...ptrs.values()][0];
      mapView.drag = { x: p.x, y: p.y, cx: mapView.cx, cy: mapView.cy, moved: 99 };
      return;
    }
    if (ptrs.size > 0) return;
    const d = mapView.drag; mapView.drag = null;
    if (d && d.moved <= 4 && ev.type === 'pointerup') {
      const [cx, cy] = toCanvas(ev);
      let best = null, bd = 24 * 24;
      for (const p of clickablePOIs) { const dd = (p.px - cx) ** 2 + (p.pz - cy) ** 2; if (dd < bd) { bd = dd; best = p; } }
      if (best) { closeMap(); teleportTo(best.x, best.z); }
    }
  };
  c.addEventListener('pointerup', endPtr);
  c.addEventListener('pointercancel', endPtr);
  $('mapZoomIn').addEventListener('click', (e) => { e.stopPropagation(); zoomMapAt(1.6); });
  $('mapZoomOut').addEventListener('click', (e) => { e.stopPropagation(); zoomMapAt(1 / 1.6); });
  $('mapZoomReset').addEventListener('click', (e) => { e.stopPropagation(); resetMapView(); });
  $('mapClose').addEventListener('click', (e) => { e.stopPropagation(); closeMap(); });
}
function buildBigMapScreen() {
  initMapCtl();
  clickablePOIs.length = 0;
  // extra pois from data
  const extras = DATA.pois.filter((p) => ['park', 'museum', 'attraction', 'theme_park', 'stadium', 'sports_centre', 'townhall', 'suburb'].includes(p.k) && !LM.some((l) => Math.abs(l.x - p.x) + Math.abs(l.z - p.z) < 220) && !/碑|匾|楹联|题诗|墓|铭/.test(p.n));
  const list = [...LM.map((l) => ({ name: l.name, x: l.x, z: l.z, desc: l.desc, major: true })),
    ...extras.filter((p) => p.k !== 'suburb').slice(0, 22).map((p) => ({ name: p.n, x: p.x, z: p.z, desc: kindLabel(p.k), major: false })),
    ...extras.filter((p) => p.k === 'suburb').slice(0, 10).map((p) => ({ name: p.n, x: p.x, z: p.z, desc: '街道', major: false }))];
  for (const p of list) clickablePOIs.push(p);
  // side list
  const listEl = $('poiList'); listEl.innerHTML = '';
  for (const p of list) {
    const el = document.createElement('div');
    el.className = 'poiItem';
    el.innerHTML = `<span>${p.name}</span><small>${p.desc || ''}</small>`;
    el.addEventListener('click', () => { closeMap(); teleportTo(p.x, p.z); });
    listEl.appendChild(el);
  }
  resetMapView();
}
function kindLabel(k) {
  return ({ park: '公园', museum: '博物馆', attraction: '景点', theme_park: '主题乐园', stadium: '体育场', sports_centre: '体育中心', townhall: '政府', suburb: '街道' })[k] || '地点';
}

let mmCanvas, mmCtx2;
function initMinimap() {
  mmCanvas = $('minimap');
  mmCtx2 = mmCanvas.getContext('2d');
}
function drawMinimap() {
  const ctx = mmCtx2, S = 180;
  ctx.fillStyle = '#0e1824'; ctx.fillRect(0, 0, S, S);
  const px = getPlayer().inCar ? getPlayer().inCar.x : getPlayer().pos.x;
  const pz = getPlayer().inCar ? getPlayer().inCar.z : getPlayer().pos.z;
  const [mx, mz] = w2m(px, pz);
  // 180px at map scale 0.15 => 1200m across (native 1:1 crop from big canvas)
  const sx = mx - S / 2, sy = mz - S / 2;
  ctx.drawImage(bigMapCanvas, sx, sy, S, S, 0, 0, S, S);
  // cars
  ctx.fillStyle = 'rgba(140,210,255,.85)';
  for (const c of cars) {
    if (c.occupied) continue;
    const [cx, cz] = w2m(c.x, c.z);
    if (Math.abs(cx - mx) > 95 || Math.abs(cz - mz) > 95) continue;
    ctx.fillRect(cx - sx - 1.5, cz - sy - 1.5, 3, 3);
  }
  // monsters
  for (const m of monsters) {
    if (!m.alive) continue;
    const [cx, cz] = w2m(m.x, m.z);
    ctx.beginPath(); ctx.arc(clamp(cx - sx, 4, S - 4), clamp(cz - sy, 4, S - 4), m.boss ? 5 : 3.5, 0, TAU);
    ctx.fillStyle = m.boss ? '#ff5a2a' : '#ff4a5a'; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
  }
  // pickups
  ctx.fillStyle = '#ffe36a';
  for (const p of getPickups()) {
    if (p.taken) continue;
    const [cx, cz] = w2m(p.x, p.z);
    if (Math.abs(cx - mx) > 95 || Math.abs(cz - mz) > 95) continue;
    ctx.beginPath(); ctx.arc(cx - sx, cz - sy, 2.6, 0, TAU); ctx.fill();
  }
  // landmarks
  for (const lm of LM) {
    const [cx, cz] = w2m(lm.x, lm.z);
    if (Math.abs(cx - mx) > 95 || Math.abs(cz - mz) > 95) continue;
    ctx.beginPath(); ctx.arc(cx - sx, cz - sy, 4.5, 0, TAU); ctx.fillStyle = '#ffbc34'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#1b2430'; ctx.stroke();
  }
  // player arrow (center)
  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.rotate(-getCamYaw());
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6.5, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6.5, 7); ctx.closePath();
  ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#122033'; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

let areaNameTimer = 0;
function refreshAreaName() {
  const px = getPlayer().pos.x, pz = getPlayer().pos.z;
  let best = null, bd = 620 * 620;
  for (const lm of LM) { const d = (lm.x - px) ** 2 + (lm.z - pz) ** 2; if (d < bd) { bd = d; best = lm.name; } }
  if (!best) {
    let bp = null, bpd = 1800 * 1800;
    for (const p of DATA.pois) {
      if (p.k !== 'suburb' && p.k !== 'city' && p.k !== 'town') continue;
      const d = (p.x - px) ** 2 + (p.z - pz) ** 2;
      if (d < bpd) { bpd = d; bp = p.n; }
    }
    best = bp || '自贡 · 盐都';
  }
  $('areaName').textContent = best;
  const T = TIME_MODES[state.timeIdx];
  $('areaSub').textContent = `${T.name} · ${T.clock} · 自贡`;
}

function updateHUD(dt) {
  // score
  $('scoreNum').textContent = String(state.score).padStart(6, '0');
  const comboTag = $('comboTag');
  if (state.combo > 1) { comboTag.hidden = false; comboTag.textContent = `连击 ×${state.combo}`; } else comboTag.hidden = true;
  // hp
  const hp = Math.max(0, Math.round(getPlayer().hp));
  $('hpFill').style.width = (hp / getPlayer().hpMax * 100) + '%';
  $('hpText').textContent = hp;
  // dino bar
  if (getPlayer().onDino) { $('dinoFill').style.width = '100%'; $('dinoText').textContent = '骑乘中'; }
  else if (getPlayer().inCar) { $('dinoFill').style.width = '100%'; $('dinoText').textContent = '驾驶中'; }
  else { const car = nearestCar(6.5); const dinoNear = getRideableDinos().some((d) => Math.hypot(d.x - getPlayer().pos.x, d.z - getPlayer().pos.z) < 11); $('dinoFill').style.width = dinoNear ? '100%' : '0%'; $('dinoText').textContent = dinoNear ? '可骑乘' : (car ? '可上车' : '步行'); }
  // clock
  const T = TIME_MODES[state.timeIdx];
  $('clockText').textContent = `${T.name} ${T.clock}`;
  $('fpsText').textContent = Math.round(state.fps);
  // stats
  $('lanternCount').textContent = `${state.lanterns} / ${state.lanternTotal}`;
  $('destroyedCount').textContent = state.destroyed;
  $('killsCount').textContent = state.kills;
  // vehicle / foot panel
  if (getPlayer().inCar) {
    $('vehiclePanel').hidden = false; $('footPanel').hidden = true;
    $('speedNum').textContent = Math.round(Math.abs(getPlayer().inCar.speed) * 3.6);
    $('carName').textContent = getPlayer().inCar.type.name;
  } else {
    $('vehiclePanel').hidden = true; $('footPanel').hidden = false;
  }
  // cooldown Q
  $('cdQ').style.width = (state.cooldownQ > 0 ? (state.cooldownQ / 5 * 100) : 0) + '%';
  // challenge
  if (state.waveActive) {
    $('challengeBar').hidden = false;
    $('challengeText').textContent = state.waveTimer > 0 ? `第 ${state.wave} 波已清除 · 下一波 ${state.waveTimer.toFixed(1)}s` : `守城挑战 · 第 ${state.wave} 波 · 剩余 ${state.waveAlive}`;
    $('challengeFill').style.width = (state.waveTotal ? clamp(state.waveAlive / state.waveTotal, 0, 1) * 100 : 0) + '%';
  } else $('challengeBar').hidden = true;
  // rebuild
  $('rebuildProgress').hidden = state.rebuildHold <= 0.01;
  $('rebuildFill').style.width = clamp(state.rebuildHold / REBUILD_HOLD_SEC, 0, 1) * 100 + '%';
  // minimap
  drawMinimap();
  // area name every 0.35s
  areaNameTimer -= dt;
  if (areaNameTimer <= 0) { areaNameTimer = 0.35; refreshAreaName(); }
  // hint
  updateHint();
}

let lastHint = '';
function updateHint() {
  let h;
  if (getPlayer().inCar) h = 'W 油门 · S 刹车/倒车 · A/D 转向 · 空格 手刹 · F 下车 · H 鸣笛';
  else if (getPlayer().onDino) h = 'WASD 驰骋 · Shift 疾奔 · 左键 喷吐龙息 · 空格 跳跃 · F 下坐骑';
  else if (getRideableDinos().some((d) => Math.hypot(d.x - getPlayer().pos.x, d.z - getPlayer().pos.z) < 11)) h = 'F 骑乘盐都霸王龙 · 左键 开火 · 1/2 切换武器 · J 开启挑战';
  else if (nearestCar(6.5)) h = 'F 上车 · 左键 开火 · 1/2 切换武器 · E 按住重建 · J 开启挑战';
  else h = 'WASD 移动 · Shift 奔跑 · 左键 开火 · F 互动 · E 按住重建 · J 开启挑战';
  if (h !== lastHint) { lastHint = h; $('hintBar').textContent = h; }
}

  return { renderBigMap, buildBigMapScreen, kindLabel, initMapCtl, initMinimap, drawMinimap, updateHUD, refreshAreaName, updateHint, zoomMapAt, resetMapView, drawBigMapView, mapSpan, clampMapView, w2m, mapView, clickablePOIs };
}
