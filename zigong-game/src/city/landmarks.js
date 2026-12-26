// V4.0 A1 模块拆分 · city/landmarks：15 处地标程序化建模（按片区拆分为 5 个 mixin，单文件均 ≤800 行）
// 主城 8 处（main1：彩灯公园…老盐场）+ 主城 4 处（main2：区政府…自流井老街）+ 贡井构件/贡井老街（gongjing-parts / gongjing）+ 张家花园/艾叶（east）
import { createMain1 } from './landmarks-main1.js';
import { createMain2 } from './landmarks-main2.js';
import { createGongjingParts } from './landmarks-gongjing-parts.js';
import { createGongjing } from './landmarks-gongjing.js';
import { createEast } from './landmarks-east.js';
import { createCaidengPark } from './caideng-park.js';
import { createHospital } from './landmark-hospital.js';

export function createLandmarks(ctx) {
  const parts = createGongjingParts(ctx);
  const a = createMain1(ctx);
  const b = createMain2(ctx, parts);
  const c = createGongjing(ctx, parts);
  const d = createEast(ctx, parts);
  const e = createCaidengPark(ctx);
  const f = createHospital(ctx);
  return { ...a, ...b, ...c, ...d, ...e, ...f };
}
