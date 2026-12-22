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

## Catatan implementasi (alur serving & picking, 23 Des 2026)

- **Picking berlapis** (`src/core/picking.ts`, `src/scene.ts` `pickAt`):
  1. tap pelanggan (radius diperkecil `max(46, min(w,h)*0.125)`) = **pilih target**, bukan submit;
  2. raycast langsung ke mesh produk **terlihat + ter-stok** → SKU itu menang (tidak lagi kalah oleh anchor terdekat). Mesh SKU terkunci yang kena tap → `null` (tidak diam-diam memilih tetangga);
  3. `pickAnchorCandidate`: anchor produk yang **dipesan** target menang dengan radius besar (`orderedRadius = max(34, min*0.10)`), lalu anchor produk ter-stok terdekat (`anchorRadius = max(24, min*0.065)`). SKU terkunci tidak pernah jadi kandidat.
  - Anchor = proyeksi pusat label produk (`label.getWorldPosition`), jadi sama dengan affordance yang dilihat pemain. Label SKU terkunci disembunyikan (`label.visible=false`) + mesh diredupkan; material produk kit di-clone per SKU agar highlight tidak bocor lewat material atlas bersama.
- **Kamera** (`src/scene.ts`): `controls.touches.ONE = undefined` (satu jari tidak menggeser kamera; orbit dua jari), tombol `⟲` `#h-cam` (≥44px) memanggil `venue.resetCamera()`. Preset landscape tetap FOV 64. Portrait `CAM_PORT` = pos(-2.95,1.9,1.9), target(0.6,0.4,-1.2), FOV 126 (dari 117) + label diskalakan 0.72: semua 10 anchor (termasuk Rokok) + kedua slot pelanggan masuk safe area 390×844. **Batasan:** ruang ~3.9m lebar pada aspect 0.46; FOV ≤85 tidak bisa memuat rak + kedua slot sekaligus tanpa ubah layout, dan plafon masih ~37% (turun dari ~40-45%). Catat sebagai sisa.
- **Serve forgiving** (`src/core/serve.ts`, `src/main.ts`): `serveDiff(cart, order)` → `missing`/`extra`; teks `Kurang: … · Lebih: …` tampil live di bawah keranjang (`#cart-diff`). Tombol SERAHKAN `disabled` bila belum cocok; mismatch tidak menghapus keranjang dan tidak mengurangi sabar (hanya getar halus + toast; `serveCart` tak dipanggil). `submitTo` menjaga ulang exact-match.
- **Anti-duplikat**: `addToCart(cart, id, order, 3)` membatasi jumlah per SKU ke `max(1, jumlah di pesanan)`; tap ulang → toast "`<nama>` sudah cukup di keranjang" + getar. Chip di keranjang tetap bisa di-tap untuk mengurangi item.
- **Order highlight + checklist**: `venue.setOrderState(ordered, taken)` mewarnai emissive produk yang dipesan (pulse oranye; hijau setelah diambil) + `venue.setSelectedCustomer(id)` menampilkan ring di bawah pelanggan target. Tag pesanan menampilkan `•`/`✓` per item sesuai isi keranjang; tag bisa di-tap untuk memilih target (membantu di portrait), dengan border highlight `.cust-tag.selected`.
- **Test**: `tests/alur.test.ts` (picking helper, spacing, serveDiff, addToCart, takenFrom). Total 9 file / 94 test.
- **Smoke** `/tmp/warung-alur/smoke.mjs` 844×390 & 390×844: 0 error/warning; drag 1 jari tidak menggerakkan kamera; mid-anchor `teh–air` memilih `air`; anti-dup count 1; mismatch `patienceDrop 0.25s` (decay alami, tanpa penalti 30%), keranjang utuh, SERAHKAN disabled; checklist ✓; serve → pay → walk_out → 3/3 summary → Hari 2.

## Catatan implementasi (JUICE & SKOR, 23 Des 2026 — TASK DEV B1)

