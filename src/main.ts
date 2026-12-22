import { Vector3 } from 'three';
import './style.css';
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
  newGame,
  nextDay,
  patienceMax,
  patiencePenalty,
  remainingCustomers,
  rollOrder,
  rupiah,
  serveCart,
  skuById,
  stockedSkus,
  upgradeCost,
  writeSave,
  type GameState,
  type UpgradeId,
} from './core/game';

const app = document.getElementById('app')!;
app.innerHTML = `
  <canvas id="venue" aria-label="Interior Warung Madura 3D"></canvas>
  <div id="customer-tags" aria-hidden="true"></div>
  <div id="hud">
    <div>
      <div class="hud-top">
        <div class="pill day">Hari <b id="h-day">1</b></div>
        <div class="pill clock" id="h-clock">18:00</div>
        <div class="pill money" id="h-money">Rp0</div>
        <div class="pill hearts" id="h-hearts">❤❤❤</div>
        <div class="pill target" id="h-target">0/3</div>
      </div>
      <div class="hint" id="hint">Tap barang di rak → tap pelanggan untuk menyerahkan</div>
    </div>
    <div class="cart" id="cart"></div>
  </div>
  <div id="toast" class="toast" role="status"></div>
  <div id="overlay" class="overlay"></div>
`;

const canvas = document.getElementById('venue') as HTMLCanvasElement;
const overlayEl = document.getElementById('overlay') as HTMLDivElement;
const cartEl = document.getElementById('cart') as HTMLDivElement;
const tagsRoot = document.getElementById('customer-tags') as HTMLDivElement;
const toastEl = document.getElementById('toast') as HTMLDivElement;
const hDay = document.getElementById('h-day') as HTMLElement;
const hClock = document.getElementById('h-clock') as HTMLElement;
const hMoney = document.getElementById('h-money') as HTMLElement;
const hHearts = document.getElementById('h-hearts') as HTMLElement;
const hTarget = document.getElementById('h-target') as HTMLElement;

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
const storage = safeStorage();
let state: GameState = loadSave(storage, SAVE_KEY) ?? newGame();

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

function persist(): void {
  writeSave(storage, state, SAVE_KEY);
}

function toast(msg: string, ms = 2200): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms);
}

const venue = createVenue(canvas, (hit: TapHit | null) => onTap(hit));

function resize(): void {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  venue.resize(w, h);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => window.setTimeout(resize, 120));
window.visualViewport?.addEventListener('resize', resize);

