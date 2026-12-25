#!/usr/bin/env python3
"""V4.5 A7-2：CMAB v2 / CBMF v2 高度源自贡窗口匹配（只读，输出 raw_height_matches.json）。

依赖（仅本机运行，不进入 Node 构建链）：
    pip install --target <temp> pyogrio shapely numpy pyproj pandas geopandas
输出：data/raw_height_matches.json（gitignored，raw_*.json），供 tools/merge-height-sources.mjs 消费。

输入（默认从 data/ 下压缩包解压到临时目录，也可直接传已解压目录）：
    --cmab-zip data/sichuan.zip       CMAB v2 四川包（Figshare article 27992417, CC BY 4.0）
    --cbmf-rar data/raw_cbmf_sichuan.rar  CBMF v2 四川包（Zenodo 18595960, CC BY 4.0）
    --cmab-dir / --cbmf-gdb           已解压的目录 / Sichuan.gdb 路径（优先于压缩包）

匹配口径（参考 ref/shrjy/tools/chengdu/height_sources.md，自贡窗口重新标定投影偏移）：
    ① 面积过滤：轮廓面积 8–200,000 m²，Height 有限且在 (1, 400] m；
    ② 候选：与建筑轮廓相交（STRtree buffer 8 m 取候选）；
    ③ 硬条件：面积比（建筑/源）0.47–2.12、IoU ≥ 0.38、交集 ≥ 小面 62%；
    ④ 同一建筑多个候选按 (IoU, 交叠面积) 取最优，不按高度挑选；
    ⑤ OSM 显式 height/levels（hsrc=osm 且 conf≥0.75）不进入 matches（保留原标签）。
"""
import argparse
import glob
import json
import math
import os
import statistics
import subprocess
import sys
import tempfile
import zipfile

import numpy as np
import pyogrio
import shapely
from pyproj import Transformer
from shapely.geometry import Polygon
from shapely.strtree import STRtree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LON0, LAT0 = 104.805, 29.36
KX = 111320 * math.cos(math.radians(29.36))
KZ = 110540
AREA_MIN, AREA_MAX = 8.0, 200000.0
H_MIN, H_MAX = 1.0, 400.0
AREA_RATIO = (0.47, 2.12)
MIN_IOU = 0.38
MIN_FRAC = 0.62


def mkpoly(p):
    g = Polygon([(p[i], p[i + 1]) for i in range(0, len(p), 2)])
    if not g.is_valid:
        g = shapely.make_valid(g)
    return g


def geom_to_world_parts(geom):
    """lon/lat shapely (Multi)Polygon -> list of flat [x,z,...] world rings (exterior only)."""
    out = []
    if geom is None or geom.is_empty:
        return out
    gs = [geom] if geom.geom_type == 'Polygon' else list(geom.geoms) if geom.geom_type == 'MultiPolygon' else []
    for g in gs:
        if g.geom_type != 'Polygon':
            continue
        coords = np.asarray(g.exterior.coords)
        x = (coords[:, 0] - LON0) * KX
        z = (LAT0 - coords[:, 1]) * KZ
        p = []
        for xi, zi in zip(x, z):
            p.append(round(float(xi), 2))
            p.append(round(float(zi), 2))
        if len(p) >= 8:
            out.append(p)
    return out


def load_buildings(data_path):
    with open(data_path, encoding='utf-8') as f:
        data = json.load(f)
    out = []
    for b in data['buildings']:
        g = mkpoly(b['p'])
        if g is not None and not g.is_empty:
            out.append((b, g))
    return out


def extract_cmab(cmab_dir, cmab_zip):
    if cmab_dir and os.path.isdir(cmab_dir):
        return cmab_dir
    if not cmab_zip or not os.path.isfile(cmab_zip):
        sys.exit(f'CMAB 目录不存在且找不到压缩包：{cmab_zip}')
    tmp = tempfile.mkdtemp(prefix='cmab_')
    print(f'[extract] {os.path.basename(cmab_zip)} -> {tmp}', flush=True)
    with zipfile.ZipFile(cmab_zip) as zf:
        zf.extractall(tmp)
    return tmp


