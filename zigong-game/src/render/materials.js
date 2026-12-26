// V4.0 A1 模块拆分 · render/materials：自定义 Shader 材质工厂（依赖注入 THREE）
// V4.5 B4：道路标线由烘焙贴图改为 fwidth 解析 AA 覆盖率叠加；材质创建时登记 material-id。
import { MATERIAL_IDS, ROAD_MATERIAL_IDS, tagMaterial } from './material-id.js';

const ROAD_AA_GLSL = `
float zgRoadBand(float x, float c, float halfW, float w) {
  // 解析覆盖率：以当前像素足迹 w（fwidth）为过渡宽度，线宽 < 1px 时平滑收敛到平均覆盖，避免细线漏采/闪烁
  return clamp((halfW - abs(x - c)) / max(w, 1e-5) + 0.5, 0.0, 1.0);
}
float zgRoadSpan(float fu, float a, float b, float w) {
  return clamp((fu - a) / max(w, 1e-5) + 0.5, 0.0, 1.0) * clamp((b - fu) / max(w, 1e-5) + 0.5, 0.0, 1.0);
}
`;

// 返回某类道路标线的片元叠加 GLSL（在 map_fragment 之后执行；vRoadUv.x 沿路长每 8 m 循环，y 横跨路面 0..1）
function roadMarkingGLSL(cls) {
  if (cls === 0) return `
  {
    float fu = fract(vRoadUv.x);
    float rw = max(fwidth(vRoadUv.x), 1e-5);
    float rh = max(fwidth(vRoadUv.y), 1e-5);
    vec3 white = vec3(214.0, 220.0, 226.0) / 255.0;
    vec3 yellow = vec3(228.0, 176.0, 52.0) / 255.0;
    float mEdge = max(zgRoadBand(vRoadUv.y, 0.05, 0.01171875, rh), zgRoadBand(vRoadUv.y, 0.95, 0.01171875, rh));
    diffuseColor.rgb = mix(diffuseColor.rgb, white, 0.62 * mEdge);
    float mCenter = max(zgRoadBand(vRoadUv.y, 0.487, 0.0078125, rh), zgRoadBand(vRoadUv.y, 0.513, 0.0078125, rh));
    diffuseColor.rgb = mix(diffuseColor.rgb, yellow, 0.88 * mCenter);
    float mSpan = zgRoadSpan(fu, 0.046875, 0.5078125, rw);
    float mDash = max(zgRoadBand(vRoadUv.y, 0.25, 0.01171875, rh), zgRoadBand(vRoadUv.y, 0.75, 0.01171875, rh)) * mSpan;
    diffuseColor.rgb = mix(diffuseColor.rgb, white, 0.62 * mDash);
  }`;
  if (cls === 1) return `
  {
    float fu = fract(vRoadUv.x);
    float rw = max(fwidth(vRoadUv.x), 1e-5);
    float rh = max(fwidth(vRoadUv.y), 1e-5);
    vec3 white = vec3(210.0, 216.0, 222.0) / 255.0;
    float mEdge = max(zgRoadBand(vRoadUv.y, 0.05, 0.01171875, rh), zgRoadBand(vRoadUv.y, 0.95, 0.01171875, rh));
    diffuseColor.rgb = mix(diffuseColor.rgb, white, 0.55 * mEdge);
    float mSpan = zgRoadSpan(fu, 0.046875, 0.40625, rw);
    float mCenter = zgRoadBand(vRoadUv.y, 0.5, 0.01171875, rh) * mSpan;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(214.0, 220.0, 226.0) / 255.0, 0.60 * mCenter);
  }`;
  if (cls === 2) return `
  {
    float rh = max(fwidth(vRoadUv.y), 1e-5);
    vec3 white = vec3(200.0, 204.0, 210.0) / 255.0;
    float mEdge = max(zgRoadBand(vRoadUv.y, 0.04, 0.0078125, rh), zgRoadBand(vRoadUv.y, 0.96, 0.0078125, rh));
    diffuseColor.rgb = mix(diffuseColor.rgb, white, 0.28 * mEdge);
  }`;
  return '';
}

export function createMaterials({ THREE, makeRoadTexture }) {
  function makeWaterMaterial() {
    // C6/C9：水面升级 Phong（太阳高光 + 菲涅尔掠射提亮 + 流动细纹）；仍单 pass 透明双面，vertexColors 保留
    const m = new THREE.MeshPhongMaterial({ vertexColors: true, transparent: true, opacity: 0.93, side: THREE.DoubleSide, forceSinglePass: true, shininess: 86, specular: new THREE.Color(0.42, 0.56, 0.68) });   // r180 透明双面默认分两 pass；锁定 r128 单 pass 口径
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = 'uniform float uTime;\nvarying vec3 vWPos;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        float t = uTime;
        float w1 = sin(vWPos.x * 0.21 + t * 1.1) + sin(vWPos.z * 0.17 - t * 0.8);
        float w2 = sin((vWPos.x + vWPos.z) * 0.085 + t * 0.55) + sin((vWPos.x - vWPos.z) * 0.31 - t * 1.6);
        float spark = smoothstep(1.15, 2.55, w1 + w2 * 0.55);
        float ripple = 0.5 + 0.5 * sin(vWPos.x * 1.7 + vWPos.z * 1.3 + t * 2.2);
        vec3 waterCol = mix(diffuseColor.rgb, vec3(0.58, 0.80, 0.90), 0.16 + 0.52 * spark);
        waterCol = mix(waterCol, vec3(0.34, 0.62, 0.72), 0.14 * ripple);
        diffuseColor.rgb = waterCol;
      }`);
      m.userData.shader = shader;
    };
    return tagMaterial(m, MATERIAL_IDS.WATER);
  }

  // V4.5 B4：道路材质 = 沥青底纹贴图 + fwidth 解析 AA 标线（地面道路与桥面共用）
  function makeRoadMaterial(cls) {
    const c = (cls >= 0 && cls <= 3) ? (cls | 0) : 2;
    const m = new THREE.MeshLambertMaterial({ map: makeRoadTexture(c) });
    // cls=3 步道在旧 makeRoadTexture 中就提前返回（仅地砖底纹，从未烘焙边线）；B4 后保持无水刷标线，
    // 与 R29 P2-1 核对 8a58f2e 旧树结论一致，不是边线静默删除。
    if (c !== 3) {
      const body = roadMarkingGLSL(c);
      m.onBeforeCompile = (shader) => {
        shader.vertexShader = 'varying vec2 vRoadUv;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRoadUv = uv;');
        shader.fragmentShader = 'varying vec2 vRoadUv;\n' + ROAD_AA_GLSL + shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + body);
      };
    }
    // R30 P2-1：桥面 3 份材质共用同一 onBeforeCompile 源码文本，three r180 默认 cache key 会误合并 program；
    // 显式按道路等级 c 区分，地面（layerize 会再拼 level/matId/baseKey）与桥面都各自独立链接。
    m.customProgramCacheKey = () => 'zgRoad|' + c;
    return tagMaterial(m, ROAD_MATERIAL_IDS[c] || MATERIAL_IDS.ROAD_PATH);
  }

  return { makeWaterMaterial, makeRoadMaterial };
}
