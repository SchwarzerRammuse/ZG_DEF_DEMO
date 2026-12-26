// V4.5 B6：MSAA 4× 场景 RenderTarget + 自写选择性 resolve（只平滑孤立高对比亚像素峰，保护标线与亮窗）
// - 场景先渲染到 samples:4 的离屏 RT（three r180 原生 WebGLRenderTarget.samples，WebGL2 硬件 MSAA），
//   离开 RT 时由引擎自动 resolve 到 sceneRT.texture；
// - 随后在同一 pass 内用自写 Shader 写入 composer 的 readBuffer：仅当中心像素比 8 邻域全部亮/暗出明显峰值、
//   且 8 邻域本身平坦（无纹理细节）时才向邻域均值轻混；中心亮于亮窗阈值（高光/亮窗）、
//   或沿任一方向有连续像素（标线/窗框）时由「严格极值」条件自然保护，不参与平滑。
// - ?msaa=0 回退旧 RenderPass 直通管线；?resolve=0 仅保留硬件 MSAA、关闭选择性 resolve（A/B 用）。

export const MSAA_SAMPLES = 4;

export function createMsaaResolvePass({ THREE, getScene, getCamera, width, height, samples = MSAA_SAMPLES, getStrength }) {
  const initialStrength = typeof getStrength === 'function' ? Number(getStrength()) || 0 : 0.30;
  const rt = new THREE.WebGLRenderTarget(width, height, {
    samples,
    depthBuffer: true,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
  });
  rt.texture.name = 'zg.msaa.scene';
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uTexel: { value: new THREE.Vector2(1 / Math.max(1, width), 1 / Math.max(1, height)) },
      uStrength: { value: initialStrength },
      uThreshold: { value: 0.20 },
      uSpread: { value: 0.035 },
      uBright: { value: 0.68 },
    },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform vec2 uTexel;
      uniform float uStrength, uThreshold, uSpread, uBright;
      varying vec2 vUv;
      vec3 tap(vec2 o) { return texture2D(tDiffuse, vUv + o * uTexel).rgb; }
      float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      void main() {
        vec3 c = tap(vec2(0.0));
        vec3 n = tap(vec2(0.0, 1.0)), s = tap(vec2(0.0, -1.0));
        vec3 e = tap(vec2(1.0, 0.0)), w = tap(vec2(-1.0, 0.0));
        vec3 ne = tap(vec2(1.0, 1.0)), nw = tap(vec2(-1.0, 1.0));
        vec3 se = tap(vec2(1.0, -1.0)), sw = tap(vec2(-1.0, -1.0));
        float lc = lum(c);
        float ln = lum(n), ls = lum(s), le = lum(e), lw = lum(w);
        float lne = lum(ne), lnw = lum(nw), lse = lum(se), lsw = lum(sw);
        float nHi = max(max(max(ln, ls), max(le, lw)), max(max(lne, lnw), max(lse, lsw)));
        float nLo = min(min(min(ln, ls), min(le, lw)), min(min(lne, lnw), min(lse, lsw)));
        // 严格极值：中心必须比 8 邻域全部亮出/暗出阈值（线状标线沿走向有同亮邻格，天然不触发）
        float hiPeak = lc - nHi;
        float loPeak = nLo - lc;
        float peak = max(smoothstep(uThreshold, uThreshold * 1.6, hiPeak), smoothstep(uThreshold, uThreshold * 1.6, loPeak));
        // 邻域必须平坦：纹理/渐变区域不参与，避免把细节当孤立噪点抹掉
        float bgFlat = 1.0 - smoothstep(uSpread * 0.55, uSpread, nHi - nLo);
        // 亮窗/高光保护：中心明显高于亮窗阈值的亮峰不处理
        float centerMax = max(c.r, max(c.g, c.b));
        float protectBright = smoothstep(uBright * 0.82, uBright, centerMax) * step(0.0, hiPeak);
        float a = clamp(peak * bgFlat * (1.0 - protectBright) * uStrength, 0.0, 0.5);
        vec3 tgt = (n + s + e + w) * 0.25;
        gl_FragColor = vec4(mix(c, tgt, a), 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
  });
  const fsQuad = new THREE.FullScreenQuad(material);
  const stats = {
    samples, width, height, strength: initialStrength, resolve: initialStrength > 0, msaa: true,
    sceneRT: !!rt, kind: 'zg-msaa-resolve',
  };

  class MsaaResolvePass extends THREE.Pass {
    constructor() {
      super();
      this.needsSwap = false;   // 与 RenderPass 同语义：写 readBuffer，后续 Bloom 从 readBuffer 读
      this.clear = true;
    }
    render(renderer, writeBuffer, readBuffer) {
      const oldAutoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(rt);
      if (this.clear) renderer.clear(renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil);
      renderer.render(getScene(), getCamera());
      // 离开 MSAA RT 时 three r180 已自动 resolve 到 rt.texture；切到 composer readBuffer 做选择性 resolve 写入
      renderer.setRenderTarget(readBuffer);
      material.uniforms.tDiffuse.value = rt.texture;
      fsQuad.render(renderer);
      renderer.autoClear = oldAutoClear;
    }
  }
  const pass = new MsaaResolvePass();

  function setSize(w, h) {
    w = Math.max(1, Math.floor(w)); h = Math.max(1, Math.floor(h));
    rt.setSize(w, h);
    material.uniforms.uTexel.value.set(1 / w, 1 / h);
    stats.width = w; stats.height = h;
  }
  function setStrength(v) {
    material.uniforms.uStrength.value = v;
    stats.strength = v; stats.resolve = v > 0;
  }
  function dispose() { rt.dispose(); material.dispose(); }

  return { pass, setSize, setStrength, dispose, stats, get renderTarget() { return rt; }, material };
}
