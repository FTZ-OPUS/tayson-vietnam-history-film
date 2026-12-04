#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generate all 9 historical character portraits (3:4) + 6 widescreen battle/elegy backgrounds (16:9)
for the Tay Son Dynasty film, cut portraits to *_cut2.png with rembg (isnet-general-use),
create 256x256 head-and-shoulders *_pin.jpg for 3D map tokens, and save img/prompts.json.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
import json, os, ssl, time, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image

BASE = Path(__file__).resolve().parent
IMG = BASE / "img"
IMG.mkdir(parents=True, exist_ok=True)

IMG_API_URL = os.environ.get("IMG_API_URL", "https://api.openai.com/v1/images/generations")
IMG_API_KEY = os.environ.get("IMG_API_KEY", "")
IMG_MODEL   = os.environ.get("IMG_MODEL", "agnes-image-2.5-flash")

PORTRAITS = [
    ("nguyen_hue", "Cinematic photorealistic historical portrait of Emperor Quang Trung Nguyen Hue of Vietnam in 1789 at age 35, charismatic fierce Vietnamese warrior emperor, resolute piercing eyes, gunpowder soot smudge on cheek, wearing ornate crimson-and-gold 18th-century Vietnamese Tay Son lamellar battle armor with embossed bronze dragon chestplate, crimson cloth martial turban headband, gripping a gilded Vietnamese broadsword hilt, 3/4 standing pose from thighs up, plain solid dark charcoal studio background #14161a for clean cutout, dramatic warm firelight and cold rim light, historical war movie still, 3:4 portrait, no text, no watermark"),
    ("tap_dinh", "Cinematic photorealistic historical portrait of Tap Dinh (Li Aji) in 1775 at age 38, fierce muscular Teochew Southern Chinese rebel vanguard warrior of the Tay Son uprising, bare-chested upper body glistening with battle sweat and old scars, bright red cloth headband tied tightly around forehead, holding a woven round rattan shield on his left arm and gripping a heavy Chinese broadsword dadao in his right hand, ferocious fearless expression, 3/4 standing pose from thighs up, plain solid dark charcoal studio background #14161a for clean cutout, dramatic torchlight rim lighting, historical epic movie aesthetic, 3:4 portrait, no text"),
    ("ly_tai", "Cinematic photorealistic historical portrait of Ly Tai in 1776 at age 42, cunning powerful Cantonese armed maritime merchant-commander in 18th-century Vietnam, sharp calculating eyes, trimmed moustache, wearing dark navy-blue brass-studded Qing-style brigandine armor (mianjia) with crimson silk waist sash and iron-rimmed conical war hat, antique flintlock pistol tucked in sash, 3/4 standing pose from thighs up, plain solid dark charcoal studio background #14161a for clean cutout, moody chiaroscuro lighting, 3:4 portrait, no text"),
    ("chen_tianbao", "Cinematic photorealistic historical portrait of Chen Tianbao at age 56 in 1795, weathered Cantonese fisherman from Lianzhou turned Grand Admiral of the Tay Son pirate navy, deeply sun-bronzed lined face, salt-and-pepper beard, wise tough maritime gaze, wearing sea-weathered dark teal Vietnamese mandarin naval robe with bronze rank badge over salt-stained leather sea coat, holding an antique brass spyglass and silk-wrapped official seal box, 3/4 standing pose from thighs up, plain solid dark charcoal studio background #14161a for clean cutout, moody lantern and ocean moonlight rim glow, 3:4 portrait, no text"),
    ("zheng_qi", "Cinematic photorealistic historical portrait of Zheng Qi (Cheng Chi) in 1802 at age 42, formidable South China Sea pirate king and last Grand Marshal (Dai Tu Ma) of the Tay Son Dynasty, rugged scarred Cantonese face, fierce unyielding eyes, wearing heavy dark crimson-and-black brocade pirate admiral coat over iron scale chestplate, wide red silk sash holding twin naval cutlasses, smoky ember rim lighting, 3/4 standing pose from thighs up, plain solid dark charcoal studio background #14161a for clean cutout, epic tragic war film look, 3:4 portrait, no text"),
    ("bui_thi_xuan", "Cinematic photorealistic historical portrait of General Bui Thi Xuan of Vietnam in 1802 at age 36, legendary female war-elephant commander and leader of the Five Phoenixes of Tay Son, noble fierce determined face, hair bound high in a crimson Vietnamese martial khăn đóng turban with a bronze phoenix pin, wearing battle-worn crimson and bronze lamellar armor with flowing red war cloak, gripping twin curved swords, 3/4 standing pose from thighs up, plain solid dark charcoal studio background #14161a for clean cutout, dramatic battlefield firelight, 3:4 portrait, no text"),
    ("bui_thi_nhan", "Cinematic photorealistic historical portrait of Empress Bui Thi Nhan of the Tay Son Dynasty in 1802 at age 34, martial Vietnamese warrior-empress and one of the Five Phoenixes, dignified sorrowful yet unbroken royal expression, wearing imperial vermilion-and-gold embroidered phoenix court robe (nhat binh) layered with subtle bronze shoulder armor plates, gripping a jade-hilted sword in front of her, 3/4 standing pose from thighs up, plain solid dark charcoal studio background #14161a for clean cutout, soft candlelight and cold dawn rim light, 3:4 portrait, no text"),
    ("nguyen_anh", "Cinematic photorealistic historical portrait of Nguyen Anh (Emperor Gia Long) in 1801 at age 39, cold ambitious Southern Vietnamese royal commander, lean aristocratic features, steely unforgiving gaze, wearing ornate imperial yellow-and-black Vietnamese royal military tunic with gold dragon embroidery and antique brass naval telescope in hand, 3/4 standing pose from thighs up, plain solid dark charcoal studio background #14161a for clean cutout, cool dramatic contrast lighting, 3:4 portrait, no text"),
    ("sun_shiyi", "Cinematic photorealistic historical portrait of Qing Viceroy Sun Shiyi in 1788 at age 65, arrogant high-ranking Qing Dynasty official commander, white-grey beard, wearing luxurious dark navy Manchu sable-fur-trimmed official court surcoat over gold satin embroidered ceremonial armor (dingjia), Qing winter fur hat with ruby finial and peacock feather, 3/4 standing pose from thighs up, plain solid dark charcoal studio background #14161a for clean cutout, warm lantern light, 3:4 portrait, no text"),
]

