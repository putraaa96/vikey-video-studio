import { prisma } from "../../core/db.js";
import { childLogger } from "../../core/logger/index.js";
import { resolveShotAsset, ResolvedShotAsset } from "../../video/asset-engine/index.js";
import { ProductionOutput } from "../../core/validator/schemas.js";
import type { Prisma } from "@prisma/client";
import { commitStoryboardVersion } from "../../core/storyboard/commit.js";

const log = childLogger("agent:asset");

export interface AssetAgentInput {
  videoJobId: string;
  production: ProductionOutput;
}

async function commitProducedStoryboard(videoJobId: string, sceneId: string, candidate: unknown): Promise<void> {
  if (!candidate) return;
  const committed = await commitStoryboardVersion({ db: prisma, videoJobId, sceneId, version: 1, value: candidate });
  await prisma.storyboardEvent.create({ data: { videoJobId, sceneId, storyboardVersionId: committed.version.id, requestId: `production-${sceneId}-1`, baseVersion: 0, action: "PRODUCTION_STORYBOARD", newIntentHash: committed.result.intentHash, newStoryboardHash: committed.result.storyboardHash, result: committed.result.status, reason: committed.result.reason } });
}

interface StoredShot {
  visualDirection: string;
  assetQuery: string;
  queryUsed: string;
  provider: string;
  sourceUrl: string;
  assetId: string | null;
  matchLevel: string;
  score: number;
  width?: number;
  height?: number;
  durationMs?: number;
  searchTier: string;
  isNeutralFallback: boolean;
  fallbackReason?: string;
  reused?: boolean;
  creator?: string;
}

function resolvedOk(r: ResolvedShotAsset): boolean {
  return !r.isNeutralFallback && Boolean(r.sourceUrl);
}

async function createAssetRow(
  videoJobId: string,
  r: ResolvedShotAsset,
  sceneIndex: number,
  shotIndex: number,
): Promise<{ id: string } | null> {
  return prisma.asset.create({
    data: {
      provider: r.provider,
      sourceUrl: r.sourceUrl,
      type: r.type,
      query: JSON.stringify({
        queryUsed: r.queryUsed,
        searchTier: r.searchTier,
        matchLevel: r.matchLevel,
        reason: r.reason,
        providerStatuses: r.providerStatuses,
        reused: r.reused ?? false,
        lowResolution: r.lowResolution ?? false,
        sceneIndex,
        shotIndex,
      }),
      width: r.width,
      height: r.height,
      durationMs: r.durationMs,
      qaScore: r.score,
    },
  });
}

function toStoredShot(query: string, r: ResolvedShotAsset, assetId: string | null, queryUsed?: string): StoredShot {
  return {
    visualDirection: query,
    assetQuery: query,
    queryUsed: queryUsed ?? r.queryUsed,
    provider: r.provider,
    sourceUrl: r.sourceUrl,
    assetId,
    matchLevel: r.matchLevel,
    score: r.score,
    width: r.width,
    height: r.height,
    durationMs: r.durationMs,
    searchTier: r.searchTier,
    isNeutralFallback: r.isNeutralFallback,
    fallbackReason: r.fallbackReason,
    reused: r.reused,
    creator: r.creator,
  };
}

/**
 * Asset Agent (v2): ONLY "broll" scenes touch the asset APIs — one search per
 * shot (2-3 shots per scene) with tiered fallback and cross-shot reuse
 * penalties. Card scenes (stat/list/textcard) make no asset API call and no
 * asset cost event. Persisted per scene:
 *   - scene_type            ("broll" | "stat" | "list" | "textcard")
 *   - shots_json            (per-shot resolution audit incl. provider/match)
 *   - asset_id + asset_query (first broll shot, kept for legacy consumers)
 */
