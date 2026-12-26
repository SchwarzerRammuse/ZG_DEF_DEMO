// V4.0 A1 模块拆分 · render/facade-material：程序化建筑立面 Shader 材质（依赖注入 THREE 与夜间值 getter）
// 原在 game.js 的 FACADE_GLSL_HEAD / FACADE_GLSL_BODY / makeFacadeMaterial，逐字迁出。
// V4.5 A7-2 R27：根因是 seed 以带小数的 varying 参与 bHash，透视插值每像素微抖被哈希放大成窗格/商铺椒盐噪点；
// 现先将 seed 量化成精确整数；另给窗格/商铺边缘加 fwidth 抗锯齿，远处微细节与夜间发光按屏幕足迹衰减。
import { MATERIAL_IDS, tagMaterial } from './material-id.js';

const FACADE_GLSL_HEAD = `
float bHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;
const FACADE_GLSL_BODY = `
vec3 winGlow = vec3(0.0);
{
  float u = vFUv.x, v = vFUv.y;
  float seed = floor(vFB.x + 0.5);   // 量化成整数：避免 varying 插值误差经 bHash 放大成逐像素噪点（R27）
  float style = floor(vFB.y + 0.5);
  float fH = max(vFB.z, 2.4);
  float bW = max(vFB.w, 2.4);
  float groundH = 4.6;
  float topH = max(vFTop, 6.0);
  vec3 wall = diffuseColor.rgb;
  // C4：立面图集主题号与招牌号（顶点属性 aM = theme, signId）；图集 alpha=玻璃掩膜
  float theme = floor(vFM.x + 0.5);
  // R46：与 seed 同理必须量化成整数，否则跨大三角插值误差会使 floor(signId-16) 逐像素跳动→真实店招出现彩色噪点
  float signId = floor(vFM.y + 0.5);
  // CanvasTexture flipY=true：按 canvas 行号换算 v 起点（theme 0..3 在上排 → v 0.5..1；4..7 在下排 → v 0..0.5）
  vec2 atlasBase = vec2(mod(theme, 4.0) * 0.25, 0.5 - floor(theme * 0.25) * 0.5);
  vec2 cellUV = vec2(clamp(fract(u * 0.25), 0.01, 0.99), clamp(fract(v / 8.0), 0.01, 0.99));
  vec4 atW = texture2D(uFacadeAtlas, atlasBase + cellUV * vec2(0.25, 0.5));
  float glassMaskW = 1.0 - smoothstep(0.35, 0.75, atW.a);
  // 墙面风化：大尺度色斑、竖向雨痕与近檐口压暗
  float wn = bHash(vec2(floor(u * 0.24 + seed), floor(v * 0.12)));
  float stk = bHash(vec2(floor(u * 0.42 + seed * 1.7), 5.1));
  wall *= 0.95 + 0.07 * wn;
  wall *= 1.0 - 0.09 * stk * smoothstep(topH * 0.5, topH, v);
  wall *= 1.0 - 0.08 * smoothstep(topH - 5.0, topH, v);
  bool office = style > 2.5 && style < 3.5;
  bool industrial = style > 3.5 && style < 4.5;
  if (v < groundH) {
    // ---------------- 底层商铺（AA 边缘 + 高频细节衰减） ----------------
    float bay = 4.4;
    float fuG = u / bay;
    float ci = floor(fuG);
    float fx = fract(fuG);
    float r1 = bHash(vec2(ci * 1.31 + seed * 3.7, seed * 1.9 + style));
    float r2 = bHash(vec2(ci * 2.7 + seed, 17.3));
    float sxg = max(fwidth(fuG) * 0.75, 0.003);
    float syg = max(fwidth(v) * 0.75, 0.003);
    float gDetail = 1.0 - smoothstep(0.20, 0.50, max(fwidth(fuG), fwidth(v) / groundH));
    float inBay = smoothstep(0.07 - sxg, 0.07 + sxg, fx) * (1.0 - smoothstep(0.93 - sxg, 0.93 + sxg, fx));
    float belowTop = 1.0 - smoothstep(4.26 - syg, 4.26 + syg, v);
    float bayMask = industrial ? 0.0 : inBay * belowTop;
    // C4/C9：底层招牌带加高到 0.72 m（老街商铺中文招牌可读），雨棚 0.40 m，橱窗至 3.10 m
    float mAwning = bayMask * smoothstep(3.10 - syg, 3.10 + syg, v) * (1.0 - smoothstep(3.50 - syg, 3.50 + syg, v));
    float mSign = bayMask * smoothstep(3.52 - syg, 3.52 + syg, v) * (1.0 - smoothstep(4.24 - syg, 4.24 + syg, v));
    float mGlass = max(bayMask - mAwning - mSign, 0.0);
    vec3 awn = r1 > 0.66 ? vec3(0.70, 0.19, 0.15) : (r1 > 0.33 ? vec3(0.13, 0.40, 0.60) : vec3(0.88, 0.66, 0.20));
    float stripe = 0.86 + 0.14 * mix(0.5, step(0.5, fract(u * 0.55)), gDetail);
    awn *= stripe;
    vec3 sc = r1 > 0.7 ? vec3(1.0, 0.52, 0.18) : (r1 > 0.4 ? vec3(0.2, 0.78, 0.92) : (r1 > 0.2 ? vec3(0.98, 0.82, 0.32) : vec3(0.95, 0.3, 0.42)));
    vec3 signCol = mix(vec3(0.13, 0.14, 0.16), sc, 0.55);
    // C4：真实招牌图集（4×4）——signId≥0 时按开间采样；远处按屏幕足迹回退程序化色带避免闪烁
    vec3 signFinal = signCol;
    float signFade = 1.0 - smoothstep(0.055, 0.20, max(fwidth(fuG), fwidth(v)));
    if (signId >= -0.5) {
      // R46：图集扩为 4×8 = 32 格；0..9 通用商铺按开间轮换，16..31 为街道实拍店铺按开间轮换，10..15 留给公交站牌/地标名牌
      float si = mod(signId, 32.0);
      if (signId < 9.5) si = mod(si + mod(ci * 3.0 + seed, 10.0), 10.0);
      else if (signId > 15.5 && signId < 31.5) si = 16.0 + mod(floor(signId - 16.0) + ci + mod(seed, 4.0), 16.0);
      // flipY：图集第 r 行（canvas 顶起算）占 texture v = 0.875 - r*0.125 .. 1 - r*0.125
      vec2 sbase = vec2(mod(si, 4.0) * 0.25, 0.875 - floor(si / 4.0) * 0.125);
      float sgx = max(fwidth(fx), 0.002);
      float signIn = smoothstep(0.075 - sgx, 0.075 + sgx, fx) * (1.0 - smoothstep(0.925 - sgx, 0.925 + sgx, fx));
      vec2 suv = sbase + vec2(clamp((fx - 0.075) / 0.85, 0.0, 1.0), clamp((v - 3.52) / 0.72, 0.0, 1.0)) * vec2(0.25, 0.125);
      vec4 stx = texture2D(uSignAtlas, suv);
      signFinal = mix(signCol, stx.rgb, signFade * signIn);
    }
    // 橱窗玻璃
    float gy = clamp((v - 0.35) / 2.75, 0.0, 1.0);
    vec3 glass = mix(vec3(0.055, 0.075, 0.10), vec3(0.15, 0.21, 0.28), gy);
    glass += vec3(0.10, 0.13, 0.17) * (1.0 - smoothstep(0.0, 0.3, abs(fx - 0.3 - r2 * 0.3))) * 0.5;
    // 图集 alpha 玻璃掩膜：窗洞处增强玻璃反光层次（底层 cell 坐标与图集窗洞对齐）
    vec4 atG = texture2D(uFacadeAtlas, atlasBase + vec2(clamp(fx, 0.01, 0.99), clamp(v / groundH, 0.01, 0.99)) * vec2(0.25, 0.5));
    float glassMaskG = 1.0 - smoothstep(0.35, 0.75, atG.a);
    glass = mix(glass, glass * mix(vec3(1.0), atG.rgb * 1.55, 0.5), 0.55) + vec3(0.10, 0.15, 0.20) * glassMaskG * 0.35;
    float mull = (1.0 - smoothstep(0.0, 0.035, abs(fx - 0.5))) * gDetail;
    glass = mix(glass, vec3(0.12, 0.13, 0.15), mull);
    vec3 col = wall * 0.86;
    col *= mix(vec3(1.0), atG.rgb * 1.12, 0.40);
    col = mix(col, glass, mGlass);
    col = mix(col, awn, mAwning);
    col = mix(col, signFinal, mSign);
    diffuseColor.rgb = col;
    // 夜间发光：按边缘遮罩与屏幕足迹衰减，避免远处/斜视角高频闪烁
    float litShop = step(0.42, r1);
    float shelves = 0.72 + 0.28 * mix(0.5, step(0.5, fract(v * 1.6 + r1 * 7.0)), gDetail);
    vec3 shopCol = r2 > 0.72 ? vec3(0.62, 0.88, 1.0) : (r2 > 0.38 ? vec3(1.0, 0.84, 0.56) : vec3(1.0, 0.62, 0.34));
    winGlow += shopCol * litShop * shelves * (0.55 + 0.45 * r2) * smoothstep(0.42, 0.62, v) * (1.0 - smoothstep(2.90, 3.10, v)) * mGlass;
    float signInner = smoothstep(0.18 - sxg, 0.18 + sxg, fx) * (1.0 - smoothstep(0.82 - sxg, 0.82 + sxg, fx));
    float seg = mix(0.65, step(0.35, fract(u * 0.9 + r2)), gDetail) * signInner;
    if (signId >= 0.5 && signFade > 0.01) {
      winGlow += signFinal * (0.55 + 0.45 * seg) * 0.95 * mSign * (0.35 + 0.65 * signFade);
    } else if (r1 > 0.2) {
      winGlow += sc * seg * 0.95 * mSign;
    }
  } else {
    // ---------------- 标准层（AA 边缘 + 远处细节/发光衰减） ----------------
    float yv = v - groundH;
    float fu = u / bW;
    float fv = yv / fH;
    float row = floor(fv);
    float ry = fract(fv);
    float fx = fract(fu);
    // C4：按开间×层格的图集采样（图集 alpha=玻璃掩膜，与窗洞参数同格对齐）
    vec4 atS = texture2D(uFacadeAtlas, atlasBase + vec2(clamp(fx, 0.01, 0.99), clamp(ry, 0.01, 0.99)) * vec2(0.25, 0.5));
    float glassMaskS = 1.0 - smoothstep(0.35, 0.75, atS.a);
    float du = max(fwidth(fu), 0.0008);
    float dv = max(fwidth(fv), 0.0008);
    float detailFade = 1.0 - smoothstep(0.18, 0.42, max(du, dv));
    wall *= 1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.075, ry)) * detailFade;
    if (style > 5.5) { wall *= 1.0 - 0.10 * (1.0 - smoothstep(0.0, 0.08, fract(v / 1.15))) * detailFade; }
    float gx0 = 0.2, gx1 = 0.8, gy0 = 0.26, gy1 = 0.80;
    if (style < 0.5) { gx0 = 0.26; gx1 = 0.74; gy0 = 0.30; gy1 = 0.78; }
    else if (style < 1.5) { gx0 = 0.24; gx1 = 0.76; gy0 = 0.24; gy1 = 0.78; }
    else if (office) { gx0 = 0.06; gx1 = 0.94; gy0 = 0.12; gy1 = 0.88; }
    else if (industrial) { gx0 = 0.32; gx1 = 0.68; gy0 = 0.44; gy1 = 0.76; }
    vec2 cell = vec2(floor(fu + 0.0001), row + seed);
    float rnd = bHash(cell * 1.13 + 0.71);
    float rnd2 = bHash(cell * 2.31 + 3.1);
    if (industrial) { wall *= 0.88 + 0.12 * sin(u * 2.8); }
    // C9：墙体材质由立面图集调制（抹灰/涂料/幕墙/红砖/木构/石材），远处仍保留基础色避免细碎噪点
    wall *= mix(vec3(1.0), atS.rgb * 1.10, 0.55);
    float sx = max(du * 0.75, 0.004);
    float sy = max(dv * 0.75, 0.004);
    float winMask = smoothstep(gx0 - sx, gx0 + sx, fx) * (1.0 - smoothstep(gx1 - sx, gx1 + sx, fx))
                  * smoothstep(gy0 - sy, gy0 + sy, ry) * (1.0 - smoothstep(gy1 - sy, gy1 + sy, ry));
    float fy = clamp((ry - gy0) / (gy1 - gy0), 0.0, 1.0);
    float fxn = clamp((fx - gx0) / (gx1 - gx0), 0.0, 1.0);
    vec3 gcol = mix(vec3(0.05, 0.07, 0.10), vec3(0.12, 0.18, 0.26), fy);
    gcol = mix(gcol, vec3(0.24, 0.33, 0.44), 0.42 * smoothstep(0.45, 0.95, fy) * (0.5 + 0.5 * rnd));
    gcol += vec3(0.12, 0.15, 0.2) * (1.0 - smoothstep(0.0, 0.28, abs(fxn - 0.32))) * 0.4 * detailFade;
    float curtain = step(0.52, rnd2) * (1.0 - smoothstep(0.3, 0.62, fy + (rnd2 - 0.5) * 0.3));
    vec3 curtainCol = mix(vec3(0.80, 0.74, 0.64), vec3(0.62, 0.68, 0.76), step(0.72, rnd));
    vec3 glassOut = mix(gcol, curtainCol * 0.62, curtain * 0.8);
    float mull = (1.0 - smoothstep(0.0, 0.028, abs(fx - 0.5))) * detailFade;
    glassOut = mix(glassOut, vec3(0.17, 0.18, 0.2), mull * 0.85);
    // C4：图集 alpha 玻璃掩膜 → 窗格玻璃反光层次（近景细节，远处随 detailFade 衰减）
    glassOut += vec3(0.10, 0.15, 0.21) * glassMaskS * (0.55 + 0.45 * rnd) * detailFade;
    if (style < 1.5) {
      // 阳台栏板：窗下 24% 高度做浅色栏板 + 顶部扶手线（住宅/公寓）
      float bTop = gy0 + (gy1 - gy0) * 0.24;
      float inBalX = smoothstep(gx0 - 0.02 - sx, gx0 - 0.02 + sx, fx) * (1.0 - smoothstep(gx1 + 0.02 - sx, gx1 + 0.02 + sx, fx));
      float inBal = (1.0 - smoothstep(bTop - sy, bTop + sy, ry)) * inBalX;
      float pStep = mix(0.5, step(0.5, fract(fx * 24.0 + rnd)), detailFade);
      vec3 panel = vec3(0.74, 0.755, 0.765) * (0.84 + 0.10 * pStep);
      float hand = (1.0 - smoothstep(0.005, 0.018, abs(ry - bTop))) * detailFade;
      glassOut = mix(glassOut, panel, inBal * 0.92);
      glassOut = mix(glassOut, vec3(0.22, 0.24, 0.26), hand * 0.75);
    }
    float litP = office ? 0.34 : (style < 1.5 ? 0.42 : (industrial ? 0.2 : 0.36));
    float glowMask = winMask * detailFade;
    if (rnd < litP) {
      float tone = bHash(cell * 0.77 + 5.7);
      vec3 lc = tone > 0.64 ? vec3(1.0, 0.82, 0.55) : (tone > 0.32 ? vec3(1.0, 0.68, 0.34) : vec3(0.70, 0.85, 1.0));
      float blind = mix(0.55, 1.0, 1.0 - smoothstep(0.45, 0.95, fy));
      float power = 0.6 + 0.6 * rnd2;
      float fyGlow = style < 1.5 ? smoothstep(0.26, 0.36, fy) : smoothstep(0.0, 0.08, fy);
      winGlow += lc * power * blind * fyGlow * (1.0 - smoothstep(0.92, 1.0, fy)) * glowMask;
    } else if (rnd2 > 0.88) {
      winGlow += vec3(0.22, 0.32, 0.58) * 0.28 * glowMask;
    }
    // 窗台 / 空调外机 / 滴水污痕（与窗区 AA 混合）
    vec3 wallOut = wall;
    float sill = smoothstep(gy0 - 0.045, gy0 - 0.015, ry) * (1.0 - smoothstep(gy0 - 0.005, gy0 + 0.01, ry))
               * smoothstep(gx0 - 0.03 - sx, gx0 - 0.03 + sx, fx) * (1.0 - smoothstep(gx1 + 0.03 - sx, gx1 + 0.03 + sx, fx));
    wallOut = mix(wallOut, vec3(0.80, 0.80, 0.77), sill * 0.5 * detailFade);
    if (!industrial && style < 5.5 && rnd2 > 0.56) {
      float acX0 = gx1 + 0.03, acX1 = gx1 + 0.105;
      float acX = smoothstep(acX0 - sx, acX0 + sx, fx) * (1.0 - smoothstep(acX1 - sx, acX1 + sx, fx));
      float acY = smoothstep(gy0 + 0.03 - sy, gy0 + 0.03 + sy, ry) * (1.0 - smoothstep(gy0 + 0.17 - sy, gy0 + 0.17 + sy, ry));
      float grille = mix(0.91, 0.82 + 0.18 * step(0.5, fract(ry * 110.0)), detailFade);
      wallOut = mix(wallOut, vec3(0.70, 0.72, 0.74) * grille, acX * acY * detailFade);
      float wetX = smoothstep(acX0 + 0.012 - sx, acX0 + 0.012 + sx, fx) * (1.0 - smoothstep(acX1 - 0.028 - sx, acX1 - 0.028 + sx, fx));
      float wetY = smoothstep(gy0 - 0.16 - sy, gy0 - 0.16 + sy, ry) * (1.0 - smoothstep(gy0 + 0.02 - sy, gy0 + 0.02 + sy, ry));
      wallOut *= 1.0 - 0.22 * wetX * wetY * detailFade;
    }
    diffuseColor.rgb = mix(wallOut, glassOut, winMask);
  }
  // 檐口线（AA）
  if (style < 5.5) {
    float ea = max(fwidth(v) * 0.75, 0.01);
    float eaveMask = smoothstep(topH - 1.05 - ea, topH - 1.05 + ea, v) * (1.0 - smoothstep(topH - 0.3 - ea, topH - 0.3 + ea, v));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45 + vec3(0.84, 0.83, 0.80) * 0.45, eaveMask);
  }
}
`;

export function createFacadeMaterial({ THREE, getNight, facadeAtlas, signAtlas }) {
  function makeFacadeMaterial() {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x000000 });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = { value: getNight() };
      shader.uniforms.uFacadeAtlas = { value: facadeAtlas || null };
      shader.uniforms.uSignAtlas = { value: signAtlas || null };
      shader.vertexShader = 'attribute vec2 aUv;\nattribute vec4 aB;\nattribute float aTop;\nattribute vec2 aM;\nvarying vec2 vFUv;\nvarying vec4 vFB;\nvarying float vFTop;\nvarying vec2 vFM;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFUv = aUv; vFB = aB; vFTop = aTop; vFM = aM;');
      shader.fragmentShader = 'uniform float uNight;\nuniform sampler2D uFacadeAtlas;\nuniform sampler2D uSignAtlas;\nvarying vec2 vFUv;\nvarying vec4 vFB;\nvarying float vFTop;\nvarying vec2 vFM;\n' + FACADE_GLSL_HEAD + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + FACADE_GLSL_BODY);
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += winGlow * uNight * 1.55;');
      mat.userData.shader = shader;
    };
    return tagMaterial(mat, MATERIAL_IDS.FACADE);
  }

  return { makeFacadeMaterial };
}
