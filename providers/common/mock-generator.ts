import { GenerateRequest, GenerateResult } from "./types.js";

// The model identifiers used throughout this project (gpt-6-luna,
// gemini-3.8-flash, , deepseek-v4.1-flash, )
// are the routing targets specified by the product spec. Some may not
// correspond to models that exist on a given provider's live API at any
// given time. Rather than hard-fail the whole pipeline when a model name
// isn't recognized (or no API key is configured), every provider falls
// back to this deterministic local mock generator. This keeps the system
// fully runnable end-to-end (planning -> script -> JSON -> render) without
// live credentials, and makes local development/testing possible offline.
//
// The mock's *content* is written in Indonesian (Bahasa Indonesia) so that
// the offline pipeline produces videos that match the Indonesian target
// audience. Only the JSON field names stay in English: the Zod schemas and
// the prompt templates key off those names, so they must not change.
//
// Swap USE_MOCK_PROVIDERS=false + valid API keys in .env to hit real APIs.

function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (Math.imul(31, h) + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function mockGenerate(req: GenerateRequest): GenerateResult {
  const seed = hashSeed(req.prompt);
  const text = buildPlausibleJson(req.prompt, seed);
  return {
    text,
    inputTokens: Math.ceil(req.prompt.length / 4),
    outputTokens: Math.ceil(text.length / 4),
    raw: { mock: true },
  };
}

// Recover the requested topic from whichever prompt we're answering. The
// Planner/Research prompts carry a literal `topic:` line; the Script prompt
// only embeds the research angle, so we peel the topic back out of the angle
// string this same file generated earlier in the pipeline.
function extractTopic(prompt: string): string {
  const topicMatch = prompt.match(/topic:\s*([^\n]+)/i);
  if (topicMatch) return topicMatch[1].trim();

  const angleMatch = prompt.match(/angle:\s*Membongkar anggapan keliru tentang\s+([^\n]+)/i);
  if (angleMatch) return angleMatch[1].trim();

  return "topik ini";
}

interface MockScript {
  hook: string;
  narration: string[];
  cta: string;
}

// The Production prompt embeds the Script JSON verbatim (`script: {...}`), so
// we can turn the actual narration into per-scene voice-over instead of
// repeating one canned sentence across every scene.
function extractScript(prompt: string): MockScript | null {
  const m = prompt.match(/script:\s*(\{[^\n]*\})/);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[1]);
    if (typeof parsed?.hook === "string" && Array.isArray(parsed?.narration)) {
      return parsed as MockScript;
    }
  } catch {
    // fall through to the templated defaults below
  }
  return null;
}

// The Script prompt embeds the research keyPoints (`keyPoints: [...]`).
// Narration built from them is topic-bound by construction, which prevents
// the finance-flavored template lines from drifting off-topic (quality fix).
function extractKeyPoints(prompt: string): string[] {
  const m = prompt.match(/keyPoints:\s*(\[[^\n]*\])/);
  if (!m) return [];
  try {
    const arr = JSON.parse(m[1]);
    if (Array.isArray(arr)) {
      return arr.filter((x: unknown) => typeof x === "string" && (x as string).trim()).map((x: string) => x.trim());
    }
  } catch {
    // fall through
  }
  return [];
}

// Turn a keyPoint fragment into a standalone sentence that explicitly names
// the topic, so every narration beat supports the main topic.
/** Naskah mock untuk prompt script v9: lolos lint ketat + guard topik + guard CTA. */
function mockScriptV9(prompt: string, topic: string, keyPoints: string[], cta: { type?: string; text?: string; offerId?: string } | null) {
  const short = topic.split(/\s+/).slice(0, 4).join(" ");
  const kp = (i: number) => (keyPoints[i] ?? topic).replace(/[.!?]+$/, "").split(/\s+/).slice(0, 7).join(" ").toLowerCase();
  const list = /JANJI JUDUL/.test(prompt);
  const narration = [
    `Misal 10 pembeli tanya soal ${short}, cuma 3 yang dilayani hari itu.`,
    `Contoh nyata: ${kp(1)}, pembelinya pergi ke toko lain.`,
    `Hari ini coba satu langkah: ${kp(2)}.`,
  ].map((n, i) => (list ? `${["Pertama", "Kedua", "Ketiga"][i]}: ${n}` : n));
  const byType: Record<string, string> = {
    save: "Simpan, lalu coba langkah tadi sore ini juga.",
    follow: "Ikuti, biar langkah berikutnya nggak kelewat.",
    comment: "Komen kalau langkah tadi sudah kamu coba hari ini.",
    link: "Cek link di bio buat contoh langkah tadi.",
  };
  return {
    hook: list ? `Tiga kesalahan soal ${topic.split(/\s+/).slice(1, 4).join(" ")}?` : `Salah paham soal ${topic.split(/\s+/).slice(0, 3).join(" ")}?`,
    narration,
    cta: cta?.offerId ? String(cta.text ?? "") : byType[cta?.type ?? "follow"] ?? byType.follow,
  };
}

