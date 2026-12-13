/** Server whisper persisten: protokol JSON-lines, serialisasi, pemulihan crash/timeout — tes offline (server tiruan). */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { WhisperServer } from "../video/timeline/whisper-server.js";

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };

const dir = await mkdtemp(path.join(tmpdir(), "whisper-fake-"));
const script = path.join(dir, "fake.js");
await writeFile(script, `
const rl = require("readline").createInterface({ input: process.stdin });
const started = Date.now();
setTimeout(() => process.stdout.write(JSON.stringify({ ready: true }) + "\\n"), 150);
let n = 0;
rl.on("line", (line) => {
  const req = JSON.parse(line);
  if (req.cmd === "quit") process.exit(0);
  n++;
  if (req.wav === "crash") process.exit(3);
  if (req.wav === "hang") return;
  if (req.wav === "boom") return process.stdout.write(JSON.stringify({ id: req.id, ok: false, error: "rusak" }) + "\\n");
  setTimeout(() => process.stdout.write(JSON.stringify({ id: req.id, ok: true, words: [{ word: req.wav, start: 0, end: 0.2 }], n, pid: process.pid }) + "\\n"), 20);
});
`);

try {
  const srv = new WhisperServer({ command: process.execPath, args: [script], idleMs: 0, startTimeoutMs: 5000 });
  const t0 = Date.now();
  const r1 = await srv.request({ wav: "a" }, 3000);
  const firstMs = Date.now() - t0;
  const t1 = Date.now();
  const r2 = await srv.request({ wav: "b" }, 3000);
  const secondMs = Date.now() - t1;
  ok(r1.pid === r2.pid && srv.starts === 1, "model/proses dimuat sekali untuk beberapa permintaan", `starts=${srv.starts}`);
  ok(secondMs < firstMs, "permintaan berikutnya lebih cepat (tanpa muat ulang)", `${firstMs}ms → ${secondMs}ms`);

  const many = await Promise.all(["c", "d", "e", "f"].map((w) => srv.request({ wav: w }, 3000)));
  ok(many.map((m) => (m.words as Array<{ word: string }>)[0].word).join("") === "cdef" && srv.starts === 1, "permintaan paralel dilayani berurutan dan benar");

  let err = "";
  try { await srv.request({ wav: "boom" }, 3000); } catch (e) { err = String(e); }
  ok(/rusak/.test(err), "galat per permintaan dilaporkan");
  const after = await srv.request({ wav: "g" }, 3000);
  ok(after.ok === true && srv.starts === 1, "server tetap hidup setelah galat permintaan");

  err = "";
  try { await srv.request({ wav: "crash" }, 3000); } catch (e) { err = String(e); }
  ok(/berhenti/.test(err), "crash terdeteksi");
  const rec = await srv.request({ wav: "h" }, 5000);
  ok(rec.ok === true && srv.starts === 2, "proses baru dimulai setelah crash", `starts=${srv.starts}`);

  err = "";
  const th = Date.now();
  try { await srv.request({ wav: "hang" }, 400); } catch (e) { err = String(e); }
  ok(/timeout/.test(err) && Date.now() - th < 2000, "permintaan macet kena timeout");
  const rec2 = await srv.request({ wav: "i" }, 5000);
  ok(rec2.ok === true && srv.starts === 3, "pulih setelah timeout (proses baru)", `starts=${srv.starts}`);
  srv.shutdown();
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