- **Combo** (`src/core/game.ts`): `combo` = streak penyerahan benar berturut-turut; `COMBO_LADDER = [1, 1.25, 1.5, 2, 2.5, 3]` (maks x3), `comboMultiplier(streak)`. Naik saat serve benar; reset ke x1 (`resetCombo`) saat mismatch (`submitTo`) dan saat pelanggan kabur (`loseCustomer`). Chip HUD `#h-combo` "COMBO xN" (hidden saat streak < 2), pulse `.pulse` tiap streak naik; `maxComboToday` untuk summary.
- **Tip cepat** (`tipFor`): `round500(TIP_BASE * (1 + 0.6 * sisaSabarFrac) * comboMultiplier) + (2 item ? TIP_LARGE_ORDER : 0)`; harga barang tidak berubah (`itemPrice`/`cartTotal` utuh).
- **Skor** (`scoreFor`): `100 + 50*(combo-1) + round(80 * sisaSabarFrac)`; `dailyScore` (reset `nextDay`), `maxComboToday` (reset), `bestScore` (persist, `max(dailyScore)`). Tampil pill `SKOR n BEST m` di HUD; summary menambah "Skor hari ini", "Combo maks", "BEST"; game over menambah "BEST skor". `newGame(bestDay, tutorialSeen, bestScore)` mempertahankan bestScore saat reset/restart.
- **Save v3**: field baru `combo`, `maxComboToday`, `dailyScore`, `bestScore`; `migrateSave` default 0, clamp `combo`/`maxComboToday` 0..9999, `bestScore = max(dailyScore, bestScore)`. Save v2 lama termigrasi aman (diuji di smoke: version 2 → 3, score 0).
- **SFX prosedural** (`src/core/sfx.ts`, tanpa file aset): tabel nada murni `sfxSequence(name)` untuk `pick` (pop), `coin` (2 nada naik), `wrong` (buzz rendah), `serve` (chime), `enter` (bell), `dayDone` (jingle 3 nada), `combo` (blip); `playSfx` memakai `currentAudioContext()` (`src/audio.ts`) sehingga tidak pernah membuat AudioContext sendiri (tanpa autoplay sebelum gesture), diam saat `state === 'suspended'` (pause gate), tidak melempar error tanpa AudioContext. Volume `setSfxVolume`/`getSfxVolume` + toggle `🔇/🔊 SFX` di menu jeda, preferensi di `localStorage['warungmadura3d.sfx']`.
- **Haptic** (`haptic(pattern, style?)`): `navigator.vibrate` bila ada, fallback opsional ke plugin `Capacitor.Plugins.Haptics`; light (10ms) saat pick/select, medium (45ms) saat serve benar, pola error `[30,40,30,40,60]` saat mismatch.
- **Feedback visual** (`src/main.ts`, `src/style.css`): `.float-pay` "+Rp… · xN COMBO!" melayang di atas pelanggan saat dibayar; 3 `.coin-fly` terbang ke pill uang + `.pill.money.pop`; tag pelanggan bertahan selama fase `pay` dengan `.cust-tag.ok` (hijau, ✓ semua item); mismatch menambah `.cust-tag.bad` (getar merah).
- **Test**: `tests/juice.test.ts` baru (combo ladder/naik/reset, tip cepat > lambat, formula skor, migrasi v3, sequence SFX murni, guard/volume/toggle + fake context); `tests/game.test.ts` & `tests/onboarding.test.ts` disesuaikan untuk v3. Total 10 file / 105 test.
- **Smoke** `/tmp/warung-juice/smoke.mjs` 844×390 & 390×844: 0 error/warning; 3 pelanggan benar berturut: combo 1→2→3, tip naik (x1→x1.25→x1.5), skor harian 659/661, BEST tersimpan, summary "Combo maks x3 / BEST", Hari 2 reset dailyScore/combo & best tetap, pause → AudioContext suspended, toggle SFX ON→OFF→ON tersimpan, resume → running. Screenshot `docs/screenshots/warung_juice_*.jpg`.
- **Sisa**: rush hour pacing + tipe pelanggan (langkah berikutnya, belum dikerjakan); 6 minor/3 nit code-qc untuk `bf18dbc` belum ditindaklanjuti (tidak ada blocker/major).

## Catatan implementasi (RUSH HOUR + TIPE PELANGGAN, 23 Des 2026 — TASK DEV B2)

