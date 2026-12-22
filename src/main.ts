import { Vector3 } from 'three';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import './style.css';
import { audioGateState, ensureAudioContext, setAudioSuspended } from './audio';
import { createVenue, type CustomerView, type TapHit } from './scene';
import {
  MAX_HEARTS,
  SAVE_KEY,
  UPGRADES,
  buyUpgrade,
  cartTotal,
  clockLabel,
  hasProgress,
  isDayComplete,
  isGameOver,
  loadSave,
  loseCustomer,
  markTutorialSeen,
  newGame,
  nextDay,
  customerTypeDef,
  patienceMax,
  patiencePenalty,
  remainingCustomers,
  resetCombo,
  rollCustomerType,
  rollOrder,
  rupiah,
  serveCart,
  skuById,
  stockedSkus,
  upgradeCost,
  writeSave,
  type CustomerType,
  type GameState,
  type UpgradeId,
} from './core/game';
import {
  clockRate,
  createRushState,
  maxActiveCustomers,
  resetRush,
  rushSpawnInterval,
  shouldStartRush,
  startRush,
  tickRush,
} from './core/rush';
import {
  advanceTutorial,
  shouldShowTutorial,
  tutorialProgress,
} from './core/onboarding';
import {
  closePause,
  createPauseState,
  openPause,
  pauseActionLabel,
  resetPauseConfirm,
  shouldAutoPause,
  tapPauseAction,
  type PauseAction,
} from './core/pause';
import { layoutOrderTags } from './core/tags';
import { addToCart, serveDiff, serveDiffText, takenFrom } from './core/serve';
import { getSfxVolume, loadSfxPreference, playSfx, toggleSfx } from './core/sfx';

const app = document.getElementById('app')!;
app.innerHTML = `
  <canvas id="venue" aria-label="Interior Warung Madura 3D"></canvas>
  <div id="customer-tags" aria-hidden="true"></div>
  <div id="fx-layer" aria-hidden="true"></div>
  <div id="hud">
    <div>
      <div class="hud-head">
        <div class="hud-top">
          <div class="pill day">Hari <b id="h-day">1</b></div>
          <div class="pill clock" id="h-clock">18:00</div>
          <div class="pill money" id="h-money">Rp0</div>
          <div class="pill hearts" id="h-hearts">❤❤❤</div>
          <div class="pill target" id="h-target" aria-label="Pelanggan dilayani"><span class="t-lbl">Pelanggan</span><b id="h-target-val">0/3</b></div>
          <div class="pill combo" id="h-combo" hidden>COMBO x2</div>
          <div class="pill score" id="h-score" aria-label="Skor hari ini">SKOR <b id="h-score-val">0</b><em class="best" id="h-best">BEST 0</em></div>
        </div>
        <button class="btn pause-btn" id="h-pause" type="button" aria-label="Jeda permainan" title="Jeda">⏸</button>
        <button class="btn pause-btn cam-btn" id="h-cam" type="button" aria-label="Reset kamera" title="Reset kamera">⟲</button>
        <div class="hint" id="hint">Tap barang di rak → tap pelanggan → SERAHKAN</div>
      </div>
    </div>
    <div class="cart" id="cart"></div>
  </div>
  <div id="rush-banner" class="rush-banner" aria-hidden="true">JAM RAMAI!</div>
  <div id="toast" class="toast" role="status"></div>
  <div id="overlay" class="overlay" role="dialog" aria-modal="true" aria-label="Menu Warung Madura 3D" tabindex="-1"></div>
`;

const canvas = document.getElementById('venue') as HTMLCanvasElement;
const overlayEl = document.getElementById('overlay') as HTMLDivElement;
const cartEl = document.getElementById('cart') as HTMLDivElement;
const tagsRoot = document.getElementById('customer-tags') as HTMLDivElement;
const fxLayer = document.getElementById('fx-layer') as HTMLDivElement;
const toastEl = document.getElementById('toast') as HTMLDivElement;
const hDay = document.getElementById('h-day') as HTMLElement;
const hClock = document.getElementById('h-clock') as HTMLElement;
const hMoney = document.getElementById('h-money') as HTMLElement;
const hHearts = document.getElementById('h-hearts') as HTMLElement;
const hTargetVal = document.getElementById('h-target-val') as HTMLElement;
const hCombo = document.getElementById('h-combo') as HTMLElement;
const hScoreVal = document.getElementById('h-score-val') as HTMLElement;
const hBest = document.getElementById('h-best') as HTMLElement;
const hintEl = document.getElementById('hint') as HTMLElement;
const hudTopEl = document.querySelector('.hud-top') as HTMLElement;
const pauseBtn = document.getElementById('h-pause') as HTMLButtonElement;
const camBtn = document.getElementById('h-cam') as HTMLButtonElement;
const rushBannerEl = document.getElementById('rush-banner') as HTMLElement;
const HINT_DEFAULT = hintEl.textContent ?? 'Tap barang di rak → tap pelanggan → SERAHKAN';

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
const storage = safeStorage();
let state: GameState = loadSave(storage, SAVE_KEY) ?? newGame();
loadSfxPreference(storage);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32((Date.now() ^ (state.day * 2654435761)) >>> 0);