BACKGROUNDS = [
    ("bg_tayson_uprising", "Cinematic photorealistic historical epic wide shot of the misty crimson-earth Central Highlands and jungle valleys of Tay Son Quy Nhon Vietnam at dusk in 1771, dozens of tattered red rebellion banners fluttering along mountain ridges, glowing bonfires, silhouettes of Southeast Asian war elephants and bamboo spears in atmospheric smoke, epic war documentary cinematography, no close faces, no text, 16:9"),
    ("bg_tet_ngoc_hoi", "Cinematic photorealistic historical battle wide shot of the Battle of Ngoc Hoi at dawn in 1789 Vietnam, thick winter morning river mist mixed with orange cannon flashes and black gunpowder smoke, massive wooden plank shields wrapped in wet mud-soaked straw advancing ahead of armored Southeast Asian war elephants charging toward timber palisade earthworks, epic Ridley Scott war movie cinematography, no modern items, no text, 16:9"),
    ("bg_five_phoenix", "Cinematic photorealistic wide shot of the imperial courtyard terrace of Phu Xuan Citadel in Hue Vietnam at golden sunset, huge bronze war drums, rows of crimson silk phoenix banners fluttering in the monsoon wind, ancient Vietnamese curved palace roofs silhouetted against dramatic purple-gold storm clouds, majestic historical film atmosphere, no people, no text, 16:9"),
    ("bg_five_phoenix_group", "Cinematic photorealistic historical epic widescreen group portrait of exactly FIVE fierce heroic 18th-century Vietnamese female generals standing side by side in a V-formation row on a misty palace fortress rampart at twilight, representing the legendary Five Phoenixes of Tay Son (Tay Son Ngu Phung Thu): in the center the commander woman in ornate crimson and bronze lamellar armor with red martial turban holding twin curved Vietnamese sabers; flanked closely by four noble warrior women in crimson-and-gold embroidered imperial robes, bronze shoulder pauldrons, silk sashes, holding spears, swords and war banners; dark smoky sky with huge crimson phoenix war flags and bronze war drums behind them, 16:9 widescreen, no text, no watermark"),
    ("bg_pirate_fleet", "Cinematic photorealistic historical maritime wide shot of two hundred massive 18th-century South China Sea junk warships with dark battened lug sails and crimson-black banners sailing through jagged emerald karst islands of the Gulf of Tonkin and Jiangping harbor under dramatic stormy skies, cannon ports gleaming, epic naval history documentary shot, no modern ships, no text, 16:9"),
    ("bg_tran_ninh_elephants", "Cinematic photorealistic tragic battlefield wide shot at blood-red sunset along the coastal earthen ramparts of Tran Ninh and Nhat Le estuary in central Vietnam in 1802, shattered crimson war banners planted in scorched mud, broken war drums, drifting smoke over dark sea waves in distance, profound historical elegy atmosphere, shallow depth of field, no text, 16:9"),
    ("bg_jiangping_burn", "Cinematic photorealistic wide shot of Jiangping pirate harbor on the Sino-Vietnamese coast burning at night in September 1802, miles of wooden shipyards and giant Chinese pirate junks engulfed in towering orange flames, burning masts collapsing into crimson-reflected sea water, black smoke rising into moonlit clouds, tragic end of an era movie finale shot, no modern structures, no text, 16:9"),
]