// ---------------------------------------------------------------- HUD
function updateHud(): void {
  hDay.textContent = String(state.day);
  hClock.textContent = clockLabel(state.clock);
  hMoney.textContent = rupiah(state.money);
  hHearts.textContent = '❤'.repeat(state.hearts) + '♡'.repeat(Math.max(0, MAX_HEARTS - state.hearts));
  hTarget.textContent = `${state.servedToday + state.lostToday}/${state.dayCustomers}`;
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
    const name = skuById(id)?.name ?? id;
    return `<button class="cart-chip" data-cart="${i}" aria-label="Hapus ${name}">${name}</button>`;
  }).join('');
  const total = rupiah(cartTotal(cart, state));
  const target = serveTarget();
  const targetText = target ? target.order.map((id) => skuById(id)?.name ?? id).join(' + ') : '';
  lastServeSig = serveSignature();
  cartEl.innerHTML = `
    <div class="cart-items">${chips || '<span class="cart-empty">Keranjang kosong — tap barang di rak</span>'}</div>
    <div class="cart-foot">
      <span>Total <b>${total}</b></span>
      <button class="btn ghost" data-cart-act="clear" ${cart.length ? '' : 'disabled'}>Kosongkan</button>
      <button class="btn primary serve" data-cart-act="serve" ${cart.length ? '' : 'disabled'} title="${targetText ? 'Untuk pesanan ' + targetText : 'Pilih pelanggan'}"}>SERAHKAN${targetText ? ` → ${targetText}` : ''}</button>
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

// customer patience tags (sabar per pelanggan di HUD)
interface TagDom { el: HTMLDivElement; orderEl: HTMLElement; fill: HTMLElement; }
const tagEls = new Map<number, TagDom>();
const tmpV = new Vector3();
function updateTags(): void {
  const seen = new Set<number>();
  for (const c of venue.customers) {
    if (c.state !== 'waiting' || overlayOpen) continue;
    seen.add(c.id);
    let tag = tagEls.get(c.id);
    if (!tag) {
      const el = document.createElement('div');
      el.className = 'cust-tag';
      el.innerHTML = '<span class="ctag-kicker">PESANAN</span><b class="ctag-order"></b><span class="ctag-bar"><i class="fill"></i></span>';
      tagsRoot.appendChild(el);
      tag = {
        el,
        orderEl: el.querySelector('.ctag-order') as HTMLElement,
        fill: el.querySelector('.fill') as HTMLElement,
      };
      tagEls.set(c.id, tag);
    }
    const orderText = c.order.map((id) => skuById(id)?.name ?? id).join(' + ');
    if (tag.orderEl.textContent !== orderText) tag.orderEl.textContent = orderText;
    tmpV.set(c.group.position.x, venue.camera.aspect < 1 ? 1.9 : 1.6, c.group.position.z);
    const p = venue.project(tmpV);
    if (!p.visible) {
      tag.el.style.display = 'none';
      continue;
    }
    tag.el.style.display = 'flex';
    const half = Math.min(92, window.innerWidth / 2 - 6);
    const x = Math.max(half, Math.min(window.innerWidth - half, p.x));
    tag.el.style.left = `${x}px`;
    tag.el.style.top = `${p.y}px`;
    tag.el.style.transform = p.y > 104 ? 'translate(-50%, -100%)' : 'translate(-50%, 0)';
    const pct = Math.max(0, Math.min(1, c.patience / c.maxPatience));
    tag.fill.style.width = `${Math.round(pct * 100)}%`;
    tag.fill.classList.toggle('low', pct < 0.3);
    tag.fill.classList.toggle('mid', pct >= 0.3 && pct < 0.6);
  }
  for (const [id, tag] of [...tagEls]) {
    if (!seen.has(id)) {
      tag.el.remove();
      tagEls.delete(id);
    }
  }
  const sig = serveSignature();
  if (sig !== lastServeSig) renderCart();
}

// ---------------------------------------------------------------- overlay screens
function showOverlay(html: string): void {
  overlayOpen = true;
  overlayEl.innerHTML = html;
  overlayEl.classList.add('show');
}
function hideOverlay(): void {
  overlayOpen = false;
  overlayEl.classList.remove('show');
  overlayEl.innerHTML = '';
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
      <li>Sabar habis = pelanggan kabur, −1 hati. 3 hati habis = game over.</li>
      <li>Setelah semua pelanggan hari itu, belanja upgrade lalu buka hari berikutnya.</li>
    </ul>
    <button class="btn primary big" data-ov="start">${cont ? `LANJUTKAN HARI ${state.day} →` : 'MULAI JUALAN →'}</button>
    ${cont ? '<button class="btn ghost" data-ov="reset">Mulai ulang dari Hari 1</button>' : ''}
  </div>`);
}

function upgradeRows(): string {
  return UPGRADES.map((u) => {
    const lvl = state.upgrades[u.id] ?? 0;
    const maxed = lvl >= u.max;
    const cost = upgradeCost(u.id, lvl);
    const affordable = state.money >= cost;
    return `<button class="upg ${maxed ? '' : affordable ? '' : 'cant'}" data-upgrade="${u.id}" ${maxed ? 'disabled' : ''}>
      <span class="upg-info"><b>${u.name}<em>Lv ${lvl}/${u.max}</em></b><small>${u.desc}</small></span>
      <span class="upg-price">${maxed ? 'MAX' : rupiah(cost)}</span>
    </button>`;
  }).join('');
}