let running = false;
let overlayOpen = true;
let paused = false;
const pauseState = createPauseState();
let pauseConfirmTimer = 0;
let tutorialStep = 0;
let cart: string[] = [];
let remainingSpawns = 0;
let spawnTimer = 0.5;
let nextCustomerId = 1;
let clockAcc = 0;
let saveAcc = 0;
let toastTimer = 0;
/** customer explicitly chosen with a tap (or the last SERAHKAN target) */
let serveTargetId: number | null = null;
let lastServeSig = '';
const rush = createRushState();
let spawnedToday = 0;
const customerTypes = new Map<number, CustomerType>();
let rushBannerTimer = 0;

function refreshRushHud(): void {
  hintEl.classList.toggle('rush', rush.active);
  const text = rush.active ? '🔥 JAM RAMAI! — layani cepat' : HINT_DEFAULT;
  if (hintEl.textContent !== text) hintEl.textContent = text;
}

function showRushBanner(): void {
  rushBannerEl.classList.remove('show');
  void rushBannerEl.offsetWidth;
  rushBannerEl.classList.add('show');
  window.clearTimeout(rushBannerTimer);
  rushBannerTimer = window.setTimeout(() => rushBannerEl.classList.remove('show'), 2300);
}

function persist(): void {
  writeSave(storage, state, SAVE_KEY);
}

function toast(msg: string, ms = 2200): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms);
}

function haptic(pattern: number | number[] = 15, style?: 'light' | 'medium' | 'heavy'): void {
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
      return;
    }
  } catch {
    /* vibration unsupported */
  }
  // optional native Capacitor Haptics plugin (only when present in the shell)
  if (!style) return;
  try {
    const h = (window as unknown as {
      Capacitor?: { Plugins?: { Haptics?: { impact?: (o: { style: string }) => Promise<void> } } };
    }).Capacitor?.Plugins?.Haptics;
    if (h?.impact) {
      void h.impact({ style: style[0].toUpperCase() + style.slice(1) }).catch(() => {});
    }
  } catch {
    /* haptics unsupported */
  }
}

function skuName(id: string): string {
  return skuById(id)?.name ?? id;
}

const venue = createVenue(canvas, (hit: TapHit | null) => onTap(hit));

/** Portrait layout is chosen by viewport orientation (matches the CSS @media band). */
let portraitViewport = window.matchMedia?.('(orientation: portrait)').matches ?? window.innerHeight >= window.innerWidth;
function isPortraitViewport(): boolean {
  return portraitViewport;
}
function resize(): void {
  portraitViewport = window.matchMedia?.('(orientation: portrait)').matches ?? window.innerHeight >= window.innerWidth;
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  venue.resize(w, h, portraitViewport);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => window.setTimeout(resize, 120));
window.visualViewport?.addEventListener('resize', resize);

// First user gesture: create the game's AudioContext inside the gesture so the
// pause gate has a real context to suspend/resume.
window.addEventListener('pointerdown', () => { ensureAudioContext(); }, { once: true, passive: true });

// ---------------------------------------------------------------- HUD
let lastComboShown = 0;
function updateHud(): void {
  hDay.textContent = String(state.day);
  hClock.textContent = clockLabel(state.clock);
  hMoney.textContent = rupiah(state.money);
  hHearts.textContent = '❤'.repeat(state.hearts) + '♡'.repeat(Math.max(0, MAX_HEARTS - state.hearts));
  hTargetVal.textContent = `${state.servedToday + state.lostToday}/${state.dayCustomers}`;
  const streak = Math.max(0, state.combo);
  const showCombo = streak >= 2;
  hCombo.hidden = !showCombo;
  if (showCombo) hCombo.textContent = `COMBO x${streak}`;
  if (showCombo && streak > lastComboShown) {
    hCombo.classList.remove('pulse');
    void hCombo.offsetWidth;
    hCombo.classList.add('pulse');
  }
  lastComboShown = streak;
  hScoreVal.textContent = String(state.dailyScore);
  hBest.textContent = `BEST ${state.bestScore}`;
  refreshRushHud();
}

/** The customer SERAHKAN will serve: last tapped customer, else the first waiting one. */
function serveTarget(): CustomerView | undefined {
  if (serveTargetId != null) {
    const c = venue.customer(serveTargetId);
    if (c && c.state === 'waiting' && !c.expired) return c;
  }
  return venue.firstWaitingCustomer();
}

function serveSignature(): string {
  const t = serveTarget();
  return t ? `${t.id}:${t.order.join(',')}` : '';
}

