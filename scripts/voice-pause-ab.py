#!/usr/bin/env python3
"""Tes buta jeda/tempo Edge TTS: 4 varian, teks sama (narasi video 5 scene).
Jalankan di container agent-worker:
  python scripts/voice-pause-ab.py texts.json OUT_DIR
Keluaran: OUT_DIR/tes-jeda-ab.html (audio tertanam), kunci.txt, statistik.txt.
"""
import asyncio, base64, json, os, random, re, statistics, subprocess, sys

import edge_tts

VOICE = "id-ID-GadisNeural"
POLISH = "highpass=f=70,acompressor=threshold=-20dB:ratio=2:attack=10:release=120,volume=-2.5dB"
EDGE_TRIM = "silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_silence=0.10:start_threshold=-45dB,areverse"
GAP_S = 0.15


def run(args):
    return subprocess.run(args, capture_output=True, text=True, check=True)


def ff(src, dst, af):
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", src, "-af", af, "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", dst])


def silences(path, thr="-40dB", d=0.12):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", f"silencedetect=n={thr}:d={d}", "-f", "null", "-"], capture_output=True, text=True)
    starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", r.stderr)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", r.stderr)]
    return list(zip(starts, ends))


def duration(path):
    return float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path]).stdout.strip())


async def synth(text, out):
    await edge_tts.Communicate(text, VOICE, rate="+0%").save(out)


def main():
    texts = json.load(open(sys.argv[1], encoding="utf8"))
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    raw = []
    for i, t in enumerate(texts):
        p = f"{out}/raw-{i}.mp3"
        asyncio.run(synth(t, p))
        raw.append(p)

    chains = {
        "A": f"{EDGE_TRIM},{POLISH}",  # mentah: tanpa pemadatan tengah
        "B": f"{EDGE_TRIM},silenceremove=stop_periods=-1:stop_duration=0.42:stop_threshold=-45dB:stop_silence=0.35,{POLISH}",
        "D": f"{EDGE_TRIM},silenceremove=stop_periods=-1:stop_duration=0.30:stop_threshold=-38dB:stop_silence=0.2,{POLISH}",  # kondisi sekarang
    }
    per = {k: [] for k in ("A", "B", "C", "D")}
    for k, af in chains.items():
        for i, p in enumerate(raw):
            dst = f"{out}/{k}-{i}.wav"
            ff(p, dst, af)
            per[k].append(dst)

    # C = B + tempo diratakan (maks ±6%) berdasar kata per detik bicara
    rates = []
    for i, p in enumerate(per["B"]):
        d = duration(p)
        sil = sum(e - s for s, e in silences(p))
        words = len(texts[i].split())
        rates.append(words / max(0.5, d - sil))
    target = statistics.median(rates)
    factors = [max(0.94, min(1.06, target / r)) for r in rates]
    for i, p in enumerate(per["B"]):
        dst = f"{out}/C-{i}.wav"
        run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", p, "-af", f"atempo={factors[i]:.4f}", "-c:a", "pcm_s16le", dst])
        per["C"].append(dst)

    gap = f"{out}/gap.wav"
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", str(GAP_S), "-c:a", "pcm_s16le", gap])
    stats = []
    mp3 = {}
    for k in ("A", "B", "C", "D"):
        lst = f"{out}/{k}.txt"
        with open(lst, "w") as f:
            for i, p in enumerate(per[k]):
                f.write(f"file '{os.path.abspath(p)}'\n")
                if i < len(per[k]) - 1:
                    f.write(f"file '{os.path.abspath(gap)}'\n")
        full = f"{out}/{k}-full.wav"
        run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-af", "loudnorm=I=-16:TP=-1.5:LRA=7", "-ar", "24000", "-c:a", "pcm_s16le", full])
        m = f"{out}/{k}.mp3"
        run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", full, "-b:a", "96k", m])
        mp3[k] = m
        sl = silences(full, d=0.12)
        total = duration(full)
        pauses = [e - s for s, e in sl]
        runs, prev = [], 0.0
        for s, e in sl:
            runs.append(s - prev)
            prev = e
        runs.append(total - prev)
        stats.append(f"{k}: total {total:.1f}s | jeda>=0,12s: {len(pauses)} (rata {statistics.mean(pauses) if pauses else 0:.2f}s, maks {max(pauses) if pauses else 0:.2f}s) | bicara tanpa jeda terpanjang {max(runs):.1f}s")
    stats.append("tempo kata/detik per scene (B): " + ", ".join(f"{r:.2f}" for r in rates) + f" | target {target:.2f} | faktor C: " + ", ".join(f"{x:.3f}" for x in factors))

    order = ["A", "B", "C", "D"]
    random.Random(2026).shuffle(order)
    labels = dict(zip(["P", "Q", "R", "S"], order))
    html = ['<!doctype html><html lang="id"><meta charset="utf-8"><title>Tes jeda &amp; tempo</title><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;background:#faf9f5;color:#1a1a1a}.row{display:flex;align-items:center;gap:12px;margin:14px 0}'
            '.tag{font-weight:700;width:32px;text-align:center;background:#111;color:#fff;border-radius:6px;padding:6px 0}audio{flex:1}.note{color:#555;font-size:14px}.q{background:#fff;border:1px solid #ddd;border-radius:10px;padding:10px 14px}</style>'
            '<h1>Tes jeda &amp; tempo (buta)</h1><p class="note">Narasi video yang sama (5 scene, suara Gadis), empat cara memproses jeda. Volume sudah disamakan. '
            'Dengarkan: mana yang terasa patah-patah / tiba-tiba kencang, dan mana yang paling enak. Jangan buka kunci dulu.</p>'
            '<div class="q">' + " ".join(texts) + "</div>"]
    for tag, v in labels.items():
        b64 = base64.b64encode(open(mp3[v], "rb").read()).decode()
        html.append(f'<div class="row"><span class="tag">{tag}</span><audio controls preload="auto" src="data:audio/mpeg;base64,{b64}"></audio></div>')
    open(f"{out}/tes-jeda-ab.html", "w", encoding="utf8").write("".join(html))
    open(f"{out}/kunci.txt", "w").write("\n".join(f"{t} = {v}" for t, v in labels.items()) + "\n\nA = mentah (tanpa pemadatan tengah)\nB = jeda tengah maks 0,35 s (jeda <0,42 s tidak disentuh)\nC = B + tempo antar-scene diratakan (±6%)\nD = kondisi sekarang (pemadatan 0,2 s)\n")
    open(f"{out}/statistik.txt", "w").write("\n".join(stats) + "\n")
    print("\n".join(stats))


main()
