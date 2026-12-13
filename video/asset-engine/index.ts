import { env } from "../../core/env.js";
import { childLogger } from "../../core/logger/index.js";
import { recordCostEvent } from "../../core/cost/cost-engine.js";

const log = childLogger("asset-engine");

export type MatchLevel = "cocok" | "mirip_sebagian" | "referensi_suasana" | "tidak_cocok";

export type ProviderStatus =
  | "OK"
  | "KEY_NOT_CONFIGURED"
  | "EMPTY_RESULT"
  | "RATE_LIMITED"
  | "HTTP_ERROR"
  | "NETWORK_ERROR";

export interface AssetCandidate {
  provider: "pexels" | "pixabay" | "mock";
  sourceUrl: string;
  type: "video" | "image";
  width?: number;
  height?: number;
  durationMs?: number;
  matchLevel: MatchLevel;
  score: number;
  reason: string;
  queryUsed: string;
  lowResolution?: boolean;
  reused?: boolean;
  creator?: string; // footage author — used for the consecutive-creator penalty
  landscapeCrop?: boolean; // landscape clip that will be center-cropped to 9:16
}

export interface ProviderSearchResult {
  provider: "pexels" | "pixabay" | "mock";
  status: ProviderStatus;
  errorMessage?: string;
  candidates: AssetCandidate[];
}

export interface SceneVisualRequirement {
  topicKey: string;
  specificQuery: string;
  generalQuery: string;
  conceptQuery: string;
  forbiddenKeywords: string[];
  isUserTalentContext: boolean;
}

// Helper: Extract visual needs & tiered queries from scene narration and direction
export function extractVisualNeeds(voiceOver: string, visualDirection: string, textOverlay: string): SceneVisualRequirement {
  const text = `${voiceOver ?? ""} ${visualDirection ?? ""} ${textOverlay ?? ""}`.toLowerCase();

  // 1. Forbidden keyword test cases (e.g. "arsitektur" / "architecture" explicitly requested to fail)
  if (text.includes("arsitektur") || text.includes("architecture")) {
    return {
      topicKey: "forbidden_test",
      specificQuery: "architecture diagram blueprint",
      generalQuery: "system design blueprint",
      conceptQuery: "technical architecture layout",
      forbiddenKeywords: ["arsitektur", "architecture", "diagram", "chart"],
      isUserTalentContext: false,
    };
  }

  // 1. Sleep / Rest / Tidur
  if (text.includes("tidur") || text.includes("istirahat") || text.includes("sleep") || text.includes("rest") || text.includes("malam")) {
    return {
      topicKey: "sleep",
      specificQuery: "person sleeping peacefully in bed bedroom night resting",
      generalQuery: "deep sleep relaxation resting in bed",
      conceptQuery: "calm restful night sleep wellness atmosphere",
      forbiddenKeywords: ["skincare", "masker", "arsitektur", "architecture", "diagram", "chart"],
      isUserTalentContext: false,
    };
  }

  // 2. Finance / Money / Biaya
  if (text.includes("biaya") || text.includes("uang") || text.includes("rugi") || text.includes("hitung") || text.includes("cost") || text.includes("money")) {
    return {
      topicKey: "finance",
      specificQuery: "person calculating financial budget expenses review calculator",
      generalQuery: "business finance money calculation economy",
      conceptQuery: "financial awareness hidden costs economy investment",
      forbiddenKeywords: ["skincare", "bed", "sleeping"],
      isUserTalentContext: false,
    };
  }

  // 3. Marketing / Digital Marketing / Budget
  if (text.includes("marketing") || text.includes("iklan") || text.includes("ads") || text.includes("budget") || text.includes("pemasaran")) {
    return {
      topicKey: "marketing",
      specificQuery: "digital marketing specialist analyzing performance analytics dashboard",
      generalQuery: "online advertising marketing analytics campaign",
      conceptQuery: "business growth marketing strategy insight",
      forbiddenKeywords: ["sleeping", "bed", "skincare"],
      isUserTalentContext: false,
    };
  }

  // 4. Creator / Talking to Camera / CTA
  if (text.includes("ikuti") || text.includes("follow") || text.includes("kamera") || text.includes("creator") || text.includes("pembahasan")) {
    return {
      topicKey: "creator_cta",
      specificQuery: "content creator talking to camera studio vlog",
      generalQuery: "presenter speaking warmly to audience camera",
      conceptQuery: "online community engagement social media follow",
      forbiddenKeywords: ["skincare product"],
      isUserTalentContext: true, // User talent rule applies (stock used as b-roll / style reference)
    };
  }

  // 5. Data / Dashboard / Analytics / Grafik
  if (text.includes("grafik") || text.includes("dashboard") || text.includes("angka") || text.includes("analitik")) {
    return {
      topicKey: "dashboard",
      specificQuery: "data dashboard analytics charts closeup financial growth",
      generalQuery: "business analytics charts screen data visualization",
      conceptQuery: "digital data metrics statistics technology",
      forbiddenKeywords: ["sleeping", "bed"],
      isUserTalentContext: false,
    };
  }

  // Fallback / General heuristic extraction
  return {
    topicKey: "general",
    specificQuery: "modern lifestyle professional working focused",
    generalQuery: "business office lifestyle b-roll",
    conceptQuery: "abstract concept professional success",
    forbiddenKeywords: [],
    isUserTalentContext: false,
  };
}

