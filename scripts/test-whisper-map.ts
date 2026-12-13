import assert from "node:assert/strict";
import { mapAsrToScript, similarity } from "../video/timeline/whisper-align.js";

const asr = (words: string[], stepMs = 400) => words.map((w, i) => ({ word: w, startMs: i * stepMs, endMs: i * stepMs + stepMs - 50 }));
const script = (t: string) => t.split(" ");

// 1. persis
{
  const r = mapAsrToScript(script("Di Telegram, kenalin Bongkar Video Bot!"), asr(["di", "telegram", "kenalin", "bongkar", "video", "bot"]));
  assert.equal(r.coverage, 1);
  assert.equal(r.words[3].startMs, 3 * 400);
}
// 2. salah dengar satu kata ("Bongkar" -> "bongkah") tetap terpetakan (kemiripan)
{
  const r = mapAsrToScript(script("kenalin Bongkar Video Bot"), asr(["kenalin", "bongkah", "video", "bot"]));
  assert.equal(r.coverage, 1);
  assert.equal(r.words[1].startMs, 400);
}
// 3. kata ASR hilang -> diinterpolasi di antara tetangga, urutan tetap naik
{
  const r = mapAsrToScript(script("Pilih replikasi pakai kredit file prompt"), asr(["pilih", "replikasi", "kredit", "file", "prompt"]));
  assert.ok(r.coverage >= 0.8 && r.coverage < 1);
  const starts = r.words.map((w) => w.startMs);
  assert.deepEqual([...starts].sort((a, b) => a - b), starts, "waktu harus monoton naik");
  assert.ok(r.words[2].startMs >= r.words[1].endMs && r.words[2].endMs <= r.words[3].startMs, "kata hilang di antara tetangga");
}
// 4. angka di naskah vs kata ASR ("12" -> "dua belas"): tidak merusak kata sekitar
{
  const r = mapAsrToScript(script("dipecah jadi 12 segmen"), asr(["dipecah", "jadi", "dua", "belas", "segmen"]));
  assert.equal(r.words[0].startMs, 0);
  assert.equal(r.words[3].startMs, 4 * 400, "segmen harus terikat ke kata ASR terakhir");
  assert.ok(r.coverage >= 0.75);
}
// 5. kata ASR berlebih (halusinasi) diabaikan
{
  const r = mapAsrToScript(script("coba sekarang"), asr(["terima", "kasih", "coba", "sekarang", "ya"]));
  assert.equal(r.words[0].startMs, 2 * 400);
  assert.equal(r.words[1].startMs, 3 * 400);
}
// 6. tak ada kecocokan -> coverage 0 (pemanggil harus fallback)
{
  const r = mapAsrToScript(script("satu dua tiga"), asr(["xxx", "yyy"]));
  assert.equal(r.coverage, 0);
}
assert.ok(similarity("bongkar", "bongkah") > 0.8);
assert.ok(similarity("abc", "xyz") < 0.2);
console.log("whisper map: PASS (6 kasus)");
