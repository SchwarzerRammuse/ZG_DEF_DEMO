import json, math, os
from PIL import Image, ImageDraw, ImageFont
import numpy as np
ROOT = r'c:\Users\5900X\Desktop\GTAZG_DEMO'
OUT = os.path.join(ROOT, '.workbuddy', 'tmp', 'r51')
D = json.load(open(os.path.join(ROOT, 'zigong-game', 'data', 'game-data.json'), encoding='utf-8'))
RAW = json.load(open(os.path.join(ROOT, 'zigong-game', 'data', 'raw_overture_zigong.json'), encoding='utf-8'))['buildings']
SAT = Image.open(os.path.join(ROOT, 'refs', 'C3_L1_模范街区', '卫星_EsriWorldImagery_z18_模范街区.png')).convert('RGB')
SAT_NP = np.asarray(SAT).astype(np.float32)
LAT0, LON0 = 29.36, 104.805; M_LAT = 110540.0; M_LON = 111320.0 * math.cos(math.radians(LAT0)); TZ, TX0, TY0 = 18, 207356, 108692
FONT = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 14); FONT_B = ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc', 17)
def w2p(x, z):
    lat = LAT0 - z / M_LAT; lon = LON0 + x / M_LON; n = 2 ** TZ
    s = math.sin(math.radians(lat))
    return ((lon + 180) / 360) * n * 256 - TX0 * 256, (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n * 256 - TY0 * 256
def centroid(p):
    n = len(p) // 2; return (sum(p[0::2]) / n, sum(p[1::2]) / n)
def area(p):
    a = 0; n = len(p) // 2
    for i in range(n):
        j = (i - 1) % n; a += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1]
    return abs(a) / 2
def bbox(p):
    xs = p[0::2]; zs = p[1::2]; return min(xs), min(zs), max(xs), max(zs)
def in_poly(x, z, p):
    ins = False; n = len(p) // 2
    for i in range(n):
        j = (i - 1) % n; xi, zi = p[i * 2], p[i * 2 + 1]; xj, zj = p[j * 2], p[j * 2 + 1]
        if ((zi > z) != (zj > z)) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: ins = not ins
    return ins
way = next(r for r in D['roads'] if r.get('n') == '自由路' and r.get('c') == 1)
pts = [(way['p'][i], way['p'][i + 1]) for i in range(0, len(way['p']) - 1, 2)]
def dist_pl(x, z):
    best = 1e9
    for i in range(len(pts) - 1):
        ax, az = pts[i]; bx, bz = pts[i + 1]; L2 = (bx - ax) ** 2 + (bz - az) ** 2
        t = max(0, min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L2))
        best = min(best, math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t)))
    return best
exist = []
for b in D['buildings']:
    c = centroid(b['p']); d = dist_pl(*c)
    if d <= 70 and 300 <= c[1] <= 1100 and -4180 <= c[0] <= -3900:
        exist.append((b['r'], b['p'], bbox(b['p']), c))
def overlaps(p, bb):
    x0, z0, x1, z1 = bb
    for r, q, qb, qc in exist:
        if qb[2] < x0 or qb[0] > x1 or qb[3] < z0 or qb[1] > z1: continue
        # bbox 重叠：进一步用顶点互含近似
        for i in range(0, len(p), 2):
            if in_poly(p[i], p[i + 1], q): return True
        for i in range(0, len(q), 2):
            if in_poly(q[i], q[i + 1], p): return True
    return False
def roof_score(p):
    x0, z0, x1, z1 = bbox(p); step = 0.9; ng = nl = nd = n = 0; lum = 0.0
    z = z0
    while z <= z1:
        x = x0
        while x <= x1:
            if in_poly(x, z, p):
                px, py = w2p(x, z); ix = int(max(0, min(SAT.width - 1, round(px)))); iy = int(max(0, min(SAT.height - 1, round(py))))
                r, g, b = SAT_NP[iy, ix]; l = 0.299 * r + 0.587 * g + 0.114 * b
                n += 1; lum += l
                if g > r + 10 and g > b + 8 and g > 45: ng += 1
                if l < 52: nd += 1
            x += step
        z += step
    return dict(n=n, green=round(ng / n, 3) if n else 1, luma=round(lum / n, 1) if n else 0, dark=round(nd / n, 3) if n else 1) if n else None