function summaryGridHtml(): string {
  return `
      <div><span>Pendapatan hari ini</span><b>${rupiah(state.earnedToday)}</b></div>
      <div><span>Pelanggan dilayani</span><b>${state.servedToday}/${state.dayCustomers}</b></div>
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
    <button class="btn primary big" data-ov="next-day">BUKA HARI ${state.day + 1} →</button>
  </div>`);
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
      <div><span>Pendapatan hari ini</span><b>${rupiah(state.earnedToday)}</b></div>
      <div><span>Uang di laci</span><b>${rupiah(state.money)}</b></div>
    </div>
    <button class="btn primary big" data-ov="restart">MULAI BARU →</button>
  </div>`);
}

overlayEl.addEventListener('click', (e) => {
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
    hideOverlay();
    startDay();
  } else if (act === 'reset') {
    state = newGame(state.bestDay);
    venue.setStocked(stockedSkus(state).length);
    persist();
    hideOverlay();
    startDay();
  } else if (act === 'next-day') {
    nextDay(state);
    persist();
    hideOverlay();
    startDay();
  } else if (act === 'restart') {
    state = newGame(Math.max(state.bestDay, state.day));
    venue.setStocked(stockedSkus(state).length);
    persist();
    hideOverlay();
    startDay();
  }
});

// ---------------------------------------------------------------- day flow
function startDay(): void {
  venue.clearCustomers();
  cart = [];
  serveTargetId = null;
  remainingSpawns = remainingCustomers(state);
  spawnTimer = 0.6;
  nextCustomerId = 1;
  running = true;
  renderCart();
  updateHud();
}

function spawnCustomer(): void {
  if (remainingSpawns <= 0) return;
  const active = venue.customers.filter((c) => c.state !== 'leaving').length;
  if (active >= 2) return;
  const order = rollOrder(rng, state);
  venue.addCustomer(nextCustomerId++, order, patienceMax(state));
  remainingSpawns -= 1;
  spawnTimer = 1.5;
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
    return;
  }
  const res = serveCart(state, cart, view.order);
  if (res.ok) {
    venue.serveCustomer(customerId);
    if (serveTargetId === customerId) serveTargetId = null;
    cart = [];
    renderCart();
    toast(`Lunas! +${rupiah(res.payout)} (termasuk tip ${rupiah(res.tip)})`, 2000);
    persist();
    updateHud();
    checkFlow();
  } else {
    cart = [];
    renderCart();
    const expired = venue.hitPatience(customerId, patiencePenalty(state));
    toast('Pesanan tidak cocok — sabar pelanggan turun!', 1900);
    persist();
    if (expired) handleTimeout(customerId);
  }
}

function onTap(hit: TapHit | null): void {
  if (!running || overlayOpen || !hit) return;
  if (hit.type === 'product') {
    const sku = skuById(hit.id);
    if (!sku) return;
    if (!stockedSkus(state).some((s) => s.id === hit.id)) {
      toast('Rak belum muat barang ini — beli upgrade "Rak Lebih Luas"', 1900);
      return;
    }
    if (cart.length >= 3) {
      toast('Keranjang penuh (maks 3 barang)', 1400);
      return;
    }
    cart.push(hit.id);
    renderCart();
    toast(`+ ${sku.name}`, 900);
  } else {
    serveTargetId = hit.id; // SERAHKAN now points at the customer that was tapped
    submitTo(hit.id);
  }
}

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
  if (running && !overlayOpen) {
    state.clock += dt;
    clockAcc += dt;
    saveAcc += dt;
    const active = venue.customers.filter((c) => c.state !== 'leaving').length;
    if (remainingSpawns > 0 && active < 2) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) spawnCustomer();
    }
    const timedOut = venue.update(dt);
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
  updateTags();
  venue.render();
  requestAnimationFrame(frame);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') persist();
});
window.addEventListener('beforeunload', persist);

// debug/testing hook: dev builds only (stripped from production bundle)
interface WarungDebug {
  state: GameState;
  cart: string[];
  running: boolean;
  overlayOpen: boolean;
  venue: typeof venue;
  productPositions(): { id: string; x: number; y: number; visible: boolean }[];
  customerPos(id: number): { x: number; y: number; visible: boolean } | null;
}
if (import.meta.env.DEV) {
  (window as unknown as { __warung: WarungDebug }).__warung = {
    get state() { return state; },
    get cart() { return cart; },
    get running() { return running; },
    get overlayOpen() { return overlayOpen; },
    venue,
    productPositions: () => venue.productScreenPositions(),
    customerPos: (id: number) => {
      const c = venue.customer(id);
      if (!c) return null;
      tmpV.set(c.group.position.x, 0.9, c.group.position.z);
      return venue.project(tmpV);
    },
  };
}

boot();
