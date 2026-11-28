"""建立 Windows 檔案總管可正確解壓縮的 zip：檔名標記 UTF-8（flag 0x800）、DOS 屬性、DEFLATE。
用法：python3 winzip.py <來源資料夾> <輸出.zip> [zip內頂層資料夾名稱]"""
import os, sys, zipfile, time
src, out = sys.argv[1], sys.argv[2]
top = sys.argv[3] if len(sys.argv) > 3 else os.path.basename(src.rstrip('/'))
if os.path.exists(out): os.remove(out)
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for root, dirs, files in os.walk(src):
        dirs.sort()
        for f in sorted(files):
            p = os.path.join(root, f)
            arc = top + '/' + os.path.relpath(p, src).replace(os.sep, '/')
            zi = zipfile.ZipInfo(arc, date_time=time.localtime(os.path.getmtime(p))[:6])
            zi.create_system = 0          # MS-DOS/Windows
            zi.external_attr = 0x20       # 一般檔案
            zi.compress_type = zipfile.ZIP_DEFLATED
            with open(p, 'rb') as fh:
                z.writestr(zi, fh.read())  # 非 ASCII 檔名時 Python 自動設定 UTF-8 旗標
z = zipfile.ZipFile(out)
bad = z.testzip()
n = len(z.infolist())
nonascii = [i for i in z.infolist() if not i.filename.isascii()]
print(out, n, 'files; test:', bad or 'OK', '; non-ASCII names:', len(nonascii), '; all flagged UTF-8:', all(i.flag_bits & 0x800 for i in nonascii))
