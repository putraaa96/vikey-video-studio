#!/usr/bin/env python3
"""Tes buta cara baca singkatan/istilah Inggris oleh suara Gadis.
  python scripts/pronunciation-ab.py OUT_DIR
Keluaran: OUT_DIR/tes-ucapan.html (audio tertanam) + kunci.txt
"""
import asyncio, base64, os, random, sys
import edge_tts

VOICE = "id-ID-GadisNeural"
GROUPS = [
    ("AI", "Sekarang kita bisa pakai {X} untuk bikin naskah iklan.", ["AI", "ei ai", "e ai", "ey ai", "a i"]),
    ("Ads", "Buka {X} Manager lalu klik tombol Buat.", ["Ads", "ads", "ed", "eds", "edz", "ades"]),
    ("ROAS", "Pantau {X} setiap hari supaya iklan tidak boncos.", ["ROAS", "ro as", "roas", "ro-as", "er o a es"]),
]

async def synth(text, out):
    await edge_tts.Communicate(text, VOICE, rate="+0%").save(out)

def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    rnd = random.Random(20261012)
    html = ['<!doctype html><html lang="id"><meta charset="utf-8"><title>Tes cara baca istilah</title><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;background:#faf9f5;color:#1a1a1a}h2{font-size:16px;margin:28px 0 4px}.q{background:#fff;border:1px solid #ddd;border-radius:10px;padding:8px 12px;font-size:14px}.row{display:flex;align-items:center;gap:12px;margin:10px 0}.tag{font-weight:700;width:32px;text-align:center;background:#111;color:#fff;border-radius:6px;padding:6px 0}audio{flex:1}.note{color:#555;font-size:14px}</style>'
            '<h1>Tes cara baca istilah (buta)</h1><p class="note">Kalimat sama, hanya cara menulis istilah ke mesin suara yang berbeda. Pilih yang paling wajar didengar untuk tiap kelompok, dan catat huruf pilihannya. Jangan buka kunci dulu.</p>']
    key = []
    tags = list("PQRSTUVW")
    for gname, frame, cands in GROUPS:
        order = cands[:]
        rnd.shuffle(order)
        html.append(f'<h2>Istilah: {gname}</h2><div class="q">“{frame.replace("{X}", "…")}”</div>')
        for i, c in enumerate(order):
            mp3 = f"{out}/{gname}-{i}.mp3"
            asyncio.run(synth(frame.replace("{X}", c), mp3))
            b64 = base64.b64encode(open(mp3, "rb").read()).decode()
            html.append(f'<div class="row"><span class="tag">{tags[i]}</span><audio controls preload="auto" src="data:audio/mpeg;base64,{b64}"></audio></div>')
            key.append(f"{gname} {tags[i]} = tulisan ke mesin: \"{c}\"")
        key.append("")
    open(f"{out}/tes-ucapan.html", "w", encoding="utf8").write("".join(html))
    open(f"{out}/kunci.txt", "w", encoding="utf8").write("\n".join(key))
    print("\n".join(key))

main()