function renderCart(): void {
  const chips = cart.map((id, i) => {
    const name = skuName(id);
    return `<button type="button" class="cart-chip" data-cart="${i}" aria-label="Hapus ${name}">${name}</button>`;
  }).join('');
  const total = rupiah(cartTotal(cart, state));
  const target = serveTarget();
  const targetText = target ? target.order.map(skuName).join(' + ') : '';
  const diff = target ? serveDiff(cart, target.order) : null;
  const canServe = !!target && cart.length > 0 && !!diff?.ok;
  const diffText = target
    ? diff!.ok
      ? 'Cocok — siap diserahkan'
      : serveDiffText(diff!, skuName)
    : 'Tap pelanggan untuk memilih target';
  lastServeSig = serveSignature();
  // order highlight + checklist source of truth for the 3D shelf and customer ring
  venue.setSelectedCustomer(target?.id ?? null);
  venue.setOrderState(target?.order ?? [], target ? takenFrom(cart, target.order) : []);
  cartEl.innerHTML = `
    <div class="cart-items">${chips || '<span class="cart-empty">Keranjang kosong — tap barang di rak</span>'}</div>
    <div class="cart-diff ${canServe ? 'ok' : diff && cart.length ? 'bad' : ''}" id="cart-diff">${diffText}</div>
    <div class="cart-foot">
      <span>Total <b>${total}</b></span>
      <button type="button" class="btn ghost" data-cart-act="clear" ${cart.length ? '' : 'disabled'}>Kosongkan</button>
      <button type="button" class="btn primary serve" data-cart-act="serve" ${canServe ? '' : 'disabled'} title="${targetText ? 'Untuk pesanan ' + targetText : 'Pilih pelanggan'}"><span class="serve-short">SERAHKAN${target ? ` (${target.order.length})` : ''}</span><span class="serve-long">SERAHKAN${targetText ? ` → ${targetText}` : ''}</span></button>
    </div>`;
}

cartEl.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('[data-cart],[data-cart-act]') as HTMLElement | null;
  if (!el) return;
  if (el.dataset.cart !== undefined) {
    const i = Number(el.dataset.cart);
    if (i >= 0 && i < cart.length) {
      cart.splice(i, 1);
      renderCart();
    }
    return;
  }
  const act = el.dataset.cartAct;
  if (!running || overlayOpen) return;
  if (act === 'clear') {
    cart = [];
    renderCart();
  } else if (act === 'serve') {
    const target = serveTarget();
    if (!target) {
      toast(venue.customers.some((c) => c.state === 'entering') ? 'Tunggu pelanggan sampai di kasir' : 'Belum ada pelanggan menunggu');
      return;
    }
    serveTargetId = target.id;
    submitTo(target.id);
  }
});

function selectTarget(id: number): void {
  const c = venue.customer(id);
  if (!c || c.state !== 'waiting' || c.expired) return;
  serveTargetId = id;
  lastServeSig = ''; // force cart/diff/highlight refresh
  renderCart();
  haptic(12, 'light');
  toast(`Target: ${c.order.map(skuName).join(' + ')} — kumpulkan lalu tap SERAHKAN`, 1500);
}

// customer patience tags (sabar per pelanggan di HUD)
interface TagDom { el: HTMLDivElement; kicker: HTMLElement; orderEl: HTMLElement; fill: HTMLElement; }
const tagEls = new Map<number, TagDom>();
const tmpV = new Vector3();
function updateTags(): void {
  const target = serveTarget();
  const seen = new Set<number>();
  const anchors: { id: number; anchorX: number; anchorY: number; width: number; height: number }[] = [];
  for (const c of venue.customers) {
    if (overlayOpen) continue;
    const servedPay = c.state === 'leaving' && c.phase === 'pay';
    if (c.state !== 'waiting' && !servedPay) continue;
    seen.add(c.id);
    let tag = tagEls.get(c.id);
    if (!tag) {
      const el = document.createElement('div');
      el.className = 'cust-tag';
      el.innerHTML = '<span class="ctag-kicker"></span><b class="ctag-order"></b><span class="ctag-bar"><i class="fill"></i></span>';
      tagsRoot.appendChild(el);
      tag = {
        el,
        kicker: el.querySelector('.ctag-kicker') as HTMLElement,
        orderEl: el.querySelector('.ctag-order') as HTMLElement,
        fill: el.querySelector('.fill') as HTMLElement,
      };
      tagEls.set(c.id, tag);
    }
    tag.el.dataset.cust = String(c.id);
    const typeDef = customerTypeDef(customerTypes.get(c.id) ?? 'biasa');
    const kickerText = `${typeDef.emoji} ${typeDef.label.toUpperCase()}`;
    if (tag.kicker.textContent !== kickerText) tag.kicker.textContent = kickerText;
    tag.el.classList.toggle('t-buru', typeDef.id === 'buru');
    tag.el.classList.toggle('t-royal', typeDef.id === 'royal');
    tag.el.classList.toggle('selected', !servedPay && target?.id === c.id);
    tag.el.classList.toggle('ok', servedPay);
    const left = [...cart];
    const parts = c.order.map((id) => {
      const idx = left.indexOf(id);
      const done = servedPay || idx >= 0;
      if (!servedPay && idx >= 0) left.splice(idx, 1);
      return `<span class="oi${done ? ' done' : ''}">${done ? '✓' : '•'} ${skuName(id)}</span>`;
    });
    const orderHtml = parts.join(' ');
    if (tag.orderEl.dataset.html !== orderHtml) {
      tag.orderEl.dataset.html = orderHtml;
      tag.orderEl.innerHTML = orderHtml;
    }
    const pct = Math.max(0, Math.min(1, c.patience / c.maxPatience));
    tag.fill.style.width = `${Math.round(pct * 100)}%`;
    tag.fill.classList.toggle('low', pct < 0.3);
    tag.fill.classList.toggle('mid', pct >= 0.3 && pct < 0.6);

    tmpV.set(c.group.position.x, c.height + 0.14, c.group.position.z);
    const p = venue.project(tmpV);
    if (!p.visible) {
      tag.el.style.display = 'none';
      continue;
    }
    tag.el.style.display = 'flex';
    anchors.push({ id: c.id, anchorX: p.x, anchorY: p.y, width: tag.el.offsetWidth || 120, height: tag.el.offsetHeight || 40 });
  }
  for (const [id, tag] of [...tagEls]) {
    if (!seen.has(id)) {
      tag.el.remove();
      tagEls.delete(id);
    }
  }
  if (anchors.length) {
    // queue tags vertically inside the tag layer; landscape avoids the overlaid HUD,
    // portrait uses the full 3D band (HUD/cart live below it).
    const hudRect = hudTopEl.getBoundingClientRect();
    const hintRect = hintEl.getBoundingClientRect();
    const cartRect = cartEl.getBoundingClientRect();
    const portrait = isPortraitViewport();
    const layerH = tagsRoot.clientHeight || window.innerHeight;
    const placements = layoutOrderTags(anchors, {
      width: tagsRoot.clientWidth || window.innerWidth,
      height: layerH,
      safeTop: portrait ? 6 : Math.max(hudRect.bottom, hintRect.bottom) + 6,
      safeBottom: portrait ? layerH - 6 : cartRect.top - 6,
    });
    for (const pl of placements) {
      const tag = tagEls.get(pl.id);
      if (tag) tag.el.style.transform = `translate(${pl.x}px, ${pl.y}px) scale(${pl.scale})`;
    }
  }
  const sig = serveSignature();
  if (sig !== lastServeSig) renderCart();
}

