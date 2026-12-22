# Kontrak Aset 3D — Warung Madura 3D

Dokumen ini mengikat `public/assets/models/warung/kit.glb` dengan loader di
`src/scene.ts`. Selama kit belum lengkap sesuai kontrak, game memakai **greybox**
(`build greybox` internal) dan tetap bisa dimainkan.

## File & koordinat

- Path: `public/assets/models/warung/kit.glb` (self-contained, tanpa file eksternal).
- Unit **meter**, **Y-up**, right-handed. **Origin tiap objek di tengah-bawah**
  (titik terendah = y 0), menghadap **+Z**.
- Ruang interior: **6 × 4 m** (`x -3..3`, `z -2..2`, tinggi plafon `2.8 m`).
- Pintu / luar ada di **+Z** (`z = +2`), dinding belakang di `z = -2`.
- Origin scene kit di `(0, 0, 0)`; jangan menaruh root offset/scale global
  (bila ada, game memakai transform node apa adanya sehingga layout bisa bergeser).
- Area depan-tengah (`z 0.4..1.2`, `x -1.3..1.3`) dibiarkan lowong dari objek tinggi:
  game menempatkan pelanggan di sana (landscape `x ±1.12, z 0.55`; portrait
  `x ±0.34, z 0.92`) dan jalur masuk dari pintu `(0, 2.6) → (0, 1.5)`.

## Node wajib (nama harus persis)

Loader hanya memasang kit bila **semua** node wajib di bawah ada di GLB
(case-sensitive). Jika ada yang hilang, kit tidak dipakai dan greybox tetap tampil.

| Node | Fungsi / posisi acuan (greybox) |
|---|---|
| `floor` | Lantai 6×4, permukaan atas di `y = 0` |
| `ceiling` | Plafon di `y = 2.8` |
| `wall_back` | Dinding belakang `z = -2` |
| `wall_left` | Dinding kiri `x = -3` |
| `wall_right` | Dinding kanan `x = +3` |
| `door` | Kusen/bukaan pintu di `+Z`, celah `x -0.72..0.72`, tinggi 2.2 m |
| `counter` | Meja kasir (grup; greybox: `x 1.17..2.72, z -0.11..0.61`) |
| `register` | Mesin kasir di atas counter (anak dari `counter` atau node terpisah) |
| `cooler` | Kulkas minuman (greybox: sudut depan-kiri `x -2.45, z 1.42`) |
| `neon_sign` | Papan nama neon di atas rak belakang (`y ≈ 2.25`) |
| `shelf_back_1` | Rak belakang papan 1 (bawah, `y ≈ 0.48`) |
| `shelf_back_2` | Rak belakang papan 2 (`y ≈ 1.03`) |
| `shelf_back_3` | Rak belakang papan 3 / tutup atas (`y ≈ 1.56`) |
| `shelf_side_1` | Rak samping kiri |
| `shelf_side_2` | Rak samping kanan |
| `bulb_1` | Bohlam kiri `(-1.6, 2.42, -0.85)` |
| `bulb_2` | Bohlam tengah `(0, 2.42, -0.85)` |
| `bulb_3` | Bohlam kanan `(1.6, 2.42, -0.85)` |
| `product_<skuId>` | Sepuluh node produk (lihat daftar SKU) |

Node opsional yang dipakai bila ada: `crate_1..3`, `stool_1..3`,
`hanging_snacks`, `basket_1..2`, `box_1..3`, `galon_1..2`, `shelf_side_1_boards`,
`cigarette_rack`, `wall_front`, `window_kisi`, `broom`, `fold_chair`, `sign_warung`.

## SKU & node produk

10 SKU placeholder (warna & harga dikelola `src/core/game.ts`):

