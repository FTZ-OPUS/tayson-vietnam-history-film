#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Bake high-resolution 3D Vietnam & South China Sea relief textures (ZOOM=7 Terrarium + 1:10m Natural Earth),
12 soft territory masks (reg0..reg3.png), and a 1789 Tet Offensive Thăng Long / Ngọc Hồi / Đống Đa closeup texture (detail_hanoi.jpg).
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json, math, os, subprocess, time
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

BASE = Path(__file__).resolve().parent
ASSETS = BASE / "assets"
DATA = BASE / "data"
ASSETS.mkdir(parents=True, exist_ok=True)
DATA.mkdir(parents=True, exist_ok=True)

LON0, LON1 = 100.0, 118.5   # 18.5 deg span (Mekong/Siam -> Vietnam -> Tonkin -> Pearl River/Chaozhou)
LAT0, LAT1 = 8.0, 25.5      # 17.5 deg span (Mekong tip -> Hanoi -> Jiangping -> Guangzhou/Chaozhou)
W, H = 3700, 3500
HW, HH = 1850, 1750
RW, RH = 925, 875

def fetch(url, path: Path):
    if path.exists() and path.stat().st_size > 100:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    for i in range(4):
        try:
            data = subprocess.check_output(["curl", "-fLsS", "--max-time", "35", url])
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(data)
            tmp.replace(path)
            return path
        except Exception as e:
            if i == 3:
                raise RuntimeError(f"Failed fetching {url}: {e}")
            time.sleep(0.6 * (i + 1))

def load_geojson(name):
    local = DATA / f"{name}.geojson"
    if local.exists() and local.stat().st_size > 1000:
        return json.loads(local.read_text(encoding="utf-8"))["features"]
    url = f"https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/{name}.geojson"
    p = fetch(url, local)
    return json.loads(p.read_text(encoding="utf-8"))["features"]

def mx(lon, z):
    return (lon + 180.0) / 360.0 * 256.0 * (2 ** z)

def my(lat, z):
    latr = np.radians(lat)
    return (1.0 - np.arcsinh(np.tan(latr)) / np.pi) * 128.0 * (2 ** z)

