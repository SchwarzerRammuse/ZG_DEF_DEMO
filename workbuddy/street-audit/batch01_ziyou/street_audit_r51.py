import json, math, os, sys
from PIL import Image, ImageDraw, ImageFont
import numpy as np

ROOT = r'c:\Users\5900X\Desktop\GTAZG_DEMO'
OUT = os.path.join(ROOT, '.workbuddy', 'tmp', 'r51')
os.makedirs(OUT, exist_ok=True)
D = json.load(open(os.path.join(ROOT, 'zigong-game', 'data', 'game-data.json'), encoding='utf-8'))
SAT = Image.open(os.path.join(ROOT, 'refs', 'C3_L1_模范街区', '卫星_EsriWorldImagery_z18_模范街区.png')).convert('RGB')
SW, SH = SAT.size
SAT_NP = np.asarray(SAT).astype(np.float32)
LAT0, LON0 = 29.36, 104.805
M_LAT = 110540.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))
TZ, TX0, TY0 = 18, 207356, 108692
FONT = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 15)
FONT_B = ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc', 18)

def w2p(x, z):
    lat = LAT0 - z / M_LAT; lon = LON0 + x / M_LON
    n = 2 ** TZ; wx = ((lon + 180) / 360) * n * 256 - TX0 * 256
    s = math.sin(math.radians(lat))
    wy = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n * 256 - TY0 * 256
    return wx, wy

def p2w(px, py):
    n = 2 ** TZ
    lon = ((px + TX0 * 256) / (n * 256)) * 360 - 180
    yy = 0.5 - (py + TY0 * 256) / (n * 256)
    lat = math.degrees(math.atan(math.sinh(yy * 2 * math.pi)))
    return (lon - LON0) * M_LON, (LAT0 - lat) * M_LAT

def centroid(p):
    n = len(p) // 2; return (sum(p[0::2]) / n, sum(p[1::2]) / n)
def area(p):
    a = 0; n = len(p) // 2
    for i in range(n):
        j = (i - 1) % n; a += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1]
    return abs(a) / 2
def in_poly(x, z, p):
    ins = False; n = len(p) // 2
    for i in range(n):
        j = (i - 1) % n; xi, zi = p[i * 2], p[i * 2 + 1]; xj, zj = p[j * 2], p[j * 2 + 1]
        if ((zi > z) != (zj > z)) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: ins = not ins
    return ins

# 自由路中心线
way = None
for r in D['roads']:
    if r.get('n') == '自由路' and r.get('c') == 1:
        way = r; break
if way is None:
    for r in D['roads']:
        if r.get('n') == '自由路': way = r; break
pts = [(way['p'][i], way['p'][i + 1]) for i in range(0, len(way['p']) - 1, 2)]
print('自由路 way pts', len(pts), pts[:3], pts[-2:])

def dist_to_polyline(x, z):
    best = 1e9; bl = 0; acc = 0
    for i in range(len(pts) - 1):
        ax, az = pts[i]; bx, bz = pts[i + 1]; L = math.hypot(bx - ax, bz - az); L2 = L * L
        t = max(0.0, min(1.0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L2))
        d = math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t))
        if d < best: best = d; bl = acc + t * L
        acc += L
    return best, bl, acc

def roof_score(poly):
    # 在该建筑多边形外包内 0.8m 采样：绿度、亮度、暗度
    xs = poly[0::2]; zs = poly[1::2]; x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    step = 0.8; ng = nl = nd = n = 0; lum = 0.0
    z = z0
    while z <= z1:
        x = x0
        while x <= x1:
            if in_poly(x, z, poly):
                px, py = w2p(x, z); ix = int(max(0, min(SW - 1, round(px)))); iy = int(max(0, min(SH - 1, round(py))))
                r, g, b = SAT_NP[iy, ix]
                l = 0.299 * r + 0.587 * g + 0.114 * b
                n += 1; lum += l
                if g > r + 10 and g > b + 8 and g > 45: ng += 1
                if l < 52: nd += 1
            x += step
        z += step
    if n == 0: return None
    return dict(n=n, green=round(ng / n, 3), luma=round(lum / n, 1), dark=round(nd / n, 3))

