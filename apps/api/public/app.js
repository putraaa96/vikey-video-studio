/* Vikey Studio — aplikasi dashboard (vanilla JS, tanpa build step).
   Router hash sisi-klien, polling adaptif (berhenti saat tab tersembunyi),
   halaman: Beranda, Buat, Antrean, Video (+detail), dan placeholder Ide/
   Gaya/Sistem/Kualitas untuk tahap berikutnya. */
"use strict";

(function () {
  const U = window.StudioUtil;
  const C = window.StudioUI;
  const $ = (sel, el) => (el || document).querySelector(sel);

  /* ================= State ================= */
  const State = {
    jobs: [],
    budget: null,
    batches: null,
    jobsLoaded: false,
    videosLimit: 50,
    prevStates: new Map(),
    hasActive() {
      return this.jobs.some((j) => U.isActive(j.state)) ||
        (this.batches?.batches ?? []).some((b) => ["RUNNING", "STOPPED_BUDGET"].includes(b.status));
    },
  };

  let currentPage = { name: null, id: null, update: null };

  /* ================= API ================= */
  class ApiError extends Error {
    constructor(status, message, body) {
      super(message);
      this.status = status;
      this.body = body;
    }
  }

  async function api(path, opts) {
    const res = await fetch(path, Object.assign({ cache: "no-store" }, opts));
    let body = null;
    try { body = await res.json(); } catch { /* endpoint stream */ }
    if (!res.ok) {
      const msg = body && body.error ? body.error : `${res.status} ${res.statusText}`;
      throw new ApiError(res.status, msg, body);
    }
    return body;
  }

  const HINTS = {
    400: "Periksa kembali isian form.",
    402: "Budget harian habis — tunggu reset 00:00 UTC atau naikkan DAILY_BUDGET_* di .env.",
    404: "Data mungkin sudah dihapus. Muat ulang halaman.",
    409: "Aksi bentrok dengan status terkini — segarkan daftar lalu coba lagi.",
    500: "Cek log container API (`docker compose logs api`).",
    503: "Layanan belum siap — coba lagi beberapa saat.",
  };

  function friendlyError(err) {
    if (!(err instanceof ApiError)) return { msg: String(err && err.message || err), hint: null, detail: null };
    const hint = HINTS[err.status] ?? null;
    let detail = `HTTP ${err.status}`;
    if (err.body && typeof err.body === "object") {
      try { detail += "\n" + JSON.stringify(err.body, null, 2); } catch { /* noop */ }
    }
    let msg = err.message;
    if (msg === "WAITING_BUDGET") {
      msg = "Job menunggu budget harian";
      hint = HINTS[402];
    }
    return { msg, hint, detail };
  }

  function reportError(err, context) {
    const f = friendlyError(err);
    C.toast(`${context ? context + ": " : ""}${f.msg}`, "error", { detail: f.detail });
    return f;
  }

  /* ================= Polling adaptif ================= */
  const POLL_ACTIVE_MS = 4000;
  const POLL_IDLE_MS = 15000;
  let pollTimer = null;
  let lastRefresh = 0;

  function schedulePoll() {
    if (pollTimer) clearTimeout(pollTimer);
    const interval = State.hasActive() ? POLL_ACTIVE_MS : POLL_IDLE_MS;
    pollTimer = setTimeout(pollTick, interval);
  }

  async function pollTick() {
    if (!document.hidden) await refreshAll();
    schedulePoll();
  }

  async function refreshAll() {
    const results = await Promise.allSettled([refreshJobs(), refreshBudget(), refreshBatches()]);
    if (results.every((r) => r.status === "fulfilled")) lastRefresh = Date.now();
    updatePollStatus();
    if (currentPage.update) {
      try { currentPage.update(); } catch { /* halaman sudah berganti */ }
    }
  }

  function updatePollStatus() {
    const el = $("#poll-status");
    if (!el) return;
    if (document.hidden) { el.textContent = "polling dijeda (tab tidak aktif)"; return; }
    const t = lastRefresh ? new Date(lastRefresh).toLocaleTimeString("id-ID") : "-";
    el.textContent = `diperbarui ${t} · polling ${State.hasActive() ? "4" : "15"} dtk`;
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { refreshAll(); }
    else updatePollStatus();
  });

  /* ================= Refresher data ================= */
  async function refreshJobs() {
    try {
      const data = await api(`/studio/jobs?limit=${Math.min(State.videosLimit, 200)}`);
      // Notifikasi kegagalan baru (Tahap F): transisi -> FAILED/perlu review.
      for (const j of data.jobs) {
        const prev = State.prevStates.get(j.id);
        if (prev && prev !== j.state && (j.state === "FAILED" || j.state === "HUMAN_REVIEW_REQUIRED")) {
          C.toast(`Job gagal: ${j.title} — buka detail untuk penyebab & saran`, "error");
        }
        State.prevStates.set(j.id, j.state);
      }
      State.jobs = data.jobs;
      State.jobsLoaded = true;
    } catch (err) {
      if (State.jobsLoaded) reportError(err, "memuat daftar job");
    }
  }

  async function refreshBudget() {
    try { State.budget = await api("/studio/budget"); } catch { /* badge dibiarkan */ }
    renderBudgetMini();
  }

  async function refreshBatches() {
    try { State.batches = await api("/studio/batches"); } catch { /* dibiarkan */ }
  }

  function renderBudgetMini() {
    const el = $("#budget-mini");
    if (!el || !State.budget) return;
    el.innerHTML = State.budget.pools.map((p) => {
      const pct = U.percent(p.spentUsd, p.limitUsd);
      const over = p.remainingUsd <= 0;
      return `<div class="${over ? "over" : ""}">${U.esc(p.pool)}: <b>${U.fmtUsd(p.spentUsd)}</b>/${U.fmtUsd(p.limitUsd)} (${pct}%)</div>`;
    }).join("");
  }

  /* ================= Router ================= */
  function parseHash() {
    const h = (location.hash || "#/").replace(/^#/, "");
    const parts = h.split("/").filter(Boolean);
    if (parts.length === 0) return { name: "home" };
    if (parts[0] === "videos" && parts[1]) return { name: "video-detail", id: parts[1] };
    return { name: parts[0] };
  }

  const KNOWN_PAGES = ["home", "create", "queue", "videos", "ideas", "styles", "system", "quality", "assets", "ops"];

  function render() {
    const route = parseHash();
    const main = $("#page-main");
    currentPage = { name: route.name, id: route.id, update: null };
    setActiveNav(route.name);
    stopIdeasPoll();

    // batalkan video element yang mungkin masih memutar
    main.querySelectorAll("video").forEach((v) => v.pause());

    switch (route.name) {
      case "home": return pageHome(main);
      case "create": return pageCreate(main);
      case "queue": return pageQueue(main);
      case "videos": return pageVideos(main);
      case "video-detail": return pageVideoDetail(main, route.id);
      case "ideas": return pageIdeas(main);
      case "styles": return pageStyles(main);
      case "system": return pageSystem(main);
      case "quality": return pageQuality(main);
      case "assets": return window.StudioV2.pageAssets(main);
      case "ops": return window.StudioV2.pageOps(main);
      default:
        location.hash = "#/";
    }
  }

  function setActiveNav(name) {
    const navName = name === "video-detail" ? "videos" : name;
    document.querySelectorAll(".nav a").forEach((a) => {
      const isCurrent = a.dataset.nav === navName && KNOWN_PAGES.includes(navName);
      if (isCurrent) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  function pageSoon(el, title, desc) {
    el.innerHTML = `
      <div class="page-head"><h1>${U.esc(title)}</h1></div>
      <div class="card soon">
        <div class="soon-ico" aria-hidden="true">◷</div>
        <p class="empty-title">Segera hadir</p>
        <p class="muted">${U.esc(desc)}</p>
      </div>`;
  }

  /* ================= Halaman: Beranda ================= */
  function budgetCard(p) {
    const pct = U.percent(p.spentUsd, p.limitUsd);
    const over = p.remainingUsd <= 0;
    const near = !over && pct >= 80;
    const barCls = over ? "bar-done" : "";
    return `<div class="card">
      <h2>Budget ${U.esc(p.pool)} ${over ? '<span class="badge badge-bad"><span class="badge-mark" aria-hidden="true">▲</span> habis</span>' : near ? '<span class="badge badge-warn"><span class="badge-mark" aria-hidden="true">!</span> hampir habis</span>' : ""}</h2>
      <div class="budget-row">
        <div class="row"><span><b>${U.fmtUsd(p.spentUsd)}</b> / ${U.fmtUsd(p.limitUsd)}</span><span class="muted">${pct}%</span></div>
        <span class="bar bar-lg ${barCls}"><span style="width:${pct}%"></span></span>
        <span class="muted">sisa ${U.fmtUsd(p.remainingUsd)} · reset 00:00 UTC</span>
      </div>
    </div>`;
  }

  function jobRowActions(j) {
    return `
      <button type="button" class="btn btn-ghost btn-sm" data-nav-detail="${U.esc(j.id)}">Detail</button>
      ${j.hasVideo ? `<a class="btn btn-ghost btn-sm" href="/videos/${U.esc(j.id)}/media?dl=1">Unduh</a>` : ""}
      <button type="button" class="btn btn-danger btn-sm" data-del="${U.esc(j.id)}" data-title="${U.esc(j.title)}">Hapus</button>`;
  }

  function jobsTable(jobs, emptyOpts) {
    if (!State.jobsLoaded) return C.skeletonRows(4, 5);
    if (!jobs.length) return C.emptyState(emptyOpts || {
      icon: "▶",
      title: "Belum ada job",
      hint: "Buat video pertamamu dari menu Buat, atau kirim beberapa topik sekaligus lewat Antrean.",
      actionLabel: "Buat video",
      actionId: "empty-go-create",
    });
    return `<div class="table-wrap"><table>
      <thead><tr><th>Topik</th><th>Status</th><th>Progres</th><th>Biaya</th><th>Dibuat</th><th>Aksi</th></tr></thead>
      <tbody>
        ${jobs.map((j) => `<tr>
          <td><a href="#/videos/${U.esc(j.id)}">${U.esc(j.title)}</a><br /><span class="muted small">${U.esc(j.id.slice(0, 8))}…</span></td>
          <td>${C.statusBadge(j.state)}</td>
          <td>${C.progressBarFor(j.state)}</td>
          <td>${U.fmtUsd(j.costUsd)}</td>
          <td class="muted nowrap">${U.fmtTime(j.createdAt)}</td>
          <td class="actions">${jobRowActions(j)}</td>
        </tr>`).join("")}
      </tbody>
    </table></div>`;
  }

  function homeWarnHtml() {
    const pools = State.budget?.pools ?? [];
    const recent = State.jobs.slice(0, 5);
    const failedRecent = recent.filter((j) => j.state === "FAILED" || j.state === "HUMAN_REVIEW_REQUIRED");
    const warns = [];
    for (const p of pools) {
      if (p.remainingUsd <= 0) warns.push(`Budget harian pool <b>${U.esc(p.pool)}</b> habis — job baru tidak akan berjalan sampai reset 00:00 UTC.`);
      else if (U.percent(p.spentUsd, p.limitUsd) >= 80) warns.push(`Budget pool <b>${U.esc(p.pool)}</b> sudah terpakai ≥80%.`);
    }
    if (failedRecent.length) {
      warns.push(`${failedRecent.length} job terakhir gagal/perlu review manual — cek detailnya untuk penyebabnya.`);
    }
    if (!warns.length) return "";
    return `<div class="warn-banner${failedRecent.length ? " bad" : ""}" role="alert">${warns.map((w) => `<p style="margin:2px 0">▲ ${w}</p>`).join("")}</div>`;
  }

  function pageHome(el) {
    const active = State.jobs.filter((j) => U.isActive(j.state));
    const recent = State.jobs.slice(0, 5);
    const pools = State.budget?.pools ?? [];

    el.innerHTML = `
      <div class="page-head"><h1>Beranda</h1><span class="muted">${State.budget ? U.esc(State.budget.date) : ""}</span></div>
      <div id="home-warns">${homeWarnHtml()}</div>
      <div class="stat-cards">
        ${pools.length ? pools.map(budgetCard).join("") : C.skeletonRows(2, 2)}
      </div>

      <div class="card">
        <h2>Job berjalan <span class="hint">(<span id="home-active-count">${active.length}</span>)</span></h2>
        <div id="home-active">${activeBlock(active)}</div>
      </div>

      <div class="card">
        <h2>5 job terakhir</h2>
        <div id="home-recent">${jobsTable(recent, {
          icon: "▶",
          title: "Belum ada video",
          hint: "Mulai dari menu Buat atau tempel beberapa topik di Antrean.",
          actionLabel: "Buat video",
          actionId: "empty-go-create",
        })}</div>
      </div>`;

    currentPage.update = () => {
      const act = State.jobs.filter((j) => U.isActive(j.state));
      const host = $("#home-active", el);
      if (host) host.innerHTML = activeBlock(act);
      const cnt = $("#home-active-count", el);
      if (cnt) cnt.textContent = String(act.length);
      const rec = $("#home-recent", el);
      if (rec) rec.innerHTML = jobsTable(State.jobs.slice(0, 5), { icon: "▶", title: "Belum ada video", hint: "Mulai dari menu Buat atau tempel beberapa topik di Antrean." });
      const wn = $("#home-warns", el);
      if (wn) wn.innerHTML = homeWarnHtml();
      const cardHost = $(".stat-cards", el);
      if (cardHost && State.budget) cardHost.innerHTML = State.budget.pools.map(budgetCard).join("");
    };

    function activeBlock(list) {
      if (!State.jobsLoaded) return C.skeletonRows(2, 4);
      if (!list.length) return `<p class="muted" style="margin:4px 0">Tidak ada job yang berjalan.</p>`;
      return `<div class="table-wrap"><table><tbody>
        ${list.map((j) => `<tr>
          <td><a href="#/videos/${U.esc(j.id)}">${U.esc(j.title)}</a></td>
          <td>${C.statusBadge(j.state)}</td>
          <td style="min-width:180px">${C.progressBarFor(j.state)}</td>
        </tr>`).join("")}
      </tbody></table></div>`;
    }
  }

  /* ================= Halaman: Buat ================= */
  /* Jenis video terakhir yang dipilih (kenyamanan per peramban; gagal baca = edukasi). */
  const createKindStore = {
    get() {
      try { return localStorage.getItem("vikey-create-kind") === "SKIT" ? "SKIT" : "STANDARD"; } catch { return "STANDARD"; }
    },
    set(k) {
      try { localStorage.setItem("vikey-create-kind", k); } catch { /* noop */ }
    },
  };

  /* Skit Studio: form pola + premis. Pola dari GET /studio/skit/patterns (bank pola statis). */
  async function renderSkitForm(host) {
    let data;
    try {
      data = await api("/studio/skit/patterns");
    } catch (err) {
      host.innerHTML = `<div class="error-panel">Gagal memuat daftar pola: ${U.esc(reportError(err, "gagal memuat pola skit").msg)}</div>`;
      return;
    }
    if (!data.enabled) {
      host.innerHTML = `<p class="notice">Skit Studio sedang dimatikan (SKIT_STUDIO=0).</p>`;
      return;
    }
    const groups = [];
    for (const p of data.patterns) {
      let g = groups.find((x) => x.name === p.group);
      if (!g) groups.push((g = { name: p.group, items: [] }));
      g.items.push(p);
    }
    host.innerHTML = `
      <form id="skit-form">
        <label><span>Pola lelucon <span class="req">*</span></span>
          <select name="pattern">
            <option value="random">Acak — pilih otomatis</option>
            ${groups.map((g) => `<optgroup label="${U.esc(g.name)}">${g.items.map((p) => `<option value="${p.id}">${p.id}. ${U.esc(p.name)}</option>`).join("")}</optgroup>`).join("")}
          </select>
        </label>
        <p class="notice" id="skit-example" aria-live="polite"></p>
        <label>Premis (opsional)
          <textarea name="premise" rows="3" maxlength="400" placeholder="mis. toko kue rumahan mau ikut tren video pendek"></textarea>
        </label>
        <label>Judul (opsional)
          <input name="title" maxlength="300" placeholder="kosong = nama pola" />
        </label>
        <div class="row">
          <button type="submit" id="skit-btn" class="btn">Buat skit</button>
          <span id="skit-msg" class="msg" role="status"></span>
        </div>
      </form>`;
    const form = $("#skit-form", host);
    const example = $("#skit-example", host);
    const byId = (id) => data.patterns.find((p) => String(p.id) === String(id));
    const showExample = () => {
      const p = byId(form.pattern.value);
      example.innerHTML = p
        ? `<strong>${U.esc(p.name)}</strong> — ${U.esc(p.example)}`
        : "Satu pola dipilih acak dari bank pola (menghindari yang baru dipakai) saat job dibuat.";
    };
    form.pattern.addEventListener("change", showExample);
    showExample();

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("#skit-btn", host);
      const msg = $("#skit-msg", host);
      /* Acak = tetap dari bank pola, tapi menghindari pola di 10 job skit terakhir (bila masih ada sisa). */
      const pickRandom = () => {
        const used = new Set(data.recent || []);
        const fresh = data.patterns.filter((p) => !used.has(p.id));
        const pool = fresh.length ? fresh : data.patterns;
        return pool[Math.floor(Math.random() * pool.length)];
      };
      const picked = form.pattern.value === "random" ? pickRandom() : byId(form.pattern.value);
      const premise = form.premise.value.trim();
      const payload = {
        title: form.title.value.trim() || `Skit: ${picked.name}`,
        jobType: "SKIT",
        skit: { patternId: picked.id, ...(premise ? { premise } : {}) },
      };
      btn.disabled = true;
      btn.innerHTML = 'Mengirim <span class="spin">◌</span>';
      msg.textContent = "";
      msg.classList.remove("error");
      try {
        const res = await api("/videos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        C.toast(`Skit dibuat (pola ${picked.id}: ${picked.name}) — masuk antrean`, "success");
        form.reset();
        showExample();
        await refreshJobs();
        location.hash = `#/videos/${res.id}`;
      } catch (err) {
        const f = reportError(err, "gagal membuat skit");
        msg.textContent = f.msg;
        msg.classList.add("error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Buat skit";
      }
    });
  }

  /* Detail job SKIT: naskah per baris (tokoh, peran, kalimat) dari kolom skit. */
  const SKIT_ROLE_LABEL = { hook: "pembuka", tanya: "tanya", keberatan: "keberatan", solusi: "solusi", eskalasi: "eskalasi", punchline: "punchline", jeda: "jeda", tag: "penutup" };
  function skitScriptCard(script) {
    const plain = script.lines.filter((l) => l.text).map((l) => `${l.speaker === "bos" ? "Pak Bos" : "Panda"}: ${l.text}`).join("\n");
    return `
      <div class="card">
        <div class="row">
          <h2 style="margin:0">Naskah skit (${script.lines.length} baris)</h2>
          <span class="spacer"></span>
          ${C.copyBtn(plain, "Salin naskah", "Salin naskah skit")}
        </div>
        <p class="muted small" style="margin:6px 0 10px">Kaitan punchline: ${U.esc(script.punchlineLink)}</p>
        <div class="table-wrap"><table><tbody>
          ${script.lines.map((l, i) => `<tr${l.role === "punchline" ? ' class="skit-punch"' : ""}>
            <td class="muted small nowrap">${i + 1}</td>
            <td class="nowrap">${l.speaker === "bos" ? "Pak Bos" : "Panda"}</td>
            <td class="muted small nowrap">${U.esc(SKIT_ROLE_LABEL[l.role] ?? l.role)}</td>
            <td>${l.text ? U.esc(l.text) : '<span class="muted">(diam)</span>'}</td>
          </tr>`).join("")}
        </tbody></table></div>
      </div>`;
  }

  async function pageCreate(el) {
    await PresetStore.load();
    const kind = createKindStore.get();
    el.innerHTML = `
      <div class="page-head"><h1>Buat video</h1></div>
      <fieldset class="typepick" aria-label="Jenis video">
        <label class="typepick-opt">
          <input type="radio" name="create-kind" value="STANDARD" ${kind === "STANDARD" ? "checked" : ""} />
          <span class="typepick-body"><span class="typepick-title">Video edukasi</span>
          <span class="typepick-desc">Tips/penjelasan dengan narasi, kartu motion, dan maskot.</span></span>
        </label>
        <label class="typepick-opt">
          <input type="radio" name="create-kind" value="SKIT" ${kind === "SKIT" ? "checked" : ""} />
          <span class="typepick-body"><span class="typepick-title">Skit komedi</span>
          <span class="typepick-desc">Dialog Pak Bos &amp; Panda soal digital marketing, 15–35 detik.</span></span>
        </label>
      </fieldset>
      <div class="grid-2">
        <div>
        <div class="card" id="kind-skit" ${kind === "SKIT" ? "" : "hidden"}>
          <h2>Skit komedi</h2>
          <div id="skit-body">${C.skeletonRows(3, 2)}</div>
        </div>
        <div class="card" id="kind-standard" ${kind === "STANDARD" ? "" : "hidden"}>
          <h2>Video tunggal</h2>
          <form id="create-form">
            <label>Topik / judul <span class="req">*</span>
              <input name="title" required maxlength="300" placeholder="mis. 3 kesalahan umum iklan TikTok" />
            </label>
            <label>Audiens (opsional)
              <input name="audience" maxlength="200" placeholder="mis. pemilik UMKM" />
            </label>
            <label>Durasi target
              <select name="duration">
                <option value="auto" selected>Otomatis</option>
                <option value="20">±20 detik</option>
                <option value="30">±30 detik</option>
                <option value="45">±45 detik</option>
                <option value="60">±60 detik</option>
              </select>
            </label>
            <label>Preset gaya <span class="hint">(atur di menu <a href="#/styles">Gaya</a>)</span>
              ${presetSelectHtml("create-preset", true)}
            </label>
            <label>Tema tampilan
              <select name="theme">
                <option value="krem-oranye" selected>Krem Oranye (bawaan)</option>
                <option value="biru-bersih">Biru Bersih</option>
                <option value="hijau-segar">Hijau Segar</option>
                <option value="ungu-kreatif">Ungu Kreatif</option>
              </select>
            </label>
            <label>Gaya caption
              <select name="caption-style">
                <option value="bar" selected>Bar (bawaan): satu bar gelap per beat</option>
                <option value="pages">Pages: 2–5 kata per halaman, gaya TikTok</option>
              </select>
            </label>
            <label class="check">
              <input type="checkbox" name="use-mascot" checked />
              Pakai maskot <span class="hint">(matikan untuk video tanpa maskot sama sekali)</span>
            </label>
            <fieldset style="border:1px solid var(--border); border-radius:10px; padding:10px 12px; margin:0">
              <legend style="font-size:12px; padding:0 6px">Brief (opsional — CTA dari data, bukan karangan AI)</legend>
              <label>Pesan utama
                <input name="brief-message" maxlength="300" placeholder="mis. Ikutan giveaway cuma modal klik" />
              </label>
              <label>Nama akun (tampil di layar penutup)
                <input name="brief-account" maxlength="24" placeholder="mis. @tokokuebunda (kosong = tidak ditampilkan)" />
              </label>
              <label>Jenis CTA
                <select name="brief-cta-type">
                  <option value="save" selected>Simpan (save)</option>
                  <option value="follow">Ikuti (follow)</option>
                  <option value="comment">Komentar (comment)</option>
                  <option value="link">Link/bio (link)</option>
                  <option value="offer">Penawaran (perlu ID penawaran)</option>
                </select>
              </label>
              <label>Teks CTA
                <input name="brief-cta-text" maxlength="120" placeholder="mis. Simpan dulu biar nggak hilang" />
              </label>
              <label>ID penawaran <span class="hint">(wajib bila jenis CTA = penawaran; tanpa ini promo dilarang)</span>
                <input name="brief-offer" maxlength="80" placeholder="mis. OFFER-RAYA-2026" />
              </label>
            </fieldset>
            <div class="row">
              <button type="submit" id="create-btn" class="btn">Buat video</button>
              <span id="create-msg" class="msg" role="status"></span>
            </div>
          </form>
          <p class="hint" style="margin-top:12px">Butuh banyak video sekaligus? Gunakan menu <a href="#/queue">Antrean</a>. Belum punya ide topik? Gunakan menu <a href="#/ideas">Ide</a>.</p>
        </div>
        </div>
        <div class="card">
          <h2>Yang perlu diketahui</h2>
          <ul class="muted" data-kind-info="STANDARD" ${kind === "STANDARD" ? "" : "hidden"} style="margin:0; padding-left:18px; display:grid; gap:6px; font-size:13px">
            <li>Job dijalankan satu per satu oleh agent-worker; prosesnya ±3–5 menit per video.</li>
            <li>Biaya LLM dicatat per job dan dibatasi budget harian (reset 00:00 UTC).</li>
            <li>Jika budget habis, job berhenti di tengah tanpa gagal — lanjutkan besok atau naikkan limit.</li>
            <li>Hasil render berukuran 9:16 (1080×1920) dengan subtitle kata-per-kata.</li>
          </ul>
          <ul class="muted" data-kind-info="SKIT" ${kind === "SKIT" ? "" : "hidden"} style="margin:0; padding-left:18px; display:grid; gap:6px; font-size:13px">
            <li>Satu pola = satu lelucon. Naskah ditulis AI mengikuti aturan naskah (satu benang, tiga eskalasi, punchline Bos).</li>
            <li>Premis opsional mengarahkan konteks (mis. jenis usaha); kosong = AI memilih situasi sendiri.</li>
            <li>Biaya LLM ±$0,02–0,06 per skit (naskah + arahan kamera); suara &amp; render gratis. Proses ±2–3 menit.</li>
            <li>Hasil 9:16 dengan caption per kata, dua suara berbeda, dan efek suara.</li>
          </ul>
        </div>
      </div>`;

    /* Pemilih jenis: blok form di bawahnya diganti otomatis; pilihan diingat per peramban. */
    const showKind = (k) => {
      $("#kind-standard", el).hidden = k !== "STANDARD";
      $("#kind-skit", el).hidden = k !== "SKIT";
      for (const ul of el.querySelectorAll("[data-kind-info]")) ul.hidden = ul.dataset.kindInfo !== k;
      createKindStore.set(k);
    };
    for (const r of el.querySelectorAll('input[name="create-kind"]')) r.addEventListener("change", () => showKind(r.value));
    void renderSkitForm($("#skit-body", el));

    $("#create-form", el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const btn = $("#create-btn", el);
      const msg = $("#create-msg", el);
      const payload = {
        title: form.title.value.trim(),
        audience: form.audience.value.trim() || undefined,
        duration: form.duration.value === "auto" ? "auto" : Number(form.duration.value),
      };
      /* Fase 1 + v1.9: brief opsional. Pesan utama dan CTA berdiri sendiri:
         mengisi pesan utama TIDAK lagi memaksa teks CTA (tanpa teks CTA,
         workflow memakai CTA bawaan aman dari topik), dan audiens tidak
         digandakan ke brief (kolom Audiens top-level sudah mengalir ke
         planner/research/script). */
      const briefMsg = (form["brief-message"]?.value ?? "").trim();
      const briefCtaText = (form["brief-cta-text"]?.value ?? "").trim();
      const briefOffer = (form["brief-offer"]?.value ?? "").trim();
      const briefAccount = (form["brief-account"]?.value ?? "").trim();
      const briefCtaType = form["brief-cta-type"] ? form["brief-cta-type"].value : "save";
      const DEFAULT_CTA_TEXT = { save: "Simpan video ini biar nggak lupa", follow: "Ikuti akun ini untuk tips lainnya", comment: "Tulis pertanyaanmu di kolom komentar", link: "Klik link di bio untuk panduan lengkapnya", offer: "Lihat penawarannya sekarang" };
      if (briefMsg || briefCtaText || briefOffer || briefAccount || briefCtaType !== "save") {
        const brief = {};
        if (briefMsg) brief.singleMessage = briefMsg;
        if (briefAccount) brief.brand = { name: briefAccount };
        if (briefCtaText || briefOffer || briefCtaType !== "save") {
          brief.cta = {
            type: briefCtaType,
            text: briefCtaText || DEFAULT_CTA_TEXT[briefCtaType] || DEFAULT_CTA_TEXT.save,
            ...(briefOffer ? { offerId: briefOffer } : {}),
          };
        }
        try { payload.brief = JSON.parse(JSON.stringify(brief)); } catch { /* tidak mungkin */ }
      }
      const presetKey = $("#create-preset", el) ? $("#create-preset", el).value : "";
      if (presetKey) payload.stylePreset = presetKey;
      /* Opsi maskot: default ON; kirim eksplisit agar backend tahu pilihan. */
      if (form["caption-style"]) payload.captionStyle = form["caption-style"].value;
      if (form["theme"] && form["theme"].value !== "krem-oranye") payload.theme = form["theme"].value;
      payload.useMascot = form["use-mascot"] ? form["use-mascot"].checked : true;
      if (!payload.title) return;
      btn.disabled = true;
      btn.innerHTML = 'Mengirim <span class="spin">◌</span>';
      msg.textContent = "";
      msg.classList.remove("error");
      try {
        const res = await api("/videos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        C.toast(`Job dibuat (${String(res.id).slice(0, 8)}…) — masuk antrean`, "success");
        form.reset();
        await refreshJobs();
        location.hash = `#/videos/${res.id}`;
      } catch (err) {
        const f = reportError(err, "gagal membuat job");
        msg.textContent = f.msg;
        msg.classList.add("error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Buat video";
      }
    });
  }

  /* ================= Halaman: Antrean ================= */
  function batchControls(b) {
    const btns = [];
    if (["RUNNING", "STOPPED_BUDGET"].includes(b.status)) {
      btns.push(`<button type="button" class="btn btn-ghost btn-sm" data-batch="${U.esc(b.id)}" data-act="pause">Jeda</button>`);
    }
    if (["PAUSED", "STOPPED_BUDGET"].includes(b.status)) {
      btns.push(`<button type="button" class="btn btn-sm" data-batch="${U.esc(b.id)}" data-act="resume">Lanjutkan</button>`);
    }
    if (!["DONE", "CANCELLED"].includes(b.status)) {
      btns.push(`<button type="button" class="btn btn-danger btn-sm" data-batch="${U.esc(b.id)}" data-act="cancel">Batalkan</button>`);
    }
    return btns.join("");
  }

  function batchItemRow(i) {
    const retryable = i.status === "FAILED" || (i.status === "PENDING" && i.errorMessage);
    const cls = i.status === "DONE" ? "ok" : i.status === "RUNNING" ? "run" : i.status === "FAILED" ? "bad" : i.status === "CANCELLED" ? "bad" : "muted";
    const marks = { DONE: "✔", RUNNING: "◐", FAILED: "✖", CANCELLED: "✖", PENDING: "●" };
    return `
      <div class="batch-item">
        <span class="badge badge-${cls}"><span class="badge-mark" aria-hidden="true">${marks[i.status] || "●"}</span> ${U.esc(i.status.toLowerCase())}</span>
        <span class="topic" title="${U.esc(i.topic)}">${U.esc(i.topic)}</span>
        ${i.videoJobId ? `<a class="small" href="#/videos/${U.esc(i.videoJobId)}">job</a>` : ""}
        ${i.errorMessage ? `<span class="err" title="${U.esc(i.errorMessage)}">${U.esc(i.errorMessage.slice(0, 60))}</span>` : ""}
        ${retryable ? `<button type="button" class="btn btn-ghost btn-sm" data-retry-batch="${U.esc(i.batchQueueId)}" data-retry-item="${U.esc(i.id)}">Coba ulang</button>` : ""}
      </div>`;
  }

  function batchListHtml(data) {
    if (!data || !data.batches.length) {
      return C.emptyState({
        icon: "≡",
        title: "Belum ada antrean",
        hint: "Tempel 1–20 topik (satu per baris) di form atas, lalu tekan Buat batch. Topik dijalankan satu per satu.",
      });
    }
    const budgetNote = data.budget && data.budget.exhausted
      ? `<p class="batch-note">▲ Budget harian habis — batch tidak akan membuat job baru sampai reset 00:00 UTC atau budget dinaikkan.</p>`
      : "";
    return budgetNote + data.batches.map((b) => {
      const est = U.estimateBatchRemainingSeconds(b);
      const estText = b.counts.pending === 0 ? "" :
        est === null ? `<span class="muted small">estimasi belum tersedia</span>` :
          `<span class="muted small">estimasi sisa ±${U.fmtDuration(est)}</span>`;
      return `
      <div class="batch">
        <div class="batch-head">
          ${C.batchBadge(b.status)}
          <span>${b.counts.done}/${b.counts.total} selesai${b.counts.failed ? `, <span class="msg error">${b.counts.failed} gagal</span>` : ""}</span>
          ${b.stylePresetKey ? `<span class="badge badge-muted"><span class="badge-mark" aria-hidden="true">◑</span> ${U.esc(b.stylePresetKey)}</span>` : ""}
          ${estText}
          <span class="muted small">${U.fmtTime(b.createdAt)}</span>
          <span class="spacer"></span>
          ${batchControls(b)}
        </div>
        ${b.note ? `<div class="batch-note">${U.esc(b.note)}</div>` : ""}
        <div class="batch-items">${b.items.map(batchItemRow).join("")}</div>
      </div>`;
    }).join("");
  }

  async function pageQueue(el) {
    await PresetStore.load();
    el.innerHTML = `
      <div class="page-head"><h1>Antrean batch</h1></div>
      <div class="card">
        <h2>Buat batch <span class="hint">(1 topik per baris, maks 20; dijalankan satu per satu)</span></h2>
        <textarea id="batch-topics" rows="5" placeholder="Topik 1&#10;Topik 2&#10;Topik 3" aria-label="Daftar topik batch"></textarea>
        <div class="row">
          <button type="button" id="batch-create" class="btn">Buat batch</button>
          <span id="batch-count" class="muted">0 topik</span>
          <label class="nowrap small" for="batch-preset">Preset gaya</label>
          ${presetSelectHtml("batch-preset", true)}
          <span id="batch-msg" class="msg" role="status"></span>
        </div>
        <p class="notice" style="margin-top:10px">Catatan: membatalkan batch <b>tidak menghentikan job yang sedang berjalan</b> — job tersebut diselesaikan apa adanya; hanya item yang belum jalan yang dibatalkan.</p>
      </div>
      <div class="card">
        <h2>Daftar batch</h2>
        <div id="batch-list">${State.batches ? batchListHtml(State.batches) : C.skeletonRows(3, 4)}</div>
      </div>`;

    const update = () => {
      const host = $("#batch-list", el);
      if (host) host.innerHTML = batchListHtml(State.batches);
    };
    currentPage.update = update;

    const topicsEl = $("#batch-topics", el);
    topicsEl.addEventListener("input", U.debounce(() => {
      const n = topicsEl.value.split("\n").map((s) => s.trim()).filter(Boolean).length;
      $("#batch-count", el).textContent = `${n} topik`;
    }, 150));

    $("#batch-create", el).addEventListener("click", async () => {
      const topics = topicsEl.value.split("\n").map((s) => s.trim()).filter(Boolean);
      const msg = $("#batch-msg", el);
      msg.classList.remove("error");
      if (topics.length === 0) { msg.textContent = "tulis minimal 1 topik"; msg.classList.add("error"); return; }
      if (topics.length > 20) { msg.textContent = "maksimal 20 topik per batch"; msg.classList.add("error"); return; }
      const btn = $("#batch-create", el);
      btn.disabled = true;
      try {
        const presetKey = $("#batch-preset", el) ? $("#batch-preset", el).value : "";
        const res = await api("/studio/batches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topics, ...(presetKey ? { stylePreset: presetKey } : {}) }),
        });
        C.toast(`Batch dibuat (${res.itemCount} topik)`, "success");
        topicsEl.value = "";
        $("#batch-count", el).textContent = "0 topik";
        await refreshBatches();
        update();
      } catch (err) {
        const f = reportError(err, "gagal membuat batch");
        msg.textContent = f.msg;
        msg.classList.add("error");
      } finally {
        btn.disabled = false;
      }
    });
  }

  async function batchAction(id, act) {
    if (act === "cancel") {
      const ok = await C.confirmDialog({
        title: "Batalkan batch?",
        body: "Item yang belum berjalan tidak akan dibuat. Job yang sedang berjalan TIDAK dihentikan dan akan diselesaikan apa adanya.",
        confirmLabel: "Ya, batalkan",
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await api(`/studio/batches/${id}/${act}`, { method: "POST" });
      C.toast(act === "pause" ? "Batch dijeda" : act === "resume" ? "Batch dilanjutkan" : "Batch dibatalkan", "success");
      await refreshBatches();
      if (currentPage.update) currentPage.update();
    } catch (err) {
      reportError(err, `gagal ${act}`);
    }
  }

  async function retryItem(batchId, itemId) {
    try {
      await api(`/studio/batches/${batchId}/items/${itemId}/retry`, { method: "POST" });
      C.toast("Item dibuat ulang sebagai job baru (tahap selesai diambil dari cache)", "success");
      await refreshBatches();
      if (currentPage.update) currentPage.update();
    } catch (err) {
      reportError(err, "gagal coba ulang");
    }
  }

  /* ================= Halaman: Ide (Tahap D) ================= */
  const ideasPage = { pollTimer: null, requestId: null, selected: new Set() };

  function stopIdeasPoll() {
    if (ideasPage.pollTimer) { clearInterval(ideasPage.pollTimer); ideasPage.pollTimer = null; }
  }

  function ideaStatusBadge(status) {
    const map = {
      PENDING: ["muted", "●", "menunggu"],
      RUNNING: ["run", "◐", "menyusun ide…"],
      DONE: ["ok", "✔", "selesai"],
      FAILED: ["bad", "✖", "gagal"],
    };
    const m = map[status] || ["muted", "●", status];
    return `<span class="badge badge-${m[0]}"><span class="badge-mark" aria-hidden="true">${m[1]}</span> ${U.esc(m[2])}</span>`;
  }

  function ideaTopicsHtml(ideas) {
    if (!ideas.length) return `<p class="muted">Tidak ada topik.</p>`;
    return `<div class="table-wrap"><table>
      <thead><tr><th style="width:34px"></th><th>Topik</th><th style="width:90px">Duplikat</th></tr></thead>
      <tbody>
        ${ideas.map((it, i) => `
          <tr>
            <td><input type="checkbox" data-idea-idx="${i}" ${ideasPage.selected.has(i) ? "checked" : ""} aria-label="Pilih topik" /></td>
            <td>${U.esc(it.topic)}</td>
            <td>${it.duplicate ? '<span class="badge badge-warn"><span class="badge-mark" aria-hidden="true">▲</span> sudah ada</span>' : '<span class="muted small">baru</span>'}</td>
          </tr>`).join("")}
      </tbody>
    </table></div>`;
  }

  function pageIdeas(el) {
    stopIdeasPoll();
    ideasPage.selected = new Set();
    ideasPage.requestId = null;

    el.innerHTML = `
      <div class="page-head"><h1>Ide topik</h1></div>
      <div class="grid-2">
        <div class="card">
          <h2>Buat ide dari niche</h2>
          <form id="ideas-form">
            <label>Niche <span class="req">*</span>
              <input name="niche" required maxlength="200" placeholder="mis. keuangan UMKM, tanaman hias, belajar bahasa Inggris" />
            </label>
            <label>Audiens (opsional)
              <input name="audience" maxlength="200" placeholder="mis. pemilik toko online pemula" />
            </label>
            <label>Jumlah ide
              <select name="count">
                <option value="10">10</option>
                <option value="20" selected>20</option>
                <option value="30">30</option>
              </select>
            </label>
            <div class="row">
              <button type="submit" id="ideas-btn" class="btn">Buat ide</button>
              <span id="ideas-msg" class="msg" role="status"></span>
            </div>
          </form>
          <p class="notice" style="margin-top:12px">Perhatian: klaim angka/fakta yang muncul dalam video <b>perlu kamu cek sendiri</b> sebelum dipublikasikan — ide dihasilkan model bahasa, bukan sumber resmi.</p>
        </div>
        <div class="card">
          <h2>Cara pakai</h2>
          <ol class="muted" style="margin:0; padding-left:18px; display:grid; gap:6px; font-size:13px">
            <li>Isi niche (dan audiens bila ada), tekan <b>Buat ide</b>.</li>
            <li>Sistem memanggil model sekali (hemat budget) lalu menyusun ±20 topik.</li>
            <li>Centang topik yang menarik (atau pilih semua). Topik yang sudah pernah dibuat ditandai <b>sudah ada</b>.</li>
            <li>Tekan <b>Kirim ke antrean</b> — topik terpilih masuk antrean batch.</li>
          </ol>
        </div>
      </div>
      <div class="card">
        <h2>Riwayat ide</h2>
        <div id="ideas-history">${C.skeletonRows(2, 4)}</div>
      </div>
      <div class="card hidden" id="ideas-result-card">
        <div class="row">
          <h2 style="margin:0">Hasil ide</h2>
          <span id="ideas-status"></span>
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost btn-sm" id="ideas-select-all">Pilih semua</button>
          <button type="button" class="btn btn-sm" id="ideas-send" disabled>Kirim 0 topik ke antrean</button>
        </div>
        <div id="ideas-error" style="margin-top:8px"></div>
        <div id="ideas-topics" style="margin-top:8px"></div>
      </div>`;

    async function loadHistory() {
      try {
        const data = await api("/studio/ideas?limit=10");
        const host = $("#ideas-history", el);
        if (!data.requests.length) {
          host.innerHTML = `<p class="muted" style="margin:4px 0">Belum ada permintaan ide.</p>`;
          return;
        }
        host.innerHTML = `<div class="table-wrap"><table>
          <thead><tr><th>Niche</th><th>Status</th><th>Jumlah</th><th>Dibuat</th><th>Aksi</th></tr></thead>
          <tbody>${data.requests.map((r) => `
            <tr>
              <td>${U.esc(r.niche)}${r.audience ? `<br /><span class="muted small">${U.esc(r.audience)}</span>` : ""}</td>
              <td>${ideaStatusBadge(r.status)}</td>
              <td>${r.ideasCount ?? "-"}/${r.requestedCount}</td>
              <td class="muted nowrap">${U.fmtTime(r.createdAt)}</td>
              <td class="actions">
                <button type="button" class="btn btn-ghost btn-sm" data-open-idea="${U.esc(r.id)}">Buka</button>
                <button type="button" class="btn btn-danger btn-sm" data-del-idea="${U.esc(r.id)}">Hapus</button>
              </td>
            </tr>`).join("")}</tbody>
        </table></div>`;
      } catch (err) {
        $("#ideas-history", el).innerHTML = C.errorPanel(friendlyError(err).msg, friendlyError(err).detail, friendlyError(err).hint);
      }
    }

    async function openIdea(id, { silent } = {}) {
      let data;
      try {
        data = await api(`/studio/ideas/${id}`);
      } catch (err) {
        if (!silent) reportError(err, "gagal memuat hasil ide");
        return;
      }
      ideasPage.requestId = id;
      const card = $("#ideas-result-card", el);
      card.classList.remove("hidden");
      $("#ideas-status", el).innerHTML = ideaStatusBadge(data.status);

      const errHost = $("#ideas-error", el);
      if (data.status === "FAILED") {
        errHost.innerHTML = C.errorPanel(
          data.errorMessage || "generasi ide gagal",
          null,
          "coba lagi nanti; bila berbunyi 'budget habis', tunggu reset 00:00 UTC atau naikkan DAILY_BUDGET_*",
        );
      } else errHost.innerHTML = "";

      const topicsHost = $("#ideas-topics", el);
      topicsHost.innerHTML = data.ideas.length ? ideaTopicsHtml(data.ideas) :
        (data.status === "PENDING" || data.status === "RUNNING" ? C.skeletonRows(4, 3) : `<p class="muted">Tidak ada topik.</p>`);
      ideasPage.ideas = data.ideas;

      const sendBtn = $("#ideas-send", el);
      const selAll = $("#ideas-select-all", el);
      const canSelect = data.status === "DONE" && data.ideas.length > 0;
      sendBtn.disabled = !canSelect || ideasPage.selected.size === 0;
      selAll.disabled = !canSelect;

      if (data.status === "PENDING" || data.status === "RUNNING") {
        stopIdeasPoll();
        ideasPage.pollTimer = setInterval(() => {
          if (document.hidden || ideasPage.requestId !== id) return;
          openIdea(id, { silent: true });
        }, 3000);
      } else {
        stopIdeasPoll();
      }
    }

    function updateSelected() {
      const boxes = document.querySelectorAll("[data-idea-idx]");
      boxes.forEach((b) => {
        if (b.checked) ideasPage.selected.add(Number(b.dataset.ideaIdx));
        else ideasPage.selected.delete(Number(b.dataset.ideaIdx));
      });
      const sendBtn = $("#ideas-send", el);
      if (sendBtn) {
        sendBtn.disabled = ideasPage.selected.size === 0;
        sendBtn.textContent = `Kirim ${ideasPage.selected.size} topik ke antrean`;
      }
    }

    $("#ideas-form", el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const btn = $("#ideas-btn", el);
      const msg = $("#ideas-msg", el);
      btn.disabled = true;
      btn.innerHTML = 'Mengirim <span class="spin">◌</span>';
      msg.textContent = "";
      msg.classList.remove("error");
      try {
        const res = await api("/studio/ideas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            niche: form.niche.value.trim(),
            audience: form.audience.value.trim() || undefined,
            count: Number(form.count.value),
          }),
        });
        C.toast("Permintaan ide dibuat — model sedang menyusun topik", "success");
        ideasPage.selected = new Set();
        await loadHistory();
        await openIdea(res.id);
      } catch (err) {
        const f = reportError(err, "gagal membuat permintaan ide");
        msg.textContent = f.msg;
        msg.classList.add("error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Buat ide";
      }
    });

    $("#ideas-topics", el).addEventListener("change", (e) => {
      if (e.target.matches("[data-idea-idx]")) updateSelected();
    });

    $("#ideas-select-all", el).addEventListener("click", () => {
      const boxes = document.querySelectorAll("[data-idea-idx]");
      const allChecked = [...boxes].every((b) => b.checked);
      boxes.forEach((b) => { b.checked = !allChecked; });
      updateSelected();
    });

    $("#ideas-send", el).addEventListener("click", async () => {
      const ideas = ideasPage.ideas || [];
      const topics = [...ideasPage.selected].sort((a, b) => a - b).map((i) => ideas[i]?.topic).filter(Boolean);
      if (!topics.length) return;
      const dupCount = topics.filter((t, i) => ideas.find((x) => x.topic === t)?.duplicate).length;
      let proceed = true;
      if (dupCount > 0) {
        proceed = await C.confirmDialog({
          title: "Ada topik yang sudah pernah dibuat",
          bodyHtml: `<p>${dupCount} dari ${topics.length} topik terpilih tandanya <b>sudah ada</b> di daftar video.</p><p>Tetap kirim semuanya?</p>`,
          confirmLabel: "Ya, kirim semua",
        });
      }
      if (!proceed) return;
      const btn = $("#ideas-send", el);
      btn.disabled = true;
      try {
        const res = await api("/studio/batches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topics }),
        });
        C.toast(`Batch dibuat dari ide (${res.itemCount} topik)`, "success");
        location.hash = "#/queue";
      } catch (err) {
        reportError(err, "gagal membuat batch");
        updateSelected();
      }
    });

    el.addEventListener("click", async (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.openIdea) {
        ideasPage.selected = new Set();
        await openIdea(t.dataset.openIdea);
      } else if (t.dataset.delIdea) {
        const ok = await C.confirmDialog({
          title: "Hapus riwayat ide?",
          body: "Riwayat permintaan ide ini dihapus. Topik yang sudah dikirim ke antrean tidak terpengaruh.",
          confirmLabel: "Ya, hapus",
          danger: true,
        });
        if (!ok) return;
        try {
          await api(`/studio/ideas/${t.dataset.delIdea}`, { method: "DELETE" });
          C.toast("Riwayat ide dihapus", "success");
          if (ideasPage.requestId === t.dataset.delIdea) {
            ideasPage.requestId = null;
            $("#ideas-result-card", el).classList.add("hidden");
          }
          await loadHistory();
        } catch (err) {
          reportError(err, "gagal menghapus");
        }
      }
    });

    currentPage.update = () => { /* polling ide jalan sendiri saat kartu hasil aktif */ };
    loadHistory();
  }

  /* ================= Preset gaya (Tahap E, dibagi antar halaman) ================= */
  const PresetStore = {
    list: null,
    async load(force) {
      if (this.list && !force) return this.list;
      try {
        const data = await api("/studio/presets");
        this.list = data.presets;
      } catch {
        this.list = [];
      }
      return this.list;
    },
    currentKey() {
      try { return localStorage.getItem("vikey-preset") || ""; } catch { return ""; }
    },
    setKey(key) {
      try {
        if (key) localStorage.setItem("vikey-preset", key);
        else localStorage.removeItem("vikey-preset");
      } catch { /* noop */ }
    },
    current() {
      const key = this.currentKey();
      return (this.list || []).find((p) => p.key === key) || null;
    },
  };

  /* Select preset dipakai di halaman Buat dan Antrean. */
  function presetSelectHtml(id, withAuto) {
    return `<select id="${U.esc(id)}" aria-label="Preset gaya">
      ${withAuto ? '<option value="">otomatis (tanpa preset)</option>' : ""}
      ${(PresetStore.list || []).map((p) => `<option value="${U.esc(p.key)}" ${PresetStore.currentKey() === p.key ? "selected" : ""}>${U.esc(p.name)}</option>`).join("")}
    </select>`;
  }

  function presetPreviewHtml(p) {
    const c = p.config || {};
    const pal = c.palette || null;
    const swatches = pal
      ? ["bg0", "bg1", "accent"].map((k) => `<span class="swatch" style="background:${pal[k]}" title="${k}"></span>`).join("")
      : `<span class="swatch swatch-auto" title="palet otomatis">A</span>`;
    const fs = (c.subtitle?.fontSizeScale ?? 1);
    const accent = pal?.accent ?? "var(--accent)";
    const subtitleSample = `<span class="subtitle-sample" style="font-size:${Math.round(13 * fs)}px">Contoh <b style="color:${accent}">subtitle</b> kata-per-kata</span>`;
    const voice = c.voice ? Object.entries(c.voice).map(([k, v]) => `${k}=${v}`).join(", ") : "standar";
    const music = c.music === "none" ? "tanpa musik" : c.music && c.music !== "auto" ? U.esc(c.music) : "musik otomatis";
    const bias = c.sceneTypeBias && c.sceneTypeBias !== "auto" ? `bias kartu: ${U.esc(c.sceneTypeBias)}` : "rasio scene otomatis";
    return `
      <div class="preset-preview">
        <div class="row">${swatches}<span class="muted small">${c.palette ? "palet kustom" : "palet otomatis"}</span></div>
        <div class="subtitle-demo">${subtitleSample}</div>
        <p class="muted small" style="margin:4px 0 0">Suara: ${U.esc(voice)} · Musik: ${music} · ${bias}</p>
      </div>`;
  }

  async function pageStyles(el) {
    el.innerHTML = `
      <div class="page-head">
        <h1>Gaya</h1>
        <span class="muted">Preset diterapkan per job/batch saat dibuat</span>
      </div>
      <div class="card">
        <h2>Preset aktif untuk job baru</h2>
        <div class="row">
          <span id="styles-current-name" class="badge badge-run">${U.esc(PresetStore.current()?.name || "otomatis (tanpa preset)")}</span>
          <button type="button" class="btn btn-ghost btn-sm" id="styles-clear">Kosongkan pilihan</button>
        </div>
        <p class="muted small" style="margin:8px 0 0">Pilihan ini dipakai form di halaman <a href="#/create">Buat</a> dan <a href="#/queue">Antrean</a>. Preset tercatat di metadata job, jadi hasil bisa direproduksi.</p>
      </div>
      <div id="styles-list">${C.skeletonRows(3, 4)}</div>
      <div class="card">
        <h2>Catatan</h2>
        <p class="muted small" style="margin:0">Preset hanya mengubah lapisan render/timeline/suara (palet kartu, musik dari <code>storage/music</code>, prosodi Piper, bias jenis scene kartu, ukuran/posisi subtitle) — <b>tidak mengubah naskah/prompt agent</b>. Klaim angka/fakta pada video tetap perlu dicek sendiri.</p>
      </div>`;

    const list = await PresetStore.load(true);
    const host = $("#styles-list", el);
    if (!list.length) {
      host.innerHTML = C.emptyState({ icon: "◑", title: "Preset belum tersedia", hint: "API /studio/presets gagal dimuat — coba muat ulang halaman." });
    } else {
      host.innerHTML = `<div class="grid-3" style="margin-top:16px">
        ${list.map((p) => `
          <div class="card preset-card ${PresetStore.currentKey() === p.key ? "preset-active" : ""}">
            <div class="row">
              <b>${U.esc(p.name)}</b>
              <span class="spacer"></span>
              ${p.isBuiltIn ? '<span class="badge badge-muted">bawaan</span>' : `<button type="button" class="btn btn-danger btn-sm" data-del-preset="${U.esc(p.key)}" data-name="${U.esc(p.name)}">Hapus</button>`}
            </div>
            <p class="muted small" style="margin:6px 0">${U.esc(p.description || "")}</p>
            ${presetPreviewHtml(p)}
            <div class="row" style="margin-top:10px">
              <button type="button" class="btn btn-sm" data-use-preset="${U.esc(p.key)}" data-name="${U.esc(p.name)}">Pakai preset ini</button>
              ${PresetStore.currentKey() === p.key ? '<span class="badge badge-ok"><span class="badge-mark" aria-hidden="true">✔</span> aktif</span>' : ""}
            </div>
          </div>`).join("")}
      </div>`;
    }

    el.addEventListener("click", async (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.usePreset) {
        PresetStore.setKey(t.dataset.usePreset);
        C.toast(`Preset "${t.dataset.name}" aktif untuk job baru`, "success");
        pageStyles(el);
      } else if (t.id === "styles-clear") {
        PresetStore.setKey("");
        C.toast("Pilihan preset dikosongkan (mode otomatis)", "info");
        pageStyles(el);
      } else if (t.dataset.delPreset) {
        const okD = await C.confirmDialog({
          title: "Hapus preset?",
          bodyHtml: `<p>Preset <b>${U.esc(t.dataset.name)}</b> dihapus. Job yang sudah dibuat tetap memakai snapshot gayanya masing-masing.</p>`,
          confirmLabel: "Ya, hapus",
          danger: true,
        });
        if (!okD) return;
        try {
          await api(`/studio/presets/${t.dataset.delPreset}`, { method: "DELETE" });
          C.toast("Preset dihapus", "success");
          if (PresetStore.currentKey() === t.dataset.delPreset) PresetStore.setKey("");
          pageStyles(el);
        } catch (err) {
          reportError(err, "gagal menghapus preset");
        }
      }
    });

    currentPage.update = null;
  }

  /* ================= Halaman: Sistem (Tahap F) ================= */
  const HEALTH_LABELS = {
    api: "API",
    database: "Database",
    redis: "Redis",
    agentWorker: "Agent worker",
    renderWorker: "Render worker",
    gateway: "Gateway LLM",
    disk: "Ruang disk",
  };

  function healthCard(name, comp) {
    const okState = comp.ok === true ? "ok" : comp.ok === false ? "bad" : "warn";
    const mark = comp.ok === true ? "✔" : comp.ok === false ? "✖" : "!";
    return `<div class="card">
      <h2>${U.esc(HEALTH_LABELS[name] ?? name)}</h2>
      <span class="badge badge-${okState}"><span class="badge-mark" aria-hidden="true">${mark}</span> ${comp.ok === true ? "sehat" : comp.ok === false ? "masalah" : "tidak pasti"}</span>
      <p class="muted small" style="margin:8px 0 0; overflow-wrap:anywhere">${U.esc(comp.detail ?? "")}</p>
    </div>`;
  }

  function cleanupPlanHtml(plan) {
    if (!plan.candidates.length) return `<p class="muted" style="margin:4px 0">Tidak ada kandidat — storage bersih dengan parameter ini.</p>`;
    return `<div class="table-wrap"><table>
      <thead><tr><th>Job</th><th>Alasan</th><th>Ukuran</th></tr></thead>
      <tbody>${plan.candidates.map((c) => `
        <tr>
          <td>${c.videoJobId ? `<a href="#/videos/${U.esc(c.videoJobId)}">${U.esc(c.title || c.videoJobId.slice(0, 8))}</a>` : '<span class="muted">(folder yatim)</span>'}</td>
          <td class="muted small">${U.esc(c.reason)}</td>
          <td class="nowrap">${U.fmtBytes(c.bytes)}</td>
        </tr>`).join("")}
      </tbody></table></div>
      <p class="small" style="margin:8px 0 0">Total <b>${U.fmtBytes(plan.totalBytes)}</b> dari ${plan.candidates.length} item.</p>`;
  }

  async function pageSystem(el) {
    el.innerHTML = `
      <div class="page-head">
        <h1>Sistem</h1>
        <span class="spacer"></span>
        <button type="button" class="btn btn-ghost btn-sm" id="sys-refresh">Segarkan</button>
      </div>

      <div class="stat-cards" id="sys-health">${C.skeletonRows(4, 2)}</div>

      <div class="card">
        <h2>Backup database</h2>
        <p class="muted small" style="margin:0 0 8px">Otomatis tiap hari jam <span id="sys-backup-hour">…</span>:00 lokal; disimpan <span id="sys-backup-keep">…</span> terakhir. Folder: <code id="sys-backup-dir">…</code></p>
        <div class="row">
          <button type="button" class="btn btn-sm" id="sys-backup-now">Backup sekarang</button>
          <span id="sys-backup-msg" class="msg" role="status"></span>
        </div>
        <div id="sys-backups" style="margin-top:10px">${C.skeletonRows(2, 3)}</div>
      </div>

      <div class="card">
        <h2>Bersihkan artefak <span class="hint">(selalu pratinjau dulu; file final.mp4 dihapus, data job tetap)</span></h2>
        <div class="row">
          <label class="nowrap small" for="cleanup-days">Final lebih tua dari (hari)</label>
          <input type="number" id="cleanup-days" min="0" max="365" value="30" style="max-width:110px" />
          <label class="nowrap small" for="cleanup-maxgb">Batas renders (GB)</label>
          <input type="number" id="cleanup-maxgb" min="0" max="500" value="10" style="max-width:110px" />
          <button type="button" class="btn btn-ghost btn-sm" id="cleanup-preview">Periksa (dry-run)</button>
          <button type="button" class="btn btn-danger btn-sm" id="cleanup-run" disabled>Jalankan pembersihan</button>
        </div>
        <div id="cleanup-result" style="margin-top:10px"></div>
      </div>`;

    let lastPlan = null;

    async function loadHealth() {
      try {
        const h = await api("/studio/system/health");
        $("#sys-health", el).innerHTML = Object.entries(h.components).map(([k, v]) => healthCard(k, v)).join("");
      } catch (err) {
        $("#sys-health", el).innerHTML = `<div class="card">${C.errorPanel("health check gagal", friendlyError(err).detail)}</div>`;
      }
    }

    async function loadBackups() {
      try {
        const b = await api("/studio/system/backups");
        $("#sys-backup-hour", el).textContent = String(b.scheduleHour);
        $("#sys-backup-keep", el).textContent = String(b.keep);
        $("#sys-backup-dir", el).textContent = b.dir;
        const host = $("#sys-backups", el);
        if (!b.backups.length) {
          host.innerHTML = `<p class="muted" style="margin:4px 0">Belum ada backup — tekan "Backup sekarang" atau tunggu jadwal otomatis.</p>`;
          return;
        }
        host.innerHTML = `<div class="table-wrap"><table>
          <thead><tr><th>File</th><th>Ukuran</th><th>Waktu</th><th></th></tr></thead>
          <tbody>${b.backups.map((x) => `
            <tr>
              <td><code>${U.esc(x.file)}</code></td>
              <td class="nowrap">${(x.bytes / 1024).toFixed(0)} KB</td>
              <td class="muted nowrap">${U.fmtTime(x.createdAt)}</td>
              <td class="actions"><button type="button" class="btn btn-danger btn-sm" data-del-backup="${U.esc(x.file)}">Hapus</button></td>
            </tr>`).join("")}</tbody>
        </table></div>`;
      } catch (err) {
        $("#sys-backups", el).innerHTML = C.errorPanel(friendlyError(err).msg, friendlyError(err).detail);
      }
    }

    $("#sys-refresh", el).addEventListener("click", () => { loadHealth(); loadBackups(); });

    $("#sys-backup-now", el).addEventListener("click", async () => {
      const btn = $("#sys-backup-now", el);
      const msg = $("#sys-backup-msg", el);
      btn.disabled = true;
      btn.innerHTML = 'Menjalankan <span class="spin">◌</span>';
      try {
        const res = await api("/studio/system/backups/run", { method: "POST" });
        C.toast(`Backup dibuat: ${res.backup.file} (${(res.backup.bytes / 1024).toFixed(0)} KB)`, "success");
        await loadBackups();
      } catch (err) {
        const f = reportError(err, "backup gagal");
        msg.textContent = f.msg;
        msg.classList.add("error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Backup sekarang";
      }
    });

    $("#cleanup-preview", el).addEventListener("click", async () => {
      const days = Number($("#cleanup-days", el).value || 0);
      const maxGb = Number($("#cleanup-maxgb", el).value || 0);
      const host = $("#cleanup-result", el);
      const btn = $("#cleanup-preview", el);
      btn.disabled = true;
      host.innerHTML = C.skeletonRows(2, 3);
      try {
        lastPlan = await api(`/studio/system/cleanup?olderThanDays=${days}&maxStorageGb=${maxGb}`);
        host.innerHTML = cleanupPlanHtml(lastPlan);
        $("#cleanup-run", el).disabled = !lastPlan.candidates.length;
      } catch (err) {
        host.innerHTML = C.errorPanel(friendlyError(err).msg, friendlyError(err).detail);
      } finally {
        btn.disabled = false;
      }
    });

    $("#cleanup-run", el).addEventListener("click", async () => {
      if (!lastPlan) return;
      const okD = await C.confirmDialog({
        title: "Jalankan pembersihan?",
        bodyHtml: `<p>Hapus <b>${lastPlan.candidates.length} item</b> (±${(lastPlan.totalBytes / 1024 / 1024).toFixed(1)} MB) sesuai pratinjau.</p><p class="muted">Hanya file artefak (final.mp4/folder yatim); data job tetap ada. Tindakan ini tidak bisa dibatalkan.</p>`,
        confirmLabel: "Ya, hapus artefak",
        danger: true,
      });
      if (!okD) return;
      const btn = $("#cleanup-run", el);
      btn.disabled = true;
      btn.innerHTML = 'Membersihkan <span class="spin">◌</span>';
      try {
        // Eksekusi WAJIB memakai parameter + signature dari pratinjau
        // terakhir (bukan nilai input saat ini) — bila rencana sudah berubah
        // di server, eksekusi ditolak 409 dan pratinjau baru diminta.
        const res = await api("/studio/system/cleanup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            olderThanDays: lastPlan.olderThanDays,
            maxStorageGb: lastPlan.maxStorageGb,
            confirm: true,
            signature: lastPlan.signature,
          }),
        });
        C.toast(`Pembersihan selesai: ${res.result.removedFiles} item, ${(res.result.freedBytes / 1024 / 1024).toFixed(1)} MB dibebaskan`, "success");
        $("#cleanup-preview", el).click();
      } catch (err) {
        reportError(err, "pembersihan gagal");
        if (err && err.status === 409 && err.body && err.body.plan) {
          // Rencana di server sudah berubah: pakai pratinjau terbaru yang
          // dikirim balik server, pengguna perlu konfirmasi ulang.
          lastPlan = err.body.plan;
          $("#cleanup-result", el).innerHTML = cleanupPlanHtml(lastPlan);
          $("#cleanup-run", el).disabled = !lastPlan.candidates.length;
          C.toast("Rencana pembersihan sudah berubah — periksa pratinjau baru, lalu konfirmasi lagi.", "warn");
        }
      } finally {
        btn.disabled = false;
        btn.textContent = "Jalankan pembersihan";
        $("#cleanup-run", el).disabled = true;
      }
    });

    el.addEventListener("click", async (e) => {
      const t = e.target.closest("button");
      if (!t || !t.dataset.delBackup) return;
      const okD = await C.confirmDialog({
        title: "Hapus file backup?",
        bodyHtml: `<p>File <code>${U.esc(t.dataset.delBackup)}</code> dihapus permanen.</p>`,
        confirmLabel: "Ya, hapus",
        danger: true,
      });
      if (!okD) return;
      try {
        await api(`/studio/system/backups/${U.esc(t.dataset.delBackup)}`, { method: "DELETE" });
        C.toast("File backup dihapus", "success");
        await loadBackups();
      } catch (err) {
        reportError(err, "gagal menghapus backup");
      }
    });

    currentPage.update = null;
    loadHealth();
    loadBackups();
  }

  /* ================= Halaman: Kualitas (Tahap G) ================= */
  function verdictSentence(confidence) {
    if (confidence === "clear") return "Pemenang terlihat jelas — selang kepercayaan 95% dua grup teratas tidak tumpang tindih.";
    if (confidence === "unclear") return "Belum bisa dipastikan pemenangnya — selang kepercayaan dua grup teratas masih tumpang tindih; kumpulkan rating lagi.";
    return "Data belum cukup untuk menobatkan yang terbaik — butuh minimal 5 rating per grup dan minimal 2 grup yang memenuhi.";
  }

  function distBar(d) {
    const total = d.reduce((a, x) => a + x.count, 0);
    if (!total) return '<span class="muted small">belum ada</span>';
    return `<span class="dist" aria-hidden="true">${d.map((x) =>
      `<span class="dist-seg s${x.rating}" style="flex:${x.count}" title="${x.rating} bintang: ${x.count}"></span>`).join("")}</span>
      <span class="muted small">${d.map((x) => `${x.rating}★:${x.count}`).join(" · ")}</span>`;
  }

  function qualityTable(result, groupHeading) {
    if (!result.groups.length) return '<p class="muted" style="margin:4px 0">Belum ada data.</p>';
    return `<div class="table-wrap"><table>
      <thead><tr><th>${U.esc(groupHeading)}</th><th>n</th><th>Rata-rata</th><th>Sebaran</th><th>CI 95%</th></tr></thead>
      <tbody>${result.groups.map((g) => `<tr>
        <td>${U.esc(g.group)}${g.best ? ' <span class="badge badge-ok"><span class="badge-mark" aria-hidden="true">★</span> terbaik</span>' : ""}</td>
        <td class="nowrap">${g.n}${g.lowSample ? ' <span class="badge badge-muted"><span class="badge-mark" aria-hidden="true">!</span> sampel kecil</span>' : ""}</td>
        <td class="nowrap"><b>${Number(g.avg).toFixed(2)}</b></td>
        <td>${distBar(g.distribution)}</td>
        <td class="muted small nowrap">${Number(g.ciLow).toFixed(2)}–${Number(g.ciHigh).toFixed(2)}</td>
      </tr>`).join("")}</tbody>
    </table></div>`;
  }

  async function pageQuality(el) {
    el.innerHTML = `
      <div class="page-head">
        <h1>Kualitas</h1>
        <span class="spacer"></span>
        <button type="button" class="btn btn-ghost btn-sm" id="quality-refresh">Segarkan</button>
      </div>
      <div id="quality-host">${C.skeletonRows(3, 4)}</div>`;

    async function load() {
      const host = $("#quality-host", el);
      try {
        const q = await api("/studio/quality");
        if (!q.total) {
          host.innerHTML = C.emptyState({
            icon: "★",
            title: "Belum ada rating",
            hint: "Beri rating pada video yang sudah selesai (menu Video) untuk membandingkan versi workflow dan preset gaya.",
            actionLabel: "Lihat daftar video",
            actionId: "empty-go-videos",
          });
          return;
        }
        host.innerHTML = `
          <div class="stat-cards">
            <div class="card">
              <h2>Total rating</h2>
              <p class="quality-avg">${q.total}</p>
              <p class="muted small" style="margin:0">rating tersimpan (termasuk videonya sudah dihapus)</p>
            </div>
            <div class="card">
              <h2>Rata-rata keseluruhan</h2>
              <p class="quality-avg">${Number(q.avgOverall).toFixed(2)}<span class="muted" style="font-size:14px">/5</span></p>
              <p class="muted small" style="margin:0">dari seluruh rating</p>
            </div>
            <div class="card">
              <h2>Kesimpulan</h2>
              <p class="verdict verdict-${U.esc(q.confidence)}">${U.esc(verdictSentence(q.confidence))}</p>
            </div>
          </div>
          <div class="card">
            <h2>Per versi workflow <span class="hint">(workflow · prompt · schema dari naskah yang benar-benar dipakai)</span></h2>
            ${qualityTable(q.byVersion, "Versi")}
          </div>
          <div class="card">
            <h2>Per preset gaya</h2>
            ${qualityTable(q.byPreset, "Preset")}
          </div>`;
      } catch (err) {
        const f = friendlyError(err);
        host.innerHTML = `<div class="card">${C.errorPanel(f.msg, f.detail, f.hint)}</div>`;
        C.toast(`Gagal memuat ringkasan kualitas: ${f.msg}`, "error");
      }
    }

    $("#quality-refresh", el).addEventListener("click", load);
    currentPage.update = null;
    await load();
  }

  /* ================= Halaman: Daftar Video ================= */
  const videoFilters = { query: "", status: "all" };

  function pageVideos(el) {
    el.innerHTML = `
      <div class="page-head">
        <h1>Video</h1>
        <span class="spacer"></span>
        <a class="btn btn-sm" href="#/create">Buat video</a>
      </div>
      <div class="card">
        <div class="filterbar">
          <input type="search" id="jobs-search" placeholder="Cari topik…" value="${U.esc(videoFilters.query)}" aria-label="Cari topik" />
          <label class="nowrap" for="jobs-status">Status</label>
          <select id="jobs-status">
            <option value="all">semua</option>
            <option value="active">berjalan</option>
            <option value="done">selesai</option>
            <option value="failed">gagal</option>
            <option value="review">perlu review</option>
          </select>
          <span id="jobs-count" class="muted small"></span>
        </div>
        <div id="jobs-table-host">${jobsTable([], null)}</div>
        <div class="row" id="jobs-more-row" style="margin-top:10px">
          <button type="button" id="jobs-more" class="btn btn-ghost btn-sm">Tampilkan lebih banyak</button>
        </div>
      </div>`;

    $("#jobs-status", el).value = videoFilters.status;

    const rerender = () => {
      const filtered = U.filterJobs(State.jobs, videoFilters);
      const host = $("#jobs-table-host", el);
      host.innerHTML = jobsTable(filtered, {
        icon: "◌",
        title: videoFilters.query || videoFilters.status !== "all" ? "Tidak ada yang cocok" : "Belum ada job",
        hint: videoFilters.query || videoFilters.status !== "all" ? "Coba ubah kata kunci atau filter status." : "Buat video pertamamu dari menu Buat.",
      });
      $("#jobs-count", el).textContent = `${filtered.length} dari ${State.jobs.length} job`;
      $("#jobs-more-row", el).style.display = State.jobs.length >= State.videosLimit ? "" : "none";
    };

    currentPage.update = rerender;

    $("#jobs-search", el).addEventListener("input", U.debounce((e) => {
      videoFilters.query = e.target.value;
      rerender();
    }, 200));
    $("#jobs-status", el).addEventListener("change", (e) => {
      videoFilters.status = e.target.value;
      rerender();
    });
    $("#jobs-more", el).addEventListener("click", async () => {
      State.videosLimit = Math.min(State.videosLimit + 50, 200);
      await refreshJobs();
      rerender();
    });

    rerender();
  }

  /* ================= Halaman: Detail Video ================= */
  const COST_LABELS = {
    LLM_GENERATION: "LLM (perencanaan/riset/naskah)",
    QA_REVIEW: "Review kualitas (LLM)",
    CONTINUITY_CHECK: "Cek kontinuitas (LLM)",
    ASSET_SEARCH: "Cari aset stok",
    ASSET_QA: "QA aset",
    VOICE_GENERATION: "Voice-over",
    RENDER: "Render",
    STORAGE: "Penyimpanan",
    BANDWIDTH: "Bandwidth",
    FALLBACK_COST: "Fallback",
  };

  function sceneRow(s) {
    const shots = s.shotsJson && s.shotsJson.shots ? `${s.shotsJson.shots.length} shot` : "";
    const voText = s.voiceOver || "";
    return `
      <div class="scene">
        <div class="scene-head">
          <b>Scene ${s.sceneIndex + 1}</b>
          ${s.sceneType ? `<span class="badge badge-muted">${U.esc(s.sceneType)}</span>` : ""}
          <span class="muted small">${Number(s.startSecond).toFixed(1)}s – ${Number(s.endSecond).toFixed(1)}s${shots ? " · " + shots : ""}</span>
          <span class="spacer"></span>
          ${C.copyBtn(voText, "Salin", "Salin narasi scene ini")}
        </div>
        <div class="vo">${U.esc(voText)}</div>
        ${s.textOverlay ? `<div class="overlay-text">Teks layar: ${U.esc(s.textOverlay)}</div>` : ""}
      </div>`;
  }

  async function pageVideoDetail(el, id) {
    el.innerHTML = `
      <div class="page-head">
        <a class="btn btn-ghost btn-sm" href="#/videos">← Video</a>
        <h1 style="font-size:16px" id="detail-title">memuat…</h1>
      </div>
      <div class="card">${C.skeletonRows(5, 4)}</div>`;

    let job, report, storyboard;
    try {
      [job, report, storyboard] = await Promise.all([api(`/videos/${id}`), api(`/videos/${id}/report`), api(`/videos/${id}/storyboard`)]);
    } catch (err) {
      const f = reportError(err, "gagal memuat detail");
      el.innerHTML = `
        <div class="page-head"><a class="btn btn-ghost btn-sm" href="#/videos">← Video</a></div>
        <div class="card">${C.errorPanel(f.msg, f.detail, f.hint)}</div>`;
      return;
    }

    const durS = (new Date(job.updatedAt) - new Date(job.createdAt)) / 1000;
    const q = report.quality;
    const costRows = Object.entries(report.cost.byType)
      .map(([type, usd]) => `<tr><td>${U.esc(COST_LABELS[type] ?? type)}</td><td class="nowrap">${U.fmtUsd(usd)}</td></tr>`)
      .join("");
    const fullScript = (job.scenes || []).map((s) => s.voiceOver).filter(Boolean).join("\n\n");
    const terminal = U.isTerminal(job.state);

    el.innerHTML = `
      <div class="page-head">
        <a class="btn btn-ghost btn-sm" href="#/videos">← Video</a>
        <h1 style="font-size:16px">${U.esc(job.title)}</h1>
        <span id="detail-badge">${C.statusBadge(job.state)}</span>
        <span class="spacer"></span>
        ${job.finalVideoPath && job.state === "DONE" ? `<a class="btn btn-sm" href="/videos/${U.esc(id)}/media?dl=1">Unduh MP4</a>` : ""}
        <button type="button" class="btn btn-danger btn-sm" data-del="${U.esc(id)}" data-title="${U.esc(job.title)}">Hapus</button>
      </div>

      ${job.state === "FAILED" && job.errorMessage ? `
        <div class="warn-banner bad" role="alert">
          <p style="margin:2px 0">✖ <b>Job gagal.</b> Penyebab: ${U.esc(job.errorMessage)}</p>
          <p class="muted" style="margin:2px 0">Saran: perbaiki penyebab lalu buat job ulang dengan topik yang sama — tahap yang sudah selesai diambil dari cache sehingga lebih murah.</p>
        </div>` : ""}

      <div class="detail-cols">
        <div class="card" id="detail-media">
          ${job.state === "DONE" && job.finalVideoPath ? `
            <video controls preload="metadata" src="/videos/${U.esc(id)}/media"></video>
            <p class="muted small" style="margin:8px 0 0">9:16 · render lokal FFmpeg · subtitle kata-per-kata</p>`
          : `<div class="empty">
              <div class="empty-ico" aria-hidden="true">▶</div>
              <p class="empty-title">${terminal ? "Tidak ada video" : "Video belum tersedia"}</p>
              <p class="muted">${job.state === "DONE" ? "File tidak ditemukan di storage." : U.stateLabel(job.state) + " — pantau progres di panel kanan."}</p>
            </div>`}
        </div>

        <div style="display:grid; gap:16px">
          <div class="card">
            <h2>Progres</h2>
            ${C.stageStepper(job.state)}
            ${job.errorMessage && job.state !== "FAILED" ? `<p class="msg error" style="margin-top:8px">${U.esc(job.errorMessage)}</p>` : ""}
          </div>

          <div class="card">
            <h2>Detail</h2>
            <dl class="kv">
              <dt>Topik</dt><dd>${U.esc(job.topic)} ${C.copyBtn(job.topic, "Salin", "Salin topik")}</dd>
              ${job.audience ? `<dt>Audiens</dt><dd>${U.esc(job.audience)}</dd>` : ""}
              <dt>Durasi target</dt><dd>${job.durationTarget === "auto" ? "otomatis" : U.esc(job.durationTarget) + " dtk"}</dd>
              <dt>Dibuat</dt><dd>${U.fmtTime(job.createdAt)}</dd>
              <dt>Diperbarui</dt><dd>${U.fmtTime(job.updatedAt)}</dd>
              <dt>Waktu proses</dt><dd>${durS > 0 ? U.fmtDuration(durS) : "-"}</dd>
              <dt>Biaya total</dt><dd><b>${U.fmtUsd(report.cost.totalUsd)}</b></dd>
              ${q ? `<dt>Skor kualitas</dt><dd>${Number(q.overallScore).toFixed(1)}/10 · ${U.esc(q.decision)}</dd>` : ""}
              <dt>Versi</dt><dd class="small">workflow ${U.esc(job.workflowVersion ?? "-")}</dd>
              <dt>Preset gaya</dt><dd>${job.stylePresetKey ? U.esc(job.stylePresetKey) : '<span class="muted">otomatis</span>'}${job.stylePresetJson?.palette ? ` <span class="swatch" style="background:${U.esc(job.stylePresetJson.palette.accent)}" title="warna aksen kartu"></span>` : ""}</dd>
              ${job.jobType === "SKIT"
                ? `<dt>Jenis</dt><dd>Skit komedi · pola ${U.esc(job.skit?.patternId ?? "-")}${job.skit?.script ? ` · benang “${U.esc(job.skit.script.thread)}”` : ""}</dd>
                   ${job.skit?.premise ? `<dt>Premis</dt><dd>${U.esc(job.skit.premise)}</dd>` : ""}
                   ${job.skit?.directorFallback ? `<dt>Arahan kamera</dt><dd class="muted">bawaan (agent sutradara gagal)</dd>` : ""}`
                : `<dt>Maskot</dt><dd>${job.useMascot === false ? '<span class="muted">nonaktif</span>' : "aktif"}</dd>`}
            </dl>
          </div>

          ${costRows ? `
          <div class="card">
            <h2>Biaya per kategori</h2>
            <div class="table-wrap"><table class="cost-table"><tbody>${costRows}</tbody></table></div>
          </div>` : ""}
        </div>
      </div>

      ${job.state === "DONE" ? `
      <div class="card" id="rating-card">
        <h2>Rating kualitas</h2>
        ${C.skeletonRows(2, 3)}
      </div>` : ""}

      ${job.skit?.script ? skitScriptCard(job.skit.script) : ""}

      ${(job.scenes || []).length ? `
      <div class="card">
        <div class="row">
          <h2 style="margin:0">Naskah &amp; scene (${job.scenes.length})</h2>
          <span class="spacer"></span>
          ${C.copyBtn(fullScript, "Salin semua naskah", "Salin seluruh narasi")}
        </div>
        <div class="detail-grid" style="margin-top:10px">${job.scenes.map(sceneRow).join("")}</div>
      </div>` : ""}

      <div id="v2-host"></div>
      ${job.jobType !== "SKIT" && storyboard?.scenes?.length ? `
      <div class="card" id="storyboard-card">
        <div class="row"><h2 style="margin:0">Moodboard &amp; approval</h2><span class="spacer"></span><button type="button" class="btn btn-ghost btn-sm" data-story-generate-jpg>Buat ulang JPG</button><button type="button" class="btn btn-sm" data-story-video-lock>Kunci video</button><span class="badge badge-muted">sumber tunggal Remotion</span></div>
        <p class="muted small">Edit snapshot storyboard, simpan revisi, lalu setujui dan kunci sebelum render final.</p>
        <img class="moodboard-jpg" src="/videos/${U.esc(id)}/storyboard/moodboard.jpg?t=${Date.now()}" alt="Moodboard seluruh video" onerror="this.hidden=true" />
        <div class="moodboard-board" style="margin-top:10px">
          ${storyboard.scenes.map((s) => storyboardEditorHtml(s)).join("")}
        </div>
      </div>` : ""}

      <div class="card">
        <h2>Log aktivitas <span class="hint">(tersaring dari kunci/token; dihapus bersama job)</span></h2>
        <div id="detail-logs">${C.skeletonRows(2, 3)}</div>
      </div>`;

    currentPage.update = () => {
      const j = State.jobs.find((x) => x.id === id);
      if (!j) return;
      const badge = $("#detail-badge", el);
      if (badge && !U.isTerminal(j.state)) badge.innerHTML = C.statusBadge(j.state);
    };

    /* Panel serah-terima/storyboard per beat hanya untuk video edukasi; skit tidak punya beat storyboard. */
    if (window.StudioV2 && job.jobType !== "SKIT") window.StudioV2.mountVideoV2($("#v2-host", el), id);
    const storyboardCard = $("#storyboard-card", el);
    if (storyboardCard) wireStoryboardEditors(storyboardCard, id);

    // muat log per job (Tahap F)
    api(`/videos/${id}/logs`).then((data) => {
      const host = $("#detail-logs", el);
      if (!host) return;
      if (!data.logs.length) {
        host.innerHTML = `<p class="muted" style="margin:4px 0">Belum ada log untuk job ini.</p>`;
        return;
      }
      host.innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>Waktu</th><th>Sumber</th><th>Pesan</th></tr></thead>
        <tbody>${data.logs.map((l) => `
          <tr>
            <td class="muted nowrap small">${U.fmtTime(l.createdAt)}</td>
            <td><span class="badge badge-muted">${U.esc(l.source)}</span>${l.level !== "info" ? ` <span class="msg error small">${U.esc(l.level)}</span>` : ""}</td>
            <td style="overflow-wrap:anywhere">${U.esc(l.message)}</td>
          </tr>`).join("")}</tbody>
      </table></div>`;
    }).catch(() => {
      const host = $("#detail-logs", el);
      if (host) host.innerHTML = `<p class="muted">Log tidak tersedia.</p>`;
    });

    // Rating kualitas (Tahap G) — hanya untuk job DONE.
    if (job.state === "DONE") {
      api(`/videos/${id}/rating`).then((info) => {
        const card = $("#rating-card", el);
        if (card) renderRatingCard(card, id, info);
      }).catch((err) => {
        const card = $("#rating-card", el);
        if (card) {
          const f = friendlyError(err);
          card.innerHTML = `<h2>Rating kualitas</h2>${C.errorPanel(f.msg, f.detail, f.hint)}`;
        }
      });
    }
  }

  function storyboardEditorHtml(scene) {
    const value = scene.storyboard ? JSON.stringify(scene.storyboard, null, 2) : "";
    const locked = scene.approvalStatus === "LOCKED";
    return `<div class="card" data-story-scene="${U.esc(scene.sceneIndex)}">
      <div class="row"><b>Scene ${Number(scene.sceneIndex) + 1}</b><span class="badge badge-muted">${U.esc(scene.approvalStatus)}</span><span class="spacer"></span><span class="muted small">${Number(scene.startSecond).toFixed(1)}s–${Number(scene.endSecond).toFixed(1)}s</span></div>
      <p class="muted small" style="margin:6px 0">${U.esc(scene.voiceOver || "")}</p>
      ${storyboardPreviewHtml(scene)}
      <details class="storyboard-technical" ${locked ? "" : ""}><summary>Data teknis storyboard</summary><pre data-story-json-technical>${U.esc(value)}</pre></details>
      <div class="row" style="margin-top:8px">
        <button type="button" class="btn btn-ghost btn-sm" data-story-approve ${!scene.storyboard || locked ? "disabled" : ""}>Setujui</button>
        <button type="button" class="btn btn-ghost btn-sm" data-story-lock ${scene.approvalStatus !== "APPROVED" ? "disabled" : ""}>Kunci</button>
        ${locked ? '<button type="button" class="btn btn-ghost btn-sm" data-story-unlock>Buka untuk revisi</button>' : ""}
        <span class="muted small" data-story-status></span>
      </div>
    </div>`;
  }

  function storyboardPreviewHtml(scene) {
    const sb = scene.storyboard;
    if (!sb) return '<div class="muted small">Storyboard belum tersedia.</div>';
    const sx = 260 / Number(sb.canvas?.width || 1080);
    const sy = 462 / Number(sb.canvas?.height || 1920);
    const color = (name) => ({ ink: '#111', accent: '#ff4a1c', accentSoft: '#ff6a4a', paper: '#fff', sticker: '#ffd84a', muted: '#9a978f', ok: '#2bb673' }[name] || name || '#111');
    const items = (sb.elements || []).map((el) => {
      const r = el.resolved || el.position || {};
      const x = Number(r.x || 0) * sx, y = Number(r.y || 0) * sy, w = Number(r.width || 120) * sx, h = Number(r.height || 50) * sy;
      const t = String(el.type || 'shape');
      const text = String(el.text || el.title || el.label || '');
      const bg = t === 'card' ? '#fff' : t === 'sticker' ? color(el.color || 'sticker') : 'transparent';
      const border = t === 'card' ? '1px solid #ddd' : 'none';
      const fs = Math.max(7, Math.min(20, Number(r.fontSize || (t === 'heading' ? 110 : 34)) * sx));
      return `<div class="mb-el mb-${U.esc(t)}" title="${U.esc(el.id || t)}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${bg};border:${border};font-size:${fs}px;transform:rotate(${Number(r.rotation || 0)}deg);color:${color(el.color || 'ink')}">${U.esc(text)}${el.subtext ? `<small>${U.esc(el.subtext)}</small>` : ''}</div>`;
    }).join('');
    return `<div class="moodboard-preview" style="--mb-bg:${U.esc(color(sb.background || 'paper'))}">
      <div class="moodboard-canvas">${items}</div>
      <div class="moodboard-meta"><span>Storyboard visual</span><span>${(sb.elements || []).length} elemen</span><span>${U.esc(sb.beat?.label || scene.voiceOver || '')}</span></div>
    </div>`;
  }

  function wireStoryboardEditors(host, id) {
    host.addEventListener("click", async (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.dataset.storyGenerateJpg !== undefined) {
        btn.disabled = true;
        try { await api(`/videos/${id}/storyboard/moodboard`, { method: "POST" }); C.toast("Moodboard JPG dibuat", "success"); await pageVideoDetail(host.closest("main") || host, id); }
        catch (err) { reportError(err, "gagal membuat moodboard JPG"); btn.disabled = false; }
        return;
      }
      if (btn.dataset.storyVideoLock !== undefined) {
        btn.disabled = true;
        try { await api(`/videos/${id}/storyboard/video-lock`, { method: "POST" }); C.toast("Snapshot video terkunci", "success"); await pageVideoDetail(host.closest("main") || host, id); }
        catch (err) { reportError(err, "video belum bisa dikunci"); btn.disabled = false; }
        return;
      }
      const card = btn.closest("[data-story-scene]");
      if (!card) return;
      const index = card.dataset.storyScene;
      const status = $("[data-story-status]", card);
      const call = async (path, options) => {
        btn.disabled = true;
        try {
          await api(`/videos/${id}/scenes/${index}/${path}`, options);
          C.toast("Status storyboard diperbarui", "success");
          await pageVideoDetail(host.closest("main") || host, id);
        } catch (err) {
          reportError(err, "gagal memperbarui storyboard");
          btn.disabled = false;
        }
      };
      if (btn.dataset.storyApprove !== undefined) await call("approve", { method: "POST" });
      else if (btn.dataset.storyLock !== undefined) await call("lock", { method: "POST" });
      else if (btn.dataset.storyUnlock !== undefined) await call("unlock", { method: "POST" });
    });
  }

  function renderRatingCard(host, id, info) {
    const saved = { rating: info.rating ? info.rating.rating : 0, note: info.rating ? info.rating.note || "" : "" };
    let selected = saved.rating;
    let savedNote = saved.note;

    const starsHtml = (sel) => [1, 2, 3, 4, 5].map((n) =>
      `<button type="button" class="star${n <= sel ? " active" : ""}" data-star="${n}" aria-pressed="${n <= sel ? "true" : "false"}" aria-label="${n} bintang">★</button>`
    ).join("");

    host.innerHTML = `
      <h2>Rating kualitas</h2>
      <div class="stars" role="group" aria-label="Rating video (1-5 bintang)">${starsHtml(selected)}</div>
      <textarea id="rating-note" maxlength="500" rows="2" placeholder="Catatan opsional (maks 500 karakter)" style="width:100%;margin-top:8px">${U.esc(savedNote)}</textarea>
      <div class="row" style="margin-top:8px">
        <button type="button" class="btn btn-sm" id="rating-save" disabled>Simpan rating</button>
        <span id="rating-status" class="muted small" role="status">${info.rating ? "Tersimpan" : "Belum dinilai"}</span>
      </div>
      <p class="muted small" style="margin:8px 0 0">Versi tercatat: ${U.esc(info.versions.workflowVersion)} · ${U.esc(info.versions.promptVersion)} · ${U.esc(info.versions.schemaVersion)}${info.presetKey ? ` · preset ${U.esc(info.presetKey)}` : " · preset otomatis"}</p>`;

    const saveBtn = $("#rating-save", host);
    const statusEl = $("#rating-status", host);
    const noteEl = $("#rating-note", host);

    const syncSave = () => {
      const note = noteEl.value.trim();
      saveBtn.disabled = !(selected > 0 && (selected !== saved.rating || note !== savedNote));
    };

    host.querySelectorAll(".star").forEach((b) => {
      b.addEventListener("click", () => {
        selected = Number(b.dataset.star);
        host.querySelectorAll(".star").forEach((x, i) => {
          const on = i < selected;
          x.classList.toggle("active", on);
          x.setAttribute("aria-pressed", on ? "true" : "false");
        });
        syncSave();
      });
    });
    noteEl.addEventListener("input", syncSave);

    saveBtn.addEventListener("click", async () => {
      if (!selected) return;
      saveBtn.disabled = true;
      saveBtn.innerHTML = 'Menyimpan <span class="spin">◌</span>';
      try {
        await api(`/videos/${id}/rating`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rating: selected, note: noteEl.value.trim() }),
        });
        saved.rating = selected;
        savedNote = noteEl.value.trim();
        statusEl.textContent = "Tersimpan";
        C.toast("Rating tersimpan", "success");
      } catch (err) {
        reportError(err, "gagal menyimpan rating");
      } finally {
        saveBtn.textContent = "Simpan rating";
        syncSave();
      }
    });
  }

  /* ================= Aksi bersama ================= */
  async function deleteJob(id, title) {
    const ok = await C.confirmDialog({
      title: "Hapus job ini?",
      bodyHtml: `<p>Job <b>${U.esc(title)}</b> beserta seluruh datanya (scene, riwayat, file MP4) dihapus permanen.</p><p class="muted">Tindakan ini tidak bisa dibatalkan. Riwayat pemakaian budget tetap tercatat.</p>`,
      confirmLabel: "Ya, hapus permanen",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/videos/${id}`, { method: "DELETE" });
      C.toast("Job dihapus", "success");
      await Promise.all([refreshJobs(), refreshBudget()]);
      if (currentPage.name === "video-detail") location.hash = "#/videos";
      else if (currentPage.update) currentPage.update();
    } catch (err) {
      reportError(err, "gagal menghapus");
    }
  }

  /* ================= Wiring global ================= */
  document.addEventListener("click", (e) => {
    const t = e.target.closest("button, a");
    if (!t) return;
    if (t.dataset.detail) { location.hash = `#/videos/${t.dataset.detail}`; return; }
    if (t.dataset.navDetail) { location.hash = `#/videos/${t.dataset.navDetail}`; return; }
    if (t.dataset.del) { deleteJob(t.dataset.del, t.dataset.title); return; }
    if (t.dataset.batch) { batchAction(t.dataset.batch, t.dataset.act); return; }
    if (t.dataset.retryBatch) { retryItem(t.dataset.retryBatch, t.dataset.retryItem); return; }
    if (t.dataset.copy !== undefined) {
      let text = "";
      try { text = decodeURIComponent(escape(atob(t.dataset.copy))); } catch { text = ""; }
      C.copyText(text);
      return;
    }
    if (t.id === "empty-go-create") { location.hash = "#/create"; return; }
    if (t.id === "empty-go-videos") { location.hash = "#/videos"; return; }
  });

  $("#theme-toggle").addEventListener("click", () => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "light" ? "dark" : "light";
    html.setAttribute("data-theme", next);
    try { localStorage.setItem("vikey-theme", next); } catch { /* noop */ }
    $("#theme-toggle-ico").textContent = next === "light" ? "☀" : "☾";
    $("#theme-toggle-label").textContent = next === "light" ? "Terang" : "Gelap";
  });
  (function initThemeLabel() {
    const cur = document.documentElement.getAttribute("data-theme");
    $("#theme-toggle-ico").textContent = cur === "light" ? "☀" : "☾";
    $("#theme-toggle-label").textContent = cur === "light" ? "Terang" : "Gelap";
  })();

  window.addEventListener("hashchange", render);

  // Muat data awal lalu render halaman pertama.
  (async function boot() {
    await refreshAll();
    render();
    schedulePoll();
  })();
})();