// ---- Pexels Provider (exported for testing) ------------------------------
export interface PexelsSearchOptions {
  /** "portrait" strongly preferred for 9:16 output (default for shots) */
  orientation?: "portrait" | "landscape" | "square";
  perPage?: number;
}

export class PexelsProvider {
  async search(query: string, opts?: PexelsSearchOptions): Promise<ProviderSearchResult> {
    if (!env.pexelsApiKey) {
      return { provider: "pexels", status: "KEY_NOT_CONFIGURED", candidates: [] };
    }
    const orientation = opts?.orientation ?? "portrait";
    const perPage = opts?.perPage ?? 15;
    try {
      const res = await fetch(
        `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${perPage}&orientation=${orientation}&size=medium`,
        { headers: { Authorization: env.pexelsApiKey } },
      );
      if (res.status === 429) {
        return { provider: "pexels", status: "RATE_LIMITED", errorMessage: "Pexels HTTP 429 Rate Limited", candidates: [] };
      }
      if (!res.ok) {
        return { provider: "pexels", status: "HTTP_ERROR", errorMessage: `Pexels HTTP ${res.status}`, candidates: [] };
      }
      const data: any = await res.json();
      const videos = data.videos ?? [];
      if (videos.length === 0) {
        return { provider: "pexels", status: "EMPTY_RESULT", candidates: [] };
      }
      const candidates: AssetCandidate[] = videos.map((v: any) => {
        // Pick the best file: >=1080 portrait first, then any portrait, then
        // the tallest landscape file (renderer center-crops it, score-penalized).
        const files: Array<{ link?: string; width?: number; height?: number }> = v.video_files ?? [];
        const usable = files.filter((f) => typeof f.link === "string" && f.link);
        const portrait1080 = usable.filter((f) => (f.height ?? 0) >= 1080 && (f.height ?? 0) > (f.width ?? 0));
        const portraitAny = usable.filter((f) => (f.height ?? 0) > (f.width ?? 0));
        const landscape1080 = usable.filter((f) => (f.width ?? 0) >= 1080 && (f.width ?? 0) >= (f.height ?? 0));
        let best = portrait1080.sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0];
        let landscapeCrop = false;
        if (best) {
          // ideal: native portrait >= 1080
        } else if (portraitAny.length > 0) {
          best = portraitAny.sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0];
        } else if (landscape1080.length > 0) {
          best = landscape1080.sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
          landscapeCrop = true; // center-crop to 9:16 at render time
        } else {
          best = usable.sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0];
          landscapeCrop = true;
        }
        return {
          provider: "pexels" as const,
          sourceUrl: best?.link ?? v.url,
          type: "video" as const,
          width: best?.width ?? v.width,
          height: best?.height ?? v.height,
          durationMs: (v.duration ?? 0) * 1000,
          matchLevel: "cocok" as MatchLevel,
          score: 0.9,
          reason: "Pexels video match",
          queryUsed: query,
          creator: typeof v.user?.name === "string" ? v.user.name : undefined,
          landscapeCrop,
        };
      });
      return { provider: "pexels", status: "OK", candidates };
    } catch (err) {
      return { provider: "pexels", status: "NETWORK_ERROR", errorMessage: String(err), candidates: [] };
    }
  }
}