- **Tipe pelanggan** (`src/core/game.ts`): `CustomerType = 'biasa' | 'buru' | 'royal'`, `CUSTOMER_TYPE_DEFS`: biasa (patience x1, tip x1, 1–2 item, walk x1), buru "Buru-buru" (x0.65, tip x1.5, 1 item, walk x1.35), royal "Pelanggan Besar" (x1.3, tip x1.8, 2–3 item, walk x0.8). `rollCustomerType(rng, rush)`: normal 20% buru / 60% biasa / 20% royal; rush 45% buru / 35% biasa / 20% royal. `rollOrder(rng, state, type)` ukuran item per tipe (biasa tetap pola lama 55% 1 item), `patienceMax(state, type)` = round(base * patienceMult), `tipFor(..., tipMult)` mengalikan mult tipe sebelum round500; `serveCart(..., { type })`; harga barang tidak berubah.
- **Rush hour** (`src/core/rush.ts` baru): `RUSH = { afterSpawned: 2, duration: 12, spawnIntervalNormal: 1.5, spawnIntervalRush: 0.8, maxActiveNormal: 2, maxActiveRush: 3, clockRateNormal: 1, clockRateRush: 1.6 }`. Mulai sekali per hari saat pelanggan ke-2 sudah dijadwalkan dan masih ada sisa spawn (`shouldStartRush` → `startRush`), berakhir setelah 12 dtk (`tickRush`), `dt<=0/NaN/Infinity` freeze (pause/background). `rushSpawnInterval`, `maxActiveCustomers`, `clockRate`; `resetRush` di `startDay`. Hari tetap selesai setelah `dayCustomers` (ekonomi/upgrade/harga tak berubah).
- **Slot ke-3** (`src/core/layout.ts`): `SLOT_POSITIONS` + `{ x: 0.6, z: 0.55 }`, fallback `{0.7,0.4}`, `SLOT_MID[2]` lewat depan stool_1; entry/exit path lolos collision test. `src/scene.ts`: `addCustomer(id, order, patience, { speedMult })`, `CustomerView.speedMult` (walk in/out lebih cepat/lambat sesuai tipe).
- **HUD/feel** (`src/main.ts`, `src/style.css`): selama rush `#hint` jadi pill oranye berkedip `🔥 JAM RAMAI! — layani cepat` (tinggi HUD tetap 58 landscape), banner `#rush-banner` "JAM RAMAI!" 2.3 dtk, SFX `rush` (bell 3 nada naik) di `src/core/sfx.ts`; match di `startDay` reset. Tag tipe: kicker `⚡ BURU-BURU` (border oranye + jitter kecil `.t-buru`), `👑 PELANGGAN BESAR` (ungu/emas `.t-royal`), `🙂 BIASA`. Spawn 3 aktif saat rush (cap 3, 3 slot).
- **Debug dev-only**: `__warung.rush()`, `spawnedToday()`, `customerTypes()`, `spawnCustomer(type?)`.
- **Test**: `tests/rush.test.ts` baru (mult tipe, order size, determinisme/distribusi, jadwal rush, interval/active/clock, freeze, slot ke-3); total 11 file / 115 test. `tests/juice.test.ts` ditambah cue `rush`.
- **Smoke** `/tmp/warung-rush/smoke.mjs` 844×390 & 390×844: 0 error/warning; 3 tipe aktif serentak (slot 0/1/2) via debug spawn; rush aktif setelah spawn ke-2, banner + hint rush, HUD bottom 58/97; pause 650ms → remaining rush tidak berubah (`drifted 0`, audio suspended), resume lanjut; serve 3 benar → payout beda per tipe (buru Rp6.000, royal Rp16.000/11.000, biasa Rp11.000/10.000), combo 1→2→3, skor 617; summary 3/3; Hari 2 rush reset & hint normal. Screenshot `docs/screenshots/warung_rush_*.jpg`.
- **Sisa**: backlog diketahui (FOV portrait, minor review) tidak disentuh; APK belum di-rebuild; rush memakai `spawnedToday` (pelanggan ke-2 dijadwalkan) bukan timer berbasis detik.

## Catatan implementasi (komposisi PORTRAIT band, 23 Des 2026 — TASK DEV C)

- **Layout portrait** (`src/style.css` `@media (orientation: portrait)`): kanvas 3D jadi band atas `height: 60dvh` (390×506), `#customer-tags` ikut band, `#fx-layer` full-screen (float/coin tetap terlihat melintas ke HUD), `#hud` pindah ke bawah band (`top:60dvh; height:40dvh; inset 0`, background panel) — pill, hint, kartu, tombol 44px, dan keranjang tidak lagi menimpa area 3D. Landscape/desktop tidak berubah (`#venue`/`#hud` kembali full-screen).
- **Kamera portrait** (`src/scene.ts` `CAM_PORT`): front-on dari luar ruangan `pos(-0.4, 1.9, 4.0)`, `target(0.2, 0.4, -0.8)`, **FOV 74°** (sebelumnya 126°). Karena kit menggabungkan geometri statis per material, dinding depan dibuka dengan **global clipping plane** `z ≤ 2.02` (`renderer.clippingPlanes = [Plane((0,0,-1), 2.02)]`) saat portrait → dinding depan/pintu/tanda luar terpotong, interior terlihat; dikosongkan lagi saat landscape/desktop. Node front wall greybox tetap di-hide, `controls` limit azimuth/polar/distance disesuaikan mode; label portrait 0.82×.
- **Hasil ukur** (`/tmp/warung-portrait/measure.mjs`, Playwright): portrait 390×844 → canvas 390×506, FOV **74°** (dari 126°), plafon **19%** area 3D (dari ~38–40%), **10/10 anchor** produk inside band (min jarak 29px, tanpa pasangan tumpang tindih), 2 slot + slot ke-3 inside (x 145..359, ground y ≤338/506), tag di dalam band, HUD mulai y=506, tombol 44×44. Landscape 844×390: FOV 64, plafon 3%, 10/10 inside (tidak berubah). Desktop 1280×720: FOV 64, plafon 3%, 10/10 inside. Rotasi portrait→landscape→portrait: canvas/FOV/clipping pulih, 0 error/warning.
- **Screenshot**: `docs/screenshots/warung_portrait_{band_390x844,landscape_844x390,desktop_1280x720,rotate_back_844x390}.jpg`.
- **Test**: tidak ada perubahan aturan murni; `npm test` tetap 11 file / 115 test.