def fetch_terrarium_grid(lon0, lon1, lat0, lat1, gw, gh, zoom):
    xa, xb = int(mx(lon0, zoom) // 256), int(mx(lon1, zoom) // 256)
    ya, yb = int(my(lat1, zoom) // 256), int(my(lat0, zoom) // 256)
    coords = [(x, y) for y in range(ya, yb + 1) for x in range(xa, xb + 1)]
    print(f"[DEM z={zoom}] downloading/loading {len(coords)} tiles (x={xa}..{xb}, y={ya}..{yb})...", flush=True)

    def get_tile(pair):
        x, y = pair
        url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{x}/{y}.png"
        p = fetch(url, DATA / "tiles" / f"{zoom}_{x}_{y}.png")
        return pair, np.asarray(Image.open(p).convert("RGB"), dtype=np.float32)

    mos = np.zeros(((yb - ya + 1) * 256, (xb - xa + 1) * 256), dtype=np.float32)
    with ThreadPoolExecutor(max_workers=16) as pool:
        for (x, y), arr in pool.map(get_tile, coords):
            elev_tile = arr[..., 0] * 256.0 + arr[..., 1] + arr[..., 2] / 256.0 - 32768.0
            mos[(y - ya) * 256:(y - ya + 1) * 256, (x - xa) * 256:(x - xa + 1) * 256] = elev_tile

    lon = lon0 + (np.arange(gw) + 0.5) / gw * (lon1 - lon0)
    lat = lat1 - (np.arange(gh) + 0.5) / gh * (lat1 - lat0)
    LON, LAT = np.meshgrid(lon, lat)
    px = mx(LON, zoom) - xa * 256.0 - 0.5
    py = my(LAT, zoom) - ya * 256.0 - 0.5
    elev = ndimage.map_coordinates(mos, [py, px], order=1, mode="nearest").astype(np.float32)
    return elev, LON, LAT

def ramp(h, stops):
    hs_ = [s[0] for s in stops]
    out = np.zeros(h.shape + (3,), np.float32)
    for c in range(3):
        out[..., c] = np.interp(h, hs_, [s[1][c] for s in stops])
    return out

def bake_main_map():
    elev, LON, LAT = fetch_terrarium_grid(LON0, LON1, LAT0, LAT1, W, H, zoom=7)
    print("Loading 1:10m Natural Earth land, lakes, rivers...", flush=True)
    land_feats = load_geojson("ne_10m_land")
    lake_feats = load_geojson("ne_10m_lakes")
    river_feats = load_geojson("ne_10m_rivers_lake_centerlines")

    SS = 2
    img = Image.new("L", (W * SS, H * SS), 0)
    dr = ImageDraw.Draw(img)

    def tp(pts):
        return [((p[0] - LON0) / (LON1 - LON0) * W * SS, (LAT1 - p[1]) / (LAT1 - LAT0) * H * SS) for p in pts]

    def ring_in_box(ring, m=2.5):
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return not (max(xs) < LON0 - m or min(xs) > LON1 + m or max(ys) < LAT0 - m or min(ys) > LAT1 + m)

    for feat, val in [(f, 255) for f in land_feats] + [(f, 0) for f in lake_feats]:
        g = feat["geometry"]
        if not g:
            continue
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for poly in polys:
            if not poly or not ring_in_box(poly[0]):
                continue
            dr.polygon(tp(poly[0]), fill=val)
            for hole in poly[1:]:
                dr.polygon(tp(hole), fill=255 - val)

    land = np.asarray(img.resize((W, H), Image.Resampling.BOX), dtype=np.float32) / 255.0
    print(f"Main land fraction: {land.mean():.3f}", flush=True)

    # Rivers
    rv = Image.new("L", (W * SS, H * SS), 0)
    rd = ImageDraw.Draw(rv)
    major_rivers = {"Mekong", "Red", "Hong", "Song Hong", "Pearl", "Xi", "Zhu", "Dong", "Han", "Da", "Lo", "Ma", "Ca", "Perfume", "Huong"}
    for f in river_feats:
        g = f["geometry"]
        if not g:
            continue
        nm = str(f.get("properties", {}).get("name", "")) + " " + str(f.get("properties", {}).get("name_en", ""))
        is_maj = any(k.lower() in nm.lower() for k in major_rivers)
        lines = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        for ln in lines:
            if len(ln) >= 2 and ring_in_box(ln):
                rd.line(tp(ln), fill=255 if is_maj else 175, width=5 if is_maj else 2)
    river = np.asarray(rv.resize((W, H), Image.Resampling.BOX), dtype=np.float32) / 255.0 * land

    # Relief shading + raymarched cast shadows + AO
    print("Baking relief lighting & cast shadows...", flush=True)
    hl = np.where(land > 0.5, np.maximum(elev, 0.0), 0.0).astype(np.float32)
    hs = ndimage.gaussian_filter(hl, 1.0)
    degpx = (LON1 - LON0) / W
    kmpx = degpx * 111.0
    EX = 7.8
    gy, gx = np.gradient(hs * EX / 1000.0 / kmpx)
    nx, ny, nz = -gx, gy, np.ones_like(gx)
    nn = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx /= nn; ny /= nn; nz /= nn
    az, alt = math.radians(315), math.radians(35)
    L = np.array([math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt)])
    lam = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0.0, 1.0)

    sh_ = np.ones_like(hs)
    hm = hs * EX / 1000.0 / kmpx
    dxs, dys = L[0], -L[1]
    tanA = math.tan(alt)
    for k in range(1, 130, 2):
        ox, oy = int(round(dxs * k)), int(round(dys * k))
        sh2 = np.roll(np.roll(hm, -oy, 0), -ox, 1)
        sh_ = np.minimum(sh_, np.clip(1.0 - (sh2 - (hm + k * tanA)) * 0.56, 0.0, 1.0))
    sh_ = ndimage.gaussian_filter(sh_, 1.2)
    ao = np.clip(1.0 + (hs - ndimage.gaussian_filter(hs, 12)) / 780.0, 0.58, 1.16)

    # Southeast Asia / South China monsoon & Annamite highland palette
    col = ramp(hl, [
        (0,    (0.28, 0.37, 0.23)),   # lush emerald-olive alluvial deltas
        (180,  (0.37, 0.42, 0.26)),   # monsoon foothills
        (600,  (0.46, 0.41, 0.29)),   # Central Highlands / Tay Son ochre-laterite plateaus
        (1350, (0.43, 0.36, 0.29)),   # Annamite Cordillera ridges
        (2200, (0.39, 0.36, 0.34)),   # Yunnan-Guizhou / Hoang Lien Son high peaks
        (3200, (0.62, 0.63, 0.65)),
    ])
    # Fertile jade-green deltas (Mekong, Red River, Pearl River)
    green = np.clip(ndimage.gaussian_filter(river, 6) * 5.2, 0.0, 1.0)[..., None] * np.clip(1.0 - hl / 900.0, 0.0, 1.0)[..., None]
    col = col * (1.0 - 0.42 * green) + np.array([0.21, 0.33, 0.19]) * (0.42 * green)

    light = (0.24 + 0.94 * lam * sh_) * ao
    landc = col * light[..., None]
    landc = landc * (1.0 - river[..., None] * 0.82) + np.array([0.10, 0.31, 0.43]) * (river[..., None] * 0.82)

    # South China Sea & Gulf of Tonkin bathymetry with shallow coastal shoals
    depth = np.clip(-elev, 0.0, 4800.0)
    dist_coast = ndimage.distance_transform_edt(land < 0.5)
    sea = ramp(depth, [
        (0,    (0.058, 0.215, 0.305)),
        (90,   (0.036, 0.135, 0.235)),
        (750,  (0.017, 0.065, 0.148)),
        (3500, (0.007, 0.026, 0.075)),
    ])
    sea *= (1.0 + 0.30 * np.exp(-dist_coast / 9.0))[..., None]

    out = landc * land[..., None] + sea * (1.0 - land[..., None])
    out = np.clip(out, 0.0, 1.0) ** (1.0 / 2.2)
    Image.fromarray((out * 255.0).astype(np.uint8)).save(ASSETS / "color.jpg", quality=94, subsampling=0)

    h2 = np.asarray(Image.fromarray(hl).resize((HW, HH), Image.Resampling.BILINEAR))
    land2 = np.asarray(Image.fromarray(land).resize((HW, HH), Image.Resampling.BILINEAR))
    q = (np.clip(h2, 0.0, 4200.0) / 4200.0 * 65535.0).astype(np.uint16)
    hp = np.stack([(q >> 8).astype(np.uint8), (q & 255).astype(np.uint8), (land2 * 255.0).astype(np.uint8)], -1)
    Image.fromarray(hp).save(ASSETS / "height.png")
    Image.fromarray((land2 * 255.0).astype(np.uint8)).save(ASSETS / "land.png")
    print("Saved color.jpg, height.png, land.png.", flush=True)

    # ---- 12 Region Masks (R0..R11) ----
    def poly_mask(polys, blur=4.2):
        im = Image.new("L", (RW, RH), 0)
        d = ImageDraw.Draw(im)
        for pts in polys:
            d.polygon([((p[0] - LON0) / (LON1 - LON0) * RW, (LAT1 - p[1]) / (LAT1 - LAT0) * RH) for p in pts], fill=255)
        return np.asarray(im.filter(ImageFilter.GaussianBlur(blur)), dtype=np.float32) / 255.0

    # R0: Tay Son Uprising Heartland (Quy Nhon, An Khe, Quang Ngai, Phu Yen, Central Highlands)
    TAYSON_CORE = [(107.7,15.3),(109.1,15.2),(109.6,13.6),(109.4,12.4),(108.0,12.3),(107.4,13.8)]
    # R1: Quang Nam - Phu Xuan (Hue) - Quang Binh (Nhat Le / Tran Ninh)
    PHUXUAN_MID = [(105.9,18.0),(106.7,17.9),(107.8,16.8),(108.7,15.9),(109.0,15.1),(107.6,15.1),(106.4,16.5)]
    # R2: Southern Gia Dinh & Mekong Delta (Nguyen Lords / Nguyen Anh base + Nha Trang/Binh Thuan)
    GIADINH_SOUTH = [(104.4,10.5),(106.0,11.8),(107.8,12.4),(109.3,12.4),(109.2,10.8),(107.2,10.1),(105.2,8.5),(104.5,9.2)]
    # R3: Thanh Hoa - Nghe An - Ha Tinh Corridor
    THANH_NGHE = [(104.6,20.4),(106.1,20.1),(106.5,18.0),(105.8,17.9),(104.5,19.1)]
    # R4: Bac Ha / Red River Delta (Thang Long, Hai Duong, Nam Dinh)
    BAC_HA_DELTA = [(105.0,21.6),(106.8,21.5),(107.2,20.8),(106.2,19.9),(104.9,20.3)]
    # R5: Northern Vietnam Highlands (Lang Son, Cao Bang, Tuyen Quang — Qing invasion route)
    VIET_NORTH_MTN = [(103.5,22.8),(106.8,22.9),(107.9,21.5),(106.8,21.3),(105.0,21.5),(103.6,21.6)]
    # R6: Qing Guangxi & Guangdong (Zhennanguan, Nanning, Lianzhou, Guangzhou, Xin'an, Chaozhou)
    QING_LINGNAN = [(105.8,25.4),(118.4,25.4),(118.4,22.8),(114.5,21.9),(110.2,20.2),(109.6,21.4),(108.0,21.5),(106.7,22.0),(105.8,23.0)]
    HAINAN_ISL = [(108.6,20.1),(111.1,20.1),(110.9,18.1),(108.6,18.2)]
    # R7: Jiangping & Gulf of Tonkin Pirate Stronghold Belt (Dongxing Jiangping, Ha Long, Bach Long Vi, Weizhou)
    JIANGPING_PIRATES = [(106.7,21.7),(109.7,21.7),(109.6,20.1),(107.0,20.4)]
    # R8: South China Sea Pirate Raiders Corridor (Leizhou, Yangjiang, Pearl River Estuary, Chaozhou coast)
    SCS_PIRATE_BELT = [(109.7,21.6),(113.2,22.4),(117.6,23.7),(117.9,22.4),(114.2,21.1),(110.8,19.6)]
    # R9: Siam & Cambodia Mekong Intervention Wing
    SIAM_WEST = [(100.1,15.5),(104.5,14.8),(105.6,11.6),(104.3,10.3),(100.1,11.5)]

    REG_POLYS = [
        [TAYSON_CORE],                                                                   # R0: 西山起义核心
        [PHUXUAN_MID],                                                                   # R1: 广南—富春—广平走廊
        [GIADINH_SOUTH],                                                                 # R2: 南方旧阮嘉定基地
        [THANH_NGHE],                                                                    # R3: 清化—义安走廊
        [BAC_HA_DELTA],                                                                  # R4: 北河升龙红河三角洲
        [VIET_NORTH_MTN],                                                                # R5: 越北谅山高平走廊
        [QING_LINGNAN, HAINAN_ISL],                                                      # R6: 大清两广与琼州
        [JIANGPING_PIRATES],                                                             # R7: 江坪及北部湾海盗巢穴带
        [SCS_PIRATE_BELT],                                                               # R8: 华南海盗粤海劫掠航带
        [SIAM_WEST],                                                                     # R9: 暹罗干涉军西翼
        [TAYSON_CORE, PHUXUAN_MID, THANH_NGHE, BAC_HA_DELTA, VIET_NORTH_MTN],            # R10: 西山朝光中极盛全境
        [GIADINH_SOUTH, TAYSON_CORE, PHUXUAN_MID, THANH_NGHE, BAC_HA_DELTA, VIET_NORTH_MTN], # R11: 1802 阮福映复国统一全境
    ]

    ms = []
    flat_polys = []
    for k, plist in enumerate(REG_POLYS):
        blur = 28.0 if k in (7, 8) else (3.0 if k == 0 else 4.2)
        ms.append(poly_mask(plist, blur=blur))
        pts_union = []
        for sub in plist:
            pts_union.extend(sub)
        flat_polys.append(pts_union)

    for j in range(4):
        im = np.stack(ms[j * 3:j * 3 + 3], -1)
        Image.fromarray((np.clip(im, 0.0, 1.0) * 255.0).astype(np.uint8)).save(ASSETS / f"reg{j}.png")
    (ASSETS / "regions.json").write_text(json.dumps(flat_polys), encoding="utf-8")
    print("Saved reg0..reg3.png and regions.json.", flush=True)

