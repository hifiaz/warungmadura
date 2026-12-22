# Kontrak Aset 3D v2 — Warung Madura 3D

**Status: v2 (22 Des 2026) — AUTHORITATIVE.** Disusun ulang oleh lead setelah kit
`kit.glb` pertama dibuat. Layout mengikuti kit asli (bukan greybox lama), daftar
SKU tetap 10 milik `src/core/game.ts`. Selama kit belum memenuhi kontrak ini,
game memakai **greybox** dan tetap bisa dimainkan.

## File & koordinat

- Path: `public/assets/models/warung/kit.glb` (+ `lights.json`). Self-contained.
- Unit **meter**, **Y-up**, right-handed. **Origin tiap objek di tengah-bawah**
  (titik terendah y = 0), menghadap **+Z**.
- Ruang interior (ikuti kit): `x −3.05..+3.05` (6.1 m), `z −2.05..+2.05` (4.1 m),
  plafon di `y ≈ 2.575`.
- **Pintu / luar di +Z**: bukaan pintu di `x ≈ 2.35`, dinding depan `z ≈ +2.05`.
  Jendela kisi di `x ≈ −1.45`, dinding depan.
- Origin root kit `(0,0,0)`, tanpa offset/scale global.
- Area tengah (`z −0.2..1.2`) dijaga lowong dari objek tinggi untuk jalur pelanggan.

## Layout acuan (dari kit, jangan diubah tanpa koordinasi)

| Objek | Posisi acuan |
|---|---|
| `counter` | `(1.18, 0, 1.55)` |
| `register` | `(1.42, ~0.95, 1.58)` (di atas counter) |
| `cooler` | `(1.95, 0, −1.605)` |
| `shelf_back_1..3` | `z ≈ −1.8`, `x ≈ −2.15 / −0.90 / +0.35` |
| `shelf_side_1..2` | `x ≈ −2.82`, `z ≈ −0.75 / +0.75` |
| `bulb_1..3` | dari `lights.json` (≈ `y 2.16–2.22`) |
| `door` | `x ≈ 2.35, z ≈ 2.48` |
| Spawn pelanggan | `(2.35, 0, 3.2)` di luar → masuk lewat pintu → berdiri `(1.7, 0, 0.9)` menghadap +Z |

`shelf_back_*` dan `shelf_side_*` adalah **unit rak vertikal** (bukan papan
horizontal). Papan per level ada di dalam mesh unit.

## Node wajib (harus persis)

`floor`, `ceiling`, `wall_back`, `wall_front`, `wall_left`, `wall_right`, `door`,
`counter`, `register`, `cooler`, `neon_sign`, `sign_warung`, `bulb_1`, `bulb_2`,
`bulb_3`, `shelf_back_1..3`, `shelf_side_1..2`, dan **10 node produk**
`product_<skuId>`.

SKU kanonik (`src/core/game.ts`, warna/harga tetap di game):

| skuId | Nama |
|---|---|
| `kopi` | Kopi Sachet |
| `teh` | Teh Celup |
| `air` | Air Mineral |
| `mie` | Mie Instan |
| `snack` | Keripik |
| `roti` | Roti Manis |
| `susu` | Susu Kental |
| `kaleng` | Minuman Kaleng |
| `sabun` | Sabun Mandi |
| `rokok` | Rokok Ketengan (fiktif) |

- Node produk bernama persis `product_kopi`, `product_teh`, `product_air`,
  `product_mie`, `product_snack`, `product_roti`, `product_susu`,
  `product_kaleng`, `product_sabun`, `product_rokok`.
- Pivot tengah-bawah, ukuran realistis ±0.15–0.3 m, semua terlihat dari kamera
  gameplay dan tidak tertimbun prop lain (mudah di-tap).
- Posisi final di rak; game **tidak** memindahkan produk kit.

Node opsional yang dipakai bila ada: `crate_1..3`, `stool_1..3`,
`hanging_snacks`, `basket_1..2`, `box_1..3`, `galon_1..2`, `cigarette_rack`,
`window_kisi`, `broom`, `fold_chair`, `product_display_*`.

## Material & pencahayaan

- PBR `MeshStandardMaterial`; tekstur ≤ 1024 px (512 prop kecil); total VRAM
  target ≤ 150–250 MB; kompresi ASTC/ETC2 untuk Android.
- **Material maksimum 20** setelah merge (dari 56). Material emissive wajib
  tetap terpisah: `bulb_glass`, `neon_cyan`, `neon_red`, `cooler_light`,
  `register_screen`. Sisanya digabung per kategori (kayu, logam, plastik, kaca,
  keramik, kain, karton, label atlas).
- Nama material tidak dipakai gameplay; game mendeteksi emissive secara umum
  (`emissiveIntensity > 0`).