def call_image_api(name, prompt, size, retries=4):
    dest = IMG / f"{name}.jpg"
    if dest.exists() and dest.stat().st_size > 15000:
        print(f"[SKIP] {dest.name} exists ({dest.stat().st_size // 1024} KB)", flush=True)
        return dest
    ctx = ssl._create_unverified_context()
    payload = json.dumps({
        "model": IMG_MODEL,
        "prompt": prompt,
        "size": size,
    }).encode("utf-8")

    for attempt in range(retries):
        try:
            req = urllib.request.Request(
                IMG_API_URL,
                data=payload,
                headers={
                    "Authorization": f"Bearer {IMG_API_KEY}",
                    "Content-Type": "application/json",
                    "User-Agent": "Mozilla/5.0",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=110, context=ctx) as resp:
                res = json.loads(resp.read().decode("utf-8"))
            url = res["data"][0]["url"]
            dreq = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(dreq, timeout=90, context=ctx) as ir:
                raw = ir.read()
            tmp = IMG / f"{name}.raw"
            tmp.write_bytes(raw)
            im = Image.open(tmp).convert("RGB")
            im.save(dest, quality=95)
            tmp.unlink(missing_ok=True)
            print(f"[OK] {dest.name} ({im.size[0]}x{im.size[1]}, {dest.stat().st_size // 1024} KB)", flush=True)
            return dest
        except Exception as e:
            print(f"[WARN] {name} attempt {attempt+1} failed: {e}", flush=True)
            time.sleep(2.5 * (attempt + 1))
    raise RuntimeError(f"Failed generating {name} after {retries} attempts")

def cutout_and_pins():
    from rembg import remove, new_session
    print("Initializing rembg isnet-general-use session...", flush=True)
    session = new_session("isnet-general-use")
    for name, _ in PORTRAITS:
        src_path = IMG / f"{name}.jpg"
        cut_path = IMG / f"{name}_cut2.png"
        pin_path = IMG / f"{name}_pin.jpg"
        im = Image.open(src_path).convert("RGB").resize((864, 1152), Image.Resampling.LANCZOS)
        im.save(src_path, quality=94)

        if not (cut_path.exists() and cut_path.stat().st_size > 20000):
            out_rgba = remove(im, session=session)
            arr = np.array(out_rgba)
            a = arr[..., 3].astype(np.float32) / 255.0
            a = np.clip((a - 0.12) / 0.82, 0.0, 1.0)
            arr[..., 3] = (a * 255.0).astype(np.uint8)
            Image.fromarray(arr).save(cut_path)
            print(f"  cutout saved: {cut_path.name}", flush=True)

        rgba = Image.open(cut_path)
        alpha = np.array(rgba)[..., 3]
        ys, xs = np.nonzero(alpha > 60)
        if len(ys) > 0:
            top_y = int(np.percentile(ys, 2))
            cx = int(np.median(xs))
        else:
            top_y, cx = 80, 432
        box_sz = 460
        x0 = max(0, min(864 - box_sz, cx - box_sz // 2))
        y0 = max(0, min(1152 - box_sz, max(0, top_y - 28)))
        crop = im.crop((x0, y0, x0 + box_sz, y0 + box_sz)).resize((256, 256), Image.Resampling.LANCZOS)
        crop.save(pin_path, quality=93)

    for name, _ in BACKGROUNDS:
        bp = IMG / f"{name}.jpg"
        im = Image.open(bp).convert("RGB").resize((1920, 1080), Image.Resampling.LANCZOS)
        im.save(bp, quality=93)

    manifest = {
        "model": IMG_MODEL,
        "cutout": "rembg isnet-general-use",
        "portraits": {k: v for k, v in PORTRAITS},
        "backgrounds": {k: v for k, v in BACKGROUNDS},
    }
    (IMG / "prompts.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print("ALL TAY SON ART, CUTOUTS & PINS READY!", flush=True)

def main():
    jobs = [(k, p, "864x1152") for k, p in PORTRAITS] + [(k, p, "1920x1080") for k, p in BACKGROUNDS]
    with ThreadPoolExecutor(max_workers=5) as pool:
        futs = [pool.submit(call_image_api, k, p, sz) for k, p, sz in jobs]
        for f in as_completed(futs):
            f.result()
    cutout_and_pins()

if __name__ == "__main__":
    main()
