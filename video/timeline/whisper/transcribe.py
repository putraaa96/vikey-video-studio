#!/usr/bin/env python3
"""Transkripsi kata-per-kata (faster-whisper) untuk alignment Vikey.

Dua mode:
  1) sekali jalan:  transcribe.py <wav> [--prompt ...]  -> satu baris JSON di stdout
  2) server (--serve): model dimuat SEKALI; baca satu JSON per baris dari stdin
     {"id": "...", "wav": "...", "prompt": "...", "lang": "id"}
     dan tulis satu JSON per baris ke stdout {"id": "...", "ok": true, ...hasil} atau
     {"id": "...", "ok": false, "error": "..."}.

Hasil: {"language": "id", "duration": 5.1, "words": [{"word","start","end","prob"}]}
Dipanggil oleh video/timeline/whisper-align.ts. Model dibaca dari --model-dir
(dibake saat build image; tidak mengunduh saat runtime bila sudah ada).
"""
import argparse
import json
import sys


def load_model(name, model_dir):
    from faster_whisper import WhisperModel  # impor lambat; tunda sampai perlu

    return WhisperModel(name, device="cpu", compute_type="int8", download_root=model_dir)


def transcribe(model, wav, lang, prompt):
    segments, info = model.transcribe(
        wav,
        language=lang,
        word_timestamps=True,
        beam_size=1,
        temperature=0.0,
        vad_filter=False,
        condition_on_previous_text=False,
        initial_prompt=((prompt or "")[:240] or None),
    )
    words = []
    for seg in segments:
        for w in seg.words or []:
            text = (w.word or "").strip()
            if not text:
                continue
            words.append({"word": text, "start": round(float(w.start), 3), "end": round(float(w.end), 3), "prob": round(float(w.probability), 3)})
    return {"language": info.language, "duration": round(float(info.duration), 3), "words": words}


def serve(model) -> int:
    sys.stdout.write(json.dumps({"ready": True}) + "\n")
    sys.stdout.flush()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        rid = None
        try:
            req = json.loads(line)
            rid = req.get("id")
            if req.get("cmd") == "quit":
                return 0
            out = transcribe(model, req["wav"], req.get("lang", "id"), req.get("prompt", ""))
            out.update({"id": rid, "ok": True})
        except Exception as e:  # satu permintaan gagal tidak mematikan server
            out = {"id": rid, "ok": False, "error": str(e)[:300]}
        sys.stdout.write(json.dumps(out, ensure_ascii=False) + "\n")
        sys.stdout.flush()
    return 0


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("wav", nargs="?")
    p.add_argument("--model", default="base")
    p.add_argument("--lang", default="id")
    p.add_argument("--model-dir", default="/opt/whisper/models")
    p.add_argument("--prompt", default="")
    p.add_argument("--serve", action="store_true")
    a = p.parse_args()

    model = load_model(a.model, a.model_dir)
    if a.serve:
        return serve(model)
    if not a.wav:
        sys.stderr.write("wav wajib pada mode sekali jalan\n")
        return 2
    sys.stdout.write(json.dumps(transcribe(model, a.wav, a.lang, a.prompt), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
