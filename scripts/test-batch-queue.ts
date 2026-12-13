import assert from "node:assert/strict";
import { buildApp } from "../apps/api/src/app.js";
import {
  budgetSnapshot,
  processActiveBatches,
  retryBatchItem,
  setBatchStatus,
} from "../apps/api/src/batch/queue-manager.js";
import { prisma } from "../core/db.js";

/**
 * Uji offline antrean batch (Tahap C) — SEMUA mock, tidak pernah menyentuh
 * Redis produksi maupun LLM:
 *   enqueue -> spy (job tidak benar-benar masuk antrian worker)
 *   progres pipeline -> disimulasikan dengan update state VideoJob di DB
 *   budget -> stub (tidak mengubah baris budget_usage_daily milik owner)
 *
 * Membuktikan:
 *   A) 3 topik berjalan BERURUTAN (satu job in-flight pada satu waktu)
 *   B) satu job gagal TIDAK menghentikan item berikutnya
 *   C) berhenti otomatis saat budget harian habis (sebelum mulai & di tengah
 *      job), dan bisa dilanjutkan (Lanjutkan/coba ulang)
 *   D) jeda/batalkan/coba-ulang + validasi maks 20 topik
 *
 * Fixture [TEST] dihapus di finally.
 */

// ---- Harness ---------------------------------------------------------------

function makeSpy() {
  const calls: string[] = [];
  return {
    calls,
    enqueue: async (videoJobId: string) => {
      calls.push(videoJobId);
      return { id: "spy" };
    },
  };
}

async function finishJob(jobId: string, state: "DONE" | "FAILED", minutesAgo = 0) {
  await prisma.videoJob.update({
    where: { id: jobId },
    data: {
      state,
      errorMessage: state === "FAILED" ? "simulasi gagal" : null,
      ...(minutesAgo ? { updatedAt: new Date(Date.now() - minutesAgo * 60_000) } : {}),
    },
  });
}

