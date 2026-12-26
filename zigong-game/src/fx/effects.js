// V4.0 A1 模块拆分 · fx/effects：碎片、烟雾/爆炸粒子、闪电、投射物、怪物与彩灯拾取物
// 原 game.js 的 DEBRIS_MAX / debris* / flashes / puffs / flashLights / projPool / projectiles / monsters / LANTERN_COLORS
// 与 initDebris … spawnPickups 逐字迁出；window.__zg* 内联状态保持模块内闭包。
export function createEffects({ THREE, DATA, LM, TAU, rand, clamp, groundH, buildingAt, getScene, getCamera, getPlayer, getCamShake, setCamShake, getFacadeNight, state, getPickups, buildings, bGrid, CELL, effH, groundNear, lambert, cyl, makeCanvas, damageBuilding, hitMarker, hurtPlayer, toast, panicPeds, addScore, sfx, blastLamps }) {
  // =====================================================================
  //  DEBRIS / FX / PROJECTILES
  // =====================================================================
  const DEBRIS_MAX = 1000;
  let debrisMesh;
  const debris = [];
  let debrisCursor = 0;

  function initDebris() {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    debrisMesh = new THREE.InstancedMesh(geo, mat, DEBRIS_MAX);
    debrisMesh.frustumCulled = false;
    debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    getScene().add(debrisMesh);
    for (let i = 0; i < DEBRIS_MAX; i++) debris.push({ alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), rv: new THREE.Vector3(), sx: 1, sy: 1, sz: 1, life: 0, maxLife: 1, rest: false, delay: 0, landed: false, piece: false, rid: 0 });
    const dummy = new THREE.Object3D(); dummy.scale.set(0, 0, 0); dummy.updateMatrix();
    for (let i = 0; i < DEBRIS_MAX; i++) debrisMesh.setMatrixAt(i, dummy.matrix);
    const c = new THREE.Color(0xffffff);
    for (let i = 0; i < DEBRIS_MAX; i++) debrisMesh.setColorAt(i, c);
  }

  function spawnDebris(x, y, z, vx, vy, vz, sx, sy, sz, color, life, rid) {
    const d = debris[debrisCursor];
    const idx = debrisCursor;
    debrisCursor = (debrisCursor + 1) % DEBRIS_MAX;
    d.alive = true; d.rest = false; d.delay = 0; d.landed = false; d.piece = false; d.rid = rid || 0;
    d.pos.set(x, y, z); d.vel.set(vx, vy, vz);
    d.rot.set(Math.random() * TAU, Math.random() * TAU, Math.random() * TAU);
    d.rv.set(rand(-5, 5), rand(-5, 5), rand(-5, 5));
    d.sx = sx; d.sy = sy; d.sz = sz;
    d.life = life || rand(2.5, 5); d.maxLife = d.life;
    colorTmp.setRGB(color[0] / 255, color[1] / 255, color[2] / 255);
    debrisMesh.setColorAt(idx, colorTmp);
    debrisMesh.instanceColor.needsUpdate = true;
  }
  const colorTmp = new THREE.Color();
  const dummy = new THREE.Object3D();
  // C8-C：件级落件（复用 debris 池，零新增 draw call）：延迟下落（逐层压溃时序）+ 翻滚 + 落地堆积
  function spawnPieceFall(x, y, z, sx, sy, sz, color, opts) {
    const o = opts || {};
    const idx = debrisCursor, d = debris[idx];
    debrisCursor = (debrisCursor + 1) % DEBRIS_MAX;
    d.alive = true; d.rest = false; d.landed = false; d.piece = true; d.rid = o.rid || 0;
    d.delay = o.delay || 0;
    d.pos.set(x, y, z);
    d.vel.set(o.vx || 0, o.vy || 0, o.vz || 0);
    d.rot.set(0, o.ry || 0, 0);
    d.rv.set(o.rvx || 0, o.rvy || 0, o.rvz || 0);
    d.sx = sx; d.sy = sy; d.sz = sz;
    d.life = d.maxLife = o.life || rand(26, 40);
    colorTmp.setRGB(color[0] / 255, color[1] / 255, color[2] / 255);
    debrisMesh.setColorAt(idx, colorTmp);
    debrisMesh.instanceColor.needsUpdate = true;
    // 延迟期间先按原姿态立在原位（面板未消失，等轮到本层再落）
    dummy.position.copy(d.pos); dummy.rotation.copy(d.rot); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    debrisMesh.setMatrixAt(idx, dummy.matrix);
    debrisMesh.instanceMatrix.needsUpdate = true;
    return d;
  }
  let lastLandThud = 0;
  function updateDebris(dt) {
    let any = false, landDust = 0;
    const nowMs = Date.now();
    for (let i = 0; i < DEBRIS_MAX; i++) {
      const d = debris[i];
      if (!d.alive) continue;
      any = true;
      if (d.delay > 0) { d.delay -= dt; if (d.delay > 0) continue; }
      d.life -= dt;
      if (d.life <= 0) {
        d.alive = false; dummy.position.set(0, -999, 0); dummy.scale.set(0, 0, 0); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); debrisMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      if (!d.rest) {
        d.vel.y -= 30 * dt;
        d.pos.addScaledVector(d.vel, dt);
        d.rot.x += d.rv.x * dt; d.rot.y += d.rv.y * dt; d.rot.z += d.rv.z * dt;
        const half = Math.min(d.sx, d.sy, d.sz) * 0.5;
        const gy = groundH(d.pos.x, d.pos.z);
        if (d.pos.y < gy + half) {
          const impact = -d.vel.y;
          d.pos.y = gy + half;
          if (Math.abs(d.vel.y) < 2.6) {
            d.vel.set(0, 0, 0); d.rv.set(0, 0, 0); d.rest = true;
            if (!d.landed) {
              d.landed = true;
              if (d.piece && impact > 4.5 && landDust < 2) {
                landDust++;
                spawnPuff('dust', d.pos.x, gy + 0.5, d.pos.z, rand(2.4, 4.4), rand(0.7, 1.35), { vx: rand(-1.6, 1.6), vy: rand(0.4, 1.2), vz: rand(-1.6, 1.6), op: 0.3, s1: rand(4, 7.5), drag: 0.88 });
              }
              if (d.piece && impact > 6 && nowMs - lastLandThud > 150) { lastLandThud = nowMs; sfx('thud'); }
            }
          } else { d.vel.y *= -0.28; d.vel.x *= 0.58; d.vel.z *= 0.58; d.rv.multiplyScalar(0.55); }
        }
      }
      const fade = clamp(d.life / (d.piece ? 2.4 : 0.6), 0, 1);
      dummy.position.copy(d.pos);
      dummy.rotation.copy(d.rot);
      dummy.scale.set(d.sx * fade, d.sy * fade, d.sz * fade);
      dummy.updateMatrix();
      debrisMesh.setMatrixAt(i, dummy.matrix);
    }
    if (any) debrisMesh.instanceMatrix.needsUpdate = true;
  }
  // P2-R43-1：重建/恢复时清掉件级落件与碎屑——按栋 rid 优先（不受滑落距离影响），可选再按范围 x/z/r
  function clearPieceDebris(x, z, r, rid) {
    const byRid = Number.isFinite(rid) && rid > 0;
    const area = Number.isFinite(x) && Number.isFinite(z) && Number.isFinite(r);
    let any = false;
    for (let i = 0; i < DEBRIS_MAX; i++) {
      const d = debris[i];
      if (!d.alive || (!d.piece && !d.rid)) continue;
      const hitRid = byRid && d.rid === rid;
      const hitArea = area && Math.hypot(d.pos.x - x, d.pos.z - z) <= r;
      if (!hitRid && !hitArea) continue;
      d.alive = false; any = true;
      dummy.position.set(0, -999, 0); dummy.scale.set(0, 0, 0); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); debrisMesh.setMatrixAt(i, dummy.matrix);
    }
    if (any) debrisMesh.instanceMatrix.needsUpdate = true;
  }
  function debrisStats(rid) {
    const want = Number.isFinite(rid) && rid > 0 ? rid : 0;
    let alive = 0, rest = 0, pieces = 0, restingPieces = 0;
    for (let i = 0; i < DEBRIS_MAX; i++) {
      const d = debris[i];
      if (!d.alive) continue;
      if (want && d.rid !== want) continue;
      alive++; if (d.rest) rest++;
      if (d.piece) { pieces++; if (d.rest) restingPieces++; }
    }
    return { alive, rest, pieces, restingPieces, max: DEBRIS_MAX };
  }

  function spawnDebrisBurst(x, y, z, count, color, speed) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, up = Math.random() * 0.9 + 0.25;
      const s = speed * (0.4 + Math.random());
      const sz = rand(0.35, 1.1);
      spawnDebris(x + rand(-1.5, 1.5), y + rand(-1, 1), z + rand(-1.5, 1.5),
        Math.cos(a) * s, up * s * 0.9, Math.sin(a) * s, sz * rand(0.8, 1.5), sz, sz, color, rand(2, 4.5));
    }
  }
  function spawnBuildingCollapse(b) {
    const h = effH(b), p = b.pts, n = p.length / 2, by = b._baseY || 0;
    let minX2 = 1e9, maxX2 = -1e9, minZ2 = 1e9, maxZ2 = -1e9;
    for (let i = 0; i < p.length; i += 2) { minX2 = Math.min(minX2, p[i]); maxX2 = Math.max(maxX2, p[i]); minZ2 = Math.min(minZ2, p[i + 1]); maxZ2 = Math.max(maxZ2, p[i + 1]); }
    const count = clamp(Math.round(b.area / 55 + h * 0.9), 14, 46);
    for (let i = 0; i < count; i++) {
      const x = rand(minX2, maxX2), z = rand(minZ2, maxZ2), y = by + rand(0.5, h);
      const sz = rand(0.7, 2.2);
      spawnDebris(x, y, z, rand(-4, 4), rand(0, 7), rand(-4, 4), sz * rand(0.8, 1.6), sz, sz, b.color, rand(3, 6));
    }
  }

  // explosion visuals pool：闪光球 + 冲击波环 + 广告牌粒子（火球 / 烟 / 尘土）
  // 参考《守护软件园》destruction/particles.js 的 billboard 粒子思路，用 Sprite 池实现
  const flashes = [];
  const PUFF_MAX = 170;
  const puffs = [];
  let puffCursor = 0, puffFireTex = null, puffSmokeTex = null;
  const flashLights = [];
  function makePuffTexture(kind) {
    const S = 128, c = makeCanvas(S, S), x = c.getContext('2d');
    if (kind === 'fire') {
      const g = x.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
      g.addColorStop(0, 'rgba(255,255,235,1)');
      g.addColorStop(0.25, 'rgba(255,225,140,.95)');
      g.addColorStop(0.55, 'rgba(255,150,50,.75)');
      g.addColorStop(0.85, 'rgba(200,60,15,.25)');
      g.addColorStop(1, 'rgba(120,20,0,0)');
      x.fillStyle = g; x.fillRect(0, 0, S, S);
    } else {
      for (let i = 0; i < 30; i++) {
        const a = Math.random() * TAU, r = Math.random() * S * 0.22, bx = S / 2 + Math.cos(a) * r, by = S / 2 + Math.sin(a) * r;
        const br = S * (0.14 + Math.random() * 0.17);
        const g = x.createRadialGradient(bx, by, 0, bx, by, br);
        g.addColorStop(0, 'rgba(255,255,255,.34)');
        g.addColorStop(0.6, 'rgba(255,255,255,.15)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.beginPath(); x.arc(bx, by, br, 0, TAU); x.fill();
      }
    }
    const t = new THREE.CanvasTexture(c);
    return t;
  }
  function initFx() {
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffc468, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; getScene().add(m);
      flashes.push({ mesh: m, life: 0, maxLife: 0.26, r: 10, kind: 'flash' });
    }
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 52), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, forceSinglePass: true }));
      m.rotation.x = -Math.PI / 2; m.visible = false; getScene().add(m);
      flashes.push({ mesh: m, life: 0, maxLife: 0.55, r: 20, kind: 'ring' });
    }
    puffFireTex = makePuffTexture('fire');
    puffSmokeTex = makePuffTexture('smoke');
    for (let i = 0; i < PUFF_MAX; i++) {
      const mat = new THREE.SpriteMaterial({ map: puffSmokeTex, transparent: true, depthWrite: false, opacity: 0 });
      const sp = new THREE.Sprite(mat);
      sp.visible = false; getScene().add(sp);
      puffs.push({ sp, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, s0: 1, s1: 2, op: 0.6, drag: 0.92, kind: 'smoke' });
    }
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffa850, 0, 110, 1.6);
      getScene().add(l);
      flashLights.push({ light: l, life: 0, maxLife: 0.35, peak: 3.2 });
    }
  }
  function spawnPuff(kind, x, y, z, size, life, opts) {
    const o = opts || {};
    let p = null;
    for (let k = 0; k < PUFF_MAX; k++) {
      const q = puffs[(puffCursor + k) % PUFF_MAX];
      if (q.life <= 0) { p = q; puffCursor = (puffCursor + k + 1) % PUFF_MAX; break; }
    }
    if (!p) { p = puffs[puffCursor]; puffCursor = (puffCursor + 1) % PUFF_MAX; }
    p.kind = kind;
    p.sp.visible = true;
    const sm = p.sp.material;
    sm.map = kind === 'fire' ? puffFireTex : puffSmokeTex;
    sm.blending = kind === 'fire' ? THREE.AdditiveBlending : THREE.NormalBlending;
    sm.color.setHex(o.color !== undefined ? o.color : (kind === 'fire' ? 0xffffff : kind === 'dust' ? 0xa89c8c : 0x6c6c72));
    sm.rotation = Math.random() * TAU;
    p.sp.position.set(x, y, z);
    p.vx = o.vx !== undefined ? o.vx : rand(-1.4, 1.4);
    p.vy = o.vy !== undefined ? o.vy : (kind === 'fire' ? 3.2 : 1.7);
    p.vz = o.vz !== undefined ? o.vz : rand(-1.4, 1.4);
    p.life = p.maxLife = life || 1.2;
    p.s0 = o.s0 !== undefined ? o.s0 : size * 0.55;
    p.s1 = o.s1 !== undefined ? o.s1 : size * (kind === 'fire' ? 1.15 : 1.9);
    p.op = o.op !== undefined ? o.op : (kind === 'fire' ? 0.95 : kind === 'dust' ? 0.34 : 0.58);
    p.drag = o.drag !== undefined ? o.drag : 0.92;
    p.sp.scale.set(p.s0, p.s0, 1);
    sm.opacity = p.op;
    return p;
  }
  function spawnFlashLight(x, y, z, peak) {
    for (const fl of flashLights) {
      if (fl.life > 0) continue;
      fl.life = fl.maxLife; fl.peak = peak || 3.2;
      fl.light.position.set(x, y, z);
      return;
    }
  }
  function spawnExplosionFx(x, y, z, r) {
    const nf = 7 + Math.round(r * 0.12), ns = 9 + Math.round(r * 0.16), nd = 5 + Math.round(r * 0.08);
    for (let i = 0; i < nf; i++) {
      const a = Math.random() * TAU, sp = rand(2, 7) * (r / 12);
      spawnPuff('fire', x + rand(-r, r) * 0.22, y + rand(-0.2, 0.5) * Math.max(1, r * 0.25), z + rand(-r, r) * 0.22, r * rand(0.55, 1.05), rand(0.32, 0.62), { vx: Math.cos(a) * sp, vy: rand(2.5, 6.5), vz: Math.sin(a) * sp, s1: r * rand(0.9, 1.5), op: 0.95, drag: 0.9 });
    }
    for (let i = 0; i < ns; i++) {
      const a = Math.random() * TAU, sp = rand(1.5, 5.5) * (r / 12);
      spawnPuff('smoke', x + rand(-r, r) * 0.3, y + rand(0, 0.5) * r * 0.4, z + rand(-r, r) * 0.3, r * rand(0.6, 1.1), rand(1.3, 2.8), { vx: Math.cos(a) * sp, vy: rand(1.2, 3.8), vz: Math.sin(a) * sp, s1: r * rand(1.5, 2.6), op: rand(0.45, 0.7), color: i % 3 === 0 ? 0x55565c : 0x84848a });
    }
    for (let i = 0; i < nd; i++) {
      const a = (i / nd) * TAU + Math.random() * 0.6, sp = rand(5, 9) * (r / 14);
      spawnPuff('dust', x + Math.cos(a) * r * 0.35, y + rand(-0.4, 1.2), z + Math.sin(a) * r * 0.35, r * rand(0.8, 1.3), rand(1.5, 2.6), { vx: Math.cos(a) * sp, vy: rand(0.4, 1.2), vz: Math.sin(a) * sp, s1: r * rand(1.5, 2.2), op: 0.3, drag: 0.9 });
    }
    spawnFlashLight(x, y + 4, z, 3.6);
  }
  function spawnFx(kind, x, y, z, r, life) {
    for (const f of flashes) {
      if (f.life > 0 || f.kind !== kind) continue;
      f.life = life || f.maxLife; f.maxLife = f.life; f.r = r;
      f.mesh.position.set(x, y, z); f.mesh.visible = true;
      if (kind === 'ring') { f.mesh.position.y = y; f.mesh.scale.setScalar(1); }
      return;
    }
  }
  function updateFx(dt) {
    updateDebris(dt);
    for (const f of flashes) {
      if (f.life <= 0 || !f.mesh.visible) continue;
      f.life -= dt;
      const k = 1 - clamp(f.life / f.maxLife, 0, 1);
      if (f.life <= 0) { f.mesh.visible = false; continue; }
      if (f.kind === 'flash') { f.mesh.scale.setScalar(1 + k * f.r); f.mesh.material.opacity = (1 - k) * 0.85; }
      else if (f.kind === 'ring') { f.mesh.scale.setScalar(1 + k * f.r); f.mesh.material.opacity = (1 - k) * 0.85; }
      else { f.mesh.scale.setScalar(1 + k * f.r); f.mesh.material.opacity = (1 - k) * 0.38; f.mesh.position.y += dt * 2.2; }
    }
    for (const p of puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.sp.visible = false; continue; }
      const k = 1 - p.life / p.maxLife;
      p.sp.position.x += p.vx * dt; p.sp.position.y += p.vy * dt; p.sp.position.z += p.vz * dt;
      const damp = Math.pow(p.drag, dt * 60);
      p.vx *= damp; p.vz *= damp;
      p.vy = p.vy * damp + (p.kind === 'smoke' || p.kind === 'dust' ? 0.85 * dt : -0.6 * dt);
      const s = p.s0 + (p.s1 - p.s0) * Math.pow(k, 0.6);
      p.sp.scale.set(s, s, 1);
      const sm = p.sp.material;
      sm.opacity = p.op * (1 - k) * (0.55 + 0.45 * Math.min(1, k * 6));
      sm.rotation += dt * 0.4;
    }
    for (const fl of flashLights) {
      if (fl.life <= 0) { if (fl.light.intensity > 0) fl.light.intensity = 0; continue; }
      fl.life -= dt;
      const k = clamp(fl.life / fl.maxLife, 0, 1);
      const bright = 0.65 + 0.7 * getFacadeNight();
      // V4.5 2.5b：r180 Lambert BRDF 含 1/π，×π 抵消；衰减公式由 game.js 的 ShaderChunk 兼容层补回 r128 legacy
      fl.light.intensity = fl.peak * k * k * bright * Math.PI;
      if (fl.life <= 0) fl.light.intensity = 0;
    }
  }
  function spawnDust(x, y, z, r) {
    spawnFx('dust', x, y, z, r, 1.1);
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * TAU;
      spawnPuff('dust', x + Math.cos(a) * r * 0.5, y + rand(-0.3, 0.6) * r, z + Math.sin(a) * r * 0.5, r * rand(0.9, 1.5), rand(1.2, 2.2), { vx: Math.cos(a) * rand(1.5, 4), vy: rand(0.6, 2), vz: Math.sin(a) * rand(1.5, 4), op: 0.3, s1: r * rand(1.5, 2.2) });
    }
  }

  // projectiles
  const projPool = [];
  const projectiles = [];
  const PROJ_MAX = 28;
  function initProjectiles() {
    for (let i = 0; i < PROJ_MAX; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1), new THREE.MeshBasicMaterial({ color: 0x9ff6ff }));
      m.visible = false; getScene().add(m);
      projPool.push(m);
    }
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffa040 }));
      m.visible = false; getScene().add(m);
      projPool.push(m);
    }
  }
  let projPoolCursor = 0;
  function getProjMesh(type) {
    // simple scan
    for (const m of projPool) {
      if (m.visible) continue;
      if (type === 1 && m.geometry.type === 'SphereGeometry') return m;
      if (type === 0 && m.geometry.type === 'BoxGeometry') return m;
    }
    return null;
  }
  function fireProjectile(origin, dir, type) {
    const mesh = getProjMesh(type);
    if (!mesh) return;
    mesh.visible = true;
    if (type === 0) mesh.material.color.setHex(0x9ff6ff); else mesh.material.color.setHex(0xffb050);
    const speed = type === 0 ? 190 : 88;
    const p = { mesh, type, pos: origin.clone(), vel: dir.clone().multiplyScalar(speed), life: type === 0 ? 2.2 : 6, radius: type === 0 ? 0.6 : 1.2 };
    projectiles.push(p);
    if (type === 0) { mesh.scale.set(0.7, 0.7, 2.4); } else { mesh.scale.setScalar(1.4); }
    mesh.position.copy(origin);
    mesh.lookAt(origin.clone().add(dir));
    if (type === 1) sfx('rocket'); else sfx('laser');
  }

  function removeProjectile(i) {
    const p = projectiles[i];
    p.mesh.visible = false;
    projectiles.splice(i, 1);
  }

  function updateProjectiles(dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        if (p.type === 1) explode(p.pos.x, p.pos.y, p.pos.z, 15, 420);
        removeProjectile(i); continue;
      }
      const prev = p.pos.clone();
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      // collision: monsters
      let hit = false;
      for (const m of monsters) {
        if (!m.alive) continue;
        const sy = groundH(m.x, m.z) + 1.7 * m.scale;
        if ((p.pos.x - m.x) ** 2 + (p.pos.z - m.z) ** 2 < (1.5 * m.scale + p.radius) ** 2 && Math.abs(p.pos.y - sy) < 2.6 * m.scale + 1) {
          if (p.type === 1) explode(p.pos.x, p.pos.y, p.pos.z, 15, 420);
          else { damageMonster(m, 38, p.pos); spawnDebrisBurst(p.pos.x, p.pos.y, p.pos.z, 4, [150, 235, 255], 5); }
          hit = true; break;
        }
      }
      if (hit) { removeProjectile(i); continue; }
      // collision: buildings
      const b = buildingAt(p.pos.x, p.pos.z);
      if (b && p.pos.y < (b._baseY || 0) + effH(b) + 1.5) {
        if (p.type === 1) explode(p.pos.x, p.pos.y, p.pos.z, 15, 420);
        else {
          damageBuilding(b, 46, p.pos);
          hitMarker();
          spawnDebrisBurst(p.pos.x, p.pos.y, p.pos.z, 3, b.color, 5);
        }
        removeProjectile(i); continue;
      }
      // ground
      const pgy = groundH(p.pos.x, p.pos.z);
      if (p.pos.y <= pgy + 0.45) {
        if (p.type === 1) explode(p.pos.x, pgy + 1, p.pos.z, 15, 420);
        else { spawnDebrisBurst(p.pos.x, pgy + 0.4, p.pos.z, 2, [150, 150, 150], 3); }
        removeProjectile(i); continue;
      }
    }
  }

  function explode(x, y, z, radius, dmg) {
    const g0 = groundH(x, z);
    spawnFx('flash', x, y, z, radius * 0.55, 0.35);
    spawnFx('ring', x, g0 + 0.5, z, radius * 1.15, 0.55);
    spawnExplosionFx(x, Math.max(1.5, y), z, Math.max(8, radius * 0.62));
    spawnDebrisBurst(x, Math.max(1, y), z, 16, [110, 104, 96], 12);
    sfx('boom');
    const dCam = Math.hypot(x - getCamera().position.x, z - getCamera().position.z);
    setCamShake(Math.max(getCamShake(), clamp(1 - dCam / 140, 0, 1) * 1.1));
    // buildings
    const gx0 = Math.floor((x - radius - 30) / CELL), gx1 = Math.floor((x + radius + 30) / CELL);
    const gz0 = Math.floor((z - radius - 30) / CELL), gz1 = Math.floor((z + radius + 30) / CELL);
    const seen = new Set();
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const arr = bGrid.get(gx * 100003 + gz);
      if (!arr) continue;
      for (const bi of arr) {
        if (seen.has(bi)) continue; seen.add(bi);
        const b = buildings[bi];
        if (!b.alive) continue;
        const d = Math.hypot(b.cx - x, b.cz - z);
        const reach = radius + b.radius * 0.6;
        if (d > reach) continue;
        const fall = clamp(1 - (d - radius * 0.3) / (reach - radius * 0.3 + 1), 0.22, 1);
        // C8：命中点用真实爆点（件级破坏的球心 = 爆点，世界坐标），不再取楼体中心
        damageBuilding(b, dmg * fall, new THREE.Vector3(x, y, z));
      }
    }
    // C8-C：街具倒伏（爆炸波及范围内的路灯）
    if (blastLamps && radius >= 4 && dmg >= 80) blastLamps(x, z, radius * 0.8, dmg);
    // monsters
    for (const m of monsters) {
      if (!m.alive) continue;
      const d = Math.hypot(m.x - x, m.z - z);
      if (d < radius + m.scale * 1.5) {
        damageMonster(m, dmg * 0.5, new THREE.Vector3(m.x, 2, m.z));
        const k = 8 / (d + 4);
        m.x += (m.x - x) * k * 0.4; m.z += (m.z - z) * k * 0.4;
      }
    }
    // pedestrians scatter
    panicPeds(x, z, radius);
    // player self knock
    if (state.mode === 'play' && !getPlayer().inCar) {
      const dp = Math.hypot(getPlayer().pos.x - x, getPlayer().pos.z - z);
      if (dp < radius * 0.7) { hurtPlayer(6); }
    }
  }

  // =====================================================================
  //  MONSTERS
  // =====================================================================
  const monsters = [];
  const MONSTER_MAX = 16;

  function makeMonsterModel(boss) {
    const g = new THREE.Group();
    const col = boss ? 0xff8a5c : 0x7fe9ff;
    const em = boss ? 0xff4a2a : 0x2bb8e0;
    const bodyMat = new THREE.MeshLambertMaterial({ color: col, emissive: em, emissiveIntensity: 0.75 });
    const spikeMat = new THREE.MeshLambertMaterial({ color: boss ? 0xffd166 : 0x3b6f99, emissive: boss ? 0xff8a2a : 0x1d4a72, emissiveIntensity: 0.5 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: boss ? 0xff2a2a : 0xff5a7a });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.25, 0), bodyMat); core.position.y = 1.9; core.scale.y = 1.3; g.add(core);
    const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 0), new THREE.MeshBasicMaterial({ color: boss ? 0xffe36a : 0xd9ffff })); inner.position.y = 2.1; g.add(inner);
    // spikes
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.5;
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.3, 5), spikeMat);
      sp.position.set(Math.cos(a) * 1.05, 2.0 + (i % 2) * 0.55, Math.sin(a) * 1.05);
      sp.rotation.z = -Math.cos(a) * 0.9; sp.rotation.x = Math.sin(a) * 0.9;
      g.add(sp);
    }
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 8), eyeMat); e.position.set(s * 0.42, 2.35, 1.05); g.add(e); }
    g.userData = { core, inner };
    return g;
  }

  function spawnMonster(boss) {
    // find ground position around player
    let x = 0, z = 0, ok = false;
    for (let t = 0; t < 20; t++) {
      const a = Math.random() * TAU, r = rand(boss ? 80 : 65, boss ? 110 : 130);
      x = getPlayer().pos.x + Math.cos(a) * r; z = getPlayer().pos.z + Math.sin(a) * r;
      if (Math.abs(x) > 9000 || Math.abs(z) > 10000) continue;
      if (!buildingAt(x, z)) { ok = true; break; }
    }
    if (!ok) return null;
    const scale = boss ? 3.1 : rand(1.15, 1.55);
    const model = makeMonsterModel(boss);
    model.scale.setScalar(scale);
    model.position.set(x, groundH(x, z), z);
    getScene().add(model);
    const hp = boss ? 1300 + state.wave * 180 : 85 + state.wave * 22;
    const m = { model, x, z, hp, hpMax: hp, boss, scale, alive: true, speed: boss ? 3.1 : rand(3.4, 4.6), cd: 0.6, bob: Math.random() * TAU, flash: 0 };
    monsters.push(m);
    spawnFx('dust', x, 1, z, 4, 0.8);
    return m;
  }

  function damageMonster(m, dmg, hitPos) {
    if (!m.alive) return;
    m.hp -= dmg; m.flash = 0.12;
    hitMarker();
    if (m.hp <= 0) {
      m.alive = false;
      getScene().remove(m.model);
      spawnDebrisBurst(m.x, 2 * m.scale, m.z, m.boss ? 26 : 10, m.boss ? [255, 150, 90] : [130, 232, 255], m.boss ? 12 : 7);
      addScore(m.boss ? 1200 : 160, hitPos || new THREE.Vector3(m.x, 2, m.z));
      state.kills++;
      sfx('pop');
      if (m.boss) { toast('首领 · 沉钟盐龙 已被击败！', 'gold'); }
    }
  }

  function updateMonsters(dt) {
    for (let i = monsters.length - 1; i >= 0; i--) {
      const m = monsters[i];
      if (!m.alive) { monsters.splice(i, 1); continue; }
      m.bob += dt * 2.4;
      m.cd -= dt;
      if (m.flash > 0) m.flash -= dt;
      const dx = getPlayer().pos.x - m.x, dz = getPlayer().pos.z - m.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 2.9 * (m.boss ? 1.5 : 1)) {
        const sp = m.speed * dt;
        const nx = m.x + (dx / dist) * sp, nz = m.z + (dz / dist) * sp;
        // slide around buildings lightly
        if (!buildingAt(nx, m.z)) m.x = nx;
        if (!buildingAt(m.x, nz)) m.z = nz;
      } else if (m.cd <= 0 && !getPlayer().inCar) {
        m.cd = 1.15;
        hurtPlayer(m.boss ? 20 : 8);
      } else if (m.cd <= 0 && getPlayer().inCar) {
        m.cd = 1.0;
        const car = getPlayer().inCar;
        car.speed *= 0.6;
        spawnDebrisBurst(car.x, 1.2, car.z, 4, [150, 220, 255], 5);
        toast('盐晶怪在攻击你的车！', 'gold');
      }
      const hover = Math.sin(m.bob) * 0.35 * m.scale;
      m.model.position.set(m.x, groundH(m.x, m.z) + hover, m.z);
      m.model.rotation.y = Math.atan2(dx, dz);
      m.model.userData.core.rotation.y += dt * 1.3;
      m.model.userData.inner.rotation.y -= dt * 2.1;
      m.model.userData.inner.rotation.x += dt * 0.8;
      if (m.flash > 0) m.model.userData.core.material.emissiveIntensity = 1.6; else m.model.userData.core.material.emissiveIntensity = 0.75;
    }
  }

  // =====================================================================
  //  LANTERN PICKUPS
  // =====================================================================
  const LANTERN_COLORS = [0xffcf5a, 0xff5a4a, 0x6bf0c8, 0x7aa8ff, 0xff86c8];
  function spawnPickups() {
    const spots = [];
    // around landmarks
    for (const lm of LM) {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + lm.x * 0.01;
        spots.push([lm.x + Math.cos(a) * 38, lm.z + Math.sin(a) * 38]);
      }
    }
    // random parks/pois
    const parkPois = DATA.pois.filter((p) => ['park', 'zoo', 'attraction', 'stadium', 'sports_centre'].includes(p.k));
    for (let i = 0; i < 9 && i < parkPois.length; i++) {
      const p = parkPois[(i * 5) % parkPois.length];
      spots.push([p.x + (i % 2 ? 18 : -18), p.z + (i % 3 - 1) * 16]);
    }
    let count = 0;
    for (const [sx, sz] of spots) {
      if (count >= state.lanternTotal) break;
      const gpos = groundNear(sx, sz, 22);
      const g = new THREE.Group();
      g.add(cyl(0.1, 0.12, 3.2, 6, new THREE.MeshLambertMaterial({ color: 0x3a2d22 }), 0, 1.6, 0));
      const col = LANTERN_COLORS[count % LANTERN_COLORS.length];
      const lmMat = lambert(col, col, 1.5);
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.72, 12, 10), lmMat); lan.scale.y = 0.85; lan.position.y = 3.9; g.add(lan);
      g.add(cyl(0.3, 0.3, 0.16, 8, new THREE.MeshLambertMaterial({ color: 0xffc94d }), 0, 4.55, 0));
      g.add(cyl(0.3, 0.3, 0.16, 8, new THREE.MeshLambertMaterial({ color: 0xffc94d }), 0, 3.3, 0));
      // beam
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.7, 10, 8, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
      beam.position.y = 8.5; g.add(beam);
      g.position.set(gpos[0], groundH(gpos[0], gpos[1]), gpos[1]);
      getScene().add(g);
      // V4.0 B1：拾取物相位由计数确定性推导，不再消费 Math.random（保持 freeze/A-B 可复现）
      getPickups().push({ group: g, x: gpos[0], z: gpos[1], taken: false, phase: (count * 1.7) % TAU });
      count++;
    }
  }

  return { initDebris, spawnDebris, spawnDebrisBurst, spawnPieceFall, clearPieceDebris, debrisStats, spawnBuildingCollapse, initFx, spawnPuff, spawnFlashLight, spawnExplosionFx, spawnFx, updateFx, spawnDust, initProjectiles, fireProjectile, updateProjectiles, explode, spawnMonster, damageMonster, updateMonsters, spawnPickups, monsters };
}