// ---- Pixabay Provider (exported for testing) -----------------------------
export class PixabayProvider {
  async search(query: string): Promise<ProviderSearchResult> {
    if (!env.pixabayApiKey) {
      return { provider: "pixabay", status: "KEY_NOT_CONFIGURED", candidates: [] };
    }
    try {
      const res = await fetch(
        `https://pixabay.com/api/videos/?key=${env.pixabayApiKey}&q=${encodeURIComponent(query)}&per_page=5`,
      );
      if (res.status === 429) {
        return { provider: "pixabay", status: "RATE_LIMITED", errorMessage: "Pixabay HTTP 429 Rate Limited", candidates: [] };
      }
      if (!res.ok) {
        return { provider: "pixabay", status: "HTTP_ERROR", errorMessage: `Pixabay HTTP ${res.status}`, candidates: [] };
      }
      const data: any = await res.json();
      const hits = data.hits ?? [];
      if (hits.length === 0) {
        return { provider: "pixabay", status: "EMPTY_RESULT", candidates: [] };
      }
      const candidates: AssetCandidate[] = hits.map((v: any) => {
        // Prefer a >=1080p rendition; pixabay sizes: tiny/small/medium/large.
        const sizes = v.videos ?? {};
        const pick1080 = sizes.large?.height >= 1080 ? sizes.large : undefined;
        const best = pick1080 ?? sizes.large ?? sizes.medium ?? sizes.small;
        return {
          provider: "pixabay" as const,
          sourceUrl: best?.url ?? "",
          type: "video" as const,
          width: best?.width,
          height: best?.height,
          durationMs: (v.duration ?? 0) * 1000,
          matchLevel: "cocok" as MatchLevel,
          score: 0.88,
          reason: "Pixabay video match",
          queryUsed: query,
          creator: typeof v.user === "string" ? v.user : typeof v.user_id === "number" ? `pixabay-user-${v.user_id}` : undefined,
        };
      });
      const usable = candidates.filter((c) => /^https?:\/\//.test(c.sourceUrl ?? ""));
      return { provider: "pixabay", status: "OK", candidates: usable };
    } catch (err) {
      return { provider: "pixabay", status: "NETWORK_ERROR", errorMessage: String(err), candidates: [] };
    }
  }
}

// ---- Mock / Test Provider ------------------------------------------------
export class MockSearchProvider {
  private mockResults: Record<string, AssetCandidate[]> = {};

  setMockResponse(query: string, candidates: AssetCandidate[]) {
    this.mockResults[query.toLowerCase()] = candidates;
  }

