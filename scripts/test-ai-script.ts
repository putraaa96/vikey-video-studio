import assert from "node:assert/strict";
import { env } from "../core/env.js";
import { parseAndValidate, ScriptOutputSchema, ProductionOutputSchema } from "../core/validator/schemas.js";
import { assertTopicBoundScript } from "../agents/script/index.js";
import { assertAlignedProduction } from "../agents/production/index.js";
import { computeTaskHash } from "../core/cache/task-fingerprint.js";
import { OpenAiProvider } from "../providers/openai/index.js";
import { ProviderError } from "../providers/common/types.js";

const TOPIC = "Apa itu CTR dan bagaimana membaca angka CTR pada iklan?";

let passed = 0;
function ok(label: string) {
  passed++;
  console.log(`   [PASSED] ${label}`);
}

const VALID_SCRIPT = {
  hook: "Iklanmu banyak dilihat tapi tidak ada yang klik? Kenali CTR.",
  narration: [
    "CTR atau click-through rate adalah persentase orang yang mengklik iklan setelah melihatnya.",
    "Contohnya, iklanmu tayang 1.000 kali dan diklik 30 kali, berarti CTR-nya 3 persen.",
    "Untuk membacanya, bandingkan dengan rata-rata industri, lalu perbaiki gambar dan kata ajakan kliknya.",
  ],
  cta: "Ikuti untuk tips optimasi iklan berikutnya.",
};