cands = []
for i, o in enumerate(RAW):
    p = o['p']; c = centroid(p); a = area(p); d, = (dist_pl(*c),)
    if d > 48 or not (320 <= c[1] <= 1080) or not (-4150 <= c[0] <= -3930): continue
    if a < 25: continue
    bb = bbox(p)
    if overlaps(p, bb): continue
    sc = roof_score(p)
    if sc['green'] > 0.35 or sc['luma'] < 50: continue
    cands.append(dict(i=i, rid=1700000000 + i, cx=round(c[0], 1), cz=round(c[1], 1), area=round(a), score=sc, p=p))
cands.sort(key=lambda c: c['cz'])
for k, c in enumerate(cands): c['idx'] = k + 1
print('overture corridor candidates', len(cands))
for c in cands: print(' ', c['idx'], c['rid'], c['cx'], c['cz'], 'area', c['area'], c['score'])
json.dump(cands, open(os.path.join(OUT, 'ziyou_overture_cands.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
# 出叠加图（只画 Overture 候选，底图裁切同 4 段，x -4150..-3930）
def toimg(x, z, px0, py0, scale):
    px, py = w2p(x, z); return ((px - px0) * scale, (py - py0) * scale)
for si, (za, zb) in enumerate([(320, 520), (500, 700), (680, 880), (860, 1080)]):
    xa, xb = -4150, -3930
    pa = w2p(xa, za); pb = w2p(xb, zb); px0, py0 = int(min(pa[0], pb[0])) - 4, int(min(pa[1], pb[1])) - 4; px1, py1 = int(max(pa[0], pb[0])) + 4, int(max(pa[1], pb[1])) + 4
    crop = SAT.crop((px0, py0, px1, py1)); sc0 = 2.2
    crop = crop.resize((int(crop.width * sc0), int(crop.height * sc0)), Image.LANCZOS); dr = ImageDraw.Draw(crop, 'RGBA')
    gx = math.ceil(xa / 20) * 20
    while gx <= xb:
        x0, y0 = toimg(gx, za, px0, py0, sc0); x1, y1 = toimg(gx, zb, px0, py0, sc0); dr.line([(x0, y0), (x1, y1)], fill=(255, 255, 255, 48), width=1); dr.text((x0 + 2, 3), str(gx), fill=(255, 255, 255, 235), font=FONT_B); gx += 20
    gz = math.ceil(za / 20) * 20
    while gz <= zb:
        x0, y0 = toimg(xa, gz, px0, py0, sc0); x1, y1 = toimg(xb, gz, px0, py0, sc0); dr.line([(x0, y0), (x1, y1)], fill=(255, 255, 255, 48), width=1); dr.text((3, y0 + 1), str(gz), fill=(255, 255, 255, 235), font=FONT_B); gz += 20
    for i in range(len(pts) - 1): dr.line([toimg(*pts[i], px0, py0, sc0), toimg(*pts[i + 1], px0, py0, sc0)], fill=(0, 255, 255, 200), width=2)
    for c in cands:
        if not (za - 20 <= c['cz'] <= zb + 20): continue
        xy = [toimg(c['p'][i], c['p'][i + 1], px0, py0, sc0) for i in range(0, len(c['p']), 2)]
        dr.line(xy + [xy[0]], fill=(255, 165, 0, 255), width=2)
        cx, cy = toimg(c['cx'], c['cz'], px0, py0, sc0); txt = f"O{c['idx']} a{c['area']}"
        bb = dr.textbbox((0, 0), txt, font=FONT); tw, th = bb[2] - bb[0], bb[3] - bb[1]
        dr.rectangle([cx - tw / 2 - 2, cy - th / 2 - 1, cx + tw / 2 + 2, cy + th / 2 + 1], fill=(30, 20, 0, 190)); dr.text((cx - tw / 2, cy - th / 2 - 1), txt, fill=(255, 225, 140, 255), font=FONT)
    crop.save(os.path.join(OUT, f'ov_sheet_{si + 1}_z{za}_{zb}.png'))
