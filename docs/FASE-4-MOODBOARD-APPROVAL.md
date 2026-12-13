# Fase 4 — Moodboard, Review, Versioning, dan Lock

## Tujuan

Fase 4 mengubah storyboard hasil Fase 3 menjadi satu moodboard JPG untuk seluruh video, memberi user kontrol review terbatas, menyimpan setiap revisi sebagai versi baru, dan menghasilkan snapshot terkunci yang menjadi satu-satunya input renderer Fase 5.

```text
Storyboard per scene
  → resolver/lint PASS
  → satu moodboard JPG seluruh video
  → review/revisi per scene
  → approval scene
  → lock scene
  → lock video snapshot
```

## Sumber kebenaran

JSON storyboard hanya berada di backend. User melihat JPG komposit. Moodboard dan Remotion harus membaca storyboard yang sama; frontend tidak boleh membuat layout alternatif.

Endpoint utama:

```text
GET  /videos/:id/storyboard
POST /videos/:id/storyboard/bootstrap
POST /videos/:id/storyboard/moodboard
GET  /videos/:id/storyboard/moodboard.jpg
GET  /videos/:id/storyboard/versions
GET  /videos/:id/storyboard/events
GET  /videos/:id/storyboard/comments
POST /videos/:id/scenes/:index/storyboard/comment
POST /videos/:id/scenes/:index/storyboard/restore/:version
POST /videos/:id/scenes/:index/storyboard/regenerate
POST /videos/:id/scenes/:index/approve
POST /videos/:id/scenes/:index/lock
POST /videos/:id/storyboard/video-lock
```

## Moodboard JPG

`POST /storyboard/moodboard` hanya berhasil jika semua scene mempunyai storyboard. Generator membuat satu contact sheet JPG berisi seluruh beat, durasi, VO, dan panel 9:16.

JPG disimpan di:

```text
storage/moodboards/{videoId}.jpg
```

Scene yang belum memiliki storyboard menghasilkan `409`; sistem tidak membuat visual palsu.

## Status

Status konseptual dipisah menjadi tiga lapisan:

| Lapisan | Nilai | Pemilik |
|---|---|---|
| Gate | `PASS`, `NEEDS_REVISION(reason)`, `FAILED(kind)` | Mesin |
| Review | `UNREVIEWED`, `APPROVED` | User |
| Lock | tidak ada / snapshot ada | Sistem |

Kompatibilitas API lama masih memakai `Scene.approvalStatus` (`DRAFT`, `READY_FOR_REVIEW`, `NEEDS_REVISION`, `APPROVED`, `LOCKED`).

Aturan penting:

- Edit valid menghasilkan `READY_FOR_REVIEW`.
- Edit yang gagal gate menghasilkan `NEEDS_REVISION`.
- Scene `LOCKED` immutable.
- Unlock membuat versi draft baru; snapshot lama tidak dibuka.
- Video-level lock ditolak jika satu scene saja belum `LOCKED`.

## Versioning

Setiap edit, restore, atau regenerate membuat `StoryboardVersion` baru. Versi lama tidak ditimpa.

Versi menyimpan:

- `intentJson`
- `storyboardJson`
- `intentHash`
- `storyboardHash`
- `tokenManifestHash`
- `resolverVersion`
- `gateStatus`
- `reviewStatus`
- `voiceAssetHash`

Restore versi lama menyalin versi tersebut menjadi versi baru dan selalu kembali `UNREVIEWED`/`READY_FOR_REVIEW`.

## Audit trail

`StoryboardEvent` bersifat append-only. Event menyimpan actor, request id, base version, action, field changes, hash lama/baru, resolver/token manifest, hasil, alasan, dan waktu.

`requestId` mencegah retry membuat event duplikat. `baseVersion` mencegah dua tab menimpa perubahan satu sama lain; konflik menghasilkan HTTP `409`.

Komentar user disimpan di `StoryboardComment`. Komentar tidak diproses LLM dan tidak mengubah hash storyboard.

## Regenerate beat

Regenerate menerima storyboard hasil pipeline A/B yang sudah divalidasi server. Batasnya tiga kali sepanjang umur beat. Regenerate yang gagal tetap dihitung. Restore tidak mereset counter. Hasil regenerate menjadi versi baru dan kembali ke review.

## Migrasi job lama

Job dengan `storyboardJson = null` berstatus migrasi. Endpoint bootstrap membuat storyboard deterministik dari VO yang sudah ada, menyimpan event `MIGRATE_LEGACY_SCENE`, dan menandai scene `READY_FOR_REVIEW`. Ini hanya jalur kompatibilitas; job baru seharusnya memakai pipeline concept → composition → resolver.

## Video lock snapshot

`VideoLockSnapshot` menyimpan:

- gabungan `storyboardHash` semua scene;
- `voiceAssetHash`;
- `assetManifestHash`;
- `fontManifestHash`;
- `styleBibleId`;
- `fps`;
- snapshot JSON seluruh scene;
- `snapshotHash`.

Snapshot lama tidak berubah ketika scene direvisi. Video baru membuat snapshot baru setelah semua scene kembali terkunci.

## Acceptance checks

- Job tanpa storyboard → moodboard `409`.
- Bootstrap job lama → semua scene mendapat versi 1 dan audit event.
- Moodboard → satu JPG komposit.
- Edit valid → versi baru, approval gugur.
- Stale `baseVersion` → `409`.
- Retry `requestId` sama → tidak menggandakan event.
- Restore → versi baru tanpa mewarisi approval.
- Regenerate keempat → `429`.
- Scene belum terkunci → video lock `409`.
- Semua scene terkunci → video snapshot dibuat.
- Komentar → tidak mengubah storyboard hash.

## File implementasi

- `apps/api/src/routes/videos.ts`
- `core/storyboard/moodboard-jpg.ts`
- `prisma/schema.prisma`
- `prisma/migrations/20261011050000_storyboard_versions_audit/migration.sql`
- `prisma/migrations/20261011060000_storyboard_comments/migration.sql`
- `apps/api/public/app.js`
- `apps/api/public/style.css`
- `scripts/smoke-moodboard.ts`

## Batasan yang masih diketahui

Jalur bootstrap legacy bersifat deterministik dan tidak menggantikan generator concept/composition untuk job baru. Lock produksi berikutnya tetap harus menambahkan verifikasi ulang resolver, font, asset, voice, dan fps sebelum Fase 5.