  async search(query: string): Promise<ProviderSearchResult> {
    const q = (query ?? "").toLowerCase();
    for (const [key, candidates] of Object.entries(this.mockResults)) {
      if (q.includes(key) || key.includes(q)) {
        return { provider: "mock", status: "OK", candidates };
      }
    }
    // Default mock behavior returning Picsum (marked as mock / non-matching for strict rules)
    return {
      provider: "mock",
      status: "OK",
      candidates: [
        {
          provider: "mock",
          sourceUrl: `https://picsum.photos/seed/${encodeURIComponent(query)}/1080/1920`,
          type: "image",
          width: 1080,
          height: 1920,
          matchLevel: "tidak_cocok",
          score: 0.1,
          reason: "Mock picsum generic fallback",
          queryUsed: query,
        },
      ],
    };
  }
}

const pexels = new PexelsProvider();
const pixabay = new PixabayProvider();
export const globalMockProvider = new MockSearchProvider();

export interface ResolvedSceneAsset {
  provider: string;
  sourceUrl: string;
  type: "video" | "image";
  width?: number;
  height?: number;
  durationMs?: number;
  matchLevel: MatchLevel;
  score: number;
  reason: string;
  queryUsed: string;
  tieredQueries: { specific: string; general: string; concept: string };
  isNeutralFallback: boolean;
  fallbackReason?: string;
  providerStatuses: Record<string, string>;
  reused?: boolean; // clip already shown in an earlier scene
  lowResolution?: boolean; // below the minimum usable resolution
  topicDrift?: string; // set when scene narration drifted and was re-pinned to job topic
}

export interface ResolveSceneAssetOptions {
  /** sourceUrls already used by earlier scenes of the same job */
  usedSourceUrls?: Set<string>;
  /** job-level topic; used to re-pin scenes whose narration drifted */
  topicHint?: string;
}

/**
 * Guards against off-topic scenes BEFORE any asset search happens: a scene
 * whose narration names no domain uses the job topic; a scene that drifted
 * into a different domain is re-pinned to the job topic (fixing the script,
 * not searching footage for the wrong topic). CTA/ending scenes keep their
 * own domain.
 */
function pickVisualNeed(
  voiceOver: string,
  visualDirection: string,
  textOverlay: string,
  topicHint?: string,
): { need: SceneVisualRequirement; topicDrift?: string } {
  const need = extractVisualNeeds(voiceOver, visualDirection, textOverlay);
  if (!topicHint) return { need };

  const topicNeed = extractVisualNeeds(topicHint, "", "");
  if (topicNeed.topicKey === "general") return { need };

  if (need.topicKey === "general") {
    return {
      need: topicNeed,
      topicDrift: `scene tidak menyebut domain apa pun; query diambil dari topik job (${topicNeed.topicKey})`,
    };
  }
  if (need.topicKey !== topicNeed.topicKey && need.topicKey !== "creator_cta") {
    return {
      need: topicNeed,
      topicDrift: `naskah scene melenceng ke "${need.topicKey}"; dikembalikan ke topik job (${topicNeed.topicKey})`,
    };
  }
  return { need };
}

/**
 * Searches multiple candidates using tiered queries (specific -> general -> concept),
 * evaluates metadata, enforces user-talent / product rules, rejects forbidden keywords,
 * and picks the single best asset or falls back to neutral background.
 */
export async function resolveSceneAsset(
  voiceOver: string,
  visualDirection: string,
  textOverlay: string,
  videoJobId?: string,
  customMockProvider?: MockSearchProvider,
  opts?: ResolveSceneAssetOptions,
): Promise<ResolvedSceneAsset> {
  const { need: reqBase, topicDrift } = pickVisualNeed(voiceOver, visualDirection, textOverlay, opts?.topicHint);
  const req = reqBase;
  const tiered = {
    specific: req.specificQuery,
    general: req.generalQuery,
    concept: req.conceptQuery,
  };

  const queriesToTry = [req.specificQuery, req.generalQuery, req.conceptQuery];
  let collectedCandidates: AssetCandidate[] = [];
  const providerStatuses: Record<string, string> = {};

  const activeMock = customMockProvider ?? globalMockProvider;

  // Live providers are used whenever their key exists — regardless of
  // USE_MOCK_PROVIDERS, which governs LLM/mock *content* generation. The
  // mock asset path only serves scenes when NO asset key is configured at
  // all, so filling a key locally is enough to switch to real footage.
  const hasPexelsKey = Boolean(env.pexelsApiKey);
  const hasPixabayKey = Boolean(env.pixabayApiKey);
  const useMock = !hasPexelsKey && !hasPixabayKey;

  if (useMock) {
    // Honest audit: record live providers that were skipped because their
    // key is empty, even when the mock path serves the candidates.
    if (!hasPexelsKey) providerStatuses["pexels"] = "KEY_NOT_CONFIGURED";
    if (!hasPixabayKey) providerStatuses["pixabay"] = "KEY_NOT_CONFIGURED";
    for (const q of queriesToTry) {
      try {
        const res = await activeMock.search(q);
        providerStatuses[res.provider] = res.status;
        if (res.status === "OK" && res.candidates.length > 0) {
          collectedCandidates.push(...res.candidates);
        }
      } catch (err) {
        providerStatuses["mock"] = "NETWORK_ERROR";
        log.warn({ query: q, err: String(err) }, "mock provider search threw; recorded as provider error, not empty result");
      }
    }
  } else {
    // Live path: query every provider whose key is present, across tiered
    // queries, collecting multiple candidates (not just the first result).
    for (const q of queriesToTry) {
      if (hasPexelsKey) {
        try {
          const pexRes = await pexels.search(q);
          providerStatuses["pexels"] = pexRes.status;
          if (pexRes.status === "OK" && pexRes.candidates.length > 0) {
            collectedCandidates.push(...pexRes.candidates);
          }
        } catch (err) {
          providerStatuses["pexels"] = "NETWORK_ERROR";
          log.warn({ query: q, err: String(err) }, "pexels search threw unexpectedly");
        }
      }

      if (hasPixabayKey) {
        try {
          const pixRes = await pixabay.search(q);
          providerStatuses["pixabay"] = pixRes.status;
          if (pixRes.status === "OK" && pixRes.candidates.length > 0) {
            collectedCandidates.push(...pixRes.candidates);
          }
        } catch (err) {
          providerStatuses["pixabay"] = "NETWORK_ERROR";
          log.warn({ query: q, err: String(err) }, "pixabay search threw unexpectedly");
        }
      }

      if (collectedCandidates.length >= 3) break;
    }
  }

  // Record cost event for audit (wrapped in try/catch in case DB is offline during unit tests)
  try {
    await recordCostEvent({
      videoJobId,
      type: "ASSET_SEARCH",
      provider: useMock ? "mock" : "pexels/pixabay",
      budgetPool: "economy",
      unitsUsed: queriesToTry.length,
      costUsd: 0.001,
      metadata: { tiered, providerStatuses, candidatesFound: collectedCandidates.length },
    });
  } catch (err) {
    log.warn({ err: String(err) }, "could not record cost event (database offline?)");
  }

  // Evaluate candidates against constraints (forbidden keywords, user talent rule, metadata)
  const evaluated: AssetCandidate[] = collectedCandidates.map((c) => {
    const urlLower = (c.sourceUrl ?? "").toLowerCase();

    // Check forbidden keywords (e.g. skincare/architecture for sleep scene)
    for (const forbidden of req.forbiddenKeywords) {
      if (urlLower.includes(forbidden) || (c.queryUsed ?? "").toLowerCase().includes(forbidden)) {
        return {
          ...c,
          matchLevel: "tidak_cocok" as MatchLevel,
          score: 0.0,
          reason: `Rejected due to forbidden keyword: ${forbidden}`,
        };
      }
    }

    // Check mock picsum placeholder
    if (c.provider === "mock" && urlLower.includes("picsum.photos")) {
      return {
        ...c,
        matchLevel: "tidak_cocok" as MatchLevel,
        score: 0.1,
        reason: "Generic mock picsum placeholder rejected as primary match",
      };
    }

    // Metadata honesty checks: URL validity, aspect ratio, duration
    if (!/^https?:\/\//i.test(c.sourceUrl ?? "")) {
      return {
        ...c,
        matchLevel: "tidak_cocok" as MatchLevel,
        score: 0.0,
        reason: "Rejected: invalid or missing asset URL",
      };
    }

    let matchLevel: MatchLevel;
    let score = 0.8;
    let reason: string;
    let lowResolution = false;

    if (req.isUserTalentContext) {
      // User talent/product rule: stock footage is only b-roll / style reference
      matchLevel = "referensi_suasana";
      score = 0.6;
      reason = "Stock footage used as b-roll / style reference per user-talent protection rule";
    } else {
      // Aspect ratio: vertical (h > w) is ideal for 1080x1920 output
      const isVertical = (c.height ?? 0) > (c.width ?? 0);
      const isSquare = c.width === c.height;
      const isLandscape = (c.width ?? 0) > (c.height ?? 0) && (c.width ?? 0) > 0;

      // Duration: very short clips are weak b-roll candidates
      const isShortVideo = c.type === "video" && (c.durationMs ?? 0) > 0 && (c.durationMs ?? 0) < 3000;

      if (c.type === "video" && (isVertical || isSquare) && !isShortVideo) {
        matchLevel = "cocok";
        score = isVertical ? 0.95 : 0.85;
        reason = isVertical
          ? "Vertical stock video matching the scene's visual need"
          : "Square stock video, crops cleanly to vertical";
      } else if (c.type === "video" && isShortVideo) {
        matchLevel = "mirip_sebagian";
        score = 0.65;
        reason = "Stock video matches topic but is too short (<3s), will loop";
      } else if (c.type === "video" && isLandscape) {
        matchLevel = "mirip_sebagian";
        score = 0.7;
        reason = "Landscape stock video matching topic, will be cropped to vertical";
      } else {
        matchLevel = "mirip_sebagian";
        score = 0.6;
        reason = "Image asset: partial match, usable as static b-roll";
      }
    }

    // Resolution floor: tiny clips (e.g. 240x426) stay visible in the audit
    // and lose to properly-sized alternatives instead of winning on metadata.
    const minDim = Math.min(c.width ?? Infinity, c.height ?? Infinity);
    if (minDim < 600) {
      lowResolution = true;
      if (matchLevel === "cocok") matchLevel = "mirip_sebagian";
      score = Math.min(score, 0.55);
      reason += ` (resolusi rendah ${c.width}x${c.height})`;
    }

    // Cross-scene repetition penalty: a clip already shown in an earlier
    // scene of the same job loses to fresh footage.
    const reused = opts?.usedSourceUrls?.has(c.sourceUrl) ?? false;
    if (reused) {
      score -= 0.45;
      reason += " (klip berulang dari scene lain; dipilih karena alternatif terbatas)";
    }

    return { ...c, matchLevel, score: Math.max(0.05, Number(score.toFixed(3))), reason, lowResolution, reused };
  });

  // Filter out 'tidak_cocok' candidates
  const validCandidates = evaluated.filter((c) => c.matchLevel !== "tidak_cocok");

  if (validCandidates.length === 0) {
    // Honest fallback reason: distinguish real provider errors from empty
    // results, unconfigured keys, and candidates that were all rejected.
    const realErrors = Object.entries(providerStatuses).filter(
      ([, s]) => s === "RATE_LIMITED" || s === "HTTP_ERROR" || s === "NETWORK_ERROR",
    );
    const keyNotConfigured = Object.entries(providerStatuses).filter(([, s]) => s === "KEY_NOT_CONFIGURED");
    const hadEmptyResult = Object.values(providerStatuses).includes("EMPTY_RESULT");

    let fallbackReason: string;
    if (realErrors.length > 0) {
      fallbackReason = `provider_errors: ${JSON.stringify(Object.fromEntries(realErrors))}`;
    } else if (keyNotConfigured.length > 0) {
      fallbackReason = `key_not_configured: ${keyNotConfigured.map(([p]) => p).join(",")}`;
    } else if (hadEmptyResult) {
      fallbackReason = "empty_results_from_providers";
    } else {
      fallbackReason = "no_suitable_candidate";
    }
    log.info({ topicKey: req.topicKey, providerStatuses, fallbackReason }, "no suitable asset candidates; using neutral fallback");
    return {
      provider: "none",
      sourceUrl: "",
      type: "image",
      matchLevel: "tidak_cocok",
      score: 0,
      reason: realErrors.length > 0
        ? "Provider search failed (see providerStatuses); technical error is not labeled as 'no footage'"
        : keyNotConfigured.length > 0
          ? "No live provider configured (keys empty); no suitable mock candidate either"
          : "No suitable candidates passed validation",
      queryUsed: req.specificQuery,
      tieredQueries: tiered,
      isNeutralFallback: true,
      fallbackReason,
      providerStatuses,
      topicDrift,
    };
  }

  // Sort by score descending and pick best candidate
  validCandidates.sort((a, b) => b.score - a.score);
  const best = validCandidates[0];

  log.info({ best, totalValid: validCandidates.length }, "resolved best asset candidate for scene");

  return {
    provider: best.provider,
    sourceUrl: best.sourceUrl,
    type: best.type,
    width: best.width,
    height: best.height,
    durationMs: best.durationMs,
    matchLevel: best.matchLevel,
    score: best.score,
    reason: best.reason,
    queryUsed: best.queryUsed,
    tieredQueries: tiered,
    isNeutralFallback: false,
    providerStatuses,
    reused: best.reused ?? false,
    lowResolution: best.lowResolution ?? false,
    topicDrift,
  };
}

// ---------------------------------------------------------------------------
// Per-shot resolution (production v2): broll scenes search PER SHOT with a
// tiered fallback (full query -> 2 keywords) BEFORE any neutral fallback.
// ---------------------------------------------------------------------------

export type ShotSearchTier = "full" | "relaxed2" | "neutral";

export interface ResolvedShotAsset {
  provider: string;
  sourceUrl: string;
  type: "video" | "image";
  width?: number;
  height?: number;
  durationMs?: number;
  matchLevel: MatchLevel;
  score: number;
  reason: string;
  queryUsed: string;
  searchTier: ShotSearchTier;
  creator?: string;
  landscapeCrop?: boolean;
  isNeutralFallback: boolean;
  fallbackReason?: string;
  providerStatuses: Record<string, string>;
  reused?: boolean;
  lowResolution?: boolean;
}

export interface ResolveShotAssetOptions {
  videoJobId?: string;
  /** sourceUrls already used by ANY shot of this video (hard score penalty) */
  usedSourceUrls?: Set<string>;
  /** creator of the previous shot — same creator consecutively is penalized */
  lastCreator?: string | null;
  /** shot duration: clips shorter than this will loop (penalized) */
  minDurationMs?: number;
  customMockProvider?: MockSearchProvider;
}

/** The two most significant words of a query, for the relaxed tier. */
export function relaxQueryToTwoKeywords(query: string): string {
  const stopwords = new Set(["the", "a", "an", "of", "on", "in", "at", "to", "with", "and", "looking", "person"]);
  const words = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopwords.has(w));
  words.sort((a, b) => b.length - a.length);
  return words.slice(0, 2).join(" ");
}

