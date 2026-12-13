/** applyEdits: hanya jalur teks + preset yang diizinkan — tes offline. */
import { applyEdits, isEditablePath, EditsSchema } from "../core/revision/storyboard-edit.js";

let failed = 0;
const ok = (c: boolean, n: string) => { console.log(`${c ? "ok  " : "FAIL"} ${n}`); if (!c) failed++; };
const intent = { elements: [
  { id: "title", type: "heading", text: "Halo", enter: { preset: "wordStagger" } },
  { id: "c1", type: "card", title: "Kartu", mono: ["a", "b"], enter: { preset: "stagger" } },
  { id: "chk", type: "checklist", items: [{ text: "x", at: "vo0:t1" }], enter: { preset: "tiltSettle" } },
] };
const out = applyEdits(intent, [{ elementId: "title", path: "text", value: "Baru" }, { elementId: "c1", path: "mono.1", value: "z" }, { elementId: "chk", path: "items.0.text", value: "y" }, { elementId: "c1", enterPreset: "popIn" }]) as typeof intent;
ok(out.elements[0].text === "Baru" && (out.elements[1] as any).mono[1] === "z" && (out.elements[2] as any).items[0].text === "y", "teks diterapkan");
ok(out.elements[1].enter.preset === "popIn", "preset diterapkan");
ok(intent.elements[0].text === "Halo", "tidak memodifikasi aslinya");
ok(!isEditablePath("id") && !isEditablePath("layout.zone") && !isEditablePath("items.0.at") && !isEditablePath("resolved.x") && isEditablePath("mono.0"), "jalur sensitif ditolak");
let err = "";
try { applyEdits(intent, [{ elementId: "title", path: "layout.zone", value: "x" }]); } catch (e) { err = String(e); }
ok(/tidak boleh diubah/.test(err), "edit layout ditolak");
try { applyEdits(intent, [{ elementId: "tidak-ada", path: "text", value: "x" }]); err = ""; } catch (e) { err = String(e); }
ok(/tidak ada/.test(err), "elemen tak dikenal ditolak");
ok(!EditsSchema.safeParse([{ elementId: "title", enterPreset: "preset-karangan" }]).success, "preset di luar enum ditolak");
console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
