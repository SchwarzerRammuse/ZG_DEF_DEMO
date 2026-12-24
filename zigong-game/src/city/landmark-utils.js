// V4.0 A1 模块拆分 · city/landmark-utils：地标建模几何辅助、河岸查询与程序化老街材质
// 原 game.js 的 beamBetween / cylBetween / signPlane / makeChineseRoof / archShellGeo / doubleLambert、
// nearestRiverAt / riverBankSegs / LM_TEX_DRAW / lmTexMat 与 PLANK_M/LATTICE_M/WOODWALL_M/STONE_TEX_M 逐字迁出。
export function createLandmarkUtils({ THREE, DATA, glowRefs, makeSignTexture, makeCanvas, box }) {
  // ---------- 地标建模辅助 ----------
  function beamBetween(parent, x1, y1, z1, x2, y2, z2, thick, mat) {
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.01) return null;
    const m = new THREE.Mesh(new THREE.BoxGeometry(thick, len, thick), mat);
    m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
    parent.add(m);
    return m;
  }
  function cylBetween(parent, x1, y1, z1, x2, y2, z2, r1, r2, mat, seg) {
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.01) return null;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, len, seg || 8), mat);
    m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
    parent.add(m);
    return m;
  }
  function signPlane(text, sub, w, h, bg, fg) {
    const tex = makeSignTexture(text, sub, bg, fg);
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  }
  // 中式歇山/攒尖屋顶：檐口板 + 凹曲坡面（下缓上陡的双段四坡）+ 翘角 + 正脊吻兽。原点在檐口底部中心
  function makeChineseRoof(w, d, h, tileMat, trimMat, opt) {
    const grp = new THREE.Group();
    const tm = trimMat || tileMat;
    const kw = opt && opt.corner !== undefined ? opt.corner : 1;
    const kz = d / w;
    grp.add(box(w + 2.4, 0.5, d + 2.4, tm, 0, 0.25, 0));            // 檐口飞边
    grp.add(box(w + 1.0, 0.55, d + 1.0, tileMat, 0, 0.78, 0));       // 檐口板
    const rB = w / Math.SQRT2, rM = rB * 0.56;
    // 下段：宽而缓的檐坡（四棱台）
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(rM, rB, h * 0.52, 4), tileMat);
    lower.rotation.y = Math.PI / 4; lower.scale.z = kz; lower.position.y = 1.05 + h * 0.26; grp.add(lower);
    // 上段：陡而收的顶坡
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.03, rM * 1.01, h * 0.62, 4), tileMat);
    upper.rotation.y = Math.PI / 4; upper.scale.z = kz; upper.position.y = 1.05 + h * 0.52 + h * 0.31; grp.add(upper);
    // 四角翘檐：三段渐次上扬的弧形起翘（V3.6 由直木条升级为曲线翘角），沿对角线向外上方挑起
    const hornSegs = [[1.45, 0.26, 0.5, 0.46], [1.25, 0.62, 0.4, 0.4], [1.05, 1.06, 0.32, 0.34]];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (w / 2 + 0.9), 0.7, sz * (d / 2 + 0.9));
      pivot.rotation.y = -Math.atan2(sz, sx);
      let hx = 0, hy = 0;
      for (const [sl, ang, sth, stw] of hornSegs) {
        const len = sl * kw, ex = hx + Math.cos(ang) * len, ey = hy + Math.sin(ang) * len;
        const seg = box(len, sth * Math.sqrt(kw), stw, tm, (hx + ex) / 2, (hy + ey) / 2, 0);
        seg.rotation.z = ang;
        pivot.add(seg);
        hx = ex - Math.cos(ang) * len * 0.08; hy = ey - Math.sin(ang) * len * 0.08;
      }
      grp.add(pivot);
    }
    // 正脊与两端吻兽
    const rl = w * ((opt && opt.ridge) || 0.42);
    grp.add(box(rl, 0.5, 0.62, tm, 0, 1.05 + h + 0.1, 0));
    for (const sx of [-1, 1]) {
      const end = box(0.55, 1.5, 0.6, tm, sx * rl * 0.5, 1.05 + h + 0.7, 0);
      end.rotation.z = -sx * 0.32;
      grp.add(end);
    }
    return grp;
  }
  function archShellGeo(width, height, depth, thick, skew) {
    const hw = width / 2;
    const s = new THREE.Shape();
    if (!skew) {
      s.moveTo(-hw, 0);
      s.quadraticCurveTo(-hw * 0.55, height * 1.06, 0, height);
      s.quadraticCurveTo(hw * 0.62, height * 0.94, hw, 0);
      s.lineTo(hw - 0.3, 0);
      s.quadraticCurveTo(hw * 0.6, height * 0.94 - thick * 1.7, 0, height - thick);
      s.quadraticCurveTo(-hw * 0.55, height * 1.06 - thick * 1.7, -hw + 0.3, 0);
    } else {
      // 非对称波浪壳（恐龙博物馆老馆：左高右低）
      s.moveTo(-hw, 0);
      s.bezierCurveTo(-hw * 0.85, height * 0.72, -hw * 0.25, height * 1.08, hw * 0.1, height * 0.86);
      s.quadraticCurveTo(hw * 0.5, height * 0.62, hw, 0.4);
      s.lineTo(hw - 0.5, 0.4);
      s.quadraticCurveTo(hw * 0.48, height * 0.62 - thick * 1.7, hw * 0.1, height * 0.86 - thick);
      s.bezierCurveTo(-hw * 0.25, height * 1.08 - thick * 1.7, -hw * 0.85, height * 0.72 - thick * 1.2, -hw + 0.4, 0);
    }
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 12 });
    geo.translate(0, 0, -depth / 2);
    return geo;
  }
  function doubleLambert(color, emissive, intensity) {
    const m = new THREE.MeshLambertMaterial({ color, emissive: emissive || 0x000000, emissiveIntensity: intensity || 1, side: THREE.DoubleSide });
    if (emissive) glowRefs.push({ mat: m, base: new THREE.Color(emissive), kind: 'lamp', baseI: intensity || 0 });
    return m;
  }

  // 找最近的一条宽河段（宽 ≥ 20 m 的水道线），返回最近点 / 方向，用于把古桥对齐到旭水河上
  function nearestRiverAt(x, z) {
    let best = 1e9, res = null;
    for (const w of DATA.waters) {
      if (w.w < 20) continue;
      const p = w.p;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L2 = dx * dx + dz * dz || 1;
        let t = ((x - p[i]) * dx + (z - p[i + 1]) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = p[i] + dx * t, pz = p[i + 1] + dz * t, d = Math.hypot(x - px, z - pz);
        if (d < best) { best = d; res = { x: px, z: pz, dx, dz, d, n: w.n }; }
      }
    }
    return res;
  }
  // 河岸线：取参考点 (wx,wz) 附近 maxD 内宽河段（宽≥20）的「城镇一侧」岸线，返回局部坐标线段（堡坎 / 吊脚楼 / 码头用）
  function riverBankSegs(wx, wz, maxD, inset) {
    const out = [];
    for (const w of DATA.waters) {
      if (w.w < 20) continue;
      const p = w.p;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
        const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
        if (L < 4) continue;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (Math.hypot(mx - wx, mz - wz) > maxD) continue;
        const tx = dx / L, tz = dz / L;
        let nx = -tz, nz = tx;
        if ((wx - mx) * nx + (wz - mz) * nz < 0) { nx = -nx; nz = -nz; }
        const off = (w.w || 26) / 2 + inset;
        out.push({ ax: ax + nx * off - wx, az: az + nz * off - wz, bx: bx + nx * off - wx, bz: bz + nz * off - wz, nx, nz, tx, tz, L });
      }
    }
    return out;
  }
  // =====================================================================
  //  V3.4 对照实景照片/街景的程序化材质（canvas texture，按需创建并缓存）
  //  来源参考：贡井老街-河街（二层穿斗木构铺面、青瓦大挑檐）、张家花园（红白彩带+螺旋纹柱+拱券外廊）、
  //  艾叶古镇（临河吊脚楼 + 大石滩石阶码头 + 条石堡坎）
  // =====================================================================
  const _lmTexCache = {};
  const LM_TEX_DRAW = {
    plank(x, w, h) { // 铺板门 / 木板壁（竖板 + 横档）
      x.fillStyle = '#4b3626'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 8; i++) { const px = i * w / 8; x.fillStyle = i % 2 ? '#5c4331' : '#523a29'; x.fillRect(px + 1, 0, w / 8 - 2, h); x.fillStyle = 'rgba(18,10,5,.6)'; x.fillRect(px, 0, 1.6, h); }
      x.fillStyle = 'rgba(28,18,10,.55)'; for (let i = 1; i < 4; i++) x.fillRect(0, i * h / 4 - 2, w, 4);
    },
    lattice(x, w, h) { // 木格窗（深色木框 + 暖色窗纸 + 格栅）
      x.fillStyle = '#2c1d12'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#c59a5f'; x.fillRect(7, 7, w - 14, h - 14);
      x.fillStyle = 'rgba(255,236,196,.45)'; x.fillRect(10, 10, w - 20, 12);
      x.fillStyle = '#3a2717';
      for (let i = 1; i < 3; i++) x.fillRect(7 + i * (w - 14) / 3 - 2, 7, 4, h - 14);
      for (let j = 1; j < 4; j++) x.fillRect(7, 7 + j * (h - 14) / 4 - 2, w - 14, 4);
    },
    woodwall(x, w, h) { // 横板木壁（吊脚楼 / 二层楼身）
      x.fillStyle = '#5b4330'; x.fillRect(0, 0, w, h);
      for (let j = 0; j < 6; j++) { x.fillStyle = 'rgba(22,13,7,.55)'; x.fillRect(0, j * h / 6, w, 3); x.fillStyle = 'rgba(255,215,160,.10)'; x.fillRect(0, j * h / 6 + 3, w, 7); }
    },
    woodrail(x, w, h) { // 木栏杆（吊脚楼挑廊：深色扶手 + 密排木棂）
      x.fillStyle = '#3a2a1c'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#7a5a3a';
      for (let i = 0; i < 8; i++) x.fillRect(i * w / 8 + 3, 6, w / 8 - 6, h - 12);
      x.fillStyle = '#4a3524'; x.fillRect(0, 0, w, 8); x.fillRect(0, h - 8, w, 8);
    },
    tripe(x, w, h) { // 红白螺旋纹柱（张家花园券廊柱）
      x.fillStyle = '#f2ede1'; x.fillRect(0, 0, w, h);
      x.strokeStyle = '#b2332a'; x.lineWidth = w / 7;
      for (let i = -h - w; i < w + h; i += w / 3.5) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + h, h); x.stroke(); }
    },
    rail(x, w, h) { // 绿色陶瓷花格栏杆（张家花园）
      x.fillStyle = '#1d4635'; x.fillRect(0, 0, w, h);
      x.strokeStyle = '#66cba0'; x.lineWidth = 6;
      for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * w / 4, 0); x.lineTo(i * w / 4, h); x.stroke(); }
      x.beginPath(); x.moveTo(0, h / 2); x.lineTo(w, h / 2); x.stroke();
      for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(i * w / 4 + w / 8, h / 2, w / 11, 0, 6.3); x.stroke(); }
    },
    chev(x, w, h) { // 红白锯齿彩带（张家花园檐口/腰线灰塑）
      x.fillStyle = '#f2ede1'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#b2332a';
      for (let i = 0; i < w / 16; i++) { x.beginPath(); x.moveTo(i * 16, h); x.lineTo(i * 16 + 8, 0); x.lineTo(i * 16 + 16, h); x.closePath(); x.fill(); }
    },
    stone(x, w, h) { // 条石砌墙 / 堡坎 / 石阶
      x.fillStyle = '#8e897e'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 60; i++) { const px = (i * 53) % w, py = (i * 31) % h; x.fillStyle = i % 2 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.10)'; x.fillRect(px, py, 10, 4); }
      x.strokeStyle = 'rgba(36,34,28,.6)'; x.lineWidth = 3;
      for (let j = 0; j <= 4; j++) {
        const y = j * h / 4; x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke();
        for (let i = 0; i < 4; i++) { const px = ((i + (j % 2) * 0.5) * w / 4) % w; x.beginPath(); x.moveTo(px, y); x.lineTo(px, y + h / 4); x.stroke(); }
      }
    },
  roof(x, w, h) { // 小青瓦瓦垄（横向瓦垄带 + 搭接缝；用于坡屋顶）
      x.fillStyle = '#474c50'; x.fillRect(0, 0, w, h);
      for (let j = 0; j < 16; j++) {
        const y = j * h / 16;
        x.fillStyle = 'rgba(18,20,22,.55)'; x.fillRect(0, y, w, 2.5);
        x.fillStyle = 'rgba(190,200,208,.14)'; x.fillRect(0, y + 2.5, w, 4);
      }
      for (let i = 0; i < 8; i++) { const px = i * w / 8 + ((i % 2) * w / 16); x.fillStyle = 'rgba(20,22,24,.35)'; x.fillRect(px, 0, 1.6, h); }
    },
  };
  function lmTexMat(key, repX, repY) {
    const k = key + '|' + (repX || 1) + 'x' + (repY || 1);
    if (_lmTexCache[k]) return _lmTexCache[k];
    const c = makeCanvas(128, 128), x = c.getContext('2d');
    LM_TEX_DRAW[key](x, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repX || 1, repY || 1);
    const m = new THREE.MeshLambertMaterial({ map: t });
    _lmTexCache[k] = m; return m;
  }
  const PLANK_M = () => lmTexMat('plank', 1, 1);
  const LATTICE_M = () => lmTexMat('lattice', 1, 1);
  const WOODWALL_M = () => lmTexMat('woodwall', 2, 1);
  const STONE_TEX_M = () => lmTexMat('stone', 1, 1);

  return { beamBetween, cylBetween, signPlane, makeChineseRoof, archShellGeo, doubleLambert, nearestRiverAt, riverBankSegs, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M };
}