def bake_hanoi_detail():
    """Bake tactical 3D closeup texture for 1789 Tet Offensive: Thăng Long / Red River / Ngọc Hồi / Đống Đa."""
    L0, L1, B0, B1 = 105.55, 106.15, 20.72, 21.18
    DW, DH = 2304, 1766
    elev, LON, LAT = fetch_terrarium_grid(L0, L1, B0, B1, DW, DH, zoom=9)
    hs = ndimage.gaussian_filter(np.maximum(elev, 0.0), 1.4)

    degpx = (L1 - L0) / DW
    kmpx = degpx * 111.0
    EX = 6.0
    gy, gx = np.gradient(hs * EX / 1000.0 / kmpx)
    nx, ny, nz = -gx, gy, np.ones_like(gx)
    nn = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx /= nn; ny /= nn; nz /= nn
    az, alt = math.radians(312), math.radians(30)
    L = np.array([math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt)])
    lam = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0.0, 1.0)
    ao = np.clip(1.0 + (hs - ndimage.gaussian_filter(hs, 16)) / 180.0, 0.68, 1.15)

    col = ramp(hs, [
        (0,   (0.24, 0.31, 0.20)),
        (35,  (0.31, 0.36, 0.23)),
        (160, (0.39, 0.37, 0.26)),
        (550, (0.37, 0.34, 0.29)),
    ])
    lin = col * ((0.25 + 0.86 * lam) * ao)[..., None]

    # Red River Delta winter-spring paddy mosaic with organic alluvial variation
    yy, xx = np.mgrid[0:DH, 0:DW].astype(np.float32)
    warp_x = ndimage.gaussian_filter(np.sin(xx / 95.0) * np.cos(yy / 82.0), 4.0) * 18.0
    warp_y = ndimage.gaussian_filter(np.cos(xx / 78.0) * np.sin(yy / 90.0), 4.0) * 18.0
    ang = 0.26
    u = ((xx + warp_x) * math.cos(ang) + (yy + warp_y) * math.sin(ang)) / 24.0
    v = (-(xx + warp_x) * math.sin(ang) + (yy + warp_y) * math.cos(ang)) / 16.0
    cell = (np.floor(u) * 67.3 + np.floor(v) * 23.1)
    tone = (np.sin(cell) * 43758.5453) % 1.0
    macro = 0.82 + 0.36 * np.sin(xx / 180.0 + 1.2) * np.cos(yy / 150.0 + 0.5)
    edges = np.minimum(np.abs(u - np.round(u)), np.abs(v - np.round(v))) < 0.055
    fieldc = np.stack([0.18 + 0.08 * tone, 0.25 + 0.09 * tone, 0.15 + 0.05 * tone], -1) * macro[..., None]
    fieldc[edges] *= 0.72
    flat_plain = np.clip(1.0 - hs / 85.0, 0.0, 1.0)
    lin = lin * (1.0 - 0.45 * flat_plain[..., None]) + fieldc * (0.45 * flat_plain[..., None])

    def px(lon, lat):
        return ((lon - L0) / (L1 - L0) * DW, (B1 - lat) / (B1 - B0) * DH)

    # Red River (Sông Hồng), Đuống River, Tô Lịch River & West Lake (Hồ Tây)
    riv = Image.new("L", (DW, DH), 0)
    rd = ImageDraw.Draw(riv)
    red_river = [
        (105.56, 21.15), (105.68, 21.12), (105.78, 21.095), (105.845, 21.065),
        (105.862, 21.036), (105.880, 21.000), (105.910, 20.945), (105.935, 20.880),
        (105.955, 20.800), (106.01, 20.73)
    ]
    duong_river = [(105.855, 21.062), (105.94, 21.072), (106.06, 21.060), (106.14, 21.052)]
    tolich_river = [(105.832, 21.045), (105.815, 21.015), (105.828, 20.965), (105.855, 20.915)]
    rd.line([px(*p) for p in red_river], fill=255, width=28, joint="curve")
    rd.line([px(*p) for p in duong_river], fill=230, width=13, joint="curve")
    rd.line([px(*p) for p in tolich_river], fill=190, width=6, joint="curve")
    # West Lake (Hồ Tây) & Ink Marsh (Đầm Mực)
    hotay = [(105.812, 21.068), (105.838, 21.072), (105.842, 21.046), (105.818, 21.043)]
    rd.polygon([px(*p) for p in hotay], fill=245)
    dammuc = [(105.828, 20.958), (105.846, 20.960), (105.848, 20.945), (105.829, 20.943)]
    rd.polygon([px(*p) for p in dammuc], fill=210)

    rv = np.asarray(riv, dtype=np.float32) / 255.0
    rv = ndimage.gaussian_filter(rv, 1.0)
    water = np.array([0.045, 0.145, 0.215])
    lin = lin * (1.0 - rv[..., None] * 0.92) + water * (rv[..., None] * 0.92)

    # Southern Mandarin Road (Ha Hoi -> Ngoc Hoi -> Dong Da -> Thang Long) & Pontoon Bridge -> Gia Lam
    roads = Image.new("L", (DW, DH), 0)
    rdd = ImageDraw.Draw(roads)
    for rpts in [
        [(105.872, 20.73), (105.865, 20.825), (105.852, 20.915), (105.840, 20.968), (105.825, 21.006), (105.840, 21.032)],
        [(105.74, 20.89), (105.785, 20.96), (105.825, 21.006)], # Tay Son West Flank (Admiral Dang Tien Dong -> Dong Da!)
        [(105.845, 21.036), (105.878, 21.039), (105.93, 21.08), (106.04, 21.16)], # Pontoon bridge -> Gia Lam -> Bac Ninh retreat
    ]:
        rdd.line([px(*p) for p in rpts], fill=215, width=5)
    rm = np.asarray(roads, dtype=np.float32) / 255.0
    lin = lin * (1.0 - rm[..., None] * 0.58) + np.array([0.60, 0.51, 0.37]) * (rm[..., None] * 0.58)

    # Thăng Long Imperial Citadel (105.840, 21.035) + Ngọc Hồi Fort (105.852, 20.915) + Đống Đa Fort (105.825, 21.006) + Hà Hồi (105.865, 20.825)
    citadel_ring = [
        (105.826, 21.043), (105.854, 21.044), (105.856, 21.024), (105.827, 21.023)
    ]
    city = Image.new("L", (DW, DH), 0)
    cd = ImageDraw.Draw(city)
    cd.polygon([px(*p) for p in citadel_ring], fill=255)
    cm = np.asarray(city, dtype=np.float32) / 255.0
    blk = ((np.sin(np.floor(xx / 6.0) * 12.9 + np.floor(yy / 6.0) * 78.2) * 43758.5) % 1.0)
    cityc = np.array([0.54, 0.34, 0.22]) * (0.75 + 0.45 * blk[..., None])
    lin = lin * (1.0 - cm[..., None] * 0.88) + cityc * (cm[..., None] * 0.88)

    wall = Image.new("L", (DW, DH), 0)
    wd = ImageDraw.Draw(wall)
    wd.line([px(*p) for p in citadel_ring + [citadel_ring[0]]], fill=255, width=8)
    for fx, fy, r in [(105.852, 20.915, 20), (105.825, 21.006, 16), (105.865, 20.825, 14), (105.888, 21.044, 15)]:
        cxp, cyp = px(fx, fy)
        wd.polygon([(cxp-r, cyp-r), (cxp+r, cyp-r), (cxp+r, cyp+r), (cxp-r, cyp+r)], outline=255, fill=140, width=5)
    # Red River Pontoon Bridge planks
    p1, p2 = px(105.854, 21.036), px(105.873, 21.038)
    wd.line([p1, p2], fill=255, width=7)

    wm = np.asarray(wall, dtype=np.float32) / 255.0
    lin = lin * (1.0 - wm[..., None] * 0.85) + np.array([0.82, 0.70, 0.50]) * (wm[..., None] * 0.85)

    out = np.clip(lin, 0.0, 1.0) ** (1.0 / 2.2)
    Image.fromarray((out * 255.0).astype(np.uint8)).save(ASSETS / "detail_hanoi.jpg", quality=93, subsampling=0)

    CW, CH = 1536, 1178
    hc = np.asarray(Image.fromarray(np.maximum(elev, 0.0)).resize((CW, CH), Image.Resampling.BILINEAR))
    qc = (np.clip(hc, 0.0, 1800.0) / 1800.0 * 65535.0).astype(np.uint16)
    hpc = np.stack([(qc >> 8).astype(np.uint8), (qc & 255).astype(np.uint8), np.full_like(qc, 255, dtype=np.uint8)], -1)
    Image.fromarray(hpc).save(ASSETS / "height_hanoi.png")
    print("Saved detail_hanoi.jpg and height_hanoi.png.", flush=True)

if __name__ == "__main__":
    bake_main_map()
    bake_hanoi_detail()
    print("ALL TAY SON MAP BAKING COMPLETE!", flush=True)
