# Warung Madura 3D — Blender pipeline (kontrak v2)

```
python3 blender/scripts/gen_warung_textures.py     # 7 tekstur prosedural -> blender/textures/ (numpy + PIL)
Blender -b --factory-startup -P blender/scripts/build_warung.py            # build + atlas + merge + AO + merge geometri + export + 8 render
Blender -b --factory-startup -P blender/scripts/build_warung.py -- --no-ao --no-render   # cepat (build + export saja, ~2 dtk)
```
`build_warung.py` otomatis memanggil `python3 blender/scripts/gen_kit_atlas.py` (butuh PIL) untuk
membuat `blender/textures/atlas.png` (label + lantai + 29 swatch) dan menulis `palette.png` (5 warna logam)
+ `_kit_atlas.json` (daftar warna swatch).

## M2b — optimasi draw call (98 → 20 primitive)
- **20 mesh / 20 primitive / 10 material** (dari 58 mesh / 98 prim / 17 mat), 36.576 tris, **2,61 MB**.
  - 10 node `product_<sku>`: masing-masing 1 mesh 1 primitive, material `atlas`, pivot tengah-bawah &
    posisi rak sama seperti v2. `product_display_*` dilebur ke `static_atlas` (visual saja).
  - 10 mesh statis: `static_atlas` (lantai + plastik/kain/karton + label + display), `static_walls`
    (dinding + plafon, plester), `static_wood`, `static_metal`, `static_glass`, dan 5 mesh emissive
    (`static_bulbs`, `static_neon_red`, `static_neon_cyan`, `static_cooler_light`, `static_register_screen`).
  - 38 Empty node (nama kontrak + prop opsional) di lokasi aslinya: `floor, ceiling, wall_back/front/left/right,
    door, counter, register, cooler, neon_sign, sign_warung, bulb_1..3, shelf_back_1..3, shelf_side_1..2` +
    `crate_*, stool_*, hanging_snacks, basket_*, box_*, galon_*, cigarette_rack, window_kisi, broom, fold_chair`.
    Mesh gabungan ada di node `static_*` (root, origin 0,0,0); loader tinggal mencari nama node.
- `atlas.png` 1024 (8×8 sel 128 px): label fiktif 256² (kiri-atas, 128 px/label), lantai keramik 6.12×4.12 m
  dibakar ke blok 768×512 (20×13 tile), 29 swatch warna datar (sisa 36 sel). Material `atlas` rough 0.45.
- Penyederhanaan yang menyertai merge: dinding+plafon pakai `wall_plaster` (plafon tanpa tekstur eternit,
  grid besi tetap); semua kayu pakai `wood_board` (pintu/jendela tidak lagi pakai wood_dark); semuanya
  non-metal kecuali bucket `metal` (palet 5 warna, metalness 0.72); label rokok dari atlas (128 px/label);
  lantai 125 px/m (tile 37 px). `sign_yellow` tidak lagi emissive (teks papan nama kuning dari swatch atlas,
  disinari lampu signage) → material emissive tersisa tepat 5 sesuai kontrak: `bulb_glass` 14, `neon_red` 7,
  `neon_cyan` 6, `cooler_light` 3.2, `register_screen` 1.39.
- **doubleSided**: hanya `glass` (true); 9 material lain `use_backface_culling=True` → tidak doubleSided.
- Bukti: `docs/screenshots/warung_kit3_{overview,shelf,shelf_left,shelf_right,counter,cooler,lights,exterior}.jpg`
  (set lama `warung_kit_*.jpg` & `warung_kit2_*.jpg` dibiarkan).

Output:
- `public/assets/models/warung/kit.glb` — 58 node (20 mesh + 38 Empty), **20 primitive**, 36.576 tris,
  **10 material**, 4 gambar (atlas, palette metal, wall_plaster, wood_board). (Angka v2 sebelum M2b:
  98 primitive, 17 material.) Meter, Y-up, pivot tiap node di
  tengah-bawah, pintu di +Z (Blender -Y). Tanpa Draco, tanpa `KHR_lights_punctual`.
  `COLOR_0` (AO Cycles, di-remap 0.62–1.0) ada di semua primitive → di Three.js mengalikan baseColor.
  Emission pakai `KHR_materials_emissive_strength` (bulb_glass 14, neon_red 7, neon_cyan 6,
  cooler_light 3.2, register_screen ~1.4, sign_yellow 1.4).
