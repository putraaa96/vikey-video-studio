#!/usr/bin/env python3
"""Sintesis suara via edge-tts (layanan 'Read aloud' Microsoft Edge; tanpa akun).

Teks dibaca dari STDIN (hindari batas/escape argumen). Keluaran: MP3 ke --out.
Dipanggil oleh EdgeVoiceEngine (video/voice-engine/index.ts). Layanan ini tidak
resmi: gagal -> exit != 0 -> mesin Edge jatuh ke Piper.

Verifikasi kelengkapan: layanan kadang menutup aliran lebih awal sehingga audio
TERPOTONG tanpa galat (kalimat berhenti di tengah). Event batas kalimat melaporkan
durasi yang seharusnya; MP3 yang jauh lebih pendek dari itu ditolak dan diulang
(maks --attempts kali). Bila tetap pendek -> exit 3 (jatuh ke cadangan, bukan audio terpotong).
"""
import argparse
import asyncio
import subprocess
import sys

import edge_tts


def probe_seconds(path: str) -> float:
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path],
        capture_output=True, text=True,
    )
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0


async def synth_once(text, voice, rate, pitch, out):
    expected = 0.0
    with open(out, "wb") as f:
        async for ch in edge_tts.Communicate(text, voice, rate=rate, pitch=pitch).stream():
            if ch["type"] == "audio":
                f.write(ch["data"])
            elif ch["type"] in ("SentenceBoundary", "WordBoundary"):
                # satuan 100 ns
                end = (ch.get("offset", 0) + ch.get("duration", 0)) / 1e7
                expected = max(expected, end)
    return expected


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--voice", default="id-ID-GadisNeural")
    p.add_argument("--rate", default="+0%")
    p.add_argument("--pitch", default="+0Hz")
    p.add_argument("--out", required=True)
    p.add_argument("--attempts", type=int, default=3)
    a = p.parse_args()
    text = sys.stdin.read().strip()
    if not text:
        sys.stderr.write("teks kosong\n")
        return 2

    best = 0.0
    for attempt in range(1, a.attempts + 1):
        expected = asyncio.run(synth_once(text, a.voice, a.rate, a.pitch, a.out))
        got = probe_seconds(a.out)
        best = max(best, got)
        # tanpa event batas (expected == 0) tidak dapat diverifikasi: terima
        if expected <= 0 or got >= 0.88 * expected:
            return 0
        sys.stderr.write(f"audio terpotong (percobaan {attempt}): {got:.2f}s dari seharusnya {expected:.2f}s\n")
    sys.stderr.write(f"audio tetap terpotong setelah {a.attempts} percobaan (terbaik {best:.2f}s)\n")
    return 3


if __name__ == "__main__":
    raise SystemExit(main())
