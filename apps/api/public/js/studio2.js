/* Vikey Studio — modul UI tambahan (Sesi 2): aset layar, operasional, delivery,
   revisi VO, edit cepat storyboard. Vanilla JS, tanpa build; dimuat sebelum app.js. */
"use strict";

(function (root) {
  const U = root.StudioUtil;
  const C = root.StudioUI;
  const esc = U.esc;
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));

  async function api(path, opts) {
    const res = await fetch(path, Object.assign({ cache: "no-store" }, opts));
    let body = null;
    try { body = await res.json(); } catch { /* bukan JSON */ }
    if (!res.ok) {
      const err = new Error(body && body.error ? body.error : `${res.status} ${res.statusText}`);
      err.status = res.status;
      err.body = body;
      throw err;
    }
    return body;
  }
  const jsonOpts = (method, data) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(data ?? {}) });
  function fail(err, ctx) {
    const detail = err && err.body ? JSON.stringify(err.body, null, 2) : undefined;
    C.toast(`${ctx ? ctx + ": " : ""}${err && err.message ? err.message : err}`, "error", { detail });
  }
  const fmtDate = (s) => (s ? new Date(s).toLocaleString("id-ID") : "-");
  const slug = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

  /* ======================================================================
     Halaman: Aset layar
     ====================================================================== */
  async function pageAssets(el) {
    el.innerHTML = `
      <div class="page-head">
        <h1 style="font-size:18px">Aset layar</h1>
        <span class="spacer"></span>
        <button type="button" class="btn btn-sm" id="as-new">＋ Unggah aset</button>
      </div>
      <p class="muted small">Screenshot/mock UI yang boleh dipakai AI saat membahas sebuah tool. AI hanya memilih dari daftar ini
        (tag + bagian bernama); area sensitif disamarkan saat unggah. Bagian (region) menentukan ke mana kamera memperbesar.</p>
      <div id="as-grid" class="v2-grid"><div class="skeleton-block" style="height:140px"></div></div>`;
    $("#as-new", el).addEventListener("click", () => openAssetEditor(null, load));
    async function load() {
      let data;
      try { data = await api("/assets"); } catch (err) { fail(err, "gagal memuat aset"); return; }
      const grid = $("#as-grid", el);
      if (!data.assets.length) { grid.innerHTML = `<div class="card empty">Belum ada aset. Unggah screenshot pertama Anda.</div>`; return; }
      grid.innerHTML = data.assets.map((a) => `
        <div class="card v2-asset" data-id="${esc(a.id)}">
          <div class="v2-asset-thumb"><img loading="lazy" src="${esc(a.fileUrl)}?v=${esc(a.sha256.slice(0, 8))}" alt="${esc(a.title)}" /></div>
          <div class="v2-asset-body">
            <b>${esc(a.title)}</b>
            <div class="v2-chips">${a.tags.map((t) => `<span class="v2-chip">${esc(t)}</span>`).join("")}</div>
            <p class="muted small">${a.kind === "mock" ? "mock UI" : "screenshot"} · ${esc(a.device)} · ${a.width}×${a.height} · ${a.regions.length} bagian${a.redactions ? ` · ${a.redactions} area disamarkan` : ""}</p>
            <div class="v2-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-edit="${esc(a.id)}">Bagian &amp; tag</button>
              <button type="button" class="btn btn-danger btn-sm" data-del="${esc(a.id)}">Hapus</button>
            </div>
          </div>
        </div>`).join("");
      $$("[data-edit]", grid).forEach((b) => b.addEventListener("click", () => openAssetEditor(data.assets.find((a) => a.id === b.dataset.edit), load)));
      $$("[data-del]", grid).forEach((b) => b.addEventListener("click", async () => {
        const ok = await C.confirmDialog({ title: "Hapus aset?", body: `Aset "${b.dataset.del}" akan dihapus. Video yang memakainya perlu storyboard baru.`, confirmLabel: "Hapus", danger: true });
        if (!ok) return;
        try { await api(`/assets/${encodeURIComponent(b.dataset.del)}`, { method: "DELETE" }); C.toast("Aset dihapus", "success"); load(); } catch (err) { fail(err, "gagal menghapus"); }
      }));
    }
    await load();
  }

  /* ---------- Editor aset: canvas untuk menggambar bagian + area samar ---------- */
  function openAssetEditor(asset, onSaved) {
    const isNew = !asset;
    const st = {
      img: null, w: 0, h: 0, dataBase64: null, fileName: null, ext: null,
      regions: asset ? asset.regions.map((r) => ({ ...r })) : [],
      redact: [],
      mode: "region",
      drag: null,
    };
    const wrap = document.createElement("div");
    wrap.className = "overlay";
    wrap.innerHTML = `
      <div class="dialog card v2-editor" role="dialog" aria-modal="true" aria-label="Editor aset">
        <div class="page-head"><h2 style="margin:0;font-size:16px">${isNew ? "Unggah aset layar" : "Bagian &amp; tag: " + esc(asset.title)}</h2><span class="spacer"></span><button type="button" class="btn btn-ghost btn-sm" data-close>Tutup</button></div>
        <div class="v2-editor-cols">
          <div>
            ${isNew ? `<label class="v2-field">Berkas gambar (PNG/JPG/WebP/SVG, maks 15 MB)<input type="file" id="ae-file" accept=".png,.jpg,.jpeg,.webp,.svg" /></label>` : ""}
            <label class="v2-field">Judul<input type="text" id="ae-title" maxlength="120" value="${esc(asset ? asset.title : "")}" /></label>
            <label class="v2-field">ID<input type="text" id="ae-id" maxlength="60" value="${esc(asset ? asset.id : "")}" ${isNew ? "" : "disabled"} placeholder="mis. meta-ads-daftar-kampanye" /></label>
            <label class="v2-field">Tag (pisah koma; huruf kecil, angka, minus)<input type="text" id="ae-tags" value="${esc(asset ? asset.tags.join(", ") : "")}" placeholder="meta-ads, ads-manager, campaign-list" /></label>
            <label class="v2-field">Deskripsi (membantu AI memilih)<textarea id="ae-desc" rows="3" maxlength="400">${esc(asset ? asset.description : "")}</textarea></label>
            <label class="v2-field">Bingkai perangkat
              <select id="ae-device">${["browser", "laptop", "phone", "none"].map((d) => `<option value="${d}" ${(asset ? asset.device : "browser") === d ? "selected" : ""}>${d}</option>`).join("")}</select>
            </label>
            <div class="v2-modes" role="radiogroup" aria-label="Mode gambar">
              <label><input type="radio" name="ae-mode" value="region" checked /> Gambar bagian</label>
              ${isNew ? `<label><input type="radio" name="ae-mode" value="redact" /> Samarkan area (ID akun, nama, avatar)</label>` : ""}
            </div>
            <div id="ae-regions"></div>
            <div id="ae-redacts"></div>
          </div>
          <div class="v2-canvas-col">
            <p class="muted small" id="ae-hint">${isNew ? "Pilih berkas gambar dulu." : "Seret pada gambar untuk menandai bagian baru."}</p>
            <div class="v2-canvas-wrap"><canvas id="ae-canvas" width="10" height="10"></canvas></div>
          </div>
        </div>
        <div class="v2-actions" style="margin-top:12px"><button type="button" class="btn" id="ae-save">Simpan</button></div>
      </div>`;
    document.getElementById("dialog-root").appendChild(wrap);
    const close = () => wrap.remove();
    $("[data-close]", wrap).addEventListener("click", close);
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });

    const canvas = $("#ae-canvas", wrap);
    const ctx = canvas.getContext("2d");
    const MAX_W = 760;
    const scale = () => (st.w ? Math.min(1, MAX_W / st.w) : 1);

    function draw() {
      if (!st.img) return;
      const s = scale();
      canvas.width = Math.round(st.w * s);
      canvas.height = Math.round(st.h * s);
      ctx.drawImage(st.img, 0, 0, canvas.width, canvas.height);
      const box = (r, color, fill, label) => {
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.fillStyle = fill;
        ctx.fillRect(r.x * s, r.y * s, r.w * s, r.h * s);
        ctx.strokeRect(r.x * s, r.y * s, r.w * s, r.h * s);
        if (label) { ctx.fillStyle = color; ctx.font = "bold 13px system-ui"; ctx.fillText(label, r.x * s + 4, Math.max(14, r.y * s - 4)); }
      };
      st.regions.forEach((r) => box(r, "#1d6fe8", "rgba(29,111,232,.12)", r.label));
      st.redact.forEach((r) => box(r, "#d6342a", "rgba(214,52,42,.35)", "samarkan"));
      if (st.drag) box(normRect(st.drag), st.mode === "redact" ? "#d6342a" : "#1d6fe8", "rgba(0,0,0,.08)", "");
    }
    const normRect = (d) => ({ x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) });
    const pos = (ev) => {
      const b = canvas.getBoundingClientRect();
      const s = scale();
      return { x: Math.max(0, Math.min(st.w, ((ev.clientX - b.left) * (canvas.width / b.width)) / s)), y: Math.max(0, Math.min(st.h, ((ev.clientY - b.top) * (canvas.height / b.height)) / s)) };
    };
    canvas.addEventListener("pointerdown", (ev) => {
      if (!st.img) return;
      canvas.setPointerCapture(ev.pointerId);
      const p = pos(ev);
      st.drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    });
    canvas.addEventListener("pointermove", (ev) => { if (st.drag) { const p = pos(ev); st.drag.x1 = p.x; st.drag.y1 = p.y; draw(); } });
    canvas.addEventListener("pointerup", () => {
      if (!st.drag) return;
      const r = normRect(st.drag);
      st.drag = null;
      if (r.w >= 8 && r.h >= 8) {
        const rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
        if (st.mode === "redact") st.redact.push(rect);
        else {
          const n = st.regions.length + 1;
          st.regions.push({ id: `bagian-${n}`, label: `Bagian ${n}`, ...rect });
        }
        lists();
      }
      draw();
    });
    $$("input[name=ae-mode]", wrap).forEach((r) => r.addEventListener("change", () => { st.mode = r.value; }));

    function uniqueId(base, self) {
      let id = slug(base) || "bagian";
      if (!/^[a-z]/.test(id)) id = "b-" + id;
      let n = 2;
      const taken = (x) => st.regions.some((r) => r !== self && r.id === x);
      let out = id.slice(0, 28);
      while (taken(out)) out = `${id.slice(0, 26)}-${n++}`;
      return out;
    }
    function lists() {
      $("#ae-regions", wrap).innerHTML = `<h3 class="v2-h3">Bagian bernama (${st.regions.length})</h3>` + (st.regions.length ? st.regions.map((r, i) => `
        <div class="v2-row"><input type="text" data-rl="${i}" value="${esc(r.label)}" maxlength="40" aria-label="Nama bagian" />
          <code class="muted">${esc(r.id)}</code><button type="button" class="btn btn-ghost btn-sm" data-rd="${i}" aria-label="Hapus bagian">✕</button></div>`).join("") : `<p class="muted small">Belum ada. Seret pada gambar.</p>`);
      $$("[data-rl]", wrap).forEach((inp) => inp.addEventListener("change", () => {
        const r = st.regions[Number(inp.dataset.rl)];
        r.label = inp.value.trim() || r.label;
        r.id = uniqueId(r.label, r);
        lists(); draw();
      }));
      $$("[data-rd]", wrap).forEach((b) => b.addEventListener("click", () => { st.regions.splice(Number(b.dataset.rd), 1); lists(); draw(); }));
      const rd = $("#ae-redacts", wrap);
      if (rd) {
        rd.innerHTML = st.redact.length ? `<h3 class="v2-h3">Area disamarkan (${st.redact.length})</h3>` + st.redact.map((r, i) => `
          <div class="v2-row"><span>${r.w}×${r.h} @ ${r.x},${r.y}</span><button type="button" class="btn btn-ghost btn-sm" data-xd="${i}">✕</button></div>`).join("") : "";
        $$("[data-xd]", wrap).forEach((b) => b.addEventListener("click", () => { st.redact.splice(Number(b.dataset.xd), 1); lists(); draw(); }));
      }
    }
    function useImage(src, hint) {
      const img = new Image();
      img.onload = () => { st.img = img; st.w = img.naturalWidth || img.width || 1200; st.h = img.naturalHeight || img.height || 700; $("#ae-hint", wrap).textContent = hint; draw(); };
      img.onerror = () => fail(new Error("gambar tidak dapat dibaca"));
      img.src = src;
    }
    if (asset) useImage(`${asset.fileUrl}?v=${asset.sha256.slice(0, 8)}`, "Seret pada gambar untuk menandai bagian baru.");
    const fileInp = $("#ae-file", wrap);
    if (fileInp) fileInp.addEventListener("change", () => {
      const f = fileInp.files && fileInp.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result);
        st.dataBase64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
        st.fileName = f.name;
        if (!$("#ae-title", wrap).value) $("#ae-title", wrap).value = f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
        if (!$("#ae-id", wrap).value) $("#ae-id", wrap).value = slug(f.name.replace(/\.[^.]+$/, ""));
        useImage(dataUrl, "Seret untuk menandai bagian (mode Gambar bagian) atau area yang disamarkan (mode Samarkan).");
      };
      reader.readAsDataURL(f);
    });
    lists();

    $("#ae-save", wrap).addEventListener("click", async () => {
      const tags = $("#ae-tags", wrap).value.split(",").map((t) => slug(t)).filter(Boolean);
      const payload = {
        title: $("#ae-title", wrap).value.trim(),
        tags,
        description: $("#ae-desc", wrap).value.trim(),
        device: $("#ae-device", wrap).value,
        regions: st.regions.map((r) => ({ id: r.id, label: r.label, x: r.x, y: r.y, w: r.w, h: r.h })),
      };
      if (!payload.title) return C.toast("Judul wajib diisi", "error");
      if (!tags.length) return C.toast("Isi minimal satu tag", "error");
      const btn = $("#ae-save", wrap);
      btn.disabled = true;
      try {
        if (isNew) {
          if (!st.dataBase64) { btn.disabled = false; return C.toast("Pilih berkas gambar dulu", "error"); }
          const id = slug($("#ae-id", wrap).value);
          if (id.length < 3) { btn.disabled = false; return C.toast("ID minimal 3 karakter", "error"); }
          await api("/assets", jsonOpts("POST", { ...payload, id, redact: st.redact, fileName: st.fileName, dataBase64: st.dataBase64, source: { name: "unggahan pengguna" } }));
        } else {
          await api(`/assets/${encodeURIComponent(asset.id)}`, jsonOpts("PATCH", payload));
        }
        C.toast("Aset disimpan", "success");
        close();
        if (onSaved) onSaved();
      } catch (err) { btn.disabled = false; fail(err, "gagal menyimpan aset"); }
    });
  }

  /* ======================================================================
     Halaman: Operasional (peringatan, antrean, biaya, canary)
     ====================================================================== */
  async function pageOps(el) {
    el.innerHTML = `
      <div class="page-head"><h1 style="font-size:18px">Operasional</h1><span class="spacer"></span>
        <button type="button" class="btn btn-ghost btn-sm" id="ops-refresh">Segarkan</button></div>
      <div id="ops-body"><div class="skeleton-block" style="height:160px"></div></div>`;
    async function load() {
      let m, a;
      try { [m, a] = await Promise.all([api("/studio/metrics"), api("/studio/alerts?limit=30")]); } catch (err) { fail(err, "gagal memuat operasional"); return; }
      const sev = { critical: "bad", error: "bad", warn: "warn", info: "ok" };
      const queues = Object.entries(m.queues || {});
      $("#ops-body", el).innerHTML = `
        <div class="v2-cols">
          <div class="card"><h3 class="v2-h3">Peringatan terbaru (${a.alerts.length})</h3>
            ${a.alerts.length ? `<div class="table-wrap"><table><thead><tr><th>Waktu</th><th>Tingkat</th><th>Judul</th><th>Saran</th></tr></thead><tbody>
              ${a.alerts.map((x) => `<tr><td class="nowrap">${esc(fmtDate(x.at))}</td><td><span class="badge badge-${sev[x.severity] || "ok"}">${esc(x.severity)}</span></td>
                <td>${esc(x.title)}<div class="muted small">${esc(x.detail || "")}</div></td><td class="small">${esc(x.action || "")}</td></tr>`).join("")}
            </tbody></table></div>` : `<p class="muted">Tidak ada peringatan. ✓</p>`}
          </div>
          <div class="card"><h3 class="v2-h3">Antrean</h3>
            <div class="table-wrap"><table><thead><tr><th>Antrean</th><th>Menunggu</th><th>Berjalan</th><th>Gagal</th></tr></thead><tbody>
              ${queues.map(([n, c]) => `<tr><td>${esc(n)}</td><td>${c.waiting ?? 0}</td><td>${c.active ?? 0}</td><td>${(c.failed ?? 0) > 0 ? `<b class="v2-bad">${c.failed}</b>` : 0}</td></tr>`).join("")}
            </tbody></table></div>
            <h3 class="v2-h3">Job per status</h3>
            <div class="v2-chips">${Object.entries(m.jobsByState || {}).map(([k, v]) => `<span class="v2-chip">${esc(k)}: ${v}</span>`).join("")}</div>
            <h3 class="v2-h3">Biaya 24 jam</h3>
            <p><b>${U.fmtUsd(m.cost24h?.totalUsd ?? 0)}</b> <span class="muted small">${Object.entries(m.cost24h?.byType || {}).map(([k, v]) => `${esc(k)} ${U.fmtUsd(v.usd)}`).join(" · ")}</span></p>
            <h3 class="v2-h3">Render</h3>
            <p class="small">Cache hit: <b>${m.render?.cacheHitRatio == null ? "-" : Math.round(m.render.cacheHitRatio * 100) + "%"}</b>
              · resolver <code>${esc(m.versions?.resolver || "")}</code> · gaya <code>${esc(m.versions?.styleBible || "")}</code></p>
            <h3 class="v2-h3">Canary render</h3>
            <p class="small">${m.canary ? `${esc(m.canary.status || m.canary.result || "")} · ${esc(fmtDate(m.canary.at || m.canary.finishedAt))}` : "belum pernah dijalankan"}</p>
            <button type="button" class="btn btn-ghost btn-sm" id="ops-canary">Jalankan canary</button>
          </div>
        </div>`;
      $("#ops-canary", el).addEventListener("click", async () => {
        try { await api("/studio/canary", jsonOpts("POST", {})); C.toast("Canary diantrekan", "success"); } catch (err) { fail(err, "gagal menjalankan canary"); }
      });
    }
    $("#ops-refresh", el).addEventListener("click", load);
    await load();
  }

  /* ======================================================================
     Detail video: delivery + revisi VO + edit cepat storyboard
     ====================================================================== */
  const APPROVAL = { DRAFT: ["Draf", "warn"], READY_FOR_REVIEW: ["Siap ditinjau", "warn"], NEEDS_REVISION: ["Perlu revisi", "bad"], APPROVED: ["Disetujui", "ok"], LOCKED: ["Terkunci", "ok"] };
  const chip = (ok, yes, no) => `<span class="v2-state ${ok ? "ok" : "no"}">${ok ? "✓" : "✗"} ${esc(ok ? yes : no)}</span>`;

  async function mountVideoV2(host, id) {
    if (!host) return;
    host.innerHTML = `<div class="card" id="v2-retry" hidden></div><div class="card" id="v2-delivery"><div class="skeleton-block" style="height:120px"></div></div>
      <div class="card" id="v2-claims" hidden></div><div class="card" id="v2-voice"></div><div class="card" id="v2-edit"></div>`;
    let presets = [];
    try { presets = (await api("/studio/motion-presets")).presets; } catch { /* dropdown preset dinonaktifkan */ }
    let timer = null;
    let busy = false;
    const alive = () => host.isConnected;
    async function refresh() {
      if (!alive() || busy) return;
      busy = true;
      try {
        const [pkg, sb, revs] = await Promise.all([api(`/videos/${id}/delivery`), api(`/videos/${id}/storyboard`), api(`/videos/${id}/revisions`)]);
        await renderRetry(pkg);
        await renderClaims();
        renderDelivery(pkg, revs.revisions);
        renderVoice(pkg, revs.revisions);
        renderEdit(sb, revs.revisions);
      } catch (err) { /* abaikan sementara; polling berikutnya */ } finally { busy = false; }
    }
    function schedule() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => { if (!alive()) return; if (!document.hidden) await refresh(); schedule(); }, 5000);
    }

    async function post(path, body, okMsg) {
      try { const r = await api(path, jsonOpts("POST", body)); if (okMsg) C.toast(okMsg, "success"); await refresh(); return r; }
      catch (err) { fail(err, "aksi gagal"); await refresh(); return null; }
    }

    function renderDelivery(pkg, revs) {
      const d = $("#v2-delivery", host);
      if (!d) return;
      const ap = pkg.approval, snap = ap.lockSnapshot, art = pkg.artifacts, rend = pkg.render;
      const canRender = ap.allLocked && snap && snap.fresh;
      d.innerHTML = `
        <h2 class="v2-h2">Serah-terima</h2>
        <div class="v2-states">
          ${chip(ap.allLocked, "Semua beat terkunci", "Belum semua beat terkunci")}
          ${chip(Boolean(snap && snap.fresh), "Snapshot segar", snap ? "Snapshot basi: " + (snap.staleReason || "storyboard berubah") : "Belum ada snapshot")}
          ${chip(pkg.renderedFromCurrentSnapshot, "Video sesuai snapshot", pkg.needsRender ? "Perlu render ulang" : "Belum dirender dari snapshot")}
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>Beat</th><th>Suara</th><th>Versi · gate</th><th>Alignment</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>${ap.scenes.map((s) => {
            const [label, tone] = APPROVAL[s.approvalStatus] || [s.approvalStatus, "warn"];
            const gateOk = s.gateStatus === "PASS";
            const actions = [];
            if (s.approvalStatus !== "LOCKED" && s.approvalStatus !== "APPROVED") actions.push(`<button type="button" class="btn btn-ghost btn-sm" data-act="approve" data-i="${s.sceneIndex}" ${gateOk ? "" : "disabled title=\"gate belum lulus\""}>Setujui</button>`);
            if (s.approvalStatus === "APPROVED") actions.push(`<button type="button" class="btn btn-ghost btn-sm" data-act="lock" data-i="${s.sceneIndex}">Kunci</button>`);
            if (s.approvalStatus === "LOCKED") actions.push(`<button type="button" class="btn btn-ghost btn-sm" data-act="unlock" data-i="${s.sceneIndex}">Buka kunci</button>`);
            return `<tr><td>${s.sceneIndex + 1}</td><td class="v2-vo">${esc(s.voiceOver)}</td>
              <td class="nowrap">v${s.storyboardVersion ?? "-"} · <span class="${gateOk ? "v2-ok" : "v2-bad"}">${esc(s.gateStatus || "-")}</span></td>
              <td>${esc(s.alignmentSource || "-")}${s.backupVoice ? ` <span class="badge badge-warn" title="Suara utama (Edge) gagal untuk beat ini; dipakai suara cadangan ${esc(s.voiceProvider || "")}. Buka 'Revisi suara' untuk mencoba suara utama lagi.">suara cadangan</span>` : ""}</td><td><span class="badge badge-${tone}">${esc(label)}</span></td><td>${actions.join(" ")}</td></tr>`;
          }).join("")}</tbody></table></div>
        <div class="v2-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-act="preview">Buat preview</button>
          <button type="button" class="btn btn-ghost btn-sm" data-act="videolock" ${ap.allLocked ? "" : "disabled title=\"kunci semua beat dulu\""}>Kunci snapshot video</button>
          <button type="button" class="btn btn-sm" data-act="render" ${canRender ? "" : "disabled title=\"butuh semua beat terkunci + snapshot segar\""}>Render final</button>
        </div>
        <div class="v2-artifacts">
          ${art.preview && art.preview.exists ? `<div class="v2-art"><b>Preview</b> <span class="v2-state ${art.preview.current ? "ok" : "no"}">${art.preview.current ? "sesuai storyboard sekarang" : "usang"}</span>
              <p class="muted small">${esc(art.preview.note || "")} · ${esc(fmtDate(art.preview.createdAt))}</p>
              <video controls preload="none" src="${esc(art.preview.url)}?t=${Date.now()}" style="width:100%;max-width:300px"></video></div>` : ""}
          ${art.video && art.video.exists ? `<div class="v2-art"><b>Video akhir</b>
              <p class="small"><a href="${esc(art.video.url)}" target="_blank" rel="noopener">Putar</a> · <a href="${esc(art.video.downloadUrl)}">Unduh MP4</a>${art.thumbnail && art.thumbnail.exists ? ` · <a href="${esc(art.thumbnail.url)}" target="_blank" rel="noopener">Thumbnail</a>` : ""}</p>
              <p class="small">${art.captionsSrt && art.captionsSrt.exists ? `<a href="${esc(art.captionsSrt.url)}">Caption .srt</a> · ` : ""}${art.captionsVtt && art.captionsVtt.exists ? `<a href="${esc(art.captionsVtt.url)}">.vtt</a> · ` : ""}${art.manifest && art.manifest.exists ? `<a href="${esc(art.manifest.url)}" target="_blank" rel="noopener">Manifest</a>` : ""}</p></div>` : ""}
        </div>
        ${rend && rend.audio ? `<div class="v2-audio small">
            <b>Audio:</b> ${rend.audio.music ? `${esc(rend.audio.music.title)} (${esc(rend.audio.music.source)})` : "tanpa musik"} · ${rend.audio.sfxCount} efek suara
            ${(rend.audio.attribution || []).length ? `<div class="v2-attr"><b>Atribusi wajib dicantumkan:</b><ul>${rend.audio.attribution.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>` : ""}
            ${(rend.audio.warnings || []).length ? `<div class="v2-bad">${rend.audio.warnings.map(esc).join("; ")}</div>` : ""}
          </div>` : ""}
        ${rend && (rend.motionAttribution || []).length ? `<details class="small"><summary>Atribusi motion (${rend.motionAttribution.length})</summary><ul>${rend.motionAttribution.map((m) => `<li>${esc(m.id)} — ${esc(m.licenseNote)}</li>`).join("")}</ul></details>` : ""}`;
      $$("[data-act]", d).forEach((b) => b.addEventListener("click", async () => {
        const act = b.dataset.act, i = b.dataset.i;
        b.disabled = true;
        if (act === "approve") await post(`/videos/${id}/scenes/${i}/approve`, {}, `Beat ${Number(i) + 1} disetujui`);
        else if (act === "lock") await post(`/videos/${id}/scenes/${i}/lock`, {}, `Beat ${Number(i) + 1} dikunci`);
        else if (act === "unlock") await post(`/videos/${id}/scenes/${i}/unlock`, {}, `Kunci beat ${Number(i) + 1} dibuka`);
        else if (act === "preview") await post(`/videos/${id}/preview`, {}, "Preview diantrekan; muncul di sini setelah selesai");
        else if (act === "videolock") await post(`/videos/${id}/storyboard/video-lock`, {}, "Snapshot video terkunci");
        else if (act === "render") {
          const ok = await C.confirmDialog({ title: "Render final?", body: "Video akhir dirender dari snapshot terkunci. Klip yang tidak berubah memakai cache.", confirmLabel: "Render" });
          if (ok) await post(`/videos/${id}/render`, {}, "Render final diantrekan");
          else b.disabled = false;
        }
      }));
    }

    let claimsKey = "";
    async function renderClaims() {
      const box = $("#v2-claims", host);
      if (!box) return;
      let cl;
      try { cl = await api(`/videos/${id}/claims`); } catch { return; }
      const key = JSON.stringify(cl.flags);
      if (key === claimsKey) return;
      claimsKey = key;
      if (!cl.flags.length) { box.hidden = true; return; }
      box.hidden = false;
      box.innerHTML = `<h2 class="v2-h2">Klaim yang perlu ditinjau (${cl.flags.length})</h2>
        <p class="muted small">${esc(cl.note)} Ditemukan ${cl.byRisk.tinggi} berisiko tinggi, ${cl.byRisk.sedang} sedang, pada ${cl.beatsWithFlags} beat. Ubah lewat Revisi suara bila perlu.</p>
        <div class="table-wrap"><table><thead><tr><th>Beat</th><th>Risiko</th><th>Potongan</th><th>Alasan</th><th>Saran</th></tr></thead><tbody>
        ${cl.flags.map((f) => `<tr><td>${f.beat}</td><td><span class="badge badge-${f.risk === "tinggi" ? "bad" : "warn"}">${esc(f.risk)}</span></td><td><b>${esc(f.match)}</b></td><td class="small">${esc(f.why)}</td><td class="small">${esc(f.suggestion)}</td></tr>`).join("")}
        </tbody></table></div>`;
    }

    async function renderRetry(pkg) {
      const box = $("#v2-retry", host);
      if (!box) return;
      if (pkg.state !== "FAILED") { box.hidden = true; box.innerHTML = ""; return; }
      let cp = null;
      try { cp = await api(`/videos/${id}/checkpoints`); } catch { /* tetap tampilkan tombol */ }
      box.hidden = false;
      box.innerHTML = `<h2 class="v2-h2">Job gagal — lanjutkan dari checkpoint</h2>
        ${cp && cp.errorMessage ? `<p class="small v2-bad">${esc(cp.errorMessage.slice(0, 300))}</p>` : ""}
        ${cp ? `<p class="small">${esc(cp.summary)}</p>
          <div class="v2-chips">${cp.stages.map((s) => `<span class="v2-state ${s.done ? "ok" : "no"}">${s.done ? "✓" : "•"} ${esc(s.label)}${s.calls ? ` (${s.calls})` : ""}</span>`).join("")}</div>
          <p class="muted small">Suara: ${cp.voice.scenesWithVoice}/${cp.voice.scenes} beat · Storyboard: ${cp.storyboards.scenesWithStoryboard}/${cp.storyboards.scenes} beat</p>` : ""}
        <div class="v2-actions"><button type="button" class="btn btn-sm" id="v2-retry-btn">Lanjutkan</button></div>`;
      $("#v2-retry-btn", box).addEventListener("click", async (ev) => {
        ev.target.disabled = true;
        try { const r = await api(`/videos/${id}/retry`, jsonOpts("POST", {})); C.toast(`Dilanjutkan; ${r.reusedLlmOutputs} keluaran tersimpan dipakai ulang`, "success"); await refresh(); } catch (err) { ev.target.disabled = false; fail(err, "gagal melanjutkan"); }
      });
    }

    function pendingFor(revs) { return revs.some((r) => r.result === "QUEUED"); }

    function renderVoice(pkg, revs) {
      const v = $("#v2-voice", host);
      if (!v) return;
      // jangan menimpa ketikan pengguna saat polling
      if (v.dataset.dirty === "1") return;
      const pending = pendingFor(revs);
      v.innerHTML = `
        <h2 class="v2-h2">Revisi suara (VO)</h2>
        <p class="muted small">Mengganti naskah satu beat membuat suara baru, menyelaraskan ulang kata, dan membangun ulang storyboard beat itu sebagai versi baru
          (butuh persetujuan ulang). Hanya beat yang berubah yang disintesis ulang. ${pending ? "<b>Ada revisi berjalan…</b>" : ""}</p>
        ${pkg.approval.scenes.map((s) => `
          <div class="v2-vo-row">
            <label class="v2-field"><span>Beat ${s.sceneIndex + 1} ${s.approvalStatus === "LOCKED" ? "<em>(terkunci)</em>" : ""} ${s.backupVoice ? `<em class="v2-bad">suara cadangan (${esc(s.voiceProvider || "?")})</em>` : ""}</span>
              <textarea data-vo="${s.sceneIndex}" rows="2" maxlength="320" ${s.approvalStatus === "LOCKED" || pending ? "disabled" : ""}>${esc(s.voiceOver)}</textarea></label>
            <button type="button" class="btn btn-ghost btn-sm" data-vo-save="${s.sceneIndex}" disabled>Revisi suara</button>
            ${s.backupVoice && s.approvalStatus !== "LOCKED" ? `<button type="button" class="btn btn-ghost btn-sm" data-vo-retry="${s.sceneIndex}" ${pending ? "disabled" : ""} title="Sintesis ulang beat ini dengan suara utama (teks sama); storyboard beat dibangun ulang dan perlu disetujui lagi">Coba suara utama</button>` : ""}
          </div>`).join("")}
        ${revs.length ? `<details class="small"><summary>Riwayat revisi (${revs.length})</summary><ul>${revs.slice(0, 12).map((r) => `<li>${esc(fmtDate(r.createdAt))} · ${esc(r.action === "EDIT_STORYBOARD_UI" ? "edit storyboard" : "revisi suara")} · <b>${esc(r.result)}</b>${r.reason ? " — " + esc(r.reason) : ""}</li>`).join("")}</ul></details>` : ""}`;
      $$("[data-vo-retry]", v).forEach((b) => {
        b.addEventListener("click", async () => {
          const i = b.dataset.voRetry;
          const ta = $(`[data-vo="${i}"]`, v);
          b.disabled = true;
          const r = await post(`/videos/${id}/scenes/${i}/voice`, { voiceOver: ta.value }, "Mencoba suara utama diantrekan");
          if (r) schedule();
        });
      });
      $$("[data-vo]", v).forEach((ta) => {
        const orig = ta.value;
        const btn = $(`[data-vo-save="${ta.dataset.vo}"]`, v);
        ta.addEventListener("input", () => { v.dataset.dirty = "1"; btn.disabled = ta.value.trim() === orig.trim() || ta.value.trim().length < 3; });
        btn.addEventListener("click", async () => {
          const ok = await C.confirmDialog({ title: `Revisi suara beat ${Number(ta.dataset.vo) + 1}?`, body: "Suara disintesis ulang dan storyboard beat dibangun ulang (membutuhkan persetujuan ulang). Ada biaya LLM kecil.", confirmLabel: "Revisi" });
          if (!ok) return;
          btn.disabled = true;
          v.dataset.dirty = "";
          const r = await post(`/videos/${id}/scenes/${ta.dataset.vo}/voice`, { voiceOver: ta.value }, "Revisi suara diantrekan");
          if (r) schedule();
        });
      });
    }

    /* ---- edit cepat: teks + preset gerak masuk ---- */
    const TEXT_FIELDS = [
      ["heading", "text", "Judul"], ["text", "text", "Teks"], ["tag", "text", "Label"], ["sticker", "text", "Stiker"], ["sticker", "subtext", "Sub-teks stiker"],
      ["button", "label", "Tombol"], ["card", "title", "Judul kartu"], ["chatWindow", "title", "Judul chat"], ["chatBubble", "text", "Pesan chat"],
      ["barChart", "title", "Judul grafik"], ["checklist", "title", "Judul daftar"],
    ];
    function fieldsOf(el) {
      const out = [];
      for (const [type, key, label] of TEXT_FIELDS) {
        if (el.type === type && typeof el[key] === "string" && el[key].length) out.push({ path: key, label, value: el[key] });
      }
      if (el.type === "card" && Array.isArray(el.mono)) el.mono.forEach((m, i) => out.push({ path: `mono.${i}`, label: `Baris kartu ${i + 1}`, value: m }));
      if (el.type === "checklist" && Array.isArray(el.items)) el.items.forEach((it, i) => out.push({ path: `items.${i}.text`, label: `Butir ${i + 1}`, value: it.text }));
      if (el.type === "barChart" && Array.isArray(el.items)) el.items.forEach((it, i) => out.push({ path: `items.${i}.label`, label: `Label batang ${i + 1}`, value: it.label }));
      if (el.type === "screen" && Array.isArray(el.callouts)) el.callouts.forEach((c, i) => out.push({ path: `callouts.${i}.text`, label: `Callout ${i + 1}`, value: c.text }));
      return out;
    }

    function renderEdit(sb, revs) {
      const e = $("#v2-edit", host);
      if (!e) return;
      if (e.dataset.dirty === "1") return;
      const pending = pendingFor(revs);
      const scenes = sb.scenes.filter((s) => s.storyboard && s.storyboard.version === "2.0");
      e.innerHTML = `
        <h2 class="v2-h2">Edit cepat storyboard</h2>
        <p class="muted small">Ganti teks atau gaya gerak masuk elemen. Perubahan menjadi versi baru yang melewati resolver + lint (bisa ditolak bila teks terlalu panjang)
          lalu butuh persetujuan ulang. Tata letak dan waktu kemunculan diatur otomatis. ${pending ? "<b>Ada revisi berjalan…</b>" : ""}</p>
        ${scenes.length ? scenes.map((s) => {
          const locked = s.approvalStatus === "LOCKED";
          const rows = s.storyboard.elements.flatMap((el) => {
            const fs = fieldsOf(el);
            const opts = presets.filter((p) => p.kind === "enter" && (p.targets.includes("*") || p.targets.includes(el.type)));
            const cur = el.enter && el.enter.preset;
            if (!fs.length && !opts.length) return [];
            return [`<div class="v2-el"><div class="v2-el-head"><code>${esc(el.id)}</code> <span class="muted small">${esc(el.type)}</span></div>
              ${fs.map((f) => `<label class="v2-field">${esc(f.label)}<input type="text" maxlength="120" data-el="${esc(el.id)}" data-path="${esc(f.path)}" data-orig="${esc(f.value)}" value="${esc(f.value)}" ${locked || pending ? "disabled" : ""} /></label>`).join("")}
              ${opts.length && cur ? `<label class="v2-field">Gerak masuk<select data-el="${esc(el.id)}" data-preset="1" data-orig="${esc(cur)}" ${locked || pending ? "disabled" : ""}>
                ${opts.map((p) => `<option value="${esc(p.id)}" ${p.id === cur ? "selected" : ""} title="${esc(p.summary)}">${esc(p.id)}</option>`).join("")}${opts.some((p) => p.id === cur) ? "" : `<option selected>${esc(cur)}</option>`}</select></label>` : ""}
            </div>`];
          });
          return `<details class="v2-scene" ${scenes.length <= 2 ? "open" : ""}><summary>Beat ${s.sceneIndex + 1} — ${esc((s.voiceOver || "").slice(0, 70))}${locked ? " 🔒" : ""}</summary>
            <div class="v2-scene-body" data-scene="${s.sceneIndex}">${rows.join("") || "<p class=\"muted small\">Tidak ada elemen yang dapat diedit.</p>"}
              <div class="v2-actions"><button type="button" class="btn btn-sm" data-edit-save="${s.sceneIndex}" disabled>Simpan sebagai versi baru</button></div></div></details>`;
        }).join("") : `<p class="muted">Belum ada storyboard v2 yang dapat diedit.</p>`}`;
      $$("[data-scene]", e).forEach((box) => {
        const idx = box.dataset.scene;
        const save = $(`[data-edit-save="${idx}"]`, box);
        const changed = () => $$("[data-el]", box).filter((n) => n.value !== n.dataset.orig);
        $$("[data-el]", box).forEach((n) => n.addEventListener("input", () => { e.dataset.dirty = "1"; save.disabled = changed().length === 0; }));
        $$("select[data-el]", box).forEach((n) => n.addEventListener("change", () => { e.dataset.dirty = "1"; save.disabled = changed().length === 0; }));
        save.addEventListener("click", async () => {
          const edits = changed().map((n) => n.dataset.preset ? { elementId: n.dataset.el, enterPreset: n.value } : { elementId: n.dataset.el, path: n.dataset.path, value: n.value.trim() });
          if (edits.some((x) => "value" in x && !x.value)) return C.toast("Teks tidak boleh kosong", "error");
          save.disabled = true;
          e.dataset.dirty = "";
          const r = await post(`/videos/${id}/scenes/${idx}/edit`, { edits }, "Edit diantrekan; versi baru muncul setelah resolver + lint selesai");
          if (r) schedule();
        });
      });
    }

    await refresh();
    schedule();
  }

  /* Banner saldo/kuota provider (global): muncul bila panggilan LLM terakhir ditolak karena saldo habis. */
  function startProviderBanner() {
    const el = document.getElementById("provider-banner");
    if (!el) return;
    async function tick() {
      if (!document.hidden) {
        try {
          const s = await api("/studio/provider-status");
          if (s.state === "quota") {
            el.hidden = false;
            el.innerHTML = `<p style="margin:2px 0">⚠ <b>Saldo/kuota provider LLM habis</b> — pembuatan video akan gagal sampai diisi.
              ${s.availableText ? `Terakhir terlihat: <b>${esc(s.availableText)}</b>. ` : ""}Terakhir ditolak: ${esc(fmtDate(s.lastQuotaAt))}.
              Setelah diisi, job yang gagal bisa dilanjutkan dari checkpoint (tanpa biaya ulang).</p>`;
          } else el.hidden = true;
        } catch { /* abaikan; coba lagi */ }
      }
      setTimeout(tick, 30000);
    }
    tick();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startProviderBanner);
  else startProviderBanner();

  root.StudioV2 = { pageAssets, pageOps, mountVideoV2 };
})(typeof globalThis !== "undefined" ? globalThis : self);