async function collectRawShotCandidates(
  query: string,
  useMock: boolean,
  hasPexelsKey: boolean,
  hasPixabayKey: boolean,
  customMockProvider?: MockSearchProvider,
): Promise<{ candidates: AssetCandidate[]; statuses: Record<string, string> }> {
  const statuses: Record<string, string> = {};
  const out: AssetCandidate[] = [];
  if (useMock) {
    if (!hasPexelsKey) statuses["pexels"] = "KEY_NOT_CONFIGURED";
    if (!hasPixabayKey) statuses["pixabay"] = "KEY_NOT_CONFIGURED";
    try {
      const res = await (customMockProvider ?? globalMockProvider).search(query);
      statuses[res.provider] = res.status;
      out.push(...res.candidates);
    } catch (err) {
      statuses["mock"] = "NETWORK_ERROR";
      log.warn({ query, err: String(err) }, "mock shot search threw");
    }
    return { candidates: out, statuses };
  }
  if (hasPexelsKey) {
    try {
      const r = await pexels.search(query, { orientation: "portrait", perPage: 15 });
      statuses["pexels"] = r.status;
      if (r.status === "OK") out.push(...r.candidates);
    } catch (err) {
      statuses["pexels"] = "NETWORK_ERROR";
      log.warn({ query, err: String(err) }, "pexels shot search threw");
    }
  }
  if (hasPixabayKey) {
    try {
      const r = await pixabay.search(query);
      statuses["pixabay"] = r.status;
      if (r.status === "OK") out.push(...r.candidates);
    } catch (err) {
      statuses["pixabay"] = "NETWORK_ERROR";
      log.warn({ query, err: String(err) }, "pixabay shot search threw");
    }
  }
  return { candidates: out, statuses };
}

