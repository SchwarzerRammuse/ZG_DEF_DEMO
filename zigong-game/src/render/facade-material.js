// V4.0 A1 模块拆分 · render/facade-material：程序化建筑立面 Shader 材质（依赖注入 THREE 与夜间值 getter）
// 原在 game.js 的 FACADE_GLSL_HEAD / FACADE_GLSL_BODY / makeFacadeMaterial，逐字迁出。
const FACADE_GLSL_HEAD = `
float bHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;
const FACADE_GLSL_BODY = `
vec3 winGlow = vec3(0.0);
{
  float u = vFUv.x, v = vFUv.y;
  float seed = vFB.x;
  float style = floor(vFB.y + 0.5);
  float fH = max(vFB.z, 2.4);
  float bW = max(vFB.w, 2.4);
  float groundH = 4.6;
  float topH = max(vFTop, 6.0);
  vec3 wall = diffuseColor.rgb;
  // 墙面风化：大尺度色斑、竖向雨痕与近檐口压暗
  float wn = bHash(vec2(floor(u * 0.24 + seed), floor(v * 0.12)));
  float stk = bHash(vec2(floor(u * 0.42 + seed * 1.7), 5.1));
  wall *= 0.95 + 0.07 * wn;
  wall *= 1.0 - 0.09 * stk * smoothstep(topH * 0.5, topH, v);
  wall *= 1.0 - 0.08 * smoothstep(topH - 5.0, topH, v);
  bool office = style > 2.5 && style < 3.5;
  bool industrial = style > 3.5 && style < 4.5;
  if (v < groundH) {
    // ---------------- 底层商铺 ----------------
    float bay = 4.4;
    float ci = floor(u / bay), fx = fract(u / bay);
    float r1 = bHash(vec2(ci * 1.31 + seed * 3.7, seed * 1.9 + style));
    float r2 = bHash(vec2(ci * 2.7 + seed, 17.3));
    if (fx < 0.07 || fx > 0.93 || v > 4.26 || industrial) {
      diffuseColor.rgb = wall * 0.86;
    } else if (v > 3.42 && v < 3.9) {
      // 雨棚
      vec3 awn = r1 > 0.66 ? vec3(0.70, 0.19, 0.15) : (r1 > 0.33 ? vec3(0.13, 0.40, 0.60) : vec3(0.88, 0.66, 0.20));
      float stripe = 0.86 + 0.14 * step(0.5, fract(u * 0.55));
      diffuseColor.rgb = awn * stripe;
    } else if (v > 3.98 && v < 4.24) {
      // 招牌（夜间发光）
      vec3 sc = r1 > 0.7 ? vec3(1.0, 0.52, 0.18) : (r1 > 0.4 ? vec3(0.2, 0.78, 0.92) : (r1 > 0.2 ? vec3(0.98, 0.82, 0.32) : vec3(0.95, 0.3, 0.42)));
      diffuseColor.rgb = mix(vec3(0.13, 0.14, 0.16), sc, 0.55);
      if (r1 > 0.2) {
        float seg = step(0.35, fract(u * 0.9 + r2)) * step(0.18, fx) * step(fx, 0.82);
        winGlow += sc * seg * 0.95;
      }
    } else {
      // 橱窗玻璃
      float gy = clamp((v - 0.35) / 3.05, 0.0, 1.0);
      vec3 glass = mix(vec3(0.055, 0.075, 0.10), vec3(0.15, 0.21, 0.28), gy);
      glass += vec3(0.10, 0.13, 0.17) * smoothstep(0.3, 0.0, abs(fx - 0.3 - r2 * 0.3)) * 0.5;
      float mull = smoothstep(0.035, 0.0, abs(fx - 0.5));
      diffuseColor.rgb = mix(glass, vec3(0.12, 0.13, 0.15), mull);
      float litShop = step(0.42, r1);
      float shelves = 0.72 + 0.28 * step(0.5, fract(v * 1.6 + r1 * 7.0));
      vec3 shopCol = r2 > 0.72 ? vec3(0.62, 0.88, 1.0) : (r2 > 0.38 ? vec3(1.0, 0.84, 0.56) : vec3(1.0, 0.62, 0.34));
      winGlow += shopCol * litShop * shelves * (0.55 + 0.45 * r2) * smoothstep(0.42, 0.62, v) * (1.0 - smoothstep(3.18, 3.42, v));
    }
  } else {
    // ---------------- 标准层 ----------------
    float yv = v - groundH;
    float row = floor(yv / fH);
    float ry = fract(yv / fH);
    wall *= 1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.075, ry));
    if (style > 5.5) { wall *= 1.0 - 0.10 * (1.0 - smoothstep(0.0, 0.08, fract(v / 1.15))); }
    float gx0 = 0.2, gx1 = 0.8, gy0 = 0.26, gy1 = 0.80;
    if (style < 0.5) { gx0 = 0.26; gx1 = 0.74; gy0 = 0.30; gy1 = 0.78; }
    else if (style < 1.5) { gx0 = 0.24; gx1 = 0.76; gy0 = 0.24; gy1 = 0.78; }
    else if (office) { gx0 = 0.06; gx1 = 0.94; gy0 = 0.12; gy1 = 0.88; }
    else if (industrial) { gx0 = 0.32; gx1 = 0.68; gy0 = 0.44; gy1 = 0.76; }
    float fx = fract(u / bW);
    vec2 cell = vec2(floor(u / bW + 0.0001), row + seed);
    float rnd = bHash(cell * 1.13 + 0.71);
    float rnd2 = bHash(cell * 2.31 + 3.1);
    if (industrial) { wall *= 0.88 + 0.12 * sin(u * 2.8); }
    if (fx > gx0 && fx < gx1 && ry > gy0 && ry < gy1) {
      float fy = (ry - gy0) / (gy1 - gy0);
      float fxn = (fx - gx0) / (gx1 - gx0);
      vec3 gcol = mix(vec3(0.05, 0.07, 0.10), vec3(0.12, 0.18, 0.26), fy);
      gcol = mix(gcol, vec3(0.24, 0.33, 0.44), 0.42 * smoothstep(0.45, 0.95, fy) * (0.5 + 0.5 * rnd));
      gcol += vec3(0.12, 0.15, 0.2) * smoothstep(0.28, 0.0, abs(fxn - 0.32)) * 0.4;
      float curtain = step(0.52, rnd2) * (1.0 - smoothstep(0.3, 0.62, fy + (rnd2 - 0.5) * 0.3));
      vec3 curtainCol = mix(vec3(0.80, 0.74, 0.64), vec3(0.62, 0.68, 0.76), step(0.72, rnd));
      vec3 glassOut = mix(gcol, curtainCol * 0.62, curtain * 0.8);
      float mull = smoothstep(0.028, 0.0, abs(fx - 0.5));
      glassOut = mix(glassOut, vec3(0.17, 0.18, 0.2), mull * 0.85);
      if (style < 1.5) {
        // 阳台栏板：窗下 24% 高度做浅色栏板 + 顶部扶手线（住宅/公寓）
        float bTop = gy0 + (gy1 - gy0) * 0.24;
        float inBal = step(ry, bTop) * step(gx0 - 0.02, fx) * step(fx, gx1 + 0.02);
        vec3 panel = vec3(0.74, 0.755, 0.765) * (0.84 + 0.10 * step(0.5, fract(fx * 24.0 + rnd)));
        float hand = smoothstep(0.018, 0.005, abs(ry - bTop));
        glassOut = mix(glassOut, panel, inBal * 0.92);
        glassOut = mix(glassOut, vec3(0.22, 0.24, 0.26), hand * 0.75);
      }
      diffuseColor.rgb = glassOut;
      float litP = office ? 0.34 : (style < 1.5 ? 0.42 : (industrial ? 0.2 : 0.36));
      if (rnd < litP) {
        float tone = bHash(cell * 0.77 + 5.7);
        vec3 lc = tone > 0.64 ? vec3(1.0, 0.82, 0.55) : (tone > 0.32 ? vec3(1.0, 0.68, 0.34) : vec3(0.70, 0.85, 1.0));
        float blind = mix(0.55, 1.0, 1.0 - smoothstep(0.45, 0.95, fy));
        float power = 0.6 + 0.6 * rnd2;
        float fyGlow = style < 1.5 ? smoothstep(0.26, 0.36, fy) : smoothstep(0.0, 0.08, fy);
        winGlow += lc * power * blind * fyGlow * (1.0 - smoothstep(0.92, 1.0, fy));
      } else if (rnd2 > 0.88) {
        winGlow += vec3(0.22, 0.32, 0.58) * 0.28;
      }
    } else {
      diffuseColor.rgb = wall;
      float sill = smoothstep(gy0 - 0.045, gy0 - 0.015, ry) * (1.0 - smoothstep(gy0 - 0.005, gy0 + 0.01, ry)) * step(gx0 - 0.03, fx) * step(fx, gx1 + 0.03);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.80, 0.77), sill * 0.5);
      // 窗侧空调外机（随机 44% 窗位）+ 下方滴水污痕
      if (!industrial && style < 5.5 && rnd2 > 0.56) {
        float acX0 = gx1 + 0.03, acX1 = gx1 + 0.105;
        if (fx > acX0 && fx < acX1 && ry > gy0 + 0.03 && ry < gy0 + 0.17) {
          float grille = 0.82 + 0.18 * step(0.5, fract(ry * 110.0));
          diffuseColor.rgb = vec3(0.70, 0.72, 0.74) * grille;
        } else if (fx > acX0 + 0.012 && fx < acX1 - 0.028 && ry > gy0 - 0.16 && ry < gy0 + 0.02) {
          diffuseColor.rgb *= 0.78;
        }
      }
    }
  }
  // 檐口线
  if (v > topH - 1.05 && v < topH - 0.3 && style < 5.5) {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.83, 0.80), 0.5) * 0.9;
  }
}
`;

export function createFacadeMaterial({ THREE, getNight }) {
  function makeFacadeMaterial() {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x000000 });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = { value: getNight() };
      shader.vertexShader = 'attribute vec2 aUv;\nattribute vec4 aB;\nattribute float aTop;\nvarying vec2 vFUv;\nvarying vec4 vFB;\nvarying float vFTop;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFUv = aUv; vFB = aB; vFTop = aTop;');
      shader.fragmentShader = 'uniform float uNight;\nvarying vec2 vFUv;\nvarying vec4 vFB;\nvarying float vFTop;\n' + FACADE_GLSL_HEAD + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + FACADE_GLSL_BODY);
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += winGlow * uNight * 1.55;');
      mat.userData.shader = shader;
    };
    return mat;
  }

  return { makeFacadeMaterial };
}