def extract_cbmf(cbmf_gdb, cbmf_rar):
    if cbmf_gdb and os.path.isdir(cbmf_gdb):
        return cbmf_gdb
    if cbmf_gdb and os.path.isdir(os.path.join(cbmf_gdb, 'Sichuan.gdb')):
        return os.path.join(cbmf_gdb, 'Sichuan.gdb')
    if not cbmf_rar or not os.path.isfile(cbmf_rar):
        sys.exit(f'找不到 CBMF GDB 或压缩包：{cbmf_gdb} / {cbmf_rar}')
    tmp = tempfile.mkdtemp(prefix='cbmf_')
    print(f'[extract] {os.path.basename(cbmf_rar)} -> {tmp}', flush=True)
    subprocess.run(['tar', '-xf', cbmf_rar, '-C', tmp], check=True)
    return os.path.join(tmp, 'Sichuan.gdb')


def load_cmab_world(cmab_dir):
    t3857 = Transformer.from_crs(4326, 3857, always_xy=True)
    lonmin, lonmax = LON0 - 0.12, LON0 + 0.09
    latmin, latmax = LAT0 - 0.09, LAT0 + 0.11
    xs, ys = t3857.transform([lonmin, lonmax, lonmin, lonmax], [latmin, latmin, latmax, latmax])
    bbox3857 = (min(xs), min(ys), max(xs), max(ys))
    cols = ['Height', 'Function', 'Quality']
    geoms, hs, metas = [], [], []
    used = 0
    for s in sorted(glob.glob(os.path.join(cmab_dir, '**', '*.shp'), recursive=True)):
        try:
            info = pyogrio.read_info(s)
        except Exception as e:
            print(f'[cmab] info fail {os.path.basename(s)}: {e}', flush=True)
            continue
        b = info.get('total_bounds')
        if b is None or b[2] < bbox3857[0] or b[0] > bbox3857[2] or b[3] < bbox3857[1] or b[1] > bbox3857[3]:
            continue
        try:
            df = pyogrio.read_dataframe(s, bbox=bbox3857, columns=cols, read_geometry=True).to_crs(4326)
        except Exception as e:
            print(f'[cmab] read fail {os.path.basename(s)}: {e}', flush=True)
            continue
        if len(df) == 0:
            continue
        used += 1
        for g, h, fn, q in zip(df.geometry, df['Height'], df['Function'], df['Quality']):
            if h is None or not np.isfinite(h):
                continue
            h = float(h)
            if not (H_MIN < h <= H_MAX):
                continue
            for p in geom_to_world_parts(g):
                poly = mkpoly(p)
                if poly.is_empty or poly.area < AREA_MIN or poly.area > AREA_MAX:
                    continue
                geoms.append(poly)
                hs.append(round(h, 1))
                metas.append({'fn': str(fn) if fn is not None and str(fn) != 'nan' else '',
                              'q': str(q) if q is not None and str(q) != 'nan' else ''})
    print(f'[cmab] files_used={used} polygons={len(geoms)}', flush=True)
    return geoms, hs, metas


def load_cbmf_world(gdb_path):
    lonmin, lonmax = LON0 - 0.12, LON0 + 0.09
    latmin, latmax = LAT0 - 0.09, LAT0 + 0.11
    df = pyogrio.read_dataframe(gdb_path, layer='sichuan_result',
                                bbox=(lonmin, latmin, lonmax, latmax),
                                columns=['Height'], read_geometry=True)
    geoms, hs = [], []
    for g, h in zip(df.geometry, df['Height']):
        if h is None or not np.isfinite(h):
            continue
        h = float(h)
        if not (H_MIN < h <= H_MAX):
            continue
        # GDB 为 EPSG:4326；直接按经纬度公式转世界坐标，避免整表 to_crs 开销
        for p in geom_to_world_parts(g):
            poly = mkpoly(p)
            if poly.is_empty or poly.area < AREA_MIN or poly.area > AREA_MAX:
                continue
            geoms.append(poly)
            hs.append(round(h, 1))
    print(f'[cbmf] raw_window={len(df)} polygons={len(geoms)}', flush=True)
    return geoms, hs, None


