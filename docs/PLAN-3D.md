# Warung Madura 3D — rencana MVP (Android first, semi-realistis)

Status: mulai 22 Des 2026. Folder: `/Users/luthfiazhari/Documents/dev/warungmadura`
(proyek lama di folder ini = prototipe 2D `index.html` + `style.css` + `game.js` yang
belum lengkap; diarsipkan ke `legacy-2d/`).

## Arah

- **Game**: warung Madura 24 jam. Loop: pelanggan datang & minta barang → ambil
  barang dari rak → serahkan → dapat uang/tip → hari berakhir → belanja upgrade.
- **Gaya**: semi-realistis. Interior malam yang hangat: lampu bohlam 2700–3000 K,
  neon, luar malam biru. PBR hemat, bevel, baked AO/lightmap, 0–1 lampu real-time
  ber-shadow.
- **Target**: Android dulu (Play Store, via Capacitor), tetap jalan di web untuk dev.
- **Stack**: Vite + TypeScript + Three.js + Capacitor (keputusan lead berdasarkan
  riset 22 Des: tim sudah terbukti di pipeline ini lewat PADEL 27; cadangan
  Godot 4 Mobile bila WebView di HP mid-range tidak stabil).
- **Kontrol**: touch-first. Tap barang (raycast) → tap pelanggan. Kamera interior
  terbatas (orbit ringan/fixed), tombol besar, layout 844×390 & 390×844.

## MVP (2 minggu, bahasa UI: Indonesia)

1. Satu ruang warung 6×4 m (lantai, dinding, plafon, rak belakang + 2 rak samping,
   meja kasir, kulkas minuman, kursi, keranjang, gantungan sachet, lampu, papan
   nama) + 2 karakter pelanggan.
2. 8–12 SKU (mis. rokok/2 kemasan generik, air mineral, kopi sachet, mie instan,
   snack, minuman kaleng, susu kental, telur).
3. Loop lengkap: pelanggan masuk → order bubble → ambil barang → beri → tip /
   sabar / kecewa → hari selesai → upgrade (kapasitas rak, pelanggan lebih
   banyak, pelanggan lebih sabar, harga jual).
4. Save lokal (versi + migrasi), HUD (koin, hati, hari, jam, patience bar).
5. Build Android debug (Capacitor) + web build; Playwright screenshot.

## Kontrak aset (3D)

- Unit **meter**, **Y-up**, origin di **pusat bawah** objek, menghadap **+Z**
  (pintu/luar di +Z, kasir di dalam).
- Export **GLB** (`public/assets/models/warung/kit.glb` + prop terpisah bila perlu),
  texture ≤ 1024, kompresi Draco bila loader siap.
- Nama node/material semantik dan stabil: `floor`, `wall_back`, `wall_left`,
  `wall_right`, `ceiling`, `shelf_back_1..3`, `shelf_side_1..2`, `counter`,
  `register`, `cooler`, `stool_1..3`, `crate_1..3`, `hanging_snacks`,
  `bulb_1..3`, `neon_sign`, `door`, `product_*`.
- Lampu: emissive material (`emissive_bulb`) + data lampu di JSON terpisah;
  AO di vertex color / occlusion map.

## Budget (HP mid-range)

- 60 fps target; opsi 30 fps/low. Scene 100–200 rb tris, ≤ 150–250 draw call.
- Prop 500–3.000 tris; karakter 8–15 rb tris; maks 3–4 karakter terskinning.
- Tekstur: 512 prop kecil, 1024 produk/karakter, 2048 hanya hero; total VRAM
  ≤ 150–250 MB; ASTC/ETC2 untuk Android.
- Lighting: baked untuk statis, 1 lampu real-time tanpa shadow, bloom hemat.

## Milestone

- **M1** (ini): scaffold + greybox playable + kontrak aset + build web.
- **M2**: kit warung semi-realistis masuk game (rak, kasir, produk, lampu) +
  pelanggan & animasi dasar.
- **M3**: polish HUD/UX, upgrade, save, i18n ID/EN, Android debug build.
- **M4**: QC (3d-qc, ui-qc, code-qc) + internal Play build.

## QC / gate

- Setiap serah terima 3D: render multi-sudut + strip close-up (3d-qc).
- Setiap fitur kode: `tsc --noEmit` + `vitest` + screenshot (code-qc).
- Rilis hanya atas perintah user (aturan yang sama seperti PADEL 27).

## Lisensi

- Prop CC0 (Poly Haven, ambientCG, Kenney) boleh; atribusi tidak wajib tapi
  dicatat di `CREDITS.md`. Mixamo (jika dipakai) royalty-free, bukan CC0.
- Jangan pakai aset ber-brand asli (rokok/sachet) tanpa izin; pakai merek fiktif.

## Catatan implementasi (pause, background, audio, save)

- **Auto-pause Android**: `@capacitor/app` 9.0.3 (9.x terbaru; `@capacitor/core` 9.2.0)
  terdaftar di `package.json` + `npx cap sync android` (`android/capacitor.settings.gradle`,
  `android/app/capacitor.build.gradle`). `src/main.ts` memasang
  `App.addListener('appStateChange')` hanya saat `Capacitor.isNativePlatform()`;
  di web cukup `visibilitychange`. Keduanya memanggil `openPauseMenu()` yang
  idempoten (guard `paused`/`overlayOpen`), jadi tidak dobel walau dua event
  terpicu berurutan.
- **Audio gate** (`src/audio.ts`): satu `AudioContext` dibuat lazy pada gesture
  pertama (`pointerdown`) lewat `ensureAudioContext()`; `setAudioSuspended(true)`
  men-suspend context yang `running` dan mem-pause `<audio>/<video>` yang sedang
  main; `setAudioSuspended(false)` hanya me-resume context yang suspended dan
  media yang tadi dipause gate (media yang sudah paused/ended/terlepas tidak
  disentuh). Belum ada BGM/SFX — registry `registerAudioContext()` siap dipakai.
- **Validasi slot kit**: `kitPropObstacles()` menolak `Box3` kosong (node Empty
  tanpa geometry) dan `mergeKitObstacles()` mengisi tiap prop dengan
  `KIT_PROP_FOOTPRINTS` bila hasil ukur tidak ada/tidak valid, sehingga validasi
  slot tidak pernah mati total.
- **Save**: `migrateSave()` meng-clamp `dayCustomers` ke `1..MAX_CUSTOMERS_PER_DAY`
  (3 base + 3 level upgrade = 6) sehingga save korup `{dayCustomers: 999}` tidak
  membuat hari tak pernah selesai.
- **A11y overlay**: `#overlay` = `role="dialog" aria-modal="true" tabindex="-1"`,
  fokus pindah ke kontrol pertama yang aktif saat overlay dibuka dan kembali ke
  elemen sebelumnya saat ditutup; semua `<button>` memakai `type="button"`.
- **Onboarding**: `tutorialSeen` (save v2) dicek saat mulai dari start screen,
  reset, `next-day` (boot summary) dan `restart` (boot gameover) — save legacy
  yang boot langsung ke summary/gameover tetap melihat tutorial sekali.