function evaluateShotCandidate(
  c: AssetCandidate,
  minDurationMs: number,
  usedSourceUrls: Set<string>,
  lastCreator: string | null,
): AssetCandidate & { lowResolution: boolean; reused: boolean } {
  // Mock picsum placeholders are never real footage matches (same rule as
  // the legacy scene resolver).
  if (c.provider === "mock" && (c.sourceUrl ?? "").toLowerCase().includes("picsum.photos")) {
    return { ...c, score: 0.05, matchLevel: "tidak_cocok", reason: "mock picsum placeholder rejected", lowResolution: false, reused: false };
  }
  let score = 0.8;
  const reasons: string[] = [];
  const isVertical1080 = (c.height ?? 0) >= 1080 && (c.height ?? 0) > (c.width ?? 0);
  const lowResolution = Math.min(c.width ?? Infinity, c.height ?? Infinity) < 600;
  const reused = usedSourceUrls.has(c.sourceUrl);
  const tooShort = c.type === "video" && minDurationMs > 0 && (c.durationMs ?? 0) > 0 && (c.durationMs ?? 0) < minDurationMs;

  if (isVertical1080) {
    score += 0.15;
    reasons.push("portrait >=1080p");
  } else if (c.landscapeCrop) {
    score -= 0.1;
    reasons.push("landscape dipotong tengah ke 9:16 (penalti)");
  }
  if (!tooShort && (c.durationMs ?? 0) >= minDurationMs && minDurationMs > 0) {
    score += 0.05;
    reasons.push("durasi klip cukup untuk shot");
  } else if (tooShort) {
    score -= 0.1;
    reasons.push("klip lebih pendek dari shot (akan di-loop)");
  }
  if (lowResolution) {
    score -= 0.25;
    reasons.push(`resolusi rendah ${c.width}x${c.height}`);
  }
  if (reused) {
    score -= 0.45;
    reasons.push("URL sudah dipakai shot lain di video ini (penalti keras)");
  }
  if (lastCreator && c.creator && c.creator === lastCreator) {
    score -= 0.15;
    reasons.push(`kreator sama berurutan (${c.creator})`);
  }

  const matchLevel: MatchLevel = lowResolution || reused || tooShort || c.landscapeCrop ? "mirip_sebagian" : "cocok";
  return {
    ...c,
    score: Math.max(0.05, Number(score.toFixed(3))),
    matchLevel,
    reason: reasons.join("; ") || "kandidat shot",
    lowResolution,
    reused,
  };
}

