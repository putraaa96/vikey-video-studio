import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { childLogger } from "../../core/logger/index.js";

const log = childLogger("whisper-server");

export type WhisperServerOptions = {
  command: string;
  /** argumen sebelum "--serve" (mis. [script, "--model", "base", ...]) */
  args: string[];
  /** matikan proses bila tidak dipakai selama ini (ms); 0 = tidak pernah */
  idleMs?: number;
  /** batas menunggu server siap memuat model (ms) */
  startTimeoutMs?: number;
};

type Pending = { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

/**
 * Proses faster-whisper persisten: model dimuat SEKALI, permintaan diproses
 * berurutan lewat JSON-lines. Crash/timeout → proses dibunuh dan permintaan
 * berikutnya memulai yang baru; pemanggil boleh jatuh ke mode sekali-jalan.
 */
export class WhisperServer {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private pending = new Map<string, Pending>();
  private queue: Promise<unknown> = Promise.resolve();
  private idleTimer: NodeJS.Timeout | null = null;
  starts = 0;

  constructor(private readonly opts: WhisperServerOptions) {}

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    this.starts++;
    const child = spawn(this.opts.command, [...this.opts.args, "--serve"], { stdio: ["pipe", "pipe", "pipe"] });
    this.child = child;
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => { stderr = (stderr + d.toString()).slice(-600); });
    const rl = createInterface({ input: child.stdout });
    this.ready = new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => { reject(new Error("whisper server tidak siap tepat waktu")); this.kill(); }, this.opts.startTimeoutMs ?? 120_000);
      rl.on("line", (line) => {
        let msg: Record<string, unknown>;
        try { msg = JSON.parse(line); } catch { return; }
        if (msg.ready) { clearTimeout(t); resolve(); return; }
        const p = this.pending.get(String(msg.id));
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(String(msg.id));
        if (msg.ok) p.resolve(msg); else p.reject(new Error(String(msg.error ?? "gagal")));
      });
      child.once("error", (e) => { clearTimeout(t); reject(e); });
      child.once("exit", (code) => {
        clearTimeout(t);
        const err = new Error(`whisper server berhenti (kode ${code}) ${stderr.slice(-200)}`);
        reject(err);
        for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(err); }
        this.pending.clear();
        if (this.child === child) { this.child = null; this.ready = null; }
      });
    });
    this.ready.catch(() => undefined);
    return this.ready;
  }

  private kill(): void {
    const c = this.child;
    this.child = null;
    this.ready = null;
    if (c && !c.killed) c.kill("SIGKILL");
  }

  private armIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    const ms = this.opts.idleMs ?? 300_000;
    if (ms > 0) this.idleTimer = setTimeout(() => { log.info("whisper server idle; dimatikan"); this.shutdown(); }, ms);
    this.idleTimer?.unref?.();
  }

  /** Satu permintaan (diserialkan). Melempar bila gagal/timeout. */
  request(payload: { wav: string; prompt?: string; lang?: string }, timeoutMs: number): Promise<Record<string, unknown>> {
    const run = async (): Promise<Record<string, unknown>> => {
      await this.start();
      const child = this.child;
      if (!child) throw new Error("whisper server tidak berjalan");
      const id = randomUUID();
      const result = new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`whisper timeout ${timeoutMs}ms`));
          this.kill(); // proses macet: mulai baru pada permintaan berikut
        }, timeoutMs);
        this.pending.set(id, { resolve, reject, timer });
      });
      child.stdin.write(JSON.stringify({ id, ...payload }) + "\n");
      try { return await result; } finally { this.armIdle(); }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  shutdown(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    const c = this.child;
    if (c && !c.killed) { try { c.stdin.write(JSON.stringify({ cmd: "quit" }) + "\n"); } catch { /* sudah tertutup */ } setTimeout(() => c.kill("SIGKILL"), 1500).unref?.(); }
    this.child = null;
    this.ready = null;
  }
}