- `public/assets/models/warung/lights.json` — posisi/warna/intensitas bohlam (glTF space) untuk dev.
- `blender/warung_kit.blend` — scene lengkap + lampu render + kamera.
- `docs/screenshots/warung_kit2_{overview,shelf,shelf_left,shelf_right,counter,cooler,lights,exterior}.jpg`
  (set v2; render lama `warung_kit_*.jpg` dibiarkan apa adanya).

## Kesesuaian kontrak v2 (`docs/ASSET-CONTRACT.md`)
- Layout tidak diubah: `counter (1.18, 0, 1.55)`, `cooler (1.95, 0, -1.635)` (badan 1.30..1.97),
  `shelf_back_1..3` z≈-1.80, `shelf_side_1..2` x≈-2.82, `door` x≈2.35 z≈+2.2..2.5 (+daun terbuka keluar),
  plafon 2.575. Area tengah (z -0.2..1.2) tetap lowong.
- Node wajib semua ada: `floor, ceiling, wall_back/front/left/right, door, counter, register, cooler,
  neon_sign, sign_warung, bulb_1..3, shelf_back_1..3, shelf_side_1..2`, + 10 SKU kanonik.

### 10 SKU kanonik (node `product_<sku>`, pivot di papan/meja, deret depan tunggal)
| node | bentuk | ukuran item | lokasi kanonik | `product_display_<sku>` |
|---|---|---|---|---|
| `product_mie` | bungkus tidur merah/hijau/kuning | 0.12×0.085×0.17 | shelf_back_1 lvl0 (0.30) | baris belakang |
| `product_susu` | kaleng krem + pita hijau | ⌀0.072×0.105 | shelf_back_1 lvl1 (0.82) | baris belakang, side_2 lvl2 |
| `product_snack` | kantong kuning/oranye/pink | 0.12×0.07×0.19 | shelf_back_1 lvl2 (1.34) | baris belakang, back_3 lvl1, side_1 lvl3, side_2 lvl1 |
| `product_kopi` | kotak coklat/krem | 0.11×0.07×0.15 | shelf_back_1 lvl3 (1.84) | baris belakang, back_3 lvl3, side_2 lvl3 |
| `product_roti` | pak bantal rebahan emas + pita krem | 0.16×0.10×0.085 | shelf_back_2 lvl0 (0.30) | baris belakang |
| `product_kaleng` | kaleng merah/hijau/biru | ⌀0.066×0.115 | shelf_back_2 lvl1 (0.82) | baris belakang, side_1 lvl2 |
| `product_teh` | kotak hijau + pita krem | 0.125×0.065×0.13 | shelf_back_2 lvl2 (1.34) | baris belakang, side_1 lvl0 |
| `product_air` | botol biru (air mineral) | ⌀0.068×0.24 | shelf_back_2 lvl3 (1.84) | baris belakang, side_1 lvl1 |
| `product_sabun` | karton biru muda/putih/krem + pita | 0.11×0.07×0.11 | shelf_back_3 lvl0 (0.30) | baris belakang |
| `product_rokok` | bungkus fiktif ROKOK API / ROKOK LAUT (atlas label) | 0.058×0.026×0.085 | counter kasir, baris depan | baris belakang counter + shelf_back_3 lvl2 |

Item rendah (roti 0.085, susu 0.105, sabun 0.11, rokok 0.085) sengaja di lvl0–lvl2; rak paling atas
(lvl3) hanya produk tinggi (mie/kopi/snack/air) supaya tidak tertutup rel atas rak dari kamera bawah.
Merek semua fiktif; label dari `labels.png` (ROKOK API, ROKOK LAUT, KOPI JOS, MIE GEBRAK).