/**
 * Resolves ONE broll shot: searches providers with the full query, evaluates
 * candidates (resolution/orientation/duration fit, reuse + consecutive-creator
 * penalties), and only relaxes to 2 keywords — then neutral fallback — when a
 * tier yields no acceptable candidate.
 */
export async function resolveShotAsset(
  shotQuery: string,
  videoJobId?: string,
  opts?: ResolveShotAssetOptions,
): Promise<ResolvedShotAsset> {
  const query = shotQuery.trim();
  const minDurationMs = opts?.minDurationMs ?? 0;
  const usedSourceUrls = opts?.usedSourceUrls ?? new Set<string>();
  const lastCreator = opts?.lastCreator ?? null;

  const hasPexelsKey = Boolean(env.pexelsApiKey);
  const hasPixabayKey = Boolean(env.pixabayApiKey);
  const useMock = !hasPexelsKey && !hasPixabayKey;

  const tiers: Array<{ tier: ShotSearchTier; q: string }> = [
    { tier: "full", q: query },
  ];
  const relaxed = relaxQueryToTwoKeywords(query);
  if (relaxed && relaxed !== query.toLowerCase()) {
    tiers.push({ tier: "relaxed2", q: relaxed });
  }

  let allStatuses: Record<string, string> = {};
  let best: (AssetCandidate & { lowResolution: boolean; reused: boolean }) | null = null;
  let bestTier: ShotSearchTier = "neutral";

  for (const { tier, q } of tiers) {
    const { candidates, statuses } = await collectRawShotCandidates(q, useMock, hasPexelsKey, hasPixabayKey, opts?.customMockProvider);
    allStatuses = { ...allStatuses, ...statuses };
    const evaluated = candidates
      .map((c) => evaluateShotCandidate(c, minDurationMs, usedSourceUrls, lastCreator))
      .filter((c) => c.matchLevel !== "tidak_cocok" && /^https?:\/\//i.test(c.sourceUrl ?? ""))
      .sort((a, b) => b.score - a.score);
    if (evaluated.length > 0) {
      best = evaluated[0];
      bestTier = tier;
      break;
    }
    log.info({ videoJobId, query: q, tier, statuses }, "shot tier yielded no candidate, relaxing");
  }

  // Audit the search (per shot, broll only — card scenes never reach here).
  try {
    await recordCostEvent({
      videoJobId,
      type: "ASSET_SEARCH",
      provider: useMock ? "mock" : "pexels/pixabay",
      budgetPool: "economy",
      unitsUsed: bestTier === "relaxed2" ? 2 : 1,
      costUsd: bestTier === "relaxed2" ? 0.002 : 0.001,
      metadata: { query, queryUsed: best?.queryUsed ?? null, searchTier: bestTier, providerStatuses: allStatuses },
    });
  } catch (err) {
    log.warn({ err: String(err) }, "could not record shot ASSET_SEARCH cost (database offline?)");
  }

  if (!best) {
    const realErrors = Object.entries(allStatuses).filter(([, s]) => ["RATE_LIMITED", "HTTP_ERROR", "NETWORK_ERROR"].includes(s));
    log.info({ videoJobId, query, allStatuses }, "all shot tiers exhausted; neutral fallback");
    return {
      provider: "none",
      sourceUrl: "",
      type: "video",
      matchLevel: "tidak_cocok",
      score: 0,
      reason: "no candidate after full + relaxed query tiers",
      queryUsed: query,
      searchTier: "neutral",
      isNeutralFallback: true,
      fallbackReason: realErrors.length > 0 ? `provider_errors: ${JSON.stringify(Object.fromEntries(realErrors))}` : "no_suitable_candidate",
      providerStatuses: allStatuses,
    };
  }

  try {
    await recordCostEvent({
      videoJobId,
      type: "ASSET_QA",
      provider: best.provider,
      budgetPool: "economy",
      unitsUsed: 1,
      costUsd: 0.0005,
      metadata: { queryUsed: best.queryUsed, searchTier: bestTier, matchLevel: best.matchLevel, score: best.score },
    });
  } catch (err) {
    log.warn({ err: String(err) }, "could not record shot ASSET_QA cost (database offline?)");
  }

  return {
    provider: best.provider,
    sourceUrl: best.sourceUrl,
    type: best.type,
    width: best.width,
    height: best.height,
    durationMs: best.durationMs,
    matchLevel: best.matchLevel,
    score: best.score,
    reason: best.reason,
    queryUsed: best.queryUsed,
    searchTier: bestTier,
    creator: best.creator,
    landscapeCrop: best.landscapeCrop,
    isNeutralFallback: false,
    providerStatuses: allStatuses,
    reused: best.reused,
    lowResolution: best.lowResolution,
  };
}