async function main() {
  console.log("=== Uji offline antrean batch (Tahap C) ===");
  let passed = 0;
  const ok = (label: string) => {
    passed++;
    console.log(`   [PASSED] ${label}`);
  };

  const batchIds: string[] = [];
  const jobIds: string[] = [];

  const app = buildApp({ enqueue: async () => ({ id: "unused" }) });

  try {
    // ---- 0) Validasi API: maks 20 topik ------------------------------------
    let res = await app.inject({
      method: "POST",
      url: "/studio/batches",
      payload: { topics: Array.from({ length: 21 }, (_, i) => `topik ${i + 1}`) },
    });
    assert.equal(res.statusCode, 400, "21 topik harus ditolak");
    res = await app.inject({ method: "POST", url: "/studio/batches", payload: { topics: [] } });
    assert.equal(res.statusCode, 400, "0 topik harus ditolak");
    ok("POST /studio/batches: menolak >20 topik dan batch kosong (400)");

    // ---- A) 3 topik berurutan ----------------------------------------------
    const spyA = makeSpy();
    const batchA = await prisma.batchQueue.create({
      data: {
        status: "RUNNING",
        items: { create: ["topik A1", "topik A2", "topik A3"].map((topic, orderIndex) => ({ topic, orderIndex })) },
      },
      include: { items: true },
    });
    batchIds.push(batchA.id);
    const itemsA = batchA.items.sort((x, y) => x.orderIndex - y.orderIndex);
    const tickA = () => processActiveBatches({ enqueue: spyA.enqueue });

    assert.equal(spyA.calls.length, 0);
    await tickA();
    assert.equal(spyA.calls.length, 1, "tick 1: tepat 1 job dibuat (satu per satu)");
    assert.equal(await prisma.batchQueueItem.findUnique({ where: { id: itemsA[0].id } }).then((i) => i!.status), "RUNNING");
    jobIds.push(spyA.calls[0]);
    await finishJob(spyA.calls[0], "DONE");

    await tickA();
    assert.equal(spyA.calls.length, 2, "tick 2: item ke-2 baru dimulai setelah item ke-1 selesai");
    jobIds.push(spyA.calls[1]);
    await finishJob(spyA.calls[1], "DONE");

    await tickA();
    assert.equal(spyA.calls.length, 3, "tick 3: item ke-3 dimulai");
    jobIds.push(spyA.calls[2]);
    await finishJob(spyA.calls[2], "DONE");

    await tickA();
    const after = await prisma.batchQueue.findUnique({ where: { id: batchA.id }, include: { items: true } });
    assert.equal(after!.status, "DONE");
    assert.ok(after!.items.every((i) => i.status === "DONE"));
    ok("A) 3 topik berjalan berurutan satu per satu, batch selesai DONE");

    // ---- B) satu gagal tidak menghentikan yang lain -------------------------
    const spyB = makeSpy();
    const batchB = await prisma.batchQueue.create({
      data: {
        status: "RUNNING",
        items: { create: ["topik B1", "topik B2", "topik B3"].map((topic, orderIndex) => ({ topic, orderIndex })) },
      },
      include: { items: true },
    });
    batchIds.push(batchB.id);
    const itemsB = batchB.items.sort((x, y) => x.orderIndex - y.orderIndex);
    const tickB = () => processActiveBatches({ enqueue: spyB.enqueue });

    await tickB(); // B1 jalan
    jobIds.push(spyB.calls[0]);
    await finishJob(spyB.calls[0], "FAILED");
    await tickB(); // B1 FAILED -> B2 jalan
    const itemB1 = await prisma.batchQueueItem.findUnique({ where: { id: itemsB[0].id } });
    assert.equal(itemB1!.status, "FAILED");
    assert.ok(itemB1!.errorMessage && itemB1!.errorMessage.includes("simulasi gagal"));
    assert.equal(spyB.calls.length, 2, "B2 tetap dimulai meski B1 gagal");
    jobIds.push(spyB.calls[1]);
    await finishJob(spyB.calls[1], "DONE");
    await tickB(); // B3 jalan
    assert.equal(spyB.calls.length, 3, "B3 tetap dimulai");
    jobIds.push(spyB.calls[2]);
    await finishJob(spyB.calls[2], "DONE");
    await tickB();
    const afterB = await prisma.batchQueue.findUnique({ where: { id: batchB.id } });
    assert.equal(afterB!.status, "DONE", "batch tetap selesai meski ada item gagal");
    ok("B) satu item gagal tidak menghentikan item lain (batch lanjut sampai selesai)");

    // ---- C) berhenti saat budget habis --------------------------------------
    const spyC = makeSpy();
    let budgetExhausted = false;
    const budgetStub = async () => {
      const snap = await budgetSnapshot();
      return { ...snap, exhausted: budgetExhausted };
    };

    const batchC = await prisma.batchQueue.create({
      data: {
        status: "RUNNING",
        items: { create: ["topik C1", "topik C2"].map((topic, orderIndex) => ({ topic, orderIndex })) },
      },
      include: { items: true },
    });
    batchIds.push(batchC.id);
    const itemsC = batchC.items.sort((x, y) => x.orderIndex - y.orderIndex);
    const tickC = () => processActiveBatches({ enqueue: spyC.enqueue, stallSeconds: 0, budget: budgetStub });

    // C1: habis SEBELUM mulai
    budgetExhausted = true;
    await tickC();
    const afterC1 = await prisma.batchQueue.findUnique({ where: { id: batchC.id } });
    assert.equal(afterC1!.status, "STOPPED_BUDGET", "batch harus STOPPED_BUDGET sebelum membuat job");
    assert.equal(spyC.calls.length, 0, "tidak ada job dibuat saat budget habis");
    assert.ok(afterC1!.note && afterC1!.note.includes("Budget harian habis"));
    ok("C1) budget habis sebelum mulai -> batch STOPPED_BUDGET tanpa membuat job");

    // C2: habis DI TENGAH job (job tak berujung -> stall)
    budgetExhausted = false;
    await setBatchStatus(batchC.id, "RUNNING");
    await tickC(); // C1 jalan
    assert.equal(spyC.calls.length, 1);
    jobIds.push(spyC.calls[0]);
    // job menggantung di state non-terminal dan tidak bergerak (updatedAt lampau)
    await prisma.videoJob.update({
      where: { id: spyC.calls[0] },
      data: { state: "RENDERING", updatedAt: new Date(Date.now() - 5 * 60_000) },
    });
    budgetExhausted = true;
    await tickC(); // stallSeconds=0 -> langsung dianggap terjeda budget
    const itemC1 = await prisma.batchQueueItem.findUnique({ where: { id: itemsC[0].id } });
    const afterC2 = await prisma.batchQueue.findUnique({ where: { id: batchC.id } });
    assert.equal(itemC1!.status, "PENDING", "item di tengah job dikembalikan ke PENDING");
    assert.ok(itemC1!.errorMessage && itemC1!.errorMessage.includes("budget"));
    assert.equal(afterC2!.status, "STOPPED_BUDGET");
    ok("C2) budget habis di tengah job -> item dijeda ke PENDING, batch STOPPED_BUDGET");

    // C3: Lanjutkan setelah budget kembali -> item dibuat ulang (job baru)
    budgetExhausted = false;
    await setBatchStatus(batchC.id, "RUNNING");
    await tickC();
    assert.equal(spyC.calls.length, 2, "item dijeda dibuat ulang sebagai job baru");
    jobIds.push(spyC.calls[1]);
    assert.notEqual(spyC.calls[1], spyC.calls[0]);
    await finishJob(spyC.calls[1], "DONE");
    budgetExhausted = true; // C2 harus tetap tertahan
    await tickC();
    const afterC3 = await prisma.batchQueue.findUnique({ where: { id: batchC.id } });
    assert.equal(afterC3!.status, "STOPPED_BUDGET", "item berikutnya tertahan budget");
    budgetExhausted = false;
    ok("C3) Lanjutkan -> job baru dibuat untuk item terjeda (cache agent membuatnya murah)");

    // ---- D) jeda / lanjut / coba ulang / batalkan ----------------------------
    const spyD = makeSpy();
    const batchD = await prisma.batchQueue.create({
      data: {
        status: "RUNNING",
        items: { create: ["topik D1", "topik D2"].map((topic, orderIndex) => ({ topic, orderIndex })) },
      },
      include: { items: true },
    });
    batchIds.push(batchD.id);
    const itemsD = batchD.items.sort((x, y) => x.orderIndex - y.orderIndex);
    const tickD = () => processActiveBatches({ enqueue: spyD.enqueue });

    await setBatchStatus(batchD.id, "PAUSED");
    await tickD();
    assert.equal(spyD.calls.length, 0, "batch dijeda tidak membuat job");

    await setBatchStatus(batchD.id, "RUNNING");
    await tickD();
    assert.equal(spyD.calls.length, 1, "setelah resume, item pertama dimulai");
    jobIds.push(spyD.calls[0]);
    await finishJob(spyD.calls[0], "DONE");

    await tickD(); // D1 DONE -> D2 jalan
    assert.equal(spyD.calls.length, 2);
    jobIds.push(spyD.calls[1]);
    await finishJob(spyD.calls[1], "FAILED");

    await tickD(); // D2 FAILED, tidak ada PENDING -> batch DONE
    const itemD2 = await prisma.batchQueueItem.findUnique({ where: { id: itemsD[1].id } });
    assert.equal(itemD2!.status, "FAILED");
    const afterD1 = await prisma.batchQueue.findUnique({ where: { id: batchD.id } });
    assert.equal(afterD1!.status, "DONE", "batch selesai walau satu item gagal");

    // Coba ulang item gagal pada batch yang sudah selesai -> batch jalan lagi
    const retry = await retryBatchItem(batchD.id, itemD2!.id, spyD.enqueue, budgetStub);
    jobIds.push(retry.videoJobId as string);
    assert.equal(spyD.calls.length, 3, "coba ulang membuat job baru lewat jalur existing");
    assert.equal(retry.item.status, "RUNNING");
    assert.equal(retry.batch.status, "RUNNING", "batch aktif kembali saat ada retry");
    await finishJob(retry.videoJobId as string, "DONE");
    await tickD();
    const afterD = await prisma.batchQueue.findUnique({ where: { id: batchD.id }, include: { items: true } });
    assert.equal(afterD!.status, "DONE");
    assert.ok(afterD!.items.every((i) => i.status === "DONE"), "semua item DONE termasuk yang di-retry");

    // batalkan: item PENDING jadi CANCELLED
    const batchE = await prisma.batchQueue.create({
      data: {
        status: "RUNNING",
        items: { create: ["topik E1", "topik E2"].map((topic, orderIndex) => ({ topic, orderIndex })) },
      },
      include: { items: true },
    });
    batchIds.push(batchE.id);
    await setBatchStatus(batchE.id, "CANCELLED");
    const afterE = await prisma.batchQueue.findUnique({ where: { id: batchE.id }, include: { items: true } });
    assert.equal(afterE!.status, "CANCELLED");
    assert.ok(afterE!.items.every((i) => i.status === "CANCELLED"));
    const spyE = makeSpy();
    await processActiveBatches({ enqueue: spyE.enqueue });
    assert.equal(spyE.calls.length, 0, "batch dibatalkan tidak pernah membuat job");
    ok("D) jeda/lanjut, coba ulang item gagal, dan batalkan berfungsi (enqueue selalu lewat spy)");

    console.log(`=== Semua ${passed} kelompok uji antrean batch lolos ===`);
  } finally {
    // ---- Cleanup: batch [TEST] beserta job yang dibuat scheduler ------------
    for (const id of batchIds) {
      await prisma.batchQueue.delete({ where: { id } }).catch(() => undefined);
    }
    for (const id of jobIds) {
      await prisma.videoJob.delete({ where: { id } }).catch(() => undefined);
    }
    await app.close();
    console.log("   (fixture [TEST] batch/job dihapus)");
  }

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("Uji antrean batch GAGAL:", err);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