def match_source(buildings, geoms, hs, name):
    tree = STRtree(geoms)
    out = {}
    offsets = []
    for i, (b, g) in enumerate(buildings):
        best = None
        for j in tree.query(g.buffer(8)):
            s = geoms[j]
            inter = g.intersection(s).area
            if inter <= 0:
                continue
            sa, sb = g.area, s.area
            ar = sa / sb
            if ar < AREA_RATIO[0] or ar > AREA_RATIO[1]:
                continue
            iou = inter / (sa + sb - inter)
            frac = inter / min(sa, sb)
            if iou < MIN_IOU or frac < MIN_FRAC:
                continue
            if best is None or (iou, inter) > (best[1], best[2]):
                best = (j, iou, inter, ar, frac)
        if best is None:
            continue
        j, iou, inter, ar, frac = best
        out[i] = {'h': float(hs[j]), 'iou': round(float(iou), 4), 'inter': round(float(inter), 2),
                  'ar': round(float(ar), 4), 'frac': round(float(frac), 4)}
        if iou >= 0.55:
            gc, sc = g.centroid, geoms[j].centroid
            offsets.append((sc.x - gc.x, sc.y - gc.y))
    print(f'[{name}] matches={len(out)}', flush=True)
    audit = {'n': len(offsets)}
    if offsets:
        dx = [o[0] for o in offsets]
        dz = [o[1] for o in offsets]
        dist = [math.hypot(a, b) for a, b in zip(dx, dz)]
        audit.update({
            'medianDx': round(statistics.median(dx), 2), 'medianDz': round(statistics.median(dz), 2),
            'medianDist': round(statistics.median(dist), 2), 'p90Dist': round(float(np.percentile(dist, 90)), 2),
            'le2mPct': round(100 * sum(1 for d in dist if d <= 2) / len(dist), 1),
            'le5mPct': round(100 * sum(1 for d in dist if d <= 5) / len(dist), 1),
        })
    return out, audit


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', default=os.path.join(ROOT, 'data', 'game-data.json'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'data', 'raw_height_matches.json'))
    ap.add_argument('--cmab-zip', default=os.path.join(ROOT, 'data', 'sichuan.zip'))
    ap.add_argument('--cmab-dir', default='')
    ap.add_argument('--cbmf-rar', default=os.path.join(ROOT, 'data', 'raw_cbmf_sichuan.rar'))
    ap.add_argument('--cbmf-gdb', default='')
    args = ap.parse_args()

    buildings = load_buildings(args.data)
    cmab_dir = extract_cmab(args.cmab_dir, args.cmab_zip)
    gdb = extract_cbmf(args.cbmf_gdb, args.cbmf_rar)
    cg, ch, cmeta = load_cmab_world(cmab_dir)
    bg, bh, _ = load_cbmf_world(gdb)
    cm, ca = match_source(buildings, cg, ch, 'cmab')
    bm, ba = match_source(buildings, bg, bh, 'cbmf')

    matches = {}
    skipped_explicit = 0
    both = 0
    for i, (b, g) in enumerate(buildings):
        if i not in cm and i not in bm:
            continue
        if b.get('hsrc') == 'osm' and b.get('conf', 0) >= 0.75:
            skipped_explicit += 1
            continue
        key = str(b['r'])
        ent = {}
        if i in bm:
            ent['cbmf'] = bm[i]
        if i in cm:
            ent['cmab'] = cm[i]
        if 'cbmf' in ent and 'cmab' in ent:
            both += 1
        matches[key] = ent

    out = {
        'schema': 'zg-height-matches-v1',
        'generatedBy': 'tools/extract-height-sources.py',
        'sources': {
            'cmab': {'name': 'CMAB v2 (Zhang, Zhao & Long, 2025)', 'license': 'CC BY 4.0',
                     'doi': 'https://doi.org/10.6084/m9.figshare.27992417.v2'},
            'cbmf': {'name': 'CBMF v2 (Zheng et al., 2026)', 'license': 'CC BY 4.0',
                     'doi': 'https://doi.org/10.5281/zenodo.18595960'},
        },
        'rules': {'areaFilter': [AREA_MIN, AREA_MAX], 'heightRange': [H_MIN, H_MAX],
                  'areaRatio': list(AREA_RATIO), 'minIoU': MIN_IOU, 'minInterFrac': MIN_FRAC,
                  'candidateBufferM': 8},
        'audit': {
            'buildings': len(buildings),
            'cmabPolygons': len(cg), 'cbmfPolygons': len(bg),
            'cmabMatchesAll': len(cm), 'cbmfMatchesAll': len(bm),
            'bothMatchesAll': len(set(cm) & set(bm)),
            'skippedExplicitOsm': skipped_explicit,
            'matchesWritten': len(matches), 'bothWritten': both,
            'offset': {'cmab': ca, 'cbmf': ba},
        },
        'matches': matches,
    }
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f'[out] {args.out} matches={len(matches)} both={both} skippedExplicitOsm={skipped_explicit} '
          f'size={os.path.getsize(args.out)}', flush=True)
    print('[audit]', json.dumps(out['audit'], ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()