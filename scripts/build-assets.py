#!/usr/bin/env python3
"""ECONORIA 素材輸出管線（僅產生網頁輸出副本，不修改來源檔）。

用法：
  python3 scripts/build-assets.py "<04_正式遊戲素材 路徑>" public/assets

- PNG → WebP（保留透明），統一移除 .png.png 雙副檔名
- SVG 原樣複製，並與 economics/manifest.json 的 SHA-256 比對
- 背景與 manifest.json 比對（應 10 筆）
- 產出 public/assets/asset-map.json 與 docs/ASSET_MAP.md（來源→輸出對照與校驗）
"""
import hashlib, json, os, shutil, sys
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
DOCS = 'docs'  # 請在專案根目錄執行

# 各類別的最大邊長（px）與 WebP 品質
RULES = {
    'backgrounds': (1600, 78),
    'maps': (1600, 78),
    'brand': (1200, 85),
    'characters': (512, 85),
    'npc': (512, 85),
    'enemies': (512, 85),
    'items': (256, 88),
    'ui': (256, 88),
}
# 未納入目前版本的預留素材（不輸出到網頁）
SKIP_PREFIXES = ()  # MVP-04：教師准許以 items/future/kibble-pack 作商店販售展示

def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 16), b''):
            h.update(b)
    return h.hexdigest()

entries, problems, skipped = [], [], []
for root, _, files in os.walk(SRC):
    for fn in sorted(files):
        src = os.path.join(root, fn)
        rel = os.path.relpath(src, SRC).replace(os.sep, '/')
        cat = rel.split('/')[0]
        if rel.startswith(SKIP_PREFIXES):
            skipped.append(rel); continue
        low = fn.lower()
        if low.endswith('.png'):
            base = rel
            while base.lower().endswith('.png'):
                base = base[:-4]
            out_rel = base + '.webp'
            out = os.path.join(OUT, out_rel)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            maxside, q = RULES.get(cat, (1024, 82))
            im = Image.open(src)
            ow, oh = im.size
            if im.mode not in ('RGB', 'RGBA'):
                im = im.convert('RGBA')
            if max(im.size) > maxside:
                im.thumbnail((maxside, maxside), Image.LANCZOS)
            im.save(out, 'WEBP', quality=q, method=6)
            entries.append(dict(id=base, category=cat, source=rel, output=out_rel,
                                sourceSize=[ow, oh], outputSize=list(im.size),
                                sourceBytes=os.path.getsize(src), outputBytes=os.path.getsize(out),
                                sourceSha256=sha(src), outputSha256=sha(out),
                                renamed=fn.lower().endswith('.png.png')))
        elif low.endswith('.svg'):
            out = os.path.join(OUT, rel)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            shutil.copyfile(src, out)
            entries.append(dict(id=rel[:-4], category=cat, source=rel, output=rel,
                                sourceBytes=os.path.getsize(src), outputBytes=os.path.getsize(out),
                                sourceSha256=sha(src), outputSha256=sha(out), renamed=False))
        # .md / manifest.json 不輸出到網頁

# ---- manifest 核對 ----
by_src = {e['source']: e for e in entries}
bg_manifest = json.load(open(os.path.join(SRC, 'backgrounds', 'manifest.json'), encoding='utf-8'))
if len(bg_manifest) != 10:
    problems.append(f'backgrounds/manifest.json 筆數 {len(bg_manifest)}，預期 10')
for m in bg_manifest:
    e = by_src.get('backgrounds/' + m['path'])
    if not e:
        problems.append('背景缺檔：' + m['path']); continue
    if e['sourceSha256'] != m['sha256']:
        problems.append('背景 SHA-256 不符：' + m['path'])
    e['alt'] = m.get('alt'); e['manifestId'] = m['id']
svg_manifest = json.load(open(os.path.join(SRC, 'economics', 'manifest.json'), encoding='utf-8'))
if len(svg_manifest) != 30:
    problems.append(f'economics/manifest.json 筆數 {len(svg_manifest)}，預期 30')
for m in svg_manifest:
    rel = m['path'].split('04_正式遊戲素材/', 1)[-1]
    e = by_src.get(rel)
    if not e:
        problems.append('SVG 缺檔：' + rel); continue
    if e['sourceSha256'] != m['sha256']:
        problems.append('SVG SHA-256 不符：' + rel)
    e['viewBox'] = m.get('viewBox')
