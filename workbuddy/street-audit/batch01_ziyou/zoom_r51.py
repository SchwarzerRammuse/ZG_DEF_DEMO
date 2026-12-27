import json, math, os
from PIL import Image, ImageDraw, ImageFont
ROOT = r'c:\Users\5900X\Desktop\GTAZG_DEMO'; OUT = os.path.join(ROOT, '.workbuddy', 'tmp', 'r51')
m = json.load(open(os.path.join(OUT, 'zhiyou_manifest.json'), encoding='utf-8'))
cands = json.load(open(os.path.join(OUT, 'ziyou_overture_cands.json'), encoding='utf-8'))
SAT = Image.open(os.path.join(ROOT, 'refs', 'C3_L1_模范街区', '卫星_EsriWorldImagery_z18_模范街区.png')).convert('RGB')
LAT0, LON0 = 29.36, 104.805; M_LAT = 110540.0; M_LON = 111320.0 * math.cos(math.radians(LAT0)); TZ, TX0, TY0 = 18, 207356, 108692
F = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 15); FB = ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc', 17)
def w2p(x, z):
    lat = LAT0 - z / M_LAT; lon = LON0 + x / M_LON; n = 2 ** TZ; s = math.sin(math.radians(lat))
    return ((lon + 180) / 360) * n * 256 - TX0 * 256, (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n * 256 - TY0 * 256
def ctr(p):
    n = len(p) // 2; return (sum(p[0::2]) / n, sum(p[1::2]) / n)
sus = [b for b in m['buildings'] if b['idx'] in (2, 5, 8, 17, 22, 26, 38, 39, 44, 48, 50, 53, 57, 60, 62)]
ov1 = [c for c in cands if c['rid'] == 1700031215][0]
items = [(b['idx'], 'B', ctr(b['p']), b['p'], f"#{b['idx']} h{b['h']} {b['hsrc']} g{b['score']['green']:.2f} L{b['score']['luma']:.0f}") for b in sus]
items.append(('O1', 'O', ctr(ov1['p']), ov1['p'], f"O1 a{ov1['area']} g{ov1['score']['green']:.2f} L{ov1['score']['luma']:.0f}"))
# 4x3 拼图：每格裁 64m×64m、放大到 420×420
cw, ch = 64, 64; S = 420; cols = 4; rows = math.ceil(len(items) / cols)
sheet = Image.new('RGB', (cols * S, rows * (S + 26)), (20, 20, 24)); dr = ImageDraw.Draw(sheet, 'RGBA')
for k, (idx, typ, c, poly, label) in enumerate(items):
    cx, cz = c; xa, xb, za, zb = cx - cw / 2, cx + cw / 2, cz - ch / 2, cz + ch / 2
    pa = w2p(xa, za); pb = w2p(xb, zb); px0, py0 = int(min(pa[0], pb[0])), int(min(pa[1], pb[1])); px1, py1 = int(max(pa[0], pb[0])), int(max(pa[1], pb[1]))
    crop = SAT.crop((px0, py0, px1, py1)).resize((S, S), Image.LANCZOS)
    ox, oy = (k % cols) * S, (k // cols) * (S + 26)
    sheet.paste(crop, (ox, oy))
    def tm(x, z):
        px, py = w2p(x, z); return (ox + (px - px0) / (px1 - px0) * S, oy + (py - py0) / (py1 - py0) * S)
    xy = [tm(poly[i], poly[i + 1]) for i in range(0, len(poly), 2)]
    dr.line(xy + [xy[0]], fill=(255, 165, 0, 255) if typ == 'O' else (255, 60, 40, 255), width=2)
    # 20m 网格与标注
    gx = math.ceil(xa / 20) * 20
    while gx < xb:
        x0, y0 = tm(gx, za); x1, y1 = tm(gx, zb); dr.line([(x0, y0), (x1, y1)], fill=(255, 255, 255, 55), width=1)
        dr.text((x0 + 2, oy + 2), str(gx), fill=(255, 255, 255, 230), font=F)
        gx += 20
    gz = math.ceil(za / 20) * 20
    while gz < zb:
        x0, y0 = tm(xa, gz); x1, y1 = tm(xb, gz); dr.line([(x0, y0), (x1, y1)], fill=(255, 255, 255, 55), width=1)
        dr.text((ox + 2, y0 + 1), str(gz), fill=(255, 255, 255, 230), font=F)
        gz += 20
    dr.rectangle([ox, oy + S, ox + S, oy + S + 26], fill=(15, 15, 18, 255))
    dr.text((ox + 5, oy + S + 3), label, fill=(255, 235, 170, 255), font=FB)
sheet.save(os.path.join(OUT, 'zoom_suspects.png'))
print('zoomed', len(items), sheet.size)
