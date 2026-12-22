# Warung Madura 3D

Game 3D semi-realistis (Vite + TypeScript + Three.js + Capacitor Android). Pemain melayani pelanggan di warung: tap produk di rak → tap pelanggan untuk menyerahkan pesanan → buka hari berikutnya, belanja upgrade.

Dokumen: `docs/PLAN-3D.md` (rencana & catatan implementasi), `docs/ASSET-CONTRACT.md` (kontrak aset v2), `docs/screenshots/`.

## Prasyarat

- Node.js 20+ dan npm
- Android: JDK (dites dengan OpenJDK 25 di `/opt/homebrew/opt/openjdk@25`) dan Android SDK (`ANDROID_HOME` / `android/local.properties`, gitignored)

## Web (dev)

```bash
npm install
npm run dev          # http://localhost:5275 (port 5275, strictPort)
npm test             # vitest run (8 file / 83 test)
npx tsc --noEmit     # type-check
npm run build        # tsc --noEmit && vite build → dist/
```

## Android debug APK

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@25
export PATH="$JAVA_HOME/bin:$PATH"

npm run android:sync                 # build web (dist/) + npx cap sync android
./android/gradlew -p android assembleDebug

# hasil: android/app/build/outputs/apk/debug/app-debug.apk (gitignored)
```

Plugin native yang terpasang: `@capacitor/app` (auto-pause saat app ke background di Android).

## Struktur singkat

- `src/core/` — logika murni (game, layout, characters, pause, onboarding, tags) + test di `tests/`
- `src/scene.ts` — Three.js: kit warung, lampu, karakter pelanggan GLB (fallback kapsul)
- `src/main.ts` — HUD, overlay, pause, tutorial, input, loop
- `src/audio.ts` — audio gate (suspend/resume `AudioContext` + media saat pause)
- `public/assets/models/warung/` — `kit.glb`, `lights.json`, `customer_m.glb`, `customer_f.glb`, `customers.json` (milik 3d-art; jangan diedit manual)
- `blender/` — sumber/script 3D (jangan diedit dari sisi kode)
