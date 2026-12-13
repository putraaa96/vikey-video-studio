import { createRequire } from "node:module";
import path from "node:path";
import { env } from "../../core/env.js";

/**
 * Fase 6: SATU bundle Remotion per proses worker, dipakai ulang oleh semua
 * scene dan moodboard (sebelumnya tiap scene/still membuka bundle sendiri,
 * ~20 dtk overhead per scene). API Remotion dimuat dari remotion/node_modules.
 */
type BundlerApi = { bundle: (opts: { entryPoint: string }) => Promise<string> };
type RendererApi = {
  selectComposition: (o: Record<string, unknown>) => Promise<unknown>;
  renderMedia: (o: Record<string, unknown>) => Promise<unknown>;
  renderStill: (o: Record<string, unknown>) => Promise<unknown>;
};

let remotionApi: { bundler: BundlerApi; renderer: RendererApi } | null = null;
let bundlePromise: Promise<string> | null = null;

function api() {
  if (!remotionApi) {
    const req = createRequire(path.resolve(process.cwd(), "remotion", "package.json"));
    remotionApi = { bundler: req("@remotion/bundler"), renderer: req("@remotion/renderer") };
  }
  return remotionApi;
}

/** URL hasil bundle (di-memo). Gagal bundle tidak di-memo agar bisa dicoba lagi. */
export function getServeUrl(): Promise<string> {
  if (!bundlePromise) {
    bundlePromise = api()
      .bundler.bundle({ entryPoint: path.resolve(process.cwd(), "remotion", "src", "index.tsx") })
      .catch((err) => {
        bundlePromise = null;
        throw err;
      });
  }
  return bundlePromise;
}

function common(serveUrl: string, inputProps: unknown) {
  return {
    serveUrl,
    inputProps,
    timeoutInMilliseconds: env.remotionTimeoutS * 1000,
    ...(env.remotionBrowserExecutable ? { browserExecutable: env.remotionBrowserExecutable } : {}),
  };
}

/** Render satu composition ke MP4 (h264) memakai bundle bersama. */
export async function renderCompositionToMp4(opts: { compositionId: string; inputProps: unknown; outputLocation: string; scale?: number }): Promise<void> {
  const serveUrl = await getServeUrl();
  const { renderer } = api();
  const base = common(serveUrl, opts.inputProps);
  const composition = await renderer.selectComposition({ ...base, id: opts.compositionId });
  await renderer.renderMedia({
    ...base,
    composition,
    codec: "h264",
    outputLocation: opts.outputLocation,
    concurrency: env.remotionConcurrency,
    ...(opts.scale && opts.scale < 1 ? { scale: opts.scale } : {}),
  });
}

/** Render satu still PNG memakai bundle bersama. */
export async function renderCompositionStill(opts: { compositionId: string; inputProps: unknown; output: string; frame: number; imageFormat?: "png" | "jpeg"; jpegQuality?: number }): Promise<void> {
  const serveUrl = await getServeUrl();
  const { renderer } = api();
  const base = common(serveUrl, opts.inputProps);
  const composition = await renderer.selectComposition({ ...base, id: opts.compositionId });
  await renderer.renderStill({ ...base, composition, output: opts.output, frame: opts.frame, imageFormat: opts.imageFormat ?? "png", ...(opts.jpegQuality ? { jpegQuality: opts.jpegQuality } : {}) });
}
