/* Vikey Studio — komponen bersama ringan (toast, dialog, badge, stepper,
   skeleton, empty state, salin). Vanilla JS, tanpa dependensi. */
"use strict";

(function (root) {
  const U = root.StudioUtil;

  /* ---------- Toast ---------- */
  const TOAST_ICONS = { success: "✔", error: "✖", warn: "▲", info: "●" };

  function toast(message, type, opts) {
    const o = opts || {};
    const host = document.getElementById("toasts");
    if (!host) return;
    const el = document.createElement("div");
    el.className = "toast toast-" + (type || "info");
    el.setAttribute("role", type === "error" ? "alert" : "status");
    const ico = TOAST_ICONS[type || "info"] || TOAST_ICONS.info;
    let html = `<span class="toast-ico" aria-hidden="true">${ico}</span>
      <span class="toast-body">${U.esc(message)}</span>
      <button type="button" class="toast-close" aria-label="Tutup notifikasi">&times;</button>`;
    if (o.detail) {
      html += `<details class="toast-detail"><summary>Detail teknis</summary><pre>${U.esc(o.detail)}</pre></details>`;
    }
    el.innerHTML = html;
    host.appendChild(el);
    const close = () => {
      el.classList.add("toast-out");
      setTimeout(() => el.remove(), 200);
    };
    el.querySelector(".toast-close").addEventListener("click", close);
    const ttl = type === "error" ? 9000 : 4500;
    if (ttl) setTimeout(close, ttl);
    return el;
  }

  /* ---------- Dialog konfirmasi (menggantikan confirm()) ---------- */
  let lastFocused = null;

  function confirmDialog(opts) {
    const o = opts || {};
    return new Promise((resolve) => {
      lastFocused = document.activeElement;
      const rootEl = document.getElementById("dialog-root");
      const wrap = document.createElement("div");
      wrap.className = "overlay";
      wrap.setAttribute("role", "presentation");
      wrap.innerHTML = `
        <div class="dialog card" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
          <h2 id="dialog-title">${U.esc(o.title || "Konfirmasi")}</h2>
          <div class="dialog-body">${o.bodyHtml ? o.bodyHtml : `<p>${U.esc(o.body || "")}</p>`}</div>
          <div class="dialog-actions">
            <button type="button" class="btn btn-ghost" data-dlg="cancel">${U.esc(o.cancelLabel || "Batal")}</button>
            <button type="button" class="btn ${o.danger ? "btn-danger" : ""}" data-dlg="ok">${U.esc(o.confirmLabel || "Ya, lanjutkan")}</button>
          </div>
        </div>`;
      rootEl.appendChild(wrap);
      const dlg = wrap.querySelector(".dialog");
      const btnOk = wrap.querySelector('[data-dlg="ok"]');
      const btnCancel = wrap.querySelector('[data-dlg="cancel"]');

      function done(val) {
        document.removeEventListener("keydown", onKey);
        wrap.remove();
        if (lastFocused && lastFocused.focus) lastFocused.focus();
        resolve(val);
      }
      function onKey(e) {
        if (e.key === "Escape") { e.preventDefault(); done(false); }
        else if (e.key === "Tab") {
          // fokus sederhana: putar di dalam dialog
          const focusables = dlg.querySelectorAll("button, [href], input, select, textarea");
          if (!focusables.length) return;
          const first = focusables[0], last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }
      wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(false); });
      btnCancel.addEventListener("click", () => done(false));
      btnOk.addEventListener("click", () => done(true));
      document.addEventListener("keydown", onKey);
      btnOk.focus();
    });
  }

  /* ---------- Badge status (warna + tanda + teks — tidak hanya warna) ---------- */
  function statusBadge(state) {
    const group = U.classifyStatus(state);
    const cls = group === "done" ? "ok" : group === "failed" ? "bad" : group === "review" ? "warn" : "run";
    const label = U.stateLabel(state);
    return `<span class="badge badge-${cls}"><span class="badge-mark" aria-hidden="true">${U.stateMark(state)}</span> ${U.esc(label)}</span>`;
  }

  function batchBadge(status) {
    const map = {
      RUNNING: ["run", "◐", "berjalan"],
      PAUSED: ["warn", "‖", "dijeda"],
      STOPPED_BUDGET: ["warn", "▲", "berhenti: budget"],
      DONE: ["ok", "✔", "selesai"],
      CANCELLED: ["bad", "✖", "dibatalkan"],
    };
    const m = map[status] || ["muted", "●", status];
    return `<span class="badge badge-${m[0]}"><span class="badge-mark" aria-hidden="true">${m[1]}</span> ${U.esc(m[2])}</span>`;
  }

  /* ---------- Progress stepper tahap job ---------- */
  function stageStepper(state, compact) {
    const idx = U.stageIndex(state);
    const failed = state === "FAILED";
    const reviewHold = state === "HUMAN_REVIEW_REQUIRED";
    let html = `<ol class="stepper${compact ? " stepper-compact" : ""}" aria-label="Tahap pipeline">`;
    U.STAGES.forEach((s, i) => {
      const cls = i < idx ? "done" : i === idx ? (failed || reviewHold ? "halt" : "current") : "todo";
      const mark = cls === "done" ? "✔" : cls === "halt" ? (failed ? "✖" : "!") : i + 1;
      html += `<li class="step step-${cls}" title="${U.esc(U.stateLabel(s))}">
        <span class="step-dot" aria-hidden="true">${mark}</span>
        ${compact ? "" : `<span class="step-label">${U.esc(U.stateLabel(s))}</span>`}
      </li>`;
    });
    html += "</ol>";
    return html;
  }

  function progressBarFor(state) {
    if (state === "FAILED") return `<span class="muted">terhenti</span>`;
    const idx = U.stageIndex(state);
    const pct = U.percent(idx + 1, U.STAGES.length);
    const cls = state === "DONE" ? "bar-done" : "";
    return `<span class="bar ${cls}"><span style="width:${pct}%"></span></span>
      <span class="muted small">${U.esc(U.stateLabel(state))}</span>`;
  }

  /* ---------- Skeleton & empty state ---------- */
  function skeletonRows(n, cols) {
    let html = "";
    for (let r = 0; r < (n || 3); r++) {
      html += `<div class="skeleton-row">`;
      for (let c = 0; c < (cols || 4); c++) html += `<span class="skeleton" style="width:${20 + ((r + c) % 3) * 15}%"></span>`;
      html += `</div>`;
    }
    return `<div class="skeleton-block">${html}</div>`;
  }

  function emptyState(o) {
    return `<div class="empty">
      <div class="empty-ico" aria-hidden="true">${o.icon || "◌"}</div>
      <p class="empty-title">${U.esc(o.title || "Belum ada data")}</p>
      ${o.hint ? `<p class="muted">${U.esc(o.hint)}</p>` : ""}
      ${o.actionLabel ? `<button type="button" class="btn" id="${U.esc(o.actionId || "empty-action")}">${U.esc(o.actionLabel)}</button>` : ""}
    </div>`;
  }

  /* ---------- Error panel ramah ---------- */
  function errorPanel(message, detail, hint) {
    return `<div class="error-panel" role="alert">
      <p><span class="badge-mark" aria-hidden="true">✖</span> ${U.esc(message)}</p>
      ${hint ? `<p class="muted">Saran: ${U.esc(hint)}</p>` : ""}
      ${detail ? `<details><summary>Detail teknis</summary><pre>${U.esc(detail)}</pre></details>` : ""}
    </div>`;
  }

  /* ---------- Tombol salin ---------- */
  async function copyText(text) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch { ok = false; }
    }
    toast(ok ? "Tersalin ke clipboard" : "Gagal menyalin", ok ? "success" : "error");
    return ok;
  }

  function copyBtn(text, label, title) {
    const encoded = btoa(unescape(encodeURIComponent(String(text ?? ""))));
    return `<button type="button" class="btn btn-ghost btn-sm" data-copy="${encoded}" title="${U.esc(title || "Salin")}">${U.esc(label || "Salin")}</button>`;
  }

  root.StudioUI = { toast, confirmDialog, statusBadge, batchBadge, stageStepper, progressBarFor, skeletonRows, emptyState, errorPanel, copyText, copyBtn };
})(typeof globalThis !== "undefined" ? globalThis : self);
