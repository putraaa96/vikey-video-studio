/* Vikey Studio — util murni (tanpa DOM). Dimuat sebelum app.js.
   Dapat diuji dari Node: globalThis.StudioUtil diekspos apa adanya. */
"use strict";

(function (root) {
  const STAGES = [
    "CREATED", "PLANNING", "GENERATING", "VALIDATING_JSON", "ASSET_PROCESSING",
    "VOICE_PROCESSING", "RENDERING", "QUALITY_REVIEW", "READY_TO_RENDER", "DONE",
  ];
  /* SCENE_REPAIR/CONTINUITY_CHECK ada di loop review -> setara QUALITY_REVIEW. */
  const STAGE_ALIASES = { SCENE_REPAIR: "QUALITY_REVIEW", CONTINUITY_CHECK: "QUALITY_REVIEW" };

  const TERMINAL_STATES = ["DONE", "FAILED", "HUMAN_REVIEW_REQUIRED"];

  const STATE_LABELS = {
    CREATED: "dibuat",
    PLANNING: "perencanaan",
    GENERATING: "riset & naskah",
    VALIDATING_JSON: "validasi JSON",
    ASSET_PROCESSING: "aset",
    VOICE_PROCESSING: "voice-over",
    RENDERING: "render",
    QUALITY_REVIEW: "review kualitas",
    SCENE_REPAIR: "perbaikan scene",
    CONTINUITY_CHECK: "cek kontinuitas",
    READY_TO_RENDER: "siap render",
    HUMAN_REVIEW_REQUIRED: "perlu review manual",
    DONE: "selesai",
    FAILED: "gagal",
  };

  const STATE_MARKS = {
    DONE: "✔", FAILED: "✖", HUMAN_REVIEW_REQUIRED: "!",
  };

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[c]);
  }

  function fmtUsd(v) {
    const n = Number(v ?? 0);
    let s = n.toFixed(4);
    if (s.indexOf(".") > 0) s = s.replace(/0+$/, "");
    if (s.endsWith(".")) s += "00";
    return "$" + s;
  }

  function fmtTime(iso) {
    if (!iso) return "-";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "-";
    return d.toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  function fmtDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s < 60) return s + " dtk";
    const m = Math.floor(s / 60);
    const rest = s % 60;
    if (m < 60) return rest ? m + " mnt " + rest + " dtk" : m + " mnt";
    const h = Math.floor(m / 60);
    return h + " jam " + (m % 60) + " mnt";
  }

  function fmtBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return b + " B";
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + " KB";
    if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + " MB";
    return (b / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  }

  function percent(part, total) {
    if (!total || total <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((part / total) * 100)));
  }

  /* Normalisasi topik untuk deteksi duplikat (sederhana, deterministic):
     lowercase, hanya huruf+angka (unicode), spasi dirapatkan. */
  function normalizeTopic(t) {
    return String(t ?? "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .replace(/\s+/g, " ");
  }

  function stageIndex(state) {
    const s = STAGE_ALIASES[state] ?? state;
    const i = STAGES.indexOf(s);
    return i < 0 ? 0 : i;
  }

  function isTerminal(state) {
    return TERMINAL_STATES.includes(state);
  }

  function isActive(state) {
    return !isTerminal(state);
  }

  function stateLabel(state) {
    return STATE_LABELS[state] ?? String(state ?? "").toLowerCase();
  }

  function stateMark(state) {
    if (state === "DONE") return STATE_MARKS.DONE;
    if (state === "FAILED") return STATE_MARKS.FAILED;
    if (state === "HUMAN_REVIEW_REQUIRED") return STATE_MARKS["!"];
    return isActive(state) ? "◐" : "●";
  }

  /* Kelompok status untuk filter daftar job. */
  function classifyStatus(state) {
    if (state === "DONE") return "done";
    if (state === "FAILED") return "failed";
    if (state === "HUMAN_REVIEW_REQUIRED") return "review";
    return "active";
  }

  /* Filter + pencari klien untuk daftar job. */
  function filterJobs(jobs, opts) {
    const o = opts || {};
    const q = (o.query ?? "").trim().toLowerCase();
    return (jobs || []).filter((j) => {
      if (o.status && o.status !== "all" && classifyStatus(j.state) !== o.status) return false;
      if (q) {
        const hay = (j.title + " " + (j.topic ?? "")).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  /* Estimasi sisa waktu batch: rata-rata durasi item selesai × item tertunda.
     Durasi item = selisih updatedAt - createdAt item DONE (approx). */
  function estimateBatchRemainingSeconds(batch, nowMs) {
    const items = (batch && batch.items) || [];
    const now = nowMs ?? Date.now();
    const doneItems = items.filter((i) => i.status === "DONE" && i.createdAt && i.updatedAt);
    const pendingCount = items.filter((i) => i.status === "PENDING").length;
    if (pendingCount === 0) return 0;
    if (!doneItems.length) return null; // belum ada data dasar
    const avgMs = doneItems.reduce((acc, i) => {
      const d = new Date(i.updatedAt).getTime() - new Date(i.createdAt).getTime();
      return acc + Math.max(0, d);
    }, 0) / doneItems.length;
    return (avgMs * pendingCount) / 1000;
  }

  function debounce(fn, ms) {
    let t = null;
    return function () {
      const args = arguments, self = this;
      if (t) clearTimeout(t);
      t = setTimeout(() => fn.apply(self, args), ms);
    };
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  root.StudioUtil = {
    STAGES, STAGE_ALIASES, TERMINAL_STATES,
    esc, fmtUsd, fmtTime, fmtDuration, fmtBytes, percent, normalizeTopic,
    stageIndex, isTerminal, isActive, stateLabel, stateMark, classifyStatus,
    filterJobs, estimateBatchRemainingSeconds, debounce, clamp,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = root.StudioUtil; // best-effort untuk tooling Node CommonJS
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
