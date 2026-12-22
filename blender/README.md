# Warung Madura 3D — Blender pipeline

```
python3 blender/scripts/gen_warung_textures.py     # 7 tekstur prosedural -> blender/textures/ (numpy + PIL)
Blender -b --factory-startup -P blender/scripts/build_warung.py            # build + AO + export + 8 render
Blender -b --factory-startup -P blender/scripts/build_warung.py -- --no-ao --no-render   # cepat (build saja)
```

Output:
- `public/assets/models/warung/kit.glb` — 48 node, 143 primitive, 37.480 tris, 56 material, 7 gambar (0,6 MB), ±3,14 MB.
  Meter, Y-up, pivot tiap node di pusat bawah, pintu di +Z (Blender -Y). Tanpa Draco.
  COLOR_0 (AO Cycles, di-remap 0.62–1.0) ada di semua primitive → di Three.js otomatis mengalikan baseColor.
  Emission pakai `KHR_materials_emissive_strength` (bulb_glass 14, neon_red 7, neon_cyan 6, cooler_light 3.2, register_screen 1.6).
- `public/assets/models/warung/lights.json` — posisi/parameter lampu (glTF space) untuk dev.
- `blender/warung_kit.blend` — scene lengkap + lampu render + kamera + `scale_ref_170cm` (mannequin cek proporsi, TIDAK diekspor).
- `docs/screenshots/warung_kit_{overview,shelf,counter,cooler,lights,exterior,front_corner,scale}.jpg`.

## Node semantik (sesuai docs/PLAN-3D.md)
`floor`, `wall_back`, `wall_front`, `wall_left`, `wall_right`, `ceiling`,
`shelf_back_1..3`, `shelf_side_1..2`, `counter`, `register`, `cigarette_rack`, `cooler`,
`stool_1..3`, `crate_1..3`, `box_1..3` (kardus), `basket_1..2`, `galon_1..2`, `broom`,
`fold_chair`, `hanging_snacks`, `bulb_1..3`, `neon_sign`, `door`, `window_kisi`, `sign_warung`,
`product_mie`, `product_kopi`, `product_snack`, `product_susu`, `product_air_mineral`,
`product_kaleng`, `product_sachet`, `product_telur`, `product_side_a`, `product_side_b`.

## Tata letak (Blender Z-up; X lebar 6 m, Y dalam 4 m, Z tinggi 2,6 m; -Y = depan/pintu → glTF +Z)
- Dinding belakang y=+2: rak_back_1..3 (x −2,73..0,93, tinggi 1,90, 4 papan) + kulkas 2 pintu (x 1,33..2,58, tinggi 1,88).
- Dinding kiri x=−3: rak_side_1..2 (y 0,10..1,40 dan −1,40..−0,10).
- Dinding depan y=−2: jendela kisi x −2,4..−0,5 (z 0,95..2,05), pintu x 1,85..2,85 (daun terbuka keluar), papan nama luar.
- Meja kasir (0,52..1,84, y −1,88..−1,22, tinggi 0,95) + register + keranjang; rak rokok di dinding kanan x≈2,90 (y −0,92..−0,12, z 1,22..1,94), merek fiktif "ROKOK API"/"ROKOK LAUT".
- Neon "24 JAM" di dinding belakang (y 1,956, z 2,30); 3 bohlam gantung di z≈2,26; gantungan sachet di atas tepi depan kasir (y −1,21).

## Catatan / belum
- Produk generik masih kotak/karangan sederhana (belum ada label per-SKU selain 4 label rokok/kopi/mie di atlas `labels.png`).
- Belum ada normal map khusus kain/kayu (tekstur albedo+roughness + bevel + vertex AO sudah dipakai).
- Belum ada LOD, collision mesh, atau varian rusak/terbuka; rak belum dipecah per papan (papan menyatu di node rak).
- Video/animasi (pintu, kulkas buka) belum ada.
