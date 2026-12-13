/** Aturan variasi pola — tes offline. */
import { enforceArcVariety, forbiddenPatternsFor, patternVariety, maxPerPattern } from "../core/storyboard/variety.js";
import type { PatternId } from "../core/storyboard/patterns.js";

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };

const bad: PatternId[] = ["statement", "statement", "statement", "chat-demo", "chat-demo", "compare-cards", "statement", "cta"];
const fixed = enforceArcVariety(bad);
const rep = patternVariety(fixed);
ok(rep.warnings.length === 0, "arc dengan pengulangan diperbaiki", `${fixed.join(",")} (${(rep.ratio * 100).toFixed(0)}%)`);
ok(fixed[fixed.length - 1] === "cta", "cta penutup tidak diganti");
ok(JSON.stringify(enforceArcVariety(bad)) === JSON.stringify(fixed), "deterministik");
const same = enforceArcVariety(["chat-demo", "compare-cards", "step-strip", "flow-cards", "handoff", "statement", "cta"]);
ok(same.join() === "chat-demo,compare-cards,step-strip,flow-cards,handoff,statement,cta", "arc yang sudah beragam tidak diubah");
ok(patternVariety(["statement", "statement"]).warnings.length === 1, "pelanggaran berurutan dilaporkan");
ok(patternVariety(["chat-demo", "compare-cards", "chat-demo", "step-strip", "chat-demo"]).warnings.length === 1, "pola >2× dilaporkan", `cap=${maxPerPattern(5)}`);
const forbid = forbiddenPatternsFor(["chat-demo", "compare-cards", "chat-demo", "step-strip"], 1);
ok(forbid.includes("chat-demo") && !forbid.includes("compare-cards"), "forbid = tetangga, bukan usulan sendiri", forbid.join(","));
console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
