import assert from "node:assert/strict";
import { assertTopicBoundScript } from "../agents/script/index.js";
import { ScriptOutputSchema } from "../core/validator/schemas.js";

let passed = 0;
function ok(label: string) {
  passed++;
  console.log(`   [PASSED] ${label}`);
}

const TOPIC = "Mengapa CTR iklan tinggi tetapi penjualan tetap rendah?";

// Konteks riset realistis seperti yang dikirim runScriptAgent (topic +
// research.angle + research.keyPoints) — sumber token "boleh dipakai".
const CONTEXT = {
  topic: TOPIC,
  angle: "Funnel bocor: klik banyak dari iklan, konversi di halaman tujuan sedikit",
  keyPoints: [
    "CTR hanya mengukur klik pada iklan, bukan pembelian",
    "Audit landing page dan halaman tujuan untuk cari titik bocor",
    "Heatmap membantu melihat perilaku pengunjung halaman",
  ],
};

// Beat 2 = kalimat persis yang ditolak guard pada job live 80a6a4db —
// semantik on-topic (audit funnel klik -> halaman konversi), tanpa kata
// literal yang tumpang tindih dengan topik mentah.
const REJECTED_LIVE_BEAT =
  "Audit rasio Link Clicks vs Landing Page Views, lalu pasang heatmap buat cari titik bocor";

const ON_TOPIC_SCRIPT = ScriptOutputSchema.parse({
  hook: "CTR tinggi tapi penjualan sepi? Ini penyebabnya.",
  narration: [
    "CTR yang tinggi menunjukkan iklanmu menarik perhatian, tapi belum tentu menghasilkan penjualan.",
    REJECTED_LIVE_BEAT,
    "Perbaiki halaman tujuan supaya kunjungan dari iklan berubah jadi penjualan nyata.",
  ],
  cta: "Ikuti untuk strategi memperbaiki funnel iklanmu.",
});

const DIET_SCRIPT = ScriptOutputSchema.parse({
  hook: "Berat badan turun dalam se minggu dengan cara ini.",
  narration: [
    "Kurangi karbohidrat dan ganti dengan protein tanpa lemak setiap hari.",
    "Olahraga kardio 30 menit membakar kalori lebih cepat dari diet ekstrem.",
    "Tidur cukup menjaga hormon lapar tetap stabil selama program diet.",
  ],
  cta: "Ikuti untuk tips diet sehat setiap hari.",
});

function expectGuardReject(script: any, label: string, context?: any, topic?: string) {
  assert.throws(() => assertTopicBoundScript(script, topic, context), /Script guard/);
  ok(label);
}

async function main() {
  console.log("=== Uji Guard Topik v2 (konteks topic+angle+keyPoints, ambang 60%) ===");

  // 1. RED->GREEN: beat semantik on-topic dari job live kini DITERIMA.
  assertTopicBoundScript(ON_TOPIC_SCRIPT, TOPIC, CONTEXT); // tidak boleh throw
  ok("beat 'Link Clicks / Landing Page Views / heatmap' on-topic via konteks riset (kasus job 80a6a4db)");

  // 2. Naskah benar-benar off-topic (diet) tetap ditolak walau konteks lengkap.
  expectGuardReject(DIET_SCRIPT, "naskah tips diet ditolak (0/3 beat overlap)", CONTEXT, TOPIC);

  // 3. Beat duplikat tetap ditolak.
  const dup = ScriptOutputSchema.parse({
    ...ON_TOPIC_SCRIPT,
    narration: [ON_TOPIC_SCRIPT.narration[0], ON_TOPIC_SCRIPT.narration[0], ON_TOPIC_SCRIPT.narration[2]],
  });
  expectGuardReject(dup, "beat duplikat tetap ditolak", CONTEXT, TOPIC);

  // 4. Beat kosong tetap ditolak (whitespace lolos Zod, tertangkap guard).
  const empty = ScriptOutputSchema.parse({ ...ON_TOPIC_SCRIPT, narration: ["   ", ON_TOPIC_SCRIPT.narration[1], ON_TOPIC_SCRIPT.narration[2]] });
  expectGuardReject(empty, "beat kosong tetap ditolak", CONTEXT, TOPIC);

  // 5. Jalur legacy (topik saja, tanpa konteks riset): tetap ketat per-beat —
  //    dipakai pemanggil lama; drift ke topik lain tetap tertangkap.
  const drifted = ScriptOutputSchema.parse({
    ...ON_TOPIC_SCRIPT,
    narration: [
      ON_TOPIC_SCRIPT.narration[0],
      "Harga emas dunia naik dua persen pekan ini mengikuti nilai tukar rupiah.",
      ON_TOPIC_SCRIPT.narration[2],
    ],
  });
  expectGuardReject(drifted, "jalur legacy topik-saja: beat emas tetap ditolak", undefined, TOPIC);

  // 6. Ambang 60%: 2/3 beat overlap dengan konteks -> diterima (dokumentasi
  //    perilaku longgar di jalur produksi).
  const twoThirds = ScriptOutputSchema.parse({
    ...ON_TOPIC_SCRIPT,
    narration: [
      ON_TOPIC_SCRIPT.narration[0],
      "Harga emas dunia naik dua persen pekan ini mengikuti nilai tukar rupiah.",
      ON_TOPIC_SCRIPT.narration[2],
    ],
  });
  assertTopicBoundScript(twoThirds, TOPIC, CONTEXT); // 2/3 = 66% >= 60% -> lolos
  ok("ambang 60%: 2/3 beat overlap -> diterima (1/3 beat melenceng ditoleransi di jalur produksi)");

  console.log(`=== Semua ${passed} kelompok uji guard topik lolos ===`);
}

main().catch((err) => {
  console.error("Uji guard topik GAGAL:", err);
  process.exit(1);
});