svg_actual = [e for e in entries if e['source'].endswith('.svg')]
if len(svg_actual) != 30:
    problems.append(f'實際 SVG {len(svg_actual)} 張，預期 30')
en_manifest = json.load(open(os.path.join(SRC, 'enemies', 'manifest.json'), encoding='utf-8'))
for m in en_manifest:
    for state in ('idle', 'attack', 'hurt'):
        if m['folder'] + '/' + state + '.png' not in by_src:
            problems.append('魔物缺動作：' + m['folder'] + '/' + state)

for sub in ('items', 'ui'):
    mp = os.path.join(SRC, sub, 'manifest.json')
    if not os.path.exists(mp):
        continue
    for m in json.load(open(mp, encoding='utf-8')):
        rel = m['path'].split('04_正式遊戲素材/', 1)[-1]
        if rel.startswith(SKIP_PREFIXES):
            continue
        e = by_src.get(rel)
        if not e:
            problems.append(f'{sub} 缺檔：' + rel); continue
        if e['sourceSha256'] != m['sha256']:
            problems.append(f'{sub} SHA-256 不符：' + rel)
        e['description'] = m.get('description')

# 最終魔王與商店素材（manifest_final_boss_shop.json：無 SHA，核對存在、尺寸與透明）
fbs = os.path.join(SRC, 'manifest_final_boss_shop.json')
if os.path.exists(fbs):
    for m in json.load(open(fbs, encoding='utf-8'))['assets']:
        e = by_src.get(m['path'])
        if not e:
            problems.append('最終魔王／商店素材缺檔：' + m['path']); continue
        if list(e.get('sourceSize', [])) != list(m['size']):
            problems.append(f"尺寸不符：{m['path']} {e.get('sourceSize')} ≠ {m['size']}")
        im = Image.open(os.path.join(SRC, m['path']))
        if m.get('alpha') and im.mode != 'RGBA':
            problems.append('應有透明通道：' + m['path'])
        e['status'] = m.get('status')

png_count = sum(1 for e in entries if e['source'].lower().endswith('.png'))
report = dict(generatedBy='scripts/build-assets.py', sourceRoot='04_正式遊戲素材',
              counts=dict(png=png_count, svg=len(svg_actual), total=len(entries)),
              problems=problems, skippedNotImplemented=skipped, entries=entries)
with open(os.path.join(OUT, 'asset-map.json'), 'w', encoding='utf-8') as f:
    json.dump(report, f, ensure_ascii=False, indent=1)

os.makedirs(DOCS, exist_ok=True)
tot_s = sum(e['sourceBytes'] for e in entries); tot_o = sum(e['outputBytes'] for e in entries)
lines = ['# 素材路徑對照（來源 → 網頁輸出）', '',
         '由 `scripts/build-assets.py` 自動產生；來源檔未修改。完整 SHA-256 見 `public/assets/asset-map.json`。', '',
         f'- PNG {png_count} 張 → WebP；SVG {len(svg_actual)} 張原樣複製；合計 {len(entries)} 張',
         f'- 容量：來源 {tot_s/1048576:.1f} MB → 輸出 {tot_o/1048576:.1f} MB',
         f'- 核對問題：{"無" if not problems else "；".join(problems)}',
         f'- 預留素材未輸出（暫不實作）：{"、".join(skipped) or "無"}', '',
         '| 來源（04_正式遊戲素材/） | 輸出（public/assets/） | 尺寸 | KB | 改名 |', '|---|---|---|---:|---|']
for e in sorted(entries, key=lambda x: x['source']):
    size = 'x'.join(map(str, e.get('outputSize', []))) or (e.get('viewBox') or '')
    lines.append(f"| {e['source']} | {e['output']} | {size} | {e['outputBytes']//1024} | {'雙副檔名修正' if e['renamed'] else ''} |")
open(os.path.join(DOCS, 'ASSET_MAP.md'), 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
print(json.dumps(report['counts'], ensure_ascii=False), 'problems:', problems or 'none')
print(f'{tot_s/1048576:.1f} MB -> {tot_o/1048576:.1f} MB')