### Perbaikan review code-qc (RF-1, 23 Des 2026)

- **Mode kamera ikut orientasi viewport, bukan aspect kanvas** (`src/scene.ts` `resize(w,h,portrait?)`, `src/main.ts` `isPortraitViewport()` via `matchMedia('(orientation: portrait)')`): tablet/foldable/jendela portrait (768×1024, 600×960) tetap memakai `CAM_PORT` (FOV 74, clipping plane, label 0.82, limit orbit portrait). FOV vertikal melebar (maks 95°) hanya bila aspect band < 0.771 agar cakupan horizontal tetap; `resetCamera()` memakai mode tersimpan. Hasil: 768×1024 → canvas 768×614, FOV 74, 10/10 anchor, plafon 18%; 600×960 → 600×576, FOV 74, 10/10, 18%.
- **HUD portrait tidak lagi terpotong** (`src/style.css`): `#hud` di bawah band memakai `height:auto; top:var(--band); bottom:0; overflow-y:auto` (bukan tinggi tetap + hidden); `--band: 60dvh`, dan untuk portrait pendek (`max-height:780px`) `--band: clamp(40dvh, calc(100dvh - 300px), 60dvh)`. Tombol SERAHKAN memakai label ringkas `SERAHKAN (n)` di portrait (`.serve-short`; label panjang dengan nama item tetap di landscape/desktop via `.serve-long`); chip keranjang portrait satu baris scroll horizontal (`.cart-items { flex-wrap:nowrap; overflow-x:auto }`). Hasil probe: 375×667 (band 367), 360×640 (340), 320×568 (268) → HUD 300px, tombol SERAHKAN 44px terlihat penuh (`btnInView true`), cart bottom ≤ viewport, uji 5 chip simulasi tidak menambah tinggi/overflow; 390×844 tetap 506/338.
- **Clipping pelanggan masuk/keluar** (`src/core/layout.ts` `clipEntryPathToZ`/`clipExitPathToZ`, `src/scene.ts`): di portrait path masuk mulai di bidang pintu z≈1.98 dan path keluar berhenti di bidang itu (tidak pop-in/pop-out di balik clipping plane); diuji unit (3 slot) + probe `entryZ` 1.96–1.98 (portrait) vs 3.2 (landscape).
- **Safe area tag portrait** (`src/main.ts` `updateTags`): portrait memakai `safeTop 6` / `safeBottom layerH-6` relatif band; landscape tetap menghindari HUD/kart.
- **Test**: `tests/rush.test.ts` +1 test klip path (total 11 file / 116 test). Screenshot tambahan: `warung_portrait_{tablet_768x1024,foldable_600x960,short_375x667,short_320x568}.jpg` + update band/landscape/desktop.
- **Probe** `/tmp/warung-portrait/verify.mjs` 390×844, 768×1024, 600×960, 375×667, 360×640, 320×568, 844×390, 1280×720: 0 error/warning.
- **Minor re-review (RF-2, 23 Des 2026)**: FOV portrait dihitung ulang tiap `resize()` lewat helper murni `portraitFov()` (`src/core/camera.ts`, diuji di `tests/camera.test.ts`): aspect band < 0.771 melebar (maks 95°), ≥ 0.771 kembali 74°. Repro 390×844 → 390×1100 (band 390×660, aspect 0.591): FOV 74 → **89°**, anchor inside 7/10 → **10/10**; kembali 390×844 → 74°; 768×1024 tetap 74°; 844×390 tetap 64°. `isPortraitViewport()` di-cache per `resize()`. Total 12 file / 119 test.
