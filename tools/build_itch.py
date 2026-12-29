"""itch.io に上げる 3D 版の zip を作る（2026-12-08）。

使い方: python tools/build_itch.py  →  build/itch/rogue3d-itch.zip

itch.io の HTML5 は zip を自分のサーバー（*.itch.zone）の枠（iframe）の中で開く。
web3d/ は '../' でゲーム本体（.py・data・説明書）を読むので、リポジトリと同じ並びで詰める:
    index.html            … web3d/index.html へ移るだけ
    web3d/...             … 3D 版（index.html は coi-serviceworker を外し、window.ROGUE_ITCH を立てる）
    *.py, data/*.json, manual*.txt
ROGUE_ITCH があると app.js は読み込み直しを待たず、アクセス数・遊びの記録の頭に itch/ を付けて送る。
"""
import pathlib
import re
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'build' / 'itch' / 'rogue3d-itch.zip'

GAME = ['main.py', 'game.py', 'dungeon.py', 'player.py', 'monsters.py', 'items.py', 'combat.py',
        'ui.py', 'term.py', 'i18n.py', 'i18n_ja.py', 'constants.py',
        'data/items.json', 'data/monsters.json', 'manual.txt', 'manual_en.txt']
WEB3D = ['app.js', 'r3d.js', 'mon3d.js', 'sound.js', 'worker.js', 'icon-192.png'] + [f'cover/{c}{i}.json' for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' for i in range(3)]

TOP = """<!doctype html>
<meta charset="utf-8">
<title>Rogue 3D</title>
<style>html,body{margin:0;background:#0b0d0f}</style>
<script>
// 来た元（itch.io のページ）を覚えてから移る。移った先では referrer がこのページになるので（app.js の countVisit が gcRef を使う）
try { if (sessionStorage.getItem('gcRef') === null) sessionStorage.setItem('gcRef', document.referrer || ''); } catch (e) {}
location.replace('web3d/index.html' + location.search + location.hash);
</script>
""".encode('utf-8')


def web3d_index() -> bytes:
    s = (ROOT / 'web3d' / 'index.html').read_bytes().decode('utf-8')
    coi = re.compile(r'<script>window\.coi = .*?</script>\r?\n')
    ref = re.compile(r'<!-- アクセス数の来た元:.*?\r?\n<script>try \{ if \(!window\.crossOriginIsolated.*?\r?\n')
    sw = re.compile(r'<script src="coi-serviceworker\.js"></script>')
    man = re.compile(r'<link rel="manifest"[^>]*>\r?\n')
    for pat in (coi, ref, sw, man):
        if len(pat.findall(s)) != 1:
            raise SystemExit(f'web3d/index.html の形が変わった: {pat.pattern}')
    s = coi.sub('', s)
    s = ref.sub('', s)
    s = man.sub('', s)
    s = sw.sub('<script>window.ROGUE_ITCH = 1;</script><!-- itch.io 版（tools/build_itch.py が入れた） -->', s)
    return s.encode('utf-8')


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('index.html', TOP)
        z.writestr('web3d/index.html', web3d_index())
        for f in WEB3D:
            z.write(ROOT / 'web3d' / f, 'web3d/' + f)
        for f in GAME:
            z.write(ROOT / f, f)
    print(OUT, OUT.stat().st_size, 'bytes')


main()