# 选取沿自由路走廊建筑
cands = []
for b in D['buildings']:
    cx, cz = centroid(b['p']); d, along, total = dist_to_polyline(cx, cz)
    if d <= 48 and 320 <= cz <= 1080 and -4150 <= cx <= -3930:
        sc = roof_score(b['p'])
        cands.append(dict(r=b['r'], h=b['h'], hsrc=b['hsrc'], cx=round(cx, 1), cz=round(cz, 1), d=round(d, 1), along=round(along, 1), area=round(area(b['p']), 0), score=sc, p=b['p']))
cands.sort(key=lambda a: a['along'])
for i, c in enumerate(cands): c['idx'] = i + 1
print('corridor buildings', len(cands), 'length', round(total, 1))
sus = [c for c in cands if c['score'] and (c['score']['green'] >= 0.30 or c['score']['luma'] < 58)]
print('suspect (green>=30% or luma<58):', len(sus))
for c in sus[:25]:
    print('  ', c['idx'], c['r'], 'xy', c['cx'], c['cz'], 'along', c['along'], 'h', c['h'], c['hsrc'], 'area', c['area'], c['score'])

# 分幅出图：沿 z 从 320 到 1080，切 3 段，每段带走廊 x -4310..-3960，2.2x 放大
segments = [(320, 520), (500, 700), (680, 880), (860, 1080)]
manifest = {'street': '自由路', 'way_pts': pts, 'buildings': cands, 'sheets': []}
for si, (za, zb) in enumerate(segments):
    xa, xb = -4140, -3930
    pa = w2p(xa, za); pb = w2p(xb, zb)
    px0, py0 = int(min(pa[0], pb[0])) - 5, int(min(pa[1], pb[1])) - 5
    px1, py1 = int(max(pa[0], pb[0])) + 5, int(max(pa[1], pb[1])) + 5
    crop = SAT.crop((px0, py0, px1, py1))
    scale = 2.0
    crop = crop.resize((int(crop.width * scale), int(crop.height * scale)), Image.LANCZOS)
    dr = ImageDraw.Draw(crop, 'RGBA')
    def toimg(x, z):
        px, py = w2p(x, z); return ((px - px0) * scale, (py - py0) * scale)
    # 米制网格 20m
    gx = math.ceil(xa / 20) * 20
    while gx <= xb:
        x0, y0 = toimg(gx, za); x1, y1 = toimg(gx, zb)
        dr.line([(x0, y0), (x1, y1)], fill=(255, 255, 255, 55), width=1)
        dr.text((x0 + 2, 4), str(gx), fill=(255, 255, 255, 230), font=FONT_B)
        gx += 20
    gz = math.ceil(za / 20) * 20
    while gz <= zb:
        x0, y0 = toimg(xa, gz); x1, y1 = toimg(xb, gz)
        dr.line([(x0, y0), (x1, y1)], fill=(255, 255, 255, 55), width=1)
        dr.text((3, y0 + 1), str(gz), fill=(255, 255, 255, 230), font=FONT_B)
        gz += 20
    # 自由路中心线
    for i in range(len(pts) - 1):
        dr.line([toimg(*pts[i]), toimg(*pts[i + 1])], fill=(0, 255, 255, 200), width=2)
    for c in cands:
        if not (za - 20 <= c['cz'] <= zb + 20): continue
        xy = [toimg(c['p'][i], c['p'][i + 1]) for i in range(0, len(c['p']), 2)]
        sc = c['score'] or {}
        bad = (sc.get('green', 0) >= 0.30 or sc.get('luma', 99) < 58)
        col = (255, 60, 40, 255) if bad else (60, 200, 255, 255)
        dr.line(xy + [xy[0]], fill=col, width=2)
        cx, cy = toimg(c['cx'], c['cz'])
        txt = f"#{c['idx']} h{c['h']:.0f}"
        bb = dr.textbbox((0, 0), txt, font=FONT)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        dr.rectangle([cx - tw / 2 - 2, cy - th / 2 - 1, cx + tw / 2 + 2, cy + th / 2 + 1], fill=(0, 0, 0, 170))
        dr.text((cx - tw / 2, cy - th / 2 - 1), txt, fill=(255, 255, 255, 255) if not bad else (255, 220, 120, 255), font=FONT)
    fn = f'sheet_{si + 1}_z{za}_{zb}.png'
    crop.save(os.path.join(OUT, fn))
    manifest['sheets'].append({'file': fn, 'x0': xa, 'x1': xb, 'z0': za, 'z1': zb, 'cropPx': [px0, py0, px1, py1]})
    print('wrote', fn, crop.size)
json.dump(manifest, open(os.path.join(OUT, 'zhiyou_manifest.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