function toTopicSentence(fragment: string, topic: string): string {
  let t = fragment.trim().replace(/^[-*]\s*/, "");
  if (!new RegExp(topic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(t)) {
    t = `Untuk ${topic}, ${t.charAt(0).toLowerCase()}${t.slice(1)}`;
  }
  if (!/[.!?]$/.test(t)) t += ".";
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return t.length > 150 ? `${t.slice(0, 147)}...` : t;
}

// The Repair prompt embeds the failing scene JSON (`failingScene: {...}`).
// Echoing its narration keeps repaired scenes on-topic instead of falling
// back to a canned finance line.
function extractFailingScene(prompt: string): Record<string, unknown> | null {
  const m = prompt.match(/failingScene:\s*(\{[^\n]*\})/);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[1]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {
    // fall through
  }
  return null;
}

// 20 ide topik deterministik dari niche (offline mock untuk Tahap D).
function mockIdeaTopics(niche: string): string[] {
  const patterns = [
    `3 mitos tentang ${niche} yang masih dipercaya`,
    `Kesalahan pemula soal ${niche} dan cara menghindarinya`,
    `${niche}: fakta vs anggapan keliru`,
    `Berapa lama waktu yang dibutuhkan untuk menguasai ${niche}?`,
    `Hal yang saya sesali karena tidak tahu lebih awal tentang ${niche}`,
    `${niche} untuk pemula: mulai dari mana?`,
    `5 kesalahan umum di dunia ${niche}`,
    `Kenapa ${niche} sering disalahpahami?`,
    `Cara cepat belajar ${niche} tanpa biaya mahal`,
    `Tanda kamu salah paham soal ${niche}`,
    `${niche}: apa yang berubah dalam 5 tahun terakhir?`,
    `Pertanyaan paling sering tentang ${niche}, dijawab singkat`,
    `Langkah praktis memperbaiki hasil ${niche}`,
    `Bandingkan: cara lama vs cara baru dalam ${niche}`,
    `Kebiasaan kecil yang merusak ${niche}`,
    `Hal wajar di ${niche} yang sebenarnya perlu dipertanyakan`,
    `Apa kata data tentang ${niche}?`,
    `Mitos paling mahal soal ${niche}`,
    `Checklist 60 detik sebelum mulai ${niche}`,
    `Pelajaran penting dari kegagalan di ${niche}`,
  ];
  return patterns;
}

// Very small heuristic templater: looks at which fields the caller's
// prompt is asking for (by scanning for JSON-shape hints) and returns a
// structurally valid, contextually flavored JSON document. Agents validate
// this with Zod regardless of provider, so shape correctness matters more
// than semantic depth here.
function buildPlausibleJson(prompt: string, seed: number): string {
  const topic = extractTopic(prompt);

  const tokenMatch = prompt.match(/Token:\s*(\[[^\n]*\])/);
  let storyboardTokens: Array<{ tokenId: string; text: string }> = [];
  try { storyboardTokens = tokenMatch ? JSON.parse(tokenMatch[1]) : []; } catch { storyboardTokens = []; }

  // PROMPT Fase 4 (optimasi): storyboard-composition-v3 — concept + choice
  // dalam SATU output. Branch ini HARUS sebelum branch concept-v1 karena
  // prompt v3 juga memuat marker '"noun":"1-3 kata"'.
  if (prompt.includes('"choice"') && prompt.includes('"pattern"')) {
    const keyword = storyboardTokens[Math.min(1, Math.max(0, storyboardTokens.length - 1))]?.tokenId ?? "vo0:t0";
    const beatMatch = prompt.match(/VO beat:\s*([^\n]+)/);
    const beatText = beatMatch ? beatMatch[1].trim() : "Poin utama topik ini.";
    const numMatch = prompt.match(/Beat (\d+) dari (\d+)/);
    const beatNumber = numMatch ? Number(numMatch[1]) : 1;
    const beatTotal = numMatch ? Number(numMatch[2]) : 5;
    const words = beatText.replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean);
    const heading = words.slice(0, 4).join(" ").toUpperCase().slice(0, 40) || "POIN UTAMA";
    const concept = { noun: words.slice(0, 2).join(" ").toLowerCase() || "poin utama", verb: null, metaphor: "Objek utama kalimat diperlihatkan langsung di layar.", keywordTokenId: keyword, stickerMoment: null };
    const patterns = ["chat-demo", "compare-cards", "checklist", "flow-cards"] as const;
    const pattern = beatNumber === beatTotal ? "cta" : patterns[(beatNumber - 1) % patterns.length];
    const slots = pattern === "chat-demo"
      ? { heading: { text: heading, accent: [] }, chat: { title: "Bot" }, messages: [{ side: "out", text: beatText.slice(0, 60), time: "10:00" }] }
      : pattern === "compare-cards"
        ? { heading: { text: heading, accent: [] }, left: { title: "Sebelum", mono: [], bars: 3 }, right: { title: "Sesudah", mono: [], bars: 3, emphasis: true }, link: false }
        : pattern === "checklist"
          ? { heading: { text: heading, accent: [] }, items: ["Poin pertama", "Poin kedua", "Poin ketiga"] }
          : pattern === "flow-cards"
            ? { heading: { text: heading, accent: [] }, nodes: [{ title: "Awal", mono: [] }, { title: "Proses", mono: [] }, { title: "Hasil", mono: [] }] }
            : { heading: { text: heading, accent: [] }, button: "Coba sekarang" };
    return JSON.stringify({ concept, choice: { pattern, slots } });
  }

  // PROMPT storyboard-arc-v1: rencana busur seluruh video — jumlah item sama
  // dengan jumlah beat; pola divariaskan, beat terakhir selalu cta.
  if (prompt.includes("Rencanakan BUSUR")) {
    const beatLines = [...prompt.matchAll(/^\d+\.\s+(.+)$/gm)].map((m) => m[1]);
    const patterns = ["chat-demo", "compare-cards", "checklist", "flow-cards", "step-strip"] as const;
    return JSON.stringify({
      beats: beatLines.map((line, i) => ({
        index: i + 1,
        role: i === 0 ? "hook" : i === beatLines.length - 1 ? "cta" : i === beatLines.length - 2 ? "proof" : "step",
        show: `Perlihatkan inti kalimat: ${line.slice(0, 80)}`,
        pattern: i === beatLines.length - 1 ? "cta" : patterns[i % patterns.length],
      })),
    });
  }

  // PROMPT storyboard-judge-v1: nilai 5 (mock deterministik; juri nyata
  // dipanggil hanya untuk beat berisiko pada mode live).
  if (prompt.includes('"understandableWithoutAudio"')) {
    return JSON.stringify({ score: 5, understandableWithoutAudio: true, issues: [], fix: "" });
  }

  if (prompt.includes('"noun":"1-3 kata"')) {
    const keyword = storyboardTokens[Math.min(1, Math.max(0, storyboardTokens.length - 1))]?.tokenId ?? "vo0:t0";
    return JSON.stringify({ noun: "poin utama", verb: "membandingkan", metaphor: "Dua kartu memperlihatkan perbedaan inti kalimat.", keywordTokenId: keyword, stickerMoment: null });
  }
  if (prompt.includes('Kembalikan hanya JSON {"elements"')) {
    const first = storyboardTokens[0]?.tokenId ?? "vo0:t0";
    const last = storyboardTokens[storyboardTokens.length - 1]?.tokenId ?? first;
    return JSON.stringify({ elements: [
      { id: "title", type: "heading", role: "content", zIndex: 10, layout: { zone: "upper", align: "left" }, enter: { preset: "slideFromBottom", at: { tokenId: first, offsetMs: 0 } }, text: "Poin utama", accent: [] },
      { id: "card-main", type: "card", role: "content", zIndex: 20, layout: { align: "center", below: "title", widthPct: 78 }, enter: { preset: "tiltSettle", at: { tokenId: first, offsetMs: 100 } }, variant: "default", title: "Penjelasan", mono: ["fakta", "opini"] },
      { id: "caption", type: "caption", role: "content", zIndex: 30, layout: { align: "center", below: "card-main" }, enter: { preset: "fade", at: { tokenId: first, offsetMs: 0 } }, startTokenId: first, endTokenId: last, accent: [] }
    ] });
  }

  // Studio idea generator (Tahap D): bentuk {"topics": [...]} unik untuk
  // prompt ide — tidak bertabrakan dengan marker branch lain.
  if (prompt.includes('"topics"')) {
    const nicheMatch = prompt.match(/niche:\s*([^\n]+)/i);
    const niche = nicheMatch ? nicheMatch[1].trim().replace(/\.$/, "") : "topik ini";
    return JSON.stringify({ topics: mockIdeaTopics(niche) });
  }

  if (prompt.includes('"workflowName"')) {
    return JSON.stringify({
      workflowName: "short_form_educational_v1",
      estimatedDurationSeconds: 45,
      contentGoal: `Menjelaskan ${topic} secara singkat dan mudah diingat`,
      toneGuidance: "percaya diri, cepat, membongkar anggapan keliru",
    });
  }

  if (prompt.includes('"angle"') && prompt.includes('"hooks"')) {
    return JSON.stringify({
      angle: `Membongkar anggapan keliru tentang ${topic}`,
      hooks: [
        `Banyak orang salah paham soal ${topic}.`,
        `Ini angka yang jarang dibahas soal ${topic}.`,
        `Kesalahan soal ${topic} ini bisa bikin kamu rugi.`,
      ],
      keyPoints: [
        `Definisi dan kesalahpahaman umum soal ${topic}`,
        `Contoh nyata yang membantah anggapan keliru itu`,
        `Langkah praktis yang bisa langsung diterapkan`,
      ],
    });
  }

  if (prompt.includes("You are the Script Agent") && prompt.includes('"hook"') && prompt.includes('"narration"')) {
    const keyPoints = extractKeyPoints(prompt);
    // Topic-bound narration: every beat comes from (or names) the topic.
    // No canned finance lines — that was the drift source on job beb0015b.
    const narration = keyPoints.length
      ? keyPoints.slice(0, 4).map((kp) => toTopicSentence(kp, topic))
      : [
          `Fakta soal ${topic} sering disalahpahami.`,
          `Contoh nyatanya lebih dekat dari yang kamu kira.`,
          `Langkah praktisnya bisa kamu coba hari ini.`,
        ];
    // Fase 1: ikuti instruksi CTA dari prompt v4 (brief/default dari topik)
    // supaya keluaran mock konsisten dengan aturan CTA berbasis data.
    const ctaMatch = prompt.match(/ctaInstruction:\s*(\{.*\})\s*$/m);
    const cta = ctaMatch ? String(JSON.parse(ctaMatch[1]).text ?? "") : "Ikuti untuk pembahasan lain seperti ini.";
    // script v9 (lint ketat): naskah mock harus memuat angka + perubahan, pembuka narasi
    // berbeda, dan CTA yang tidak menyalin judul — jika tidak, pipeline mock gagal di guard.
    if (prompt.includes("TUNJUKKAN, JANGAN JELASKAN")) return JSON.stringify(mockScriptV9(prompt, topic, keyPoints, ctaMatch ? JSON.parse(ctaMatch[1]) : null));
    return JSON.stringify({
      hook: `Salah paham soal ${topic.split(/\s+/).slice(0, 3).join(" ")}?`,
      narration,
      cta: cta || "Ikuti untuk pembahasan lain seperti ini.",
    });
  }

  // PROMPT-v2 Fase 3 — production v4 (footage-first hybrid): mock memakai
  // broll untuk mayoritas scene (minimal 3) + MAKSIMAL 1 scene motion
  // (cta_card), konsisten dengan guard assertProductionFootageFirst. Props
  // tervalidasi zod (tanpa angka karangan; teks dari naskah; CTA persis
  // script). Branch harus SEBELUM branch v3 karena marker '"scenes"' +
  // '"assetQuery"' juga ada di v4.
  if (prompt.includes('"motion"') && prompt.includes('"template"')) {
    const script = extractScript(prompt);
    const topic = extractTopic(prompt);
    const hook = script?.hook ?? `Banyak orang salah paham soal ${topic}.`;
    const narration = script?.narration?.length
      ? script.narration
      : [
          `Padahal, ${topic} sering dijelaskan secara keliru.`,
          `Langkanya terlihat bagus, tetapi menyembunyikan biaya sebenarnya.`,
        ];
    const cta = script?.cta ?? "Simpan video ini dulu.";
    const brandMatch = prompt.match(/brandName:\s*([^\n]+)/i);
    const brandName = brandMatch ? brandMatch[1].trim().slice(0, 30) : "Brand";
    // Hormati opsi maskot dari prompt (form Buat): NONAKTIF -> false.
    const mascotOff = /Maskot NONAKTIF/i.test(prompt);

    const firstWords = (t: string, n: number) => t.split(/\s+/).slice(0, n).join(" ");
    // Pool query footage UNIK (guard menolak assetQuery duplikat antar scene).
    const queryPool = [
      "person frustrated looking at laptop",
      "hand closing laptop keyboard",
      "hands using smartphone closeup daily",
      "business team discussing strategy meeting",
      "city street people walking daytime",
      "person thinking at desk window light",
      "woman entrepreneur packing online order",
      "closeup hands writing notes planner",
    ];
    let queryCursor = 0;
    const brollShots = (line: string) => {
      const q1 = queryPool[queryCursor++ % queryPool.length];
      const q2 = queryPool[queryCursor++ % queryPool.length];
      return [
        { visualDirection: `Footage nyata untuk: ${firstWords(line, 6)}`, assetQuery: q1 },
        { visualDirection: `Sudut kedua: ${firstWords(topic, 4)}`, assetQuery: q2 },
      ];
    };

    const beats: Array<Record<string, unknown>> = [
      {
        visualDirection: "Hook: footage manusia frustrasi, potongan dua sudut berbeda",
        voiceOver: hook,
        textOverlay: "TUNGGU DULU",
        sceneType: "broll",
        assetQuery: "person frustrated looking at laptop",
        shots: brollShots(hook),
      },
      ...narration.slice(0, 2).map((line) => ({
        visualDirection: `Footage nyata penjelas: ${firstWords(line, 6)}`,
        voiceOver: line,
        textOverlay: "",
        sceneType: "broll" as const,
        assetQuery: "",
        shots: brollShots(line),
      })),
      {
        visualDirection: "Penutup: wordmark serif + tagline + CTA dari naskah",
        voiceOver: cta,
        textOverlay: "",
        sceneType: "motion",
        assetQuery: "",
        motion: {
          template: "cta_card",
          props: {
            brandName,
            tagline: `Pahami ${topic} dengan benar`.slice(0, 80),
            points: narration.slice(0, 2).map((l) => firstWords(l, 4).slice(0, 60)),
            ctaText: cta.slice(0, 120),
          },
          theme: "dark",
          mascotPose: "thumbsup",
          mascot: !mascotOff,
        },
      },
    ];

    const duration = 30;
    const step = duration / beats.length;
    const scenes = beats.map((b, i) => ({
      startSecond: Number((i * step).toFixed(2)),
      endSecond: Number(((i + 1) * step).toFixed(2)),
      sceneType: b.sceneType,
      visualDirection: b.visualDirection,
      voiceOver: b.voiceOver,
      textOverlay: b.textOverlay,
      assetQuery: b.assetQuery ?? "",
      ...(b.shots ? { shots: b.shots } : {}),
      ...(b.motion ? { motion: b.motion } : {}),
    }));
    return JSON.stringify({ duration, scenes });
  }

  if (prompt.includes('"scenes"') && prompt.includes('"assetQuery"')) {
    const script = extractScript(prompt);
    const hook = script?.hook ?? `Banyak orang salah paham soal ${topic}.`;
    const narration = script?.narration?.length
      ? script.narration
      : [
          `Padahal, ${topic} sering dijelaskan secara keliru.`,
          `Angkanya terlihat bagus, tetapi menyembunyikan biaya sebenarnya.`,
        ];
    const cta = script?.cta ?? "Ikuti untuk pembahasan lain seperti ini.";

    // v3 production shapes: hook = strong broll (2 different-subject shots),
    // cards sit on blurred clips via bgQuery (exactly ONE card per video may
    // use the plain gradient), "stat" only when the voiceOver line actually
    // contains a number (never invent one), label 2-4 words.
    const firstEightWords = (t: string) => t.split(/\s+/).slice(0, 8).join(" ");
    const firstNumber = (t: string): string | null => t.match(/\d+(?:[.,]\d+)?%?/)?.[0] ?? null;
    const listCard = { items: ["Fakta utama", "Contoh nyata", "Langkah praktis"], bgQuery: "hands writing checklist notebook" };
    const textCardOf = (t: string, bgQuery?: string) => ({ text: firstEightWords(t), ...(bgQuery ? { bgQuery } : {}) });

    const beats: Array<{
      visualDirection: string;
      voiceOver: string;
      textOverlay: string;
      sceneType: "broll" | "stat" | "list" | "textcard";
      assetQuery: string;
      shots?: Array<{ visualDirection: string; assetQuery: string }>;
      card?: unknown;
    }> = [
      {
        visualDirection: "Hook: orang frustrasi menatap layar, potongan cepat dua sudut berbeda",
        voiceOver: hook,
        textOverlay: "TUNGGU DULU",
        sceneType: "broll",
        assetQuery: "person frustrated looking at laptop",
        shots: [
          { visualDirection: "Wajah kekecewaan menatap laptop di kafe", assetQuery: "person frustrated looking at laptop" },
          { visualDirection: "Tangan menutup laptop dengan kasar", assetQuery: "hand closing laptop keyboard" },
        ],
      },
      ...narration.map((line, i) => {
        const num = firstNumber(line);
        const type: "stat" | "list" | "textcard" = num ? "stat" : i % 2 === 0 ? "list" : "textcard";
        return {
          visualDirection: "Kartu tipografi penjelas di atas klip blur gelap",
          voiceOver: line,
          textOverlay: "",
          sceneType: type,
          assetQuery: "",
          ...(type === "stat" ? { card: { big: num, label: "fakta penting", bgQuery: "person checking calendar schedule" } } : {}),
          ...(type === "list" ? { card: listCard } : {}),
          ...(type === "textcard" ? { card: textCardOf(line, "person thinking at desk") } : {}),
        };
      }),
      {
        visualDirection: "Kartu penutup: satu-satunya kartu bergradien polos di video ini",
        voiceOver: cta,
        textOverlay: "IKUTI UNTUK LAINNYA",
        sceneType: "textcard",
        assetQuery: "",
        card: textCardOf(cta), // no bgQuery: the single plain-gradient card
      },
    ];

    const duration = 45;
    const step = duration / beats.length;
    const scenes = beats.map((b, i) => ({
      startSecond: Number((i * step).toFixed(2)),
      endSecond: Number(((i + 1) * step).toFixed(2)),
      sceneType: b.sceneType,
      visualDirection: b.visualDirection,
      voiceOver: b.voiceOver,
      textOverlay: b.textOverlay,
      assetQuery: b.assetQuery,
      ...(b.shots ? { shots: b.shots } : {}),
      ...(b.card ? { card: b.card } : {}),
    }));
    return JSON.stringify({ duration, scenes });
  }

  if (prompt.includes('"scene_reviews"')) {
    const bad = seed % 5 === 0; // occasionally simulate a failure to exercise repair path
    return JSON.stringify({
      hook_strength: bad ? 4 : 8,
      pacing: bad ? 5 : 8,
      visual_sync: 7,
      factual_accuracy: 9,
      overall_score: bad ? 5.5 : 8,
      decision: bad ? "NEEDS_REPAIR" : "APPROVED",
      scene_reviews: bad
        ? [{ scene_id: 2, pacing: 5, issue: "tempo terlalu lambat, visual tidak cocok dengan narasi", action: "repair" }]
        : [],
    });
  }

  if (prompt.includes('"visualDirection"') && prompt.includes('"assetQuery"') && !prompt.includes('"scenes"')) {
    // Repair path: echo the failing scene's narration/timing so the repaired
    // scene stays on the job's topic (no canned finance line).
    const failing = extractFailingScene(prompt);
    if (failing) {
      return JSON.stringify({
        startSecond: typeof failing.startSecond === "number" ? failing.startSecond : 5,
        endSecond: typeof failing.endSecond === "number" ? failing.endSecond : 20,
        visualDirection: `${String(failing.visualDirection ?? "Visual penjelasan topik")}, tempo dirapatkan dan tetap fokus ke topik`,
        voiceOver: String(failing.voiceOver ?? `Intinya, begini cara memahami ${topic}.`),
        textOverlay: String(failing.textOverlay ?? "POIN UTAMA"),
        assetQuery: String(failing.assetQuery ?? topic),
      });
    }
    return JSON.stringify({
      startSecond: 5,
      endSecond: 20,
      visualDirection: "Visual penjelasan topik dengan tempo lebih rapat",
      voiceOver: `Intinya, begini cara memahami ${topic} dengan benar.`,
      textOverlay: "POIN UTAMA",
      assetQuery: topic,
    });
  }

  return JSON.stringify({ note: "mock fallback: skema tidak dikenali", topic });
}
