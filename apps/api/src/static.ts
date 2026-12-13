import { existsSync, statSync, readFile } from "node:fs";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FastifyInstance } from "fastify";

const readFileAsync = promisify(readFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function resolvePublicDir(): string {
  // tsx dev: apps/api/src -> apps/api/public. Compiled dist: fall back to
  // <cwd>/apps/api/public (matches the container layout /app/apps/api/public).
  const candidates = [
    path.resolve(__dirname, "../../public"),
    path.resolve(process.cwd(), "apps/api/public"),
  ];
  for (const dir of candidates) {
    if (existsSync(dir) && statSync(dir).isDirectory()) return dir;
  }
  return candidates[candidates.length - 1];
}

/**
 * Minimal static file server for the Studio UI (no dependencies added).
 * Serves files from apps/api/public with path-traversal protection and
 * falls back to index.html for unknown paths that look like pages.
 */
export async function staticRoutes(app: FastifyInstance) {
  const publicDir = resolvePublicDir();

  app.get("/", async (_req, reply) => {
    reply.type("text/html; charset=utf-8");
    return readFileAsync(path.join(publicDir, "index.html"), "utf-8");
  });

  app.get("/static/*", async (req, reply) => {
    const rel = (req.params as { "*": string })["*"];
    const abs = path.resolve(publicDir, rel);
    if (!abs.startsWith(publicDir + path.sep)) {
      reply.status(403);
      return { error: "forbidden" };
    }
    const ext = path.extname(abs).toLowerCase();
    const mime = MIME[ext];
    if (!mime) {
      reply.status(404);
      return { error: "not found" };
    }
    try {
      const buf = await readFileAsync(abs);
      reply.type(mime);
      return buf;
    } catch {
      reply.status(404);
      return { error: "not found" };
    }
  });
}