- Lampu: **tidak** ada `KHR_lights_punctual` di GLB. `lights.json` adalah sumber
  posisi/warna/intensitas bohlam. Game membuat maksimum **2 PointLight
  real-time** (maks 1 ber-shadow) dari bohlam terkuat + HemisphereLight hangat +
  DirectionalLight bulan biru di luar. Sisanya emissive + baked AO.
- `KHR_materials_emissive_strength` didukung (Three r187). Draco opsional
  (decoder di `public/assets/draco/` bila dipakai).

## Perilaku loader (`src/scene.ts`)

1. Bila `kit.glb` tidak ada → greybox tanpa error.
2. Muat via `GLTFLoader` (+ `DRACOLoader` bila perlu); kumpulkan node per nama.
3. Validasi node wajib + 10 `product_*`. Bila kurang → **tidak dipasang**,
   `console.info` daftar yang kurang, greybox tetap tampil (dengan alasan yang
   ter-log untuk debugging).
4. Bila lengkap: sembunyikan **dan lepaskan** mesh greybox dari daftar raycast
   (`tapRoots`), tambahkan kit, aktifkan shadow, anisotropi tekstur, dan pasang
   raycast produk ke node `product_*` kit.
5. Tap/proyeksi layar memakai `productScreenPositions()` + `pickAt()`; item yang
   benar-benar terlihat (ancestor visible) yang boleh memenangkan hit.
6. `lights.json` dipakai untuk membuat lampu real-time.

## Greybox

Greybox prosedural di `src/scene.ts` memakai nama node yang sama dengan kontrak
ini sebagai acuan geometri dan pencahayaan. Screenshot M1: `docs/screenshots/`.

## Karakter pelanggan (M4)

2 karakter pelanggan kasual (semi-realistis, basis MakeHuman CC0, tanpa brand), terpisah per file:

| file | karakter | tinggi | tris | material | tekstur |
|---|---|---|---|---|---|
| `public/assets/models/warung/customer_m.glb` | pria, kaos hijau tua + celana pendek hitam, sepatu sneakers | **1.77 m** | 13.237 | 6 | 5 (skin 1024, eye 512, brow 256, hair 384, shoes 384) |
| `public/assets/models/warung/customer_f.glb` | wanita, kaos pink + celana pendek navy, rambut ponytail, sneakers biru | **1.66 m** | 14.240 | 6 | 5 (skin 1024, eye 512, brow 256, hair 384, shoes 384) |

- Manifest: `public/assets/models/warung/customers.json`
  `{ "characters": [ { "file", "animations": ["idle","walk","order","pay"], "height_m", "forward": "+Z" }, … ] }`
- Satuan meter, Y-up, menghadap **+Z** (Blender -Y depan), pivot di telapak kaki (Y=0), root node `Armature`.
- Rig: **Mixamo 52 bone** (`mixamorig:Hips` … `mixamorig:LeftHandIndex3`, dst.), skinned, tanpa morph target / shape key.
- Animasi di dalam GLB (30 fps, in-place, tanpa root motion):
  - `idle` — 2.4 s, loop
  - `walk` — 1.0 s, loop (2 langkah)
  - `order` — 1.8 s, one-shot (lengan kanan menunjuk/meminta barang ke rak)
  - `pay` — 1.8 s, one-shot (tangan kanan menyerahkan uang, kiri menerima barang, lalu menunduk)
  Satu-shot mulai & berakhir di pose netral; silang-fade dari/ke `idle` disarankan ±0.15 s.
- Material per karakter (6): `mh_skin`, `mh_eye`, `mh_brow` (alphaMask 0.35, doubleSided), `mh_hair` (alphaMask 0.35, doubleSided, baseColorFactor gelap 0.055/0.036/0.024), `mh_cloth` (putih + **vertex colour `COLOR_0`**: warna kaos/celana + piping krem di tepi), `mh_shoe`. Semua kecuali brow/hair single-sided.
- Tanpa Draco (0,95 MB & 1,10 MB), tanpa `KHR_lights_punctual`; ekstensi `KHR_materials_specular` ikut dari material MakeHuman.
- Sumber & rebuild: `blender/scripts/build_customers.py` (restyle + decimate + animasi + export),
  `blender/scripts/render_customers.py` (grid pose), `blender/scripts/render_customer_overview.py`
  (overview dalam `warung_kit.blend`). Basis CC0 di `blender/source/mh_base/`.
- Bukti: `docs/screenshots/warung_customer_<m|f>_<idle|walk|order|pay>.jpg` (4 frame per klip) dan
  `docs/screenshots/warung_customer_overview.jpg` (skala vs counter 0,95 m / rak 1,90 m).
- Di luar kontrak / belum: tidak ada animasi `carry`/`leave`/`talk`, belum ada LOD, belum ada
  collision, walk in-place tanpa root motion (gerak translasi diatur game), kaos berupa kemeja
  berkerah crew-neck dari basis atlet lama (bukan model kaos oblong baru), sandal tidak tersedia
  (pakai sepatu sneakers CC0 + kaus kaki).