async function main() {
  console.log("=== Uji P2: Naskah AI Nyata (valid / melenceng / skema / provider gagal) ===");

  const savedMock = env.useMockProviders;
  const savedKey = env.openaiApiKey;
  const savedFetch = global.fetch;
  try {
    // ---- 1. Output valid: lolos zod + guard topik --------------------------
    console.log("\n1. Respons valid: lolos skema dan guard topik...");
    const parsed = parseAndValidate(ScriptOutputSchema, JSON.stringify(VALID_SCRIPT));
    assertTopicBoundScript(parsed, TOPIC); // tidak boleh throw
    assert.equal(parsed.narration.length, 3);
    ok("zod OK, 3 beat saling terhubung, semua beat menyentuh topik CTR");

    // ---- 2. Melenceng: beat keuangan pada topik CTR-umum? tidak - cek drift -
    console.log("\n2. Respons melenceng: beat yang tidak menyebut topik ditolak...");
    const drifted = {
      ...VALID_SCRIPT,
      narration: [
        VALID_SCRIPT.narration[0],
        "Harga emas dunia naik dua persen pekan ini mengikuti nilai tukar rupiah.",
        VALID_SCRIPT.narration[2],
      ],
    };
    assert.throws(() => assertTopicBoundScript(drifted as any, TOPIC), /off-topic/);
    ok("beat harga emas ditolak sebagai off-topic");

    // ---- 3. Mengulang poin: duplikat ditolak -------------------------------
    console.log("\n3. Beat duplikat ditolak...");
    const dup = { ...VALID_SCRIPT, narration: [VALID_SCRIPT.narration[0], VALID_SCRIPT.narration[0], VALID_SCRIPT.narration[2]] };
    assert.throws(() => assertTopicBoundScript(dup as any, TOPIC), /duplicate/i);
    ok("narasi dengan beat kembar ditolak");

    // ---- 4. Kosong: beat kosong ditolak ------------------------------------
    console.log("\n4. Beat kosong ditolak...");
    assert.throws(() => assertTopicBoundScript({ ...VALID_SCRIPT, cta: "" } as any, TOPIC), /empty beat/i);
    ok("cta kosong ditolak");

    // ---- 5. Skema tidak sesuai: narration hilang -> zod menolak ------------
    console.log("\n5. Skema tidak sesuai: narration hilang -> error validasi...");
    assert.throws(
      () => parseAndValidate(ScriptOutputSchema, JSON.stringify({ hook: "x", cta: "y" })),
      /Schema validation failed/,
    );
    ok("zod menolak output tanpa narration (pesan jelas untuk retry)");

    // ---- 6. Mode live + provider gagal -> throw, TANPA mock senyap ---------
    console.log("\n6. Mode live + HTTP 500: provider error (tidak diam-diam mock)...");
    (env as any).useMockProviders = false;
    (env as any).openaiApiKey = "fixture-key";
    (global as any).fetch = (async () => ({
      ok: false,
      status: 500,
      text: async () => "internal error",
    })) as typeof fetch;
    await assert.rejects(
      () => new OpenAiProvider().generate({ model: "gpt-4o-mini", prompt: "tes", jsonMode: true }),
      (err: unknown) => err instanceof ProviderError && err.provider === "openai" && /HTTP 500/.test(err.message),
    );
    ok("OpenAiProvider melempar ProviderError HTTP 500 (retry agent yang menangani)");

    // ---- 7. Mode live tanpa key -> error konfigurasi -----------------------
    console.log("\n7. Mode live tanpa key: error konfigurasi jelas...");
    (env as any).openaiApiKey = "";
    await assert.rejects(
      () => new OpenAiProvider().generate({ model: "gpt-4o-mini", prompt: "tes", jsonMode: true }),
      (err: unknown) => /OPENAI_API_KEY not configured/.test(String(err)),
    );
    ok("key kosong di mode live -> ProviderError 'not configured'");

    // ---- 8. Mode mock tetap bekerja tanpa jaringan -------------------------
    console.log("\n8. Mode mock tetap tersedia untuk uji offline...");
    (env as any).useMockProviders = true;
    (global as any).fetch = (async () => {
      throw new Error("jaringan seharusnya tidak dipanggil di mode mock");
    }) as typeof fetch;
    const mockRes = await new OpenAiProvider().generate({ model: "gpt-4o-mini", prompt: "tes", jsonMode: true });
    assert.ok(mockRes.text.length > 0);
    ok("mock generator dipakai, fetch tidak dipanggil");

    // ---- 9. Cache: mode mock vs live menghasilkan hash berbeda -------------
    console.log("\n9. Cache: pergantian mode tidak meminjam output mock lama...");
    const fp = { input: { a: 1 }, workflowVersion: "v1.2", promptVersion: "v1", modelVersion: "openai/gpt-4o-mini", schemaVersion: "1.0" };
    (env as any).useMockProviders = true;
    const hashMock = computeTaskHash(fp);
    (env as any).useMockProviders = false;
    const hashLive = computeTaskHash(fp);
    assert.notEqual(hashMock, hashLive);
    ok(`hash mock != hash live (${hashMock.slice(0, 8)} vs ${hashLive.slice(0, 8)})`);

    // ---- 10. Guard production: voiceOver harus baris naskah ----------------
    console.log("\n10. Guard production: voiceOver di luar naskah ditolak...");
    const prod = {
      duration: 45,
      scenes: [
        { startSecond: 0, endSecond: 9, visualDirection: "v", voiceOver: "Kalimat ngarang yang tidak ada di naskah.", textOverlay: "X", assetQuery: "ctr" },
      ],
    };
    assert.throws(() => assertAlignedProduction(prod as any, VALID_SCRIPT as any), /not a script line/);
    const prodOk = { duration: 45, scenes: [{ startSecond: 0, endSecond: 9, visualDirection: "v", voiceOver: VALID_SCRIPT.hook, textOverlay: "X", assetQuery: "ad click analytics" }] };
    assertAlignedProduction(prodOk as any, VALID_SCRIPT as any); // tidak throw
    ok("voiceOver ngarang ditolak; voiceOver dari naskah diterima");
  } finally {
    (env as any).useMockProviders = savedMock;
    (env as any).openaiApiKey = savedKey;
    (global as any).fetch = savedFetch;
  }

  console.log(`\n=== Semua ${passed} kelompok uji naskah AI lolos ===`);
}

main().catch((err) => {
  console.error("Uji naskah AI GAGAL:", err);
  process.exit(1);
});
