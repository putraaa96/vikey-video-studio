import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { env } from "./env.js";

// Shared Redis connection for BullMQ. maxRetriesPerRequest must be null
// per BullMQ's requirements for blocking connections.
export const redisConnection = new Redis(env.redisUrl, {
  maxRetriesPerRequest: null,
});

export const AGENT_QUEUE_NAME = "vikey-agent-pipeline";
export const RENDER_QUEUE_NAME = "vikey-render";
export const IDEAS_QUEUE_NAME = "vikey-studio-ideas";
export const MOODBOARD_QUEUE_NAME = "vikey-moodboard";
export const REVISE_QUEUE_NAME = "vikey-revise";

export interface AgentPipelineJobData {
  videoJobId: string;
}

export interface RenderJobData {
  videoJobId: string;
  /** Fase 7: render hanya dari snapshot LOCKED ini (wajib segar) */
  snapshotId?: string;
  /** Fase 7: render PREVIEW dari storyboard saat ini (bukan deliverable, tanpa snapshot) */
  preview?: boolean;
  /** Fase 8: jalankan render canary (bukan render video) */
  canary?: boolean;
  rebaseline?: boolean;
}

export interface StudioIdeasJobData {
  requestId: string;
}

export const agentQueue = new Queue<AgentPipelineJobData>(AGENT_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { age: 3600 },
    removeOnFail: { age: 86400 },
  },
});

export const renderQueue = new Queue<RenderJobData>(RENDER_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: "exponential", delay: 10000 },
    removeOnComplete: { age: 3600 },
    removeOnFail: { age: 86400 },
  },
});

// Satu panggilan LLM murah per permintaan ide; tanpa retry otomatis agar
// tidak pernah dobel-spending — pengguna bisa mencoba lagi dari UI.
export const ideasQueue = new Queue<StudioIdeasJobData>(IDEAS_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: { age: 3600 },
    removeOnFail: { age: 86400 },
  },
});

// Moodboard JPG dirender di render-worker (butuh Chromium + Remotion); API
// hanya mengantre dan menunggu hasilnya.
export interface MoodboardJobData {
  videoJobId: string;
}
export const moodboardQueue = new Queue<MoodboardJobData>(MOODBOARD_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: { attempts: 1, removeOnComplete: { age: 600 }, removeOnFail: { age: 3600 } },
});

// Fase 7: revisi VO satu beat (TTS ulang + storyboard beat dibangun ulang).
// Tanpa retry otomatis: LLM + TTS berbayar; pengguna mengulang dari API.
export interface ReviseJobData {
  videoJobId: string;
  sceneIndex: number;
  /** revisi VO (kind "voice", default) */
  voiceOver?: string;
  requestId: string;
  /** "edit" = edit cepat storyboard dari UI (teks/preset) */
  kind?: "voice" | "edit";
  edits?: unknown;
}
export const reviseQueue = new Queue<ReviseJobData>(REVISE_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: { attempts: 1, removeOnComplete: { age: 3600 }, removeOnFail: { age: 86400 } },
});
