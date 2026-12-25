// 模范街区边界确认图：把 data/game-data.json 里与示范街区相关的要素画成俯视示意图，
// 叠加拟定边界（圆）与地标，用于人工确认「红圈」到底覆盖哪一块。
// 用法：node tools/district-map.mjs [--cx -3650] [--cz 830] [--r 520] [--out district_v40_proposed.png]
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const CX = +arg('--cx', MODEL_DISTRICT.cx), CZ = +arg('--cz', MODEL_DISTRICT.cz), R = +arg('--r', MODEL_DISTRICT.r);
const OUT = path.join(root, arg('--out', 'district_v40_proposed.png'));
const MARGIN = 160, SIZE = 1100;

const d = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
const x0 = CX - R - MARGIN, x1 = CX + R + MARGIN, z0 = CZ - R - MARGIN, z1 = CZ + R + MARGIN;
const inBox = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
const hit = (p) => { for (let i = 0; i < p.length; i += 2) if (inBox(p[i], p[i + 1])) return true; return false; };
const pick = (arr) => arr.filter((f) => hit(f.p));
const data = {
  roads: pick(d.roads), rails: pick(d.rails), water: pick(d.water), waters: pick(d.waters),
  parks: pick(d.parks), greens: pick(d.greens), forests: pick(d.forests), buildings: pick(d.buildings),
  lms: [
    { id: 'caideng', name: '彩灯公园', x: -3772, z: 451, r: 110 },
    { id: 'cldmuseum', name: '中国彩灯博物馆', x: -3759, z: 623, r: 56 },
    { id: 'zilaostreet', name: '自流井老街', x: -3560, z: 800, r: 48 },
    { id: 'salt', name: '盐业历史博物馆', x: -3559, z: 911, r: 74 },
    { id: 'wangyemiao', name: '王爷庙', x: -3625, z: 1198, r: 58 },
    { id: 'laoyan', name: '老盐场1957', x: -2846, z: -1418, r: 88 },
    { id: 'ziliujing', name: '自流井区政府', x: -2952, z: 2194, r: 78 },
  ].filter((l) => inBox(l.x, l.z)),
};

const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#0f1418">
<canvas id="c" width="${SIZE}" height="${SIZE}"></canvas>
<script>
const D=${JSON.stringify(data)}, CX=${CX}, CZ=${CZ}, R=${R}, X0=${x0}, Z0=${z0}, W=${x1 - x0}, H=${z1 - z0}, S=${SIZE};
const c=document.getElementById('c').getContext('2d');
const px=x=>(x-X0)/W*S, pz=z=>(z-Z0)/H*S, sc=S/W;
c.fillStyle='#12181d';c.fillRect(0,0,S,S);
const poly=(p,fill,stroke)=>{c.beginPath();for(let i=0;i<p.length;i+=2){const X=px(p[i]),Z=pz(p[i+1]);i?c.lineTo(X,Z):c.moveTo(X,Z);}c.closePath();if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=1;c.stroke();}};
const line=(p,color,w,dash)=>{c.beginPath();for(let i=0;i<p.length;i+=2){const X=px(p[i]),Z=pz(p[i+1]);i?c.lineTo(X,Z):c.moveTo(X,Z);}c.strokeStyle=color;c.lineWidth=w;c.setLineDash(dash||[]);c.stroke();c.setLineDash([]);};
D.forests.forEach(f=>poly(f.p,'#1f3a24'));
D.parks.forEach(f=>poly(f.p,'#28502f'));
D.greens.forEach(f=>poly(f.p,'#2f6237'));
D.water.forEach(f=>poly(f.p,'#1d4f7a','#2b6ea0'));
D.waters.forEach(f=>line(f.p,'#1d4f7a',Math.max(2,(f.w||20)*sc)));
D.rails.forEach(f=>line(f.p,'#8a8f96',1.5,[5,4]));
const RW={0:5,1:3.2,2:2.2,3:1.6};
D.roads.forEach(r=>line(r.p,r.c===0?'#f2c14e':'#c9d1d9',RW[r.c]||1.6));
D.buildings.forEach(b=>poly(b.p,'#c9743a','#7a3f1c'));
D.lms.forEach(l=>{c.beginPath();c.arc(px(l.x),pz(l.z),Math.max(4,l.r*sc),0,7);c.strokeStyle='#ffd166';c.lineWidth=1.5;c.stroke();
 c.beginPath();c.arc(px(l.x),pz(l.z),4,0,7);c.fillStyle='#ffd166';c.fill();
 c.font='bold 14px "Microsoft YaHei",sans-serif';c.fillStyle='#ffe9a8';c.fillText(l.name,px(l.x)+8,pz(l.z)-8);});
c.beginPath();c.arc(px(CX),pz(CZ),R*sc,0,7);c.strokeStyle='#ff3b30';c.lineWidth=3;c.stroke();
c.strokeStyle='rgba(255,255,255,.07)';c.lineWidth=1;
for(let g=Math.ceil(X0/200)*200;g<X1;g+=200){c.beginPath();c.moveTo(px(g),0);c.lineTo(px(g),S);c.stroke();}
for(let g=Math.ceil(Z0/200)*200;g<Z1;g+=200){c.beginPath();c.moveTo(0,pz(g));c.lineTo(S,pz(g));c.stroke();}
c.fillStyle='#e6edf3';c.font='bold 17px "Microsoft YaHei",sans-serif';
c.fillText('模范街区拟定边界（MODEL_DISTRICT）  圆心 ('+CX+', '+CZ+')  R='+R+' m  面积 '+(Math.PI*R*R/1e6).toFixed(2)+' km²',14,26);
c.font='13px "Microsoft YaHei",sans-serif';
c.fillText('建筑 '+D.buildings.length+' 栋（全部落在窗口内）· 道路 '+D.roads.length+' 条 · 网格 200 m · 上方为北（z 增大向南）',14,48);
c.fillStyle='#ff3b30';c.fillRect(14,S-30,26,4);c.fillStyle='#e6edf3';c.fillText('拟定边界',46,S-24);
c.fillStyle='#c9743a';c.fillRect(120,S-34,12,12);c.fillStyle='#e6edf3';c.fillText('建筑',138,S-24);
c.fillStyle='#28502f';c.fillRect(186,S-34,12,12);c.fillStyle='#e6edf3';c.fillText('公园/绿地/林地',204,S-24);
c.fillStyle='#1d4f7a';c.fillRect(322,S-34,12,12);c.fillStyle='#e6edf3';c.fillText('水',340,S-24);
c.fillStyle='#f2c14e';c.fillRect(376,S-34,12,12);c.fillStyle='#e6edf3';c.fillText('主路',394,S-24);
</script></body>`;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new', args: ['--hide-scrollbars', '--force-device-scale-factor=1'],
});
const page = await browser.newPage();
await page.setViewport({ width: SIZE, height: SIZE });
await page.setContent(html, { waitUntil: 'load' });
await page.screenshot({ path: OUT });
await browser.close();
console.log('已输出', OUT, '| 建筑', data.buildings.length, '道路', data.roads.length);
