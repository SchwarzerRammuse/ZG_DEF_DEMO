// V4.0 A1 模块拆分 · render/materials：自定义 Shader 材质工厂（依赖注入 THREE）
export function createMaterials({ THREE }) {
  function makeWaterMaterial() {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.93, side: THREE.DoubleSide, forceSinglePass: true });   // r180 透明双面默认分两 pass；锁定 r128 单 pass 口径
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = 'uniform float uTime;\nvarying vec3 vWPos;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        float t = uTime;
        float w1 = sin(vWPos.x * 0.21 + t * 1.1) + sin(vWPos.z * 0.17 - t * 0.8);
        float w2 = sin((vWPos.x + vWPos.z) * 0.085 + t * 0.55) + sin((vWPos.x - vWPos.z) * 0.31 - t * 1.6);
        float spark = smoothstep(1.15, 2.55, w1 + w2 * 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.80, 0.90), 0.16 + 0.52 * spark);
      }`);
      m.userData.shader = shader;
    };
    return m;
  }

  return { makeWaterMaterial };
}