tagsRoot.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('[data-cust]') as HTMLElement | null;
  if (!el || !running || overlayOpen) return;
  selectTarget(Number(el.dataset.cust));
});

// ---------------------------------------------------------------- overlay screens
let lastFocused: HTMLElement | null = null;
function rememberFocus(): void {
  const ae = document.activeElement;
  if (ae instanceof HTMLElement && ae !== document.body && !overlayEl.contains(ae)) lastFocused = ae;
}
/** Move keyboard/screen-reader focus into the open dialog (first enabled control, else the dialog itself). */
function focusOverlay(): void {
  if (!overlayOpen) return;
  const target =
    overlayEl.querySelector<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])') ??
    overlayEl;
  target.focus({ preventScroll: true });
}
function showOverlay(html: string): void {
  if (!overlayOpen) rememberFocus();
  overlayOpen = true;
  overlayEl.innerHTML = html;
  overlayEl.classList.add('show');
  focusOverlay();
}
function hideOverlay(): void {
  overlayOpen = false;
  overlayEl.classList.remove('show');
  overlayEl.innerHTML = '';
  const restore = lastFocused;
  lastFocused = null;
  if (restore && document.contains(restore) && !(restore as HTMLButtonElement).disabled) restore.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- pause menu
function renderPauseCard(): void {
  const pending = pauseState.pendingConfirm;
  overlayEl.innerHTML = `<div class="card pause-card">
    <div class="ov-kicker">JEDA · HARI ${state.day}</div>
    <h2>Warung tutup sebentar…</h2>
    <p>Jam ${clockLabel(state.clock)} · ${rupiah(state.money)} · pelanggan ${state.servedToday + state.lostToday}/${state.dayCustomers}</p>
    <button type="button" class="btn primary big" data-pause="resume">▶ RESUME</button>
    <button type="button" class="btn ghost" data-sfx="toggle">${getSfxVolume() > 0 ? '🔊 SFX: ON' : '🔇 SFX: OFF'}</button>
    <button type="button" class="btn ghost ${pending === 'restart' ? 'confirm' : ''}" data-pause="restart">${pauseActionLabel(pauseState, 'restart')}</button>
    <button type="button" class="btn ghost danger ${pending === 'quit' ? 'confirm' : ''}" data-pause="quit">${pauseActionLabel(pauseState, 'quit')}</button>
  </div>`;
  focusOverlay();
}

/** Open the in-match pause menu: freezes the loop/input (overlayOpen) + suspends audio. */
function openPauseMenu(): void {
  if (paused || !running || overlayOpen) return;
  rememberFocus();
  openPause(pauseState);
  paused = true;
  overlayOpen = true;
  overlayEl.classList.add('show');
  renderPauseCard();
  setAudioSuspended(true);
}

function closePauseMenu(): void {
  window.clearTimeout(pauseConfirmTimer);
  closePause(pauseState);
  paused = false;
  hideOverlay();
  setAudioSuspended(false);
}

function autoPauseIfHidden(): void {
  if (shouldAutoPause(running, overlayOpen, paused, document.visibilityState === 'hidden')) {
    openPauseMenu();
  }
}

// ---------------------------------------------------------------- tutorial (first run)
function showTutorialStep(): void {
  const p = tutorialProgress(tutorialStep);
  showOverlay(`<div class="card tutorial">
    <div class="ov-kicker">${p.step.kicker}</div>
    <div class="tut-dots" aria-hidden="true">${p.dots}</div>
    <h2>${p.step.title}</h2>
    <p>${p.step.body}</p>
    <div class="tut-actions">
      <button type="button" class="btn ghost" data-tut="skip">LEWATI</button>
      <button type="button" class="btn primary" data-tut="next">${p.primaryLabel}</button>
    </div>
  </div>`);
}

function showTutorial(): void {
  tutorialStep = 0;
  showTutorialStep();
}

function finishTutorial(): void {
  markTutorialSeen(state);
  persist();
  hideOverlay();
  startDay();
}

function showStart(): void {
  const cont = hasProgress(state);
  showOverlay(`<div class="card start">
    <div class="badge">BUKA 24 JAM · GREYBOX</div>
    <h1>Warung <span>Madura</span> 3D</h1>
    <p>Jaga warung tetap ramai: layani pesanan sebelum pelanggan kehabisan sabar.</p>
    <ul class="how">
      <li><b>Tap barang di rak</b> untuk memasukkannya ke keranjang.</li>
      <li><b>Tap pelanggan</b> (atau tombol <b>SERAHKAN</b>) untuk menyerahkan pesanan yang cocok.</li>
      <li>Pesanan cocok = dibayar + tip. Salah atau lebih = sabar pelanggan turun.</li>
      <li><b>CePET</b> &amp; berturut-turut = tip lebih besar, <b>COMBO</b> naik (maks x3), skor harian bertambah.</li>
      <li>Sabar habis = pelanggan kabur, −1 hati. 3 hati habis = game over.</li>
      <li>Setelah semua pelanggan hari itu, belanja upgrade lalu buka hari berikutnya.</li>
    </ul>
    <button type="button" class="btn primary big" data-ov="start">${cont ? `LANJUTKAN HARI ${state.day} →` : 'MULAI JUALAN →'}</button>
    ${cont ? '<button type="button" class="btn ghost" data-ov="reset">Mulai ulang dari Hari 1</button>' : ''}
  </div>`);
}

function upgradeRows(): string {
  return UPGRADES.map((u) => {
    const lvl = state.upgrades[u.id] ?? 0;
    const maxed = lvl >= u.max;
    const cost = upgradeCost(u.id, lvl);
    const affordable = state.money >= cost;
    return `<button type="button" class="upg ${maxed ? '' : affordable ? '' : 'cant'}" data-upgrade="${u.id}" ${maxed ? 'disabled' : ''}>
      <span class="upg-info"><b>${u.name}<em>Lv ${lvl}/${u.max}</em></b><small>${u.desc}</small></span>
      <span class="upg-price">${maxed ? 'MAX' : rupiah(cost)}</span>
    </button>`;
  }).join('');
}

function summaryGridHtml(): string {
  const maxCombo = Math.max(0, state.maxComboToday);
  return `
      <div><span>Pendapatan hari ini</span><b>${rupiah(state.earnedToday)}</b></div>
      <div><span>Pelanggan dilayani</span><b>${state.servedToday}/${state.dayCustomers}</b></div>
      <div><span>Skor hari ini</span><b>${state.dailyScore}</b></div>
      <div><span>Combo maks</span><b>${maxCombo >= 2 ? `x${maxCombo}` : '—'}</b></div>
      <div><span>BEST</span><b>${state.bestScore}</b></div>
      <div><span>Uang di laci</span><b>${rupiah(state.money)}</b></div>
      <div><span>Hati tersisa</span><b>${'❤'.repeat(state.hearts) || '—'}</b></div>`;
}

function showSummary(): void {
  running = false;
  showOverlay(`<div class="card summary">
    <div class="ov-kicker">HARI ${state.day} SELESAI</div>
    <h2>Warung tutup, buku kas ditutup!</h2>
    <div class="sum-grid">${summaryGridHtml()}</div>
    <h3>Belanja Upgrade</h3>
    <div class="upg-list">${upgradeRows()}</div>
    <button type="button" class="btn primary big" data-ov="next-day">BUKA HARI ${state.day + 1} →</button>
  </div>`);
  playSfx('dayDone');
}

function showGameOver(): void {
  running = false;
  venue.clearCustomers();
  showOverlay(`<div class="card summary gameover">
    <div class="ov-kicker">GAME OVER · HATI HABIS</div>
    <h2>Warung tutup sebelum subuh…</h2>
    <p>Kamu kehabisan hati di Hari ${state.day}. Pelanggan kabur tiga kali.</p>
    <div class="sum-grid">
      <div><span>Total pelanggan dilayani</span><b>${state.servedTotal}</b></div>
      <div><span>Hari terbaik</span><b>Hari ${state.bestDay}</b></div>
      <div><span>BEST skor</span><b>${state.bestScore}</b></div>
      <div><span>Pendapatan hari ini</span><b>${rupiah(state.earnedToday)}</b></div>
      <div><span>Uang di laci</span><b>${rupiah(state.money)}</b></div>
    </div>
    <button type="button" class="btn primary big" data-ov="restart">MULAI BARU →</button>
  </div>`);
}

overlayEl.addEventListener('click', (e) => {
  const sfxAct = (e.target as HTMLElement).closest('[data-sfx]') as HTMLElement | null;
  if (sfxAct) {
    if (!paused) return;
    const on = toggleSfx(storage);
    if (on) playSfx('pick');
    renderPauseCard();
    return;
  }
  const pauseAct = (e.target as HTMLElement).closest('[data-pause]') as HTMLElement | null;
  if (pauseAct) {
    if (!paused) return;
    const action = pauseAct.dataset.pause as PauseAction;
    window.clearTimeout(pauseConfirmTimer);
    const res = tapPauseAction(pauseState, action);
    if (res === 'confirm') {
      renderPauseCard();
      overlayEl.querySelector<HTMLElement>(`[data-pause="${action}"]`)?.focus({ preventScroll: true });
      pauseConfirmTimer = window.setTimeout(() => {
        if (!paused) return;
        resetPauseConfirm(pauseState);
        renderPauseCard();
      }, 2600);
    } else if (res === 'resume') {
      closePauseMenu();
    } else if (res === 'restart') {
      // new run from Hari 1 (best day + onboarding flag preserved)
      state = newGame(state.bestDay, true, state.bestScore);
      closePauseMenu();
      venue.setStocked(stockedSkus(state).length);
      persist();
      startDay();
      toast('Run baru dimulai — Hari 1', 1700);
    } else if (res === 'quit') {
      // leave the current day to the start screen (progress is kept)
      closePauseMenu();
      running = false;
      persist();
      showStart();
    }
    return;
  }
  const tutAct = (e.target as HTMLElement).closest('[data-tut]') as HTMLElement | null;
  if (tutAct) {
    if (tutAct.dataset.tut === 'skip') {
      finishTutorial();
    } else if (tutAct.dataset.tut === 'next') {
      const next = advanceTutorial(tutorialStep);
      if (next.done) {
        finishTutorial();
      } else {
        tutorialStep = next.step;
        showTutorialStep();
      }
    }
    return;
  }
  const up = (e.target as HTMLElement).closest('[data-upgrade]') as HTMLButtonElement | null;
  if (up) {
    const id = up.dataset.upgrade as UpgradeId;
    const res = buyUpgrade(state, id);
    if (res.ok) {
      venue.setStocked(stockedSkus(state).length);
      persist();
      updateHud();
      toast(`${UPGRADES.find((u) => u.id === id)?.name} → Lv ${res.level}`, 1400);
      const card = overlayEl.querySelector('.summary');
      if (card) {
        const grid = overlayEl.querySelector('.sum-grid');
        if (grid) grid.innerHTML = summaryGridHtml();
        const list = overlayEl.querySelector('.upg-list');
        if (list) list.innerHTML = upgradeRows();
      }
    } else {
      toast(res.reason === 'poor' ? 'Uang belum cukup untuk upgrade ini' : 'Upgrade sudah maksimal');
    }
    return;
  }
  const btn = (e.target as HTMLElement).closest('[data-ov]') as HTMLElement | null;
  if (!btn) return;
  const act = btn.dataset.ov;
  if (act === 'start') {
    if (shouldShowTutorial(state)) {
      showTutorial();
    } else {
      hideOverlay();
      startDay();
    }
  } else if (act === 'reset') {
    state = newGame(state.bestDay, state.tutorialSeen, state.bestScore);
    venue.setStocked(stockedSkus(state).length);
    persist();
    if (shouldShowTutorial(state)) showTutorial();
    else {
      hideOverlay();
      startDay();
    }
  } else if (act === 'next-day') {
    // legacy saves can boot straight into summary: still run the onboarding once
    nextDay(state);
    persist();
    if (shouldShowTutorial(state)) showTutorial();
    else {
      hideOverlay();
      startDay();
    }
  } else if (act === 'restart') {
    state = newGame(Math.max(state.bestDay, state.day), state.tutorialSeen, state.bestScore);
    venue.setStocked(stockedSkus(state).length);
    persist();
    if (shouldShowTutorial(state)) showTutorial();
    else {
      hideOverlay();
      startDay();
    }
  }
});

// ---------------------------------------------------------------- day flow
const enterNotified = new Set<number>();
function startDay(): void {
  venue.clearCustomers();
  enterNotified.clear();
  cart = [];
  serveTargetId = null;
  remainingSpawns = remainingCustomers(state);
  spawnTimer = 0.6;
  nextCustomerId = 1;
  resetRush(rush);
  spawnedToday = 0;
  customerTypes.clear();
  rushBannerEl.classList.remove('show');
  running = true;
  renderCart();
  updateHud();
}

function spawnCustomer(forceType?: CustomerType): void {
  if (remainingSpawns <= 0) return;
  // a customer still paying at the counter still occupies its waiting slot
  const active = venue.customers.filter((c) => c.state !== 'leaving' || c.phase === 'pay').length;
  if (active >= maxActiveCustomers(rush)) return;
  const type = forceType ?? rollCustomerType(rng, rush.active);
  const order = rollOrder(rng, state, type);
  const id = nextCustomerId++;
  customerTypes.set(id, type);
  venue.addCustomer(id, order, patienceMax(state, type), { speedMult: customerTypeDef(type).walkMult });
  remainingSpawns -= 1;
  spawnedToday += 1;
  spawnTimer = rushSpawnInterval(rush);
}

function checkFlow(): void {
  if (isGameOver(state)) {
    running = false;
    persist();
    showGameOver();
    return;
  }
  if (isDayComplete(state) && venue.customers.length === 0) {
    running = false;
    persist();
    showSummary();
  }
}

function handleTimeout(id: number): void {
  const view = venue.customer(id);
  if (!view || view.state === 'leaving') return;
  if (serveTargetId === id) serveTargetId = null;
  venue.fleeCustomer(id);
  loseCustomer(state);
  toast('Pelanggan kabur! −1 hati', 1800);
  persist();
  updateHud();
  if (isGameOver(state)) checkFlow();
}

function submitTo(customerId: number): void {
  if (!running || overlayOpen) return;
  const view = venue.customer(customerId);
  if (!view || view.state !== 'waiting' || view.expired) {
    toast(view?.state === 'entering' ? 'Tunggu pelanggan sampai di kasir' : 'Pelanggan sudah pergi');
    return;
  }
  if (!cart.length) {
    toast('Pilih barang di rak dulu');
    haptic(20);
    return;
  }
  // Never punish a mismatch here: keep the cart, keep patience, explain the gap.
  const diff = serveDiff(cart, view.order);
  if (!diff.ok) {
    resetCombo(state);
    persist();
    updateHud();
    flashTag(customerId, 'bad');
    playSfx('wrong');
    haptic([30, 40, 30, 40, 60]);
    toast(`Belum cocok — ${serveDiffText(diff, skuName)}`, 2100);
    return;
  }
  const frac = view.maxPatience > 0 ? Math.max(0, Math.min(1, view.patience / view.maxPatience)) : 0;
  const payPos = venue.project(payAnchor(view));
  const res = serveCart(state, cart, view.order, { patienceFrac: frac, type: customerTypes.get(customerId) ?? 'biasa' });
  if (res.ok) {
    venue.serveCustomer(customerId);
    if (serveTargetId === customerId) serveTargetId = null;
    cart = [];
    renderCart();
    haptic(45, 'medium');
    playSfx('serve');
    playSfx('coin');
    if (res.combo >= 2) playSfx('combo');
    spawnPayFx(payPos, res.payout, res.combo, res.multiplier);
    const comboNote = res.combo >= 2 ? ` · COMBO x${res.combo} (tip x${res.multiplier})` : '';
    toast(`Lunas! +${rupiah(res.payout)} · skor +${res.score}${comboNote}`, 2200);
    persist();
    updateHud();
    checkFlow();
  }
}

function payAnchor(c: CustomerView): Vector3 {
  return new Vector3(c.group.position.x, c.height + 0.32, c.group.position.z);
}

function flashTag(id: number, cls: 'bad'): void {
  const tag = tagEls.get(id);
  if (!tag) return;
  tag.el.classList.remove(cls);
  void tag.el.offsetWidth;
  tag.el.classList.add(cls);
  window.setTimeout(() => tag.el.classList.remove(cls), 450);
}

/** Floating "+Rp… · COMBO!" above the served customer + a few coins flying to the wallet pill. */
function spawnPayFx(pos: { x: number; y: number; visible: boolean }, payout: number, combo: number, multiplier: number): void {
  if (!pos.visible) return;
  const x = pos.x;
  const y = pos.y;
  const txt = document.createElement('div');
  txt.className = 'float-pay';
  const multTxt = multiplier > 1 ? `x${combo} COMBO!` : '';
  txt.textContent = `+${rupiah(payout)}${multTxt ? ` · ${multTxt}` : ''}`;
  txt.style.left = `${x}px`;
  txt.style.top = `${y}px`;
  fxLayer.appendChild(txt);
  window.setTimeout(() => txt.remove(), 1250);
  const mr = hMoney.getBoundingClientRect();
  for (let i = 0; i < 3; i++) {
    const coin = document.createElement('span');
    coin.className = 'coin-fly';
    coin.style.left = `${x}px`;
    coin.style.top = `${y}px`;
    fxLayer.appendChild(coin);
    const dx = mr.left + mr.width / 2 - x + (i - 1) * 10;
    const dy = mr.top + mr.height / 2 - y;
    const anim = coin.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.6)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.45)`, opacity: 0 },
      ],
      { duration: 620, delay: i * 70, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' },
    );
    anim.onfinish = () => coin.remove();
    window.setTimeout(() => coin.remove(), 1200);
  }
  hMoney.classList.remove('pop');
  void hMoney.offsetWidth;
  hMoney.classList.add('pop');
}

function onTap(hit: TapHit | null): void {
  if (!running || overlayOpen || !hit) return;
  if (hit.type === 'product') {
    const sku = skuById(hit.id);
    if (!sku) return;
    if (!stockedSkus(state).some((s) => s.id === hit.id)) {
      toast('Rak belum muat barang ini — beli upgrade "Rak Lebih Luas"', 1900);
      haptic(20);
      return;
    }
    const target = serveTarget();
    const added = addToCart(cart, hit.id, target?.order ?? null, 3);
    if (!added.ok) {
      haptic(22);
      toast(added.reason === 'enough' ? `${sku.name} sudah cukup di keranjang` : 'Keranjang penuh (maks 3 barang)', 1400);
      return;
    }
    cart = added.cart;
    renderCart();
    haptic(10, 'light');
    playSfx('pick');
    toast(`+ ${sku.name}`, 900);
  } else {
    // tapping a customer only SELECTS the serve target (never submits directly)
    selectTarget(hit.id);
  }
}

camBtn.addEventListener('click', () => {
  if (!running || overlayOpen) return;
  venue.resetCamera();
});

// ---------------------------------------------------------------- boot + loop
function boot(): void {
  resize();
  venue.setStocked(stockedSkus(state).length);
  renderCart();
  updateHud();
  if (isGameOver(state)) {
    showGameOver();
  } else if (isDayComplete(state)) {
    showSummary();
  } else {
    showStart();
  }
  requestAnimationFrame(frame);
}

let lastT = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  const live = running && !overlayOpen;
  if (live) {
    state.clock += dt * clockRate(rush);
    clockAcc += dt;
    saveAcc += dt;
    const active = venue.customers.filter((c) => c.state !== 'leaving' || c.phase === 'pay').length;
    if (remainingSpawns > 0 && active < maxActiveCustomers(rush)) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) spawnCustomer();
    }
    if (shouldStartRush(rush, spawnedToday, remainingSpawns)) {
      startRush(rush);
      playSfx('rush');
      showRushBanner();
      refreshRushHud();
    }
    if (rush.active && tickRush(rush, dt) === 'ended') {
      refreshRushHud();
      updateHud();
    }
    const timedOut = venue.update(dt);
    for (const c of venue.customers) {
      if (c.state === 'waiting' && !enterNotified.has(c.id)) {
        enterNotified.add(c.id);
        playSfx('enter');
      }
    }
    for (const id of timedOut) {
      if (!running) break;
      handleTimeout(id);
    }
    if (running && isDayComplete(state) && venue.customers.length === 0) checkFlow();
    if (clockAcc >= 0.25) {
      clockAcc = 0;
      updateHud();
    }
    if (saveAcc >= 2.5) {
      saveAcc = 0;
      persist();
    }
  }
  // character animation always advances, with delta 0 while paused so poses freeze
  venue.animate(live ? dt : 0);
  updateTags();
  venue.render();
  requestAnimationFrame(frame);
}

pauseBtn.addEventListener('click', () => {
  if (!running || overlayOpen || paused) return;
  openPauseMenu();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    persist();
    autoPauseIfHidden();
  }
});
// Native background transitions via @capacitor/app (Android/iOS). On web the
// plugin falls back to visibilitychange, so only register it on native
// platforms to avoid double listeners; openPauseMenu() is idempotent anyway.
if (Capacitor.isNativePlatform()) {
  void App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) {
      persist();
      if (shouldAutoPause(running, overlayOpen, paused, true)) openPauseMenu();
    }
  });
}
window.addEventListener('beforeunload', persist);

// debug/testing hook: dev builds only (stripped from production bundle)
interface WarungDebug {
  state: GameState;
  cart: string[];
  running: boolean;
  overlayOpen: boolean;
  paused: boolean;
  tutorialStep: number;
  audio(): { contexts: number; states: string[]; pausedMedia: number };
  venue: typeof venue;
  productPositions(): { id: string; x: number; y: number; visible: boolean }[];
  customerPos(id: number): { x: number; y: number; visible: boolean } | null;
  rush(): { active: boolean; remaining: number; started: boolean };
  spawnedToday(): number;
  customerTypes(): Record<number, CustomerType>;
  spawnCustomer(type?: CustomerType): void;
}
if (import.meta.env.DEV) {
  (window as unknown as { __warung: WarungDebug }).__warung = {
    get state() { return state; },
    get cart() { return cart; },
    get running() { return running; },
    get overlayOpen() { return overlayOpen; },
    get paused() { return paused; },
    get tutorialStep() { return tutorialStep; },
    audio: audioGateState,
    venue,
    productPositions: () => venue.productScreenPositions(),
    rush: () => ({ ...rush }),
    spawnedToday: () => spawnedToday,
    customerTypes: () => Object.fromEntries(customerTypes),
    spawnCustomer: (type?: CustomerType) => spawnCustomer(type),
    customerPos: (id: number) => {
      const c = venue.customer(id);
      if (!c) return null;
      tmpV.set(c.group.position.x, 0.9, c.group.position.z);
      return venue.project(tmpV);
    },
  };
}

boot();
