// V4.5 B5：着色器预热（并行 KHR_parallel_shader_compile → 无扩展时分帧编译）
// 设计约束（R17/R30）：
//   1) 探测扩展只用 renderer.extensions.has()，不用 get()（避免不支持时控制台 warn）；
//   2) 扩展不可用时立刻降级为「分帧预热」：把场景对象按批切开，每批通过 renderer.compile 编译，批间让出事件循环；
//   3) 只预热主场景材质（不含阴影深度材质），不修改任何几何/材质/可见性；统计写入 window.__zgWarmup 供探针验收。
// URL 调试：?warm=auto（默认）| parallel（强制，缺扩展自动降级）| frame（强制分帧）| off（关闭）

export function createShaderWarmup({ getRenderer, getScene, getCamera, modeArg = 'auto', batchSize = 64, timeoutMs = 15000 }) {
  const PARALLEL_EXT = 'KHR_parallel_shader_compile';
  function hasParallelExtension() {
    try {
      const renderer = getRenderer();
      return !!(renderer.extensions && typeof renderer.extensions.has === 'function' && renderer.extensions.has(PARALLEL_EXT));
    }
    catch (e) { return false; }
  }
  function programCount() {
    const p = getRenderer().info && getRenderer().info.programs;
    return p && typeof p.length === 'number' ? p.length : 0;
  }
  function collectObjects() {
    const scene = getScene(), list = [];
    const mats = new Set();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material) return;
      list.push(o);
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) if (m) mats.add(m);
    });
    return { list, materials: mats.size };
  }
  const yieldFrame = () => new Promise((r) => setTimeout(r, 0));

  async function runFrame(objects, onProgress) {
    const renderer = getRenderer(), scene = getScene(), camera = getCamera();
    const total = objects.length;
    const batches = Math.max(1, Math.ceil(total / Math.max(1, batchSize)));
    let done = 0;
    for (let b = 0; b < batches; b++) {
      const batch = objects.slice(b * batchSize, (b + 1) * batchSize);
      const ownTraverse = Object.prototype.hasOwnProperty.call(scene, 'traverse');
      const origTraverse = scene.traverse;
      // 只让 renderer.compile 遍历这一批对象；灯光仍由 compile 内部的 traverseVisible（原方法）收集。
      scene.traverse = function (cb) { for (let i = 0; i < batch.length; i++) cb(batch[i]); };
      try { renderer.compile(scene, camera); }
      finally {
        if (ownTraverse) scene.traverse = origTraverse; else delete scene.traverse;
      }
      done += batch.length;
      if (typeof onProgress === 'function') onProgress(done / Math.max(1, total), b + 1, batches);
      // 最后一批不必再让出；中间批次让出事件循环，让加载条能刷新、主线程不长时间独占。
      if (b + 1 < batches) await yieldFrame();
    }
    return { batches };
  }

  async function run(onProgress) {
    const renderer = getRenderer(), scene = getScene(), camera = getCamera();
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const requested = String(modeArg || 'auto').toLowerCase();
    const hasParallel = hasParallelExtension();
    const canAsync = hasParallel && typeof renderer.compileAsync === 'function';
    let mode = 'auto', fallback = '';
    if (requested === 'off') mode = 'off';
    else if (requested === 'frame') mode = 'frame';
    else if (requested === 'parallel') { mode = canAsync ? 'parallel' : 'frame'; fallback = canAsync ? '' : (hasParallel ? 'no-compileAsync' : 'no-parallel-extension'); }
    else if (requested === 'auto') { mode = canAsync ? 'parallel' : 'frame'; fallback = canAsync ? '' : (hasParallel ? 'no-compileAsync' : 'no-parallel-extension'); }
    else { mode = canAsync ? 'parallel' : 'frame'; fallback = 'unknown-mode:' + requested; }

    const { list, materials } = collectObjects();
    const stats = {
      requested, mode: mode === 'off' ? 'off' : mode, fallback,
      hasParallel, compileAsync: typeof renderer.compileAsync === 'function', extension: PARALLEL_EXT,
      objects: list.length, materials, programsBefore: programCount(), programsAfter: 0,
      batches: 0, ms: 0, timedOut: false, error: '',
    };
    if (mode === 'off') {
      stats.programsAfter = stats.programsBefore;
      stats.ms = Math.round((((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0) * 10) / 10;
      return stats;
    }
    try {
      if (mode === 'parallel') {
        if (typeof onProgress === 'function') onProgress(0, 0, 0);
        let timer = null;
        const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), timeoutMs); });
        const r = await Promise.race([renderer.compileAsync(scene, camera).then(() => 'done'), timeout]);
        if (timer) clearTimeout(timer);
        stats.timedOut = r === 'timeout';
        stats.batches = 1;
        if (typeof onProgress === 'function') onProgress(1, 1, 1);
      } else {
        const r = await runFrame(list, onProgress);
        stats.batches = r.batches;
      }
    } catch (e) {
      stats.error = String(e && e.message ? e.message : e);
      console.warn('[zg-warmup] 着色器预热失败（已忽略，继续启动）：', e);
    }
    stats.programsAfter = programCount();
    const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    stats.ms = Math.round((t1 - t0) * 10) / 10;
    return stats;
  }

  return { run, hasParallelExtension, collectObjects };
}