export async function runAssetAgent(input: AssetAgentInput) {
  const scenes = [];

  const job = await prisma.videoJob.findUnique({
    where: { id: input.videoJobId },
    select: { topic: true },
  });
  log.info({ videoJobId: input.videoJobId, topic: job?.topic }, "resolving per-shot assets (broll only)");

  const usedSourceUrls = new Set<string>();
  let lastCreator: string | null = null;

  for (let i = 0; i < input.production.scenes.length; i++) {
    const s = input.production.scenes[i];
    const sceneType = s.sceneType ?? "broll"; // legacy plans behave as broll

    // PROMPT-v2 Fase 3: scene motion TIDAK memanggil API aset (visual dibuat
    // kode); spec motion tersimpan apa adanya di shots_json untuk timeline.
    if (sceneType === "motion") {
      const motion = (s as { motion?: unknown }).motion;
      const scene = await prisma.scene.create({
        data: {
          videoJobId: input.videoJobId,
          sceneIndex: i,
          startSecond: s.startSecond,
          endSecond: s.endSecond,
          visualDirection: s.visualDirection,
          voiceOver: s.voiceOver,
          textOverlay: s.textOverlay,
          assetQuery: "",
          assetId: null,
          sceneType,
          shotsJson: {
            kind: "motion",
            motion: motion as Prisma.InputJsonValue,
          } as unknown as Prisma.InputJsonValue,
          status: "READY",
        },
      });
      await commitProducedStoryboard(input.videoJobId, scene.id, (s as { storyboard?: unknown }).storyboard);
      scenes.push(scene);
      log.info(
        { videoJobId: input.videoJobId, sceneIndex: i, template: (motion as { template?: string })?.template },
        "motion scene planned (no asset call)",
      );
      continue;
    }

    if (sceneType !== "broll") {
      // Card scene: typography over a BLURRED clip when card.bgQuery exists
      // (max 1 plain-gradient card is enforced by the production guard). If
      // the card would sit longer than ~4s, resolve ONE broll tail shot so
      // no static screen exceeds 4 seconds.
      const card = (s.card ?? {}) as { bgQuery?: string };
      const sceneDur = Math.max(0, s.endSecond - s.startSecond);
      const bgQuery = (card.bgQuery ?? "").trim();
      const tailQuery = (bgQuery || (s.assetQuery ?? "")).trim();

      let cardBg: StoredShot | null = null;
      if (bgQuery) {
        const r = await resolveShotAsset(bgQuery, input.videoJobId, { usedSourceUrls, lastCreator });
        if (resolvedOk(r)) {
          const asset = await createAssetRow(input.videoJobId, r, i, -1);
          if (r.sourceUrl) {
            usedSourceUrls.add(r.sourceUrl);
            lastCreator = r.creator ?? lastCreator;
          }
          cardBg = toStoredShot(bgQuery, r, asset?.id ?? null);
        }
      }

      let cardTail: StoredShot | null = null;
      if (sceneDur > 4.05 && tailQuery) {
        const r = await resolveShotAsset(tailQuery, input.videoJobId, { usedSourceUrls, lastCreator });
        if (resolvedOk(r)) {
          const asset = await createAssetRow(input.videoJobId, r, i, -2);
          if (r.sourceUrl) {
            usedSourceUrls.add(r.sourceUrl);
            lastCreator = r.creator ?? lastCreator;
          }
          cardTail = toStoredShot(tailQuery, r, asset?.id ?? null);
        }
      }

      const scene = await prisma.scene.create({
        data: {
          videoJobId: input.videoJobId,
          sceneIndex: i,
          startSecond: s.startSecond,
          endSecond: s.endSecond,
          visualDirection: s.visualDirection,
          voiceOver: s.voiceOver,
          textOverlay: s.textOverlay,
          assetQuery: "",
          assetId: cardBg?.assetId ?? null,
          sceneType,
          shotsJson: {
            card: (s.card ?? {}) as Prisma.InputJsonValue,
            kind: sceneType,
            cardBg,
            cardTail,
          } as unknown as Prisma.InputJsonValue,
          status: "READY",
        },
      });
      await commitProducedStoryboard(input.videoJobId, scene.id, (s as { storyboard?: unknown }).storyboard);
      scenes.push(scene);
      log.info(
        { videoJobId: input.videoJobId, sceneIndex: i, sceneType, hasBg: Boolean(cardBg), hasTail: Boolean(cardTail) },
        "card scene resolved (blurred bg + optional broll tail)",
      );
      continue;
    }

    const shots = (s.shots?.length ? s.shots : [{ visualDirection: s.visualDirection, assetQuery: s.assetQuery }]).slice(0, 3);
    const storedShots: StoredShot[] = [];
    let primaryAssetId: string | null = null;
    let primaryQueryUsed = "";

    for (let k = 0; k < shots.length; k++) {
      const shot = shots[k];
      const resolved = await resolveShotAsset(shot.assetQuery, input.videoJobId, {
        usedSourceUrls,
        lastCreator,
      });

      const asset = resolved.sourceUrl
        ? await prisma.asset.create({
            data: {
              provider: resolved.provider,
              sourceUrl: resolved.sourceUrl,
              type: resolved.type,
              query: JSON.stringify({
                queryUsed: resolved.queryUsed,
                searchTier: resolved.searchTier,
                matchLevel: resolved.matchLevel,
                reason: resolved.reason,
                providerStatuses: resolved.providerStatuses,
                reused: resolved.reused ?? false,
                lowResolution: resolved.lowResolution ?? false,
                sceneIndex: i,
                shotIndex: k,
              }),
              width: resolved.width,
              height: resolved.height,
              durationMs: resolved.durationMs,
              qaScore: resolved.score,
            },
          })
        : null;

      if (resolved.sourceUrl) {
        usedSourceUrls.add(resolved.sourceUrl);
        lastCreator = resolved.creator ?? lastCreator;
      }
      if (k === 0) {
        primaryAssetId = asset?.id ?? null;
        primaryQueryUsed = resolved.queryUsed;
      }

      storedShots.push({
        visualDirection: shot.visualDirection,
        assetQuery: shot.assetQuery,
        queryUsed: resolved.queryUsed,
        provider: resolved.provider,
        sourceUrl: resolved.sourceUrl,
        assetId: asset?.id ?? null,
        matchLevel: resolved.matchLevel,
        score: resolved.score,
        width: resolved.width,
        height: resolved.height,
        durationMs: resolved.durationMs,
        searchTier: resolved.searchTier,
        isNeutralFallback: resolved.isNeutralFallback,
        fallbackReason: resolved.fallbackReason,
        reused: resolved.reused,
        creator: resolved.creator,
      });
    }

    const scene = await prisma.scene.create({
      data: {
        videoJobId: input.videoJobId,
        sceneIndex: i,
        startSecond: s.startSecond,
        endSecond: s.endSecond,
        visualDirection: s.visualDirection,
        voiceOver: s.voiceOver,
        textOverlay: s.textOverlay,
        assetQuery: primaryQueryUsed,
        assetId: primaryAssetId,
        sceneType: "broll",
        shotsJson: { shots: storedShots } as unknown as Prisma.InputJsonValue,
        status: "READY",
      },
    });
    await commitProducedStoryboard(input.videoJobId, scene.id, (s as { storyboard?: unknown }).storyboard);
    scenes.push(scene);
  }

  log.info(
    { videoJobId: input.videoJobId, count: scenes.length, brollShots: usedSourceUrls.size },
    "per-shot asset resolution complete (broll only; cards skipped)",
  );
  return scenes;
}