| skuId | Nama | Bentuk | Warna (hex) | Harga dasar |
|---|---|---|---|---|
| `kopi` | Kopi Sachet | pack | `#7a4a2a` | 3000 |
| `teh` | Teh Celup | box | `#3f7d3a` | 4000 |
| `air` | Air Mineral | bottle | `#9fd8f0` | 5000 |
| `mie` | Mie Instan | pack | `#e0622a` | 3500 |
| `snack` | Keripik | pack | `#f0c040` | 6000 |
| `roti` | Roti Manis | box | `#d9a066` | 5000 |
| `susu` | Susu Kental | can | `#e8e4d8` | 8000 |
| `kaleng` | Minuman Kaleng | can | `#d9363e` | 9000 |
| `sabun` | Sabun Mandi | box | `#5ab6e8` | 7000 |
| `rokok` | Rokok Ketengan (fiktif) | pack | `#d8d2c4` | 6000 |

- Node produk harus bernama **`product_<skuId>`** (contoh `product_kopi`,
  `product_air`). Maksimal 10; semuanya wajib ada agar kit dipasang.
- Pivot tiap `product_*` di **tengah-bawah** produk; posisinya di dalam GLB
  sudah final di rak (game **tidak** memindahkan produk kit). Ukuran realistis
  ±0.2–0.3 m. Game menambahkan label nama (sprite HTML/canvas) di atas
  bounding box node produk secara otomatis — tidak perlu node label di GLB.
- Produk yang belum terbuka karena upgrade rak tetap dirender. Status "locked"
  (meredup + tidak bisa di-tap) hanya diterapkan pada mesh greybox; saat kit
  lengkap dipasang, node `product_*` kit dipakai apa adanya tanpa pewarnaan ulang.

## Material & pencahayaan

- PBR `MeshStandardMaterial` (metal/rough, tanpa shader khusus). Nama material
  semantik: lantai `kitchen_floor`, dinding `wall_plaster`, kayu `wood_dark` /
  `wood_light`, kaca `glass_cooler`, logam `metal_dark`, kain `fabric_*`.
- Bohlam memakai material emissive bernama **`emissive_bulb`** (warna hangat
  `#ffb45c`–`#fff3d0`, emissive strength ≥ 2). **Jangan** menaruh lampu
  (`KHR_lights_punctual`) di GLB: game membuat `AmbientLight` + 3 `PointLight`
  hangat (satu ber-shadow 1024) + `DirectionalLight` bulan biru di luar.
- `neon_sign` / papan luar boleh memakai emissive map; teks "WARUNG MADURA"
  dan "BUKA 24 JAM" (canvas texture di greybox).
- Tekstur ≤ 1024 px (512 untuk prop kecil), warna ruang dibake/di-vertex-color
  bila bisa. Total VRAM target ≤ 150–250 MB (lihat `docs/PLAN-3D.md`).
- `KHR_materials_emissive_strength` didukung (Three.js r187). Kompresi **Draco**
  opsional; decoder harus tersedia di `public/assets/draco/`
  (`draco_decoder.js`, `draco_decoder.wasm`, `draco_wasm_wrapper.js`) karena
  `DRACOLoader.setDecoderPath('assets/draco/')`.

## Perilaku loader (`src/scene.ts`)

1. Cek `HEAD assets/models/warung/kit.glb`; bila tidak ada → greybox (tanpa error).
2. Muat via `GLTFLoader` + `DRACOLoader`; kumpulkan node berdasarkan nama.
3. Validasi node wajib + 10 `product_*`. Bila ada yang kurang: **tidak dipasang**
   (`console.info` daftar yang kurang), greybox tetap tampil. Ini mencegah kit
   setengah jadi merusak sesi M1.
4. Bila lengkap: sembunyikan greybox, tambahkan kit ke scene, aktifkan shadow,
   anisotropi tekstur 4, dan pasang raycast produk ke node `product_*` kit.
   Node produk kit yang hilang (seharusnya tidak terjadi setelah validasi) akan
   memakai mesh placeholder greybox.
5. Semua gameplay (tap produk/pelanggan, keranjang, sabar, HUD) memakai
   raycast + proyeksi layar di `src/scene.ts` (`productScreenPositions`, `pickAt`);
   GLB tidak memerlukan collider atau animasi.

## Greybox saat ini

Greybox dibangun prosedural di `src/scene.ts` dengan nama node yang sama
(`floor`, `wall_back`, `shelf_back_1..3`, `product_kopi`, `bulb_1..3`, dst.)
sebagai acuan geometri dan pencahayaan. Screenshot M1 ada di `/tmp/warung-m1/`.