### Material v2 (17) — sudah dilebur lagi menjadi 10 di M2b (lihat bagian M2b di atas)
Emissive terpisah: `bulb_glass`, `neon_cyan`, `neon_red`, `cooler_light`, `register_screen`,
`sign_yellow` (1.4). Non-emissive:
- `wood_light` (wood_board.jpg; rak + counter), `wood_dark` (wood_dark.jpg; pintu, jendela, papan)
- `ceramic_floor` (floor_tile_albedo + roughness) — keramik lantai
- `wall_plaster`, `ceiling_eternit`
- `glass` (alpha 0.16, cooler)
- `label_atlas` (labels.png; rokok, rak rokok)
- `plastic`, `metal`, `fabric`, `cardboard` — berbagi satu tekstur palet `blender/textures/palette.png`
  (8×8 swatch 128 px, 45 warna; dibuat otomatis oleh `merge_materials()`, di-embed sekali ke GLB
  12 KB). UV tiap face diarahkan ke pusat swatch warnanya; kategori: plastik = botol/tutup/kaleng
  berwarna/kemasan/register/plastik, logam = rangka rak, kaca/etalase, handle, kaleng metal, soket
  lampu, kain/serat = rotan, keranjang, sapu, karton = kardus + lakban.
  Metallic/Roughness disatukan per kategori (metal metalness 0.72 rough 0.38, plastic 0.45,
  fabric 0.86, cardboard 0.82).
- Dihapus (tidak ada di SKU v2): `product_telur`, `product_side_a`, `product_side_b`,
  `product_air_mineral`→`product_air`, `product_sachet`→`product_teh`.

### Catatan / belum
- Produk tetap kotak/karangan sederhana (bukan hasil scan); label hanya 4 di atlas + pita warna.
- Belum ada normal map khusus kain/kayu; belum ada LOD, collision mesh, animasi pintu/kulkas.
- Papan rak menyatu per node rak (belum dipisah per tingkat).
- Palet 8×8: swatch 128 px di tekstur 1024; cukup aman untuk mipmap karena UV konstan per face.
- Rebuild penuh (AO + 8 render Cycles 40 spp) ~2 mnt 15 dtk; `-- --no-ao --no-render` ~2 dtk.

## M4 — karakter pelanggan (`customer_m.glb`, `customer_f.glb`)
MPFB tidak terpasang di Blender 5.3 ini, jadi basis diambil dari aset MakeHuman CC0 yang sudah ada
(`blender/source/mh_base/mh_m_ea.glb` + `mh_f_ea.glb` dari PADEL 27, plus tekstur skin/eye/brow/shoes).

```
Blender -b --factory-startup -P blender/scripts/build_customers.py          # restyle + decimate + 4 animasi + export GLB (~2 dtk/karakter)
Blender -b --factory-startup -P blender/scripts/render_customers.py         # grid pose -> docs/screenshots/warung_customer_<m|f>_<clip>.jpg
Blender -b --factory-startup -P blender/scripts/render_customer_overview.py # overview dalam warung_kit.blend
```

- Restyle: KitShirt+KitShorts → 1 material `mh_cloth` (putih + vertex colour `Col`: warna kaos/celana
  & piping krem), KitSocks & Lashes dihapus, 1 gaya rambut dipertahankan (m: short02, f: ponytail01),
  material → 6, warna rambut via `baseColorFactor` gelap (patch_glb), brows di-tint coklat.
- Rig: nama bone/vertex group dipulihkan ke Mixamo (`mixamorig:Hips` … 52 bone; `Spine01→Spine1`,
  `Spine02→Spine2`, `neck→Neck`). PERHATIAN: rename edit-bone otomatis mengubah nama vertex group,
  jadi jangan prefix dua kali (lihat `mm()` + pengecekan `old.startswith(PFX)`).
- Decimate: Human 0.40, KitShirt 0.42, KitShorts 0.45, KitShoes 0.42, Eyes 0.30, Hair 0.48 → m 13.237 tris,
  f 14.240 tris. Pinggang kaos di-flare +1,6 cm supaya waistband celana tidak tembus setelah decimate.
- Animasi: keyframe prosedural 30 fps (quaternion delta di frame rest armature: `pose_quats`), 4 aksi
  `idle` 72f, `walk` 30f, `order` 54f, `pay` 54f; stashed 1 NLA track per klip → export
  `export_animation_mode="NLA_TRACKS"` → glTF animation bernama `idle/walk/order/pay` (156 channel = 52 bone).
- Grid pose dirender dari `blender/customer_<m|f>.blend` (proses baru) karena NLA strip yang dibuat
  in-session belum ter-bind slot action-nya sampai file dibuka ulang.
- Tinggi: `height_m` = max z mesh Human + 0,022 (sol sepatu) → m 1.77, f 1.66.
- Belum: tanpa root motion di walk, tanpa animasi carry/leave, tanpa LOD; wajah semi-realistis
  MakeHuman (bukan fotoreal), kaus kaki masih terlihat (mesh shoes), kaos memakai potongan crew-neck.
