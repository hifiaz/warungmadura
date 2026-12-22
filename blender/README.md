# Warung Madura 3D — Blender pipeline (kontrak v2)

```
python3 blender/scripts/gen_warung_textures.py     # 7 tekstur prosedural -> blender/textures/ (numpy + PIL)
Blender -b --factory-startup -P blender/scripts/build_warung.py            # build + palette + merge + AO + export + 8 render
Blender -b --factory-startup -P blender/scripts/build_warung.py -- --no-ao --no-render   # cepat (build + export saja, ~2 dtk)
```

Output:
- `public/assets/models/warung/kit.glb` — 58 node (48 lama + 10 `product_display_*`), 98 primitive,
  36.576 tris, **17 material**, 8 gambar (palet + 7 tekstur). Meter, Y-up, pivot tiap node di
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

### Material final: 17 (merge dari 56 lewat `merge_materials()`)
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
