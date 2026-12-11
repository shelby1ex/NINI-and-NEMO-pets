/* Nemo & Nini — desktop pets.
 *
 * Two companions live on the real Windows desktop. They wander, sit, nap,
 * get petted, eat treats, chase a butterfly and take care of each other.
 *
 * They never speak: every feeling is a tilt, a hop, the eyes, a heart.
 * When a real window or the Start menu covers them, they quietly slip behind
 * it instead of floating on top of everything. The island (the little pill at
 * the top) folds away, and can hold both of them for a while.
 *
 * This page is the whole front end of the Tauri overlay: the Rust side makes
 * the window transparent, always-on-top and click-through, streams the real
 * taskbar height, windows and cursor, and exposes `set_click_through`.
 */
import { Bot, Snd, NOW, clamp, lerp, E } from "./character.js";
import { check as checkUpdate } from "@tauri-apps/plugin-updater";
import { relaunch as relaunchApp } from "@tauri-apps/plugin-process";

const TAU = window.__TAURI__ || null;

/* ── geometry ─────────────────────────────────────────────────────────────
 * A sprite canvas is `SIZE` wide and `SIZE * AH` tall. The character's feet sit
 * FOOT px below its top (the geometry of the renderer, shape "soft", ah 1.6),
 * which is what lets us stand them exactly on the taskbar. */
const SIZE = 76;
const AH = 1.6;
const FOOT = 87;                     // sprite top → feet
const BODY = 67;                     // sprite top → body centre, for hit-testing
const HIT_RX = 45;
const HIT_RY = 63;
const SPRITE_H = SIZE * AH;          // 121.6
const MARGIN = 40;                   // keep them off the screen edges
const GRAV = 2400;
const WALK = 54;                     // px/s
const RUN = 165;
const TROT = 112;
const ACC = 520;
/* The renderer draws a soft body whose top sits ~44 px above the feet (measured
   from its own geometry: R = SIZE * .3, ry = R * .88, feet at FOOT). Using that
   real number makes Nini rest on Nemo's head instead of hovering above it. */
const HEAD_REST = 44;

let W = window.innerWidth;
let H = window.innerHeight;
let taskbar = 0;                     // real taskbar height, CSS px (0 = none)
const groundY = () => H - taskbar - 2;

const cursor = { x: W / 2, y: H / 2 };
let wins = [];                       // window tops they can perch on
let allWins = [];                    // every real window, for hiding behind
let startOpen = false;               // the Start menu / search flyout is up

/* ── state ────────────────────────────────────────────────────────────── */
const KEY = "nemo-nini.pets.v1";
let sleeping = false;
let introDone = false;
let islandMini = false;
let awayHours = 0;
let lastInteract = NOW();

let toy = null;                      // { x, y, ax, el, t0, until }
let callX = 0, callUntil = 0;
let ball = null;                     // { x, y, vx, vy, el, held, t0 }
let dot = null;                      // { x, y, el, t0, until }
let brushing = false;                // brush follows the cursor
let duo = null;                      // { phase, t0, until, midX, auto }
let nextDuo = NOW() + 75_000;        // when the two may play on their own
let nextTrick = NOW() + 38_000;      // when one of them shows off on its own

let held = null;                     // { kind, el, t } — treat in your hand
let treatFly = null;                 // a treat arcing into a pet's mouth
let treatTilt = 0;                   // swing of the held treat
let kiss = null;                     // { phase, t0, auto, bump }
let ride = null;                     // { phase, t0, until, auto }
let cuddle = null;                   // { phase, side, t0 }
let nextKiss = NOW() + 60_000;
let nextRide = NOW() + 120_000;

const nemo = makePet("nemo");
const nini = makePet("nini");
const PETS = [nemo, nini];

const dock = document.getElementById("dock");
const hint = document.getElementById("hint");
const perchEl = document.getElementById("perch");
const brushEl = document.getElementById("brush");
const treatsEl = document.getElementById("treats");
const cookieEl = document.getElementById("cookie");
const updEl = document.getElementById("upd");
const foldEl = document.getElementById("fold");
const slotEls = {
  nemo: document.getElementById("slot-nemo"),
  nini: document.getElementById("slot-nini"),
};
const wardrobeEl = document.getElementById("wardrobe");
const wdBodyEl = document.getElementById("wd-body");
const wdTabs = wardrobeEl ? [...wardrobeEl.querySelectorAll("[data-look-tab]")] : [];

/* ── looks: the wardrobe ───────────────────────────────────────────────
 * Roblox-style dress-up, one profile per pet. Every field is optional and a
 * blank colour means "their own": Nemo keeps his white-grey coat and Nini her
 * pink one, and Nini keeps her little cat smile. */
const LOOK_DEFAULTS = {
  nemo: { fur: "", pattern: "plain", clothes: "none", cloth: "", eyes: "natural", eyeInk: "", mouth: "none", hat: "none", hatCol: "", neck: "none", neckCol: "" },
  nini: { fur: "", pattern: "plain", clothes: "none", cloth: "", eyes: "natural", eyeInk: "", mouth: "cat", hat: "none", hatCol: "", neck: "none", neckCol: "" },
};
const looks = {
  nemo: { ...LOOK_DEFAULTS.nemo },
  nini: { ...LOOK_DEFAULTS.nini },
};
const LOOK_VALUES = {
  pattern: ["plain", "spots", "stripes", "heart"],
  clothes: ["none", "tee", "hoodie", "dress", "vest", "pjs"],
  eyes: ["natural", "sparkle", "big", "sleepy", "happy", "dot"],
  mouth: ["none", "smile", "cat", "open", "tongue", "tiny"],
  hat: ["none", "beanie", "crown", "flower", "bow"],
  neck: ["none", "collar", "scarf", "bowtie", "bell"],
};
const LOOK_COLS = ["fur", "cloth", "eyeInk", "hatCol", "neckCol"];
const HEX = /^#[0-9a-f]{6}$/i;

let wardrobeOpen = false;
let wardrobeTab = "nemo";
let previewBot = null;

function cleanLook(id, src) {
  const dst = { ...LOOK_DEFAULTS[id] };
  if (!src || typeof src !== "object") return dst;
  for (const k of Object.keys(dst)) {
    const v = src[k];
    if (typeof v !== "string") continue;
    if (LOOK_COLS.includes(k)) { if (v === "" || HEX.test(v)) dst[k] = v; }
    else if (LOOK_VALUES[k] && LOOK_VALUES[k].includes(v)) dst[k] = v;
  }
  return dst;
}

function applyLook(id) {
  const p = id === "nemo" ? nemo : nini;
  if (!p) return;
  p.bot.setLook(looks[id]);
  if (wardrobeOpen && previewBot && wardrobeTab === id) previewBot.setLook(looks[id]);
}

/* ── wardrobe panel ──────────────────────────────────────────────────── */
const FUR_COLS = ["", "#FFF3E2", "#FFFFFF", "#F2C9A0", "#D89A6A", "#8C5A3C", "#B9C2D0", "#6F7783", "#4A4A55", "#FFB6C1", "#A9C9FF", "#A8E6CF"];
const CLOTH_COLS = ["", "#FF6B6B", "#FFA94D", "#FFD166", "#34D399", "#4DD0E1", "#4C8DFF", "#B794F6", "#FF8FAB", "#52596B", "#F5F3EE"];
const INK_COLS = ["", "#3B2E2A", "#2E2E38", "#5B3A29", "#3D6FD1", "#3F8F5A", "#C2587F"];
const HAT_COLS = ["", "#FF8FAB", "#FFC94D", "#B794F6", "#4C8DFF", "#34D399", "#FF6B6B", "#F5F3EE"];
const NECK_COLS = ["", "#FF6B81", "#FFC94D", "#B794F6", "#4C8DFF", "#34D399", "#F5F3EE"];
const LOOK_CHOICES = [
  ["pattern", "Pattern", [["plain", "Plain"], ["spots", "Spots"], ["stripes", "Stripes"], ["heart", "Hearts"]]],
  ["clothes", "Outfit", [["none", "None"], ["tee", "Tee"], ["hoodie", "Hoodie"], ["dress", "Dress"], ["vest", "Vest"], ["pjs", "PJs"]]],
  ["eyes", "Eyes", [["natural", "Natural"], ["sparkle", "Sparkle"], ["big", "Big"], ["sleepy", "Sleepy"], ["happy", "Happy"], ["dot", "Dot"]]],
  ["mouth", "Mouth", [["none", "None"], ["smile", "Smile"], ["cat", "Cat"], ["open", "Open"], ["tongue", "Tongue"], ["tiny", "Tiny"]]],
  ["hat", "Hat", [["none", "None"], ["beanie", "Beanie"], ["crown", "Crown"], ["flower", "Flower"], ["bow", "Bow"]]],
  ["neck", "Neck", [["none", "None"], ["collar", "Collar"], ["scarf", "Scarf"], ["bowtie", "Bow tie"], ["bell", "Bell"]]],
];

function swatches(kind, cols, cur) {
  return `<div class="wd-sw">${cols.map((c) => {
    const on = c === cur ? " on" : "";
    const auto = c ? "" : " auto";
    const style = c ? ` style="background:${c}"` : "";
    const title = c || "Their own";
    return `<button type="button" class="swatch${on}${auto}" data-look="${kind}" data-value="${c}" title="${title}"${style}></button>`;
  }).join("")}</div>`;
}

function chips(kind, opts, cur) {
  return `<div class="wd-chips">${opts.map(([v, label]) =>
    `<button type="button" data-look="${kind}" data-value="${v}" class="${v === cur ? "on" : ""}">${label}</button>`,
  ).join("")}</div>`;
}

function renderWardrobe() {
  if (!wdBodyEl) return;
  for (const b of wdTabs) {
    const on = b.dataset.lookTab === wardrobeTab;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  }
  const st = looks[wardrobeTab];
  const choice = Object.fromEntries(LOOK_CHOICES.map(([k]) => [k, LOOK_CHOICES.find((q) => q[0] === k)[2]]));
  let html = "";
  html += `<section class="wd-sec"><h4>Fur colour</h4>${swatches("fur", FUR_COLS, st.fur)}</section>`;
  html += `<section class="wd-sec"><h4>${LOOK_CHOICES[0][1]}</h4>${chips("pattern", choice.pattern, st.pattern)}</section>`;
  html += `<section class="wd-sec"><h4>${LOOK_CHOICES[1][1]}</h4>${chips("clothes", choice.clothes, st.clothes)}</section>`;
  html += `<section class="wd-sec"><h4>Outfit colour</h4>${swatches("cloth", CLOTH_COLS, st.cloth)}</section>`;
  html += `<section class="wd-sec"><h4>${LOOK_CHOICES[2][1]}</h4>${chips("eyes", choice.eyes, st.eyes)}</section>`;
  html += `<section class="wd-sec"><h4>Eye colour</h4>${swatches("eyeInk", INK_COLS, st.eyeInk)}</section>`;
  html += `<section class="wd-sec"><h4>${LOOK_CHOICES[3][1]}</h4>${chips("mouth", choice.mouth, st.mouth)}</section>`;
  html += `<section class="wd-sec"><h4>${LOOK_CHOICES[4][1]}</h4>${chips("hat", choice.hat, st.hat)}</section>`;
  html += `<section class="wd-sec"><h4>Hat colour</h4>${swatches("hatCol", HAT_COLS, st.hatCol)}</section>`;
  html += `<section class="wd-sec"><h4>${LOOK_CHOICES[5][1]}</h4>${chips("neck", choice.neck, st.neck)}</section>`;
  html += `<section class="wd-sec"><h4>Neck colour</h4>${swatches("neckCol", NECK_COLS, st.neckCol)}</section>`;
  wdBodyEl.innerHTML = html;
  if (previewBot) {
    previewBot.piste = wardrobeTab;
    previewBot.setLook(st);
  }
}

function markLook() {
  if (!wdBodyEl) return;
  const st = looks[wardrobeTab];
  wdBodyEl.querySelectorAll("[data-look]").forEach((b) => {
    b.classList.toggle("on", st[b.dataset.look] === b.dataset.value);
  });
}

function ensurePreview() {
  if (previewBot) return;
  const canvas = document.getElementById("c-preview");
  if (!canvas) return;
  previewBot = new Bot(canvas, { size: 132, ah: 1.34, piste: wardrobeTab });
  previewBot.s.face = 1; previewBot.tg.face = 1;
  previewBot.s.sit = 0; previewBot.tg.sit = 0;
  previewBot.setLook(looks[wardrobeTab]);
}

function openWardrobe(tab) {
  if (tab === "nemo" || tab === "nini") wardrobeTab = tab;
  if (islandMini) setIslandMini(false, true);
  wakeAll();
  stopAllActivities();
  toggleTreats(false);
  wardrobeOpen = true;
  if (wardrobeEl) {
    wardrobeEl.classList.add("on");
    wardrobeEl.setAttribute("aria-hidden", "false");
  }
  hint.classList.remove("on");
  ensurePreview();
  renderWardrobe();
  paintDock();
  report(true);
  Snd.play("open");
}

function closeWardrobe(silent) {
  if (!wardrobeOpen) return;
  wardrobeOpen = false;
  if (wardrobeEl) {
    wardrobeEl.classList.remove("on");
    wardrobeEl.setAttribute("aria-hidden", "true");
  }
  paintDock();
  report(true);
  if (!silent) Snd.play("close");
}

function resetLook(id) {
  looks[id] = { ...LOOK_DEFAULTS[id] };
  applyLook(id);
  markLook();
  save();
  Snd.play("blip");
}

const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

function randomLook(id) {
  const st = looks[id];
  st.fur = pickOne(FUR_COLS);
  st.pattern = pickOne(LOOK_VALUES.pattern);
  st.clothes = pickOne(LOOK_VALUES.clothes.filter((v) => v !== "none"));
  st.cloth = pickOne(CLOTH_COLS.filter(Boolean));
  st.eyes = pickOne(LOOK_VALUES.eyes);
  st.eyeInk = pickOne(INK_COLS);
  st.mouth = pickOne(LOOK_VALUES.mouth);
  st.hat = pickOne(LOOK_VALUES.hat);
  st.hatCol = pickOne(HAT_COLS.filter(Boolean));
  st.neck = pickOne(LOOK_VALUES.neck);
  st.neckCol = pickOne(NECK_COLS.filter(Boolean));
  applyLook(id);
  markLook();
  save();
  Snd.play("blip");
  if (previewBot) previewBot.emote("happy", 900, true);
}


function makePet(id) {
  const el = document.getElementById("p-" + id);
  const canvas = document.getElementById("c-" + id);
  const bot = new Bot(canvas, { size: SIZE, ah: AH, piste: id });
  bot.s.legs = 1; bot.tg.legs = 1;
  const face = id === "nemo" ? 1 : -1;
  bot.s.face = face; bot.tg.face = face;

  const p = {
    id, el, bot,
    tagEl: document.getElementById("tag-" + id),
    shadow: document.getElementById("sh-" + id),
    x: 0, vx: 0, face,
    gait: 0, walk: 0,
    goalX: 0, nextWander: 0, pauseUntil: 0, idleSince: NOW(),
    feetY: 0, floorY: 0, winId: null, vy: 0, hopY: 0, hopV: 0,
    asleep: false, carried: false, home: false, riding: false, hidden: false,
    petUntil: 0, lastHeart: 0, happyT: 0, boopAt: 0,
    nextHop: 0, called: false,
    trick: 0, hasBall: false, duoMeet: false, nextNuzzle: 0, lastBrush: 0,
    gazeX: 0, gazeY: 0, nextGaze: 0,
    mood: 0.82, filled: -1,
  };
  p.tagEl.querySelector(".nm").textContent = id === "nemo" ? "Nemo" : "Nini";
  return p;
}

/* ── what a pet is standing on ─────────────────────────────────────────
 * The taskbar, or the top edge of a real window (title bar). Windows come from
 * the Rust bridge; a window that moves drags its pet with it, and a window that
 * closes drops the pet back to the taskbar. */
function supportOf(p) {
  if (p.winId == null) return { y: groundY(), x0: MARGIN, x1: W - MARGIN };
  const win = wins.find((w) => w.id === p.winId);
  if (!win) {
    p.winId = null;
    return { y: groundY(), x0: MARGIN, x1: W - MARGIN };
  }
  const pad = Math.min(30, win.w * 0.2);
  let x0 = Math.max(MARGIN, win.x + pad);
  let x1 = Math.min(W - MARGIN, win.x + win.w - pad);
  if (x1 <= x0) x0 = x1 = clamp(win.x + win.w / 2, MARGIN, W - MARGIN);
  return { y: win.y + 1, x0, x1, win };
}

/* The window whose title bar the pet's feet are hovering over, if any. */
function perchAt(x, feet) {
  let best = null;
  for (const w of wins) {
    if (x < w.x + 6 || x > w.x + w.w - 6) continue;
    if (feet < w.y - 80 || feet > w.y + 90) continue;
    if (!best || w.z < best.z) best = w;
  }
  return best;
}

/* A soft pink line on the title bar the carried pet would land on. */
function updatePerch() {
  const p = PETS.find((q) => q.carried);
  const w = p ? perchAt(p.x, p.feetY) : null;
  if (!w) { perchEl.classList.remove("on"); return; }
  perchEl.style.width = Math.max(24, w.w - 12).toFixed(1) + "px";
  perchEl.style.transform =
    `translate3d(${(w.x + 6).toFixed(1)}px,${(w.y - 2).toFixed(1)}px,0)`;
  perchEl.classList.add("on");
}

/* ── who is really visible ─────────────────────────────────────────────
 * The overlay is always on top, so "behind a window" has to be an illusion:
 * a pet whose body is inside a real window rectangle fades out and stops
 * taking clicks. Hovering/dragging/calling brings it forward for the moment. */
function coveredAt(x, y) {
  if (startOpen) return true;
  for (const w of allWins) {
    if (x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h) return true;
  }
  return false;
}

function nearDock() {
  const r = dock.getBoundingClientRect();
  return cursor.x > r.left - 34 && cursor.x < r.right + 34 &&
    cursor.y > r.top - 8 && cursor.y < r.bottom + 30;
}

function dockVisible() {
  if (startOpen) return false;
  if (wardrobeOpen) return true;
  if (updating || updReady || treatsEl.classList.contains("on")) return true;
  if (nearDock()) return true;
  const r = dock.getBoundingClientRect();
  return !coveredAt((r.left + r.right) / 2, (r.top + r.bottom) / 2);
}

function petVisible(p, now) {
  if (p.home) return false;
  if (startOpen) return false;
  if (wardrobeOpen) return true;
  if (p.carried || p.riding || held || p.trick || now < p.petUntil || now < callUntil) return true;
  if (kiss || ride || cuddle) return true;
  const top = p.feetY - FOOT - p.hopY;
  return !coveredAt(p.x, top + BODY);
}

/* ── persistence ──────────────────────────────────────────────────────── */
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      mood: { nemo: nemo.mood, nini: nini.mood },
      sleeping,
      islandMini,
      home: { nemo: nemo.home, nini: nini.home },
      look: { nemo: { ...looks.nemo }, nini: { ...looks.nini } },
      seenIntro: introDone,
      lastSeen: Date.now(),
    }));
  } catch (_) { /* private mode / no storage */ }
}

function load() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (_) {}
  const m = s.mood || {};
  nemo.mood = clamp(typeof m.nemo === "number" ? m.nemo : 0.82, 0, 1);
  nini.mood = clamp(typeof m.nini === "number" ? m.nini : 0.82, 0, 1);
  if (typeof s.lastSeen === "number") {
    // Gentle: a night away costs a little affection, never a broken heart.
    awayHours = Math.max(0, (Date.now() - s.lastSeen) / 3_600_000);
    const drop = Math.min(0.28, awayHours * 0.012);
    nemo.mood = clamp(nemo.mood - drop, 0.15, 1);
    nini.mood = clamp(nini.mood - drop, 0.15, 1);
  }
  islandMini = !!s.islandMini;
  const home = s.home || {};
  nemo.home = !!home.nemo;
  nini.home = !!home.nini;
  introDone = !!s.seenIntro;
  const savedLook = s.look || {};
  looks.nemo = cleanLook("nemo", savedLook.nemo);
  looks.nini = cleanLook("nini", savedLook.nini);
  for (const p of PETS) p.bot.setLook(looks[p.id]);
  if (s.sleeping) setTimeout(() => setSleeping(true, true), 60);
}

/* ── wake / sleep ───────────────────────────────────────────────────────
 * Nini falls asleep first. Nemo notices, walks to her, nuzzles her to make
 * sure she is warm, then lies down beside her. Waking either one wakes both. */
function stopAllActivities() {
  if (toy) stopPlay(true);
  if (ball) stopBall(true);
  if (dot) stopChase(true);
  if (brushing) endBrush(true);
  if (duo) endDuo(true);
  if (held) cancelTreat(true);
  if (kiss) endKiss(true);
  if (ride) endRide(true);
  for (const p of PETS) { p.trick = 0; p.hasBall = false; }
}

function setSleeping(v, silent) {
  if (v === sleeping) return;
  if (v) {
    stopAllActivities();
    for (const p of PETS) {
      p.carried = false;
      p.winId = null;
      p.vx = 0;
      p.vy = 0;
      p.hopY = 0;
      p.petUntil = 0;
      p.trick = 0;
    }
    sleeping = true;
    if (!nemo.home && !nini.home) {
      nini.asleep = true;
      nini.bot.setState("sleeping");
      nini.bot.tg.asleep = 1;
      nemo.asleep = false;
      nemo.bot.setState("idle");
      nemo.bot.tg.asleep = 0;
      cuddle = { phase: "walk", side: nini.x < W / 2 ? 1 : -1, t0: NOW() };
    } else {
      cuddle = null;
      for (const p of PETS) {
        p.asleep = true;
        p.bot.setState("sleeping");
        p.bot.tg.asleep = 1;
      }
    }
  } else {
    cuddle = null;
    for (const p of PETS) {
      p.asleep = false;
      p.bot.setState("idle");
      p.bot.tg.asleep = 0;
      p.bot.look.x = 0;
      p.bot.look.y = -0.15;
    }
    sleeping = false;
  }
  paintDock();
  save();
  if (!silent) Snd.play(v ? "yawn" : "greet");
}

function wakeAll() { if (sleeping) setSleeping(false); }

function wakePet(p) {
  if (cuddle) { setSleeping(false); return; }
  if (!p.asleep) return;
  p.asleep = false;
  p.bot.setState("idle");
  p.bot.tg.asleep = 0;
  p.bot.look.x = 0; p.bot.look.y = -0.2;
  sleeping = PETS.every(q => q.asleep);
  paintDock();
  Snd.play("peek");
}

/* ── petting & booping ───────────────────────────────────────────────── */
function petStart(p) {
  lastInteract = NOW();
  wakePet(p);
  p.petUntil = NOW() + 1000;
  p.bot.tg.sit = 0;
  if (NOW() > p.happyT) {
    p.happyT = NOW() + 900;
    p.bot.emote("love", 1400, true);
    p.bot.emit("heart", 2);
    Snd.play("love");
    p.mood = clamp(p.mood + 0.035, 0, 1);
  }
}

function petTick(p, now) {
  if (now < p.lastHeart) return;
  p.lastHeart = now + 480 + Math.random() * 260;
  p.bot.emote("love", 1500, true);
  p.bot.emit("heart", 2);
  p.bot.anim("blush", [[1, 200, E.out], [1, 620, E.lin], [0, 420, E.inOut]]);
  if (Math.random() < 0.4) {
    const a = Math.random() < 0.5 ? 1 : -1;
    p.bot.anim("tilt", [[0.09 * a, 150, E.out], [-0.07 * a, 150, E.inOut], [0, 240, E.back]]);
  }
  Snd.play("purr");
  p.mood = clamp(p.mood + 0.012, 0, 1);
}

/* A quick double tap on the nose: a surprised little hop. */
function boop(p) {
  lastInteract = NOW();
  wakePet(p);
  p.bot.emote("surprised", 900, true);
  p.bot.anim("sy", [[0.82, 70, E.out], [1.09, 140, E.out], [1, 180, E.inOut]]);
  p.bot.anim("sx", [[1.13, 70, E.out], [0.96, 140, E.out], [1, 180, E.inOut]]);
  p.bot.emit("spark", 3);
  p.hopV = 250;
  p.mood = clamp(p.mood + 0.03, 0, 1);
  Snd.play("pop");
  Snd.play("peek");
  paintDock();
}

/* ── treats, held in your hand ────────────────────────────────────────── */
const TREATS = {
  cookie:     { name: "cookie",     mood: 0.16 },
  donut:      { name: "donut",      mood: 0.20 },
  strawberry: { name: "strawberry", mood: 0.22 },
};
const FAVE = { nemo: "cookie", nini: "strawberry" };

/* Only one game runs at a time: starting something new puts the rest away. */
function clearActivities(except) {
  if (except !== "play" && toy) stopPlay(true);
  if (except !== "food" && held) cancelTreat(true);
  if (except !== "ball" && ball) stopBall(true);
  if (except !== "chase" && dot) stopChase(true);
  if (except !== "brush" && brushing) endBrush(true);
  if (except !== "duo" && duo) endDuo(true);
  if (except !== "kiss" && kiss) endKiss(true);
  if (except !== "ride" && ride) endRide(true);
  if (except !== "trick") for (const p of PETS) p.trick = 0;
}

function placeTreat() {
  if (!held) return;
  held.el.style.transform =
    `translate3d(${cursor.x.toFixed(2)}px,${(cursor.y - 8).toFixed(2)}px,0) translate(-50%,-100%) rotate(${treatTilt.toFixed(2)}deg)`;
}

/* The treat is held, not glued: it follows the cursor exactly (the bridge now
   reports it at 125 Hz) but swings a little with your hand. */
function tickTreat(dt) {
  if (!held) return;
  const travel = cursor.x - (held.px ?? cursor.x);
  held.px = cursor.x;
  const target = clamp(travel * 0.55, -13, 13);
  treatTilt = lerp(treatTilt, target, 1 - Math.pow(0.0001, dt));
  placeTreat();
}

function holdTreat(kind) {
  lastInteract = NOW();
  wakeAll();
  clearActivities("food");
  const k = kind in TREATS ? kind : "cookie";
  if (held) cancelTreat(true);
  if (treatFly) { treatFly.el.hidden = true; treatFly = null; }
  cookieEl.dataset.kind = k;
  cookieEl.hidden = false;
  cookieEl.classList.remove("eaten", "occluded");
  cookieEl.classList.add("held");
  held = { kind: k, el: cookieEl, t: NOW(), px: cursor.x };
  treatTilt = 0;
  placeTreat();
  document.body.classList.add("holding");
  Snd.play("blip");
  Snd.play("peek");
  paintDock();
}

function cancelTreat(silent) {
  if (!held) return;
  const el = held.el;
  held = null;
  document.body.classList.remove("holding");
  el.classList.remove("held");
  el.classList.add("eaten");
  setTimeout(() => { el.hidden = true; el.classList.remove("eaten"); }, 380);
  for (const p of PETS) p.el.classList.remove("want");
  if (!silent) Snd.play("blip");
  paintDock();
}

/* A click is a bite: the treat arcs from your hand to the pet's mouth, then the
   pet squashes and the hearts arrive. */
function giveTreat(p) {
  if (!held) return;
  const kind = held.kind;
  const el = held.el;
  held = null;
  document.body.classList.remove("holding");
  el.classList.remove("held");
  for (const q of PETS) q.el.classList.remove("want");
  wakePet(p);
  const top = p.feetY - FOOT - p.hopY;
  treatFly = {
    el, pet: p, kind,
    x0: cursor.x, y0: cursor.y - 8,
    x1: p.x + p.face * 10, y1: top + BODY + 4,
    t0: NOW(), dur: 280,
  };
  Snd.play("blip");
  paintDock();
}

function eatTreat(p, kind) {
  const fav = FAVE[p.id] === kind;
  p.bot.squash();
  p.bot.emote(fav ? "love" : "happy", 1900, true);
  p.bot.emit("heart", fav ? 6 : 4);
  p.bot.emit("spark", 3);
  p.mood = clamp(p.mood + (TREATS[kind]?.mood || 0.16) * (fav ? 1.4 : 1), 0, 1);
  Snd.play("gulp");
  if (fav) Snd.play("love");
  const other = p === nemo ? nini : nemo;
  other.bot.emote("surprised", 850, true);
  if (!other.asleep) other.bot.emit("heart", 1);
  save();
  paintDock();
}

function refreshTreatTarget() {
  for (const p of PETS) {
    let want = false;
    if (held && !p.home) {
      const top = p.feetY - FOOT - p.hopY;
      const nx = (cursor.x - p.x) / (HIT_RX + 8);
      const ny = (cursor.y - (top + BODY)) / (HIT_RY + 8);
      want = nx * nx + ny * ny <= 1;
    }
    p.el.classList.toggle("want", want);
  }
}

/* ── playing ──────────────────────────────────────────────────────────── */
function startPlay() {
  lastInteract = NOW();
  wakeAll();
  releaseHome();
  if (toy) { stopPlay(); return; }
  clearActivities("play");
  const el = document.getElementById("toy");
  el.hidden = false;
  toy = {
    x: clamp(cursor.x, MARGIN, W - MARGIN), y: groundY() - 160,
    ax: clamp(cursor.x, 200, W - 200), el, t0: NOW(), until: NOW() + 20_000,
  };
  toy.x = toy.ax;
  for (const p of PETS) { p.called = false; p.winId = null; }
  Snd.play("greet");
  paintDock();
}

function stopPlay(silent) {
  if (!toy) return;
  toy.el.hidden = true;
  toy = null;
  if (!silent) {
    for (const p of PETS) {
      if (p.home) continue;
      p.bot.emote("happy", 1400, true);
      p.bot.emit("heart", 2);
      p.mood = clamp(p.mood + 0.06, 0, 1);
    }
    Snd.play("love");
    save();
  }
  paintDock();
}

/* ── fetch the ball ───────────────────────────────────────────────────── */
function throwBall() {
  lastInteract = NOW();
  wakeAll();
  releaseHome();
  if (ball) { stopBall(false); return; }
  clearActivities("ball");
  for (const p of PETS) { p.winId = null; p.called = false; p.hasBall = false; }

  const x = clamp(cursor.x, MARGIN + 30, W - MARGIN - 30);
  const y = clamp(cursor.y, 220, groundY() - 130);
  const el = document.getElementById("ball");
  el.hidden = false;
  ball = {
    x, y,
    vx: (Math.random() < 0.5 ? -1 : 1) * (170 + Math.random() * 90),
    vy: -80 - Math.random() * 120,
    el, held: null, t0: NOW(), sq: 0, rot: 0,
  };
  Snd.play("pop");
  paintDock();
}

function stopBall(silent) {
  if (!ball) return;
  ball.el.hidden = true;
  ball = null;
  for (const p of PETS) p.hasBall = false;
  if (!silent) Snd.play("blip");
  paintDock();
}

function grabBall(p) {
  if (!ball) return;
  ball.held = p;
  p.hasBall = true;
  p.bot.emote("surprised", 850, true);
  Snd.play("peek");
  const other = p === nemo ? nini : nemo;
  if (!other.home) other.bot.emote("happy", 900, true);
}

function deliverBall(p) {
  if (!ball) return;
  const el = ball.el;
  ball = null;
  p.hasBall = false;
  el.hidden = true;
  p.bot.emote("proud", 1600, true);
  p.bot.emit("heart", 3);
  p.bot.emit("spark", 2);
  p.mood = clamp(p.mood + 0.1, 0, 1);
  Snd.play("finish");
  paintDock();
}

/* ── brush & groom ────────────────────────────────────────────────────── */
function toggleBrush() {
  lastInteract = NOW();
  wakeAll();
  if (brushing) { endBrush(false); return; }
  clearActivities("brush");
  brushing = true;
  brushEl.hidden = false;
  brushEl.classList.add("on");
  Snd.play("peek");
  paintDock();
}

function endBrush(silent) {
  if (!brushing) return;
  brushing = false;
  brushEl.classList.remove("on");
  brushEl.hidden = true;
  if (!silent) Snd.play("blip");
  paintDock();
}

function brushTick(p, now) {
  if (now < p.lastBrush) return;
  p.lastBrush = now + 520 + Math.random() * 320;
  p.petUntil = now + 700;                 // stand still and enjoy it
  p.bot.emote("love", 1400, true);
  p.bot.emit("spark", 2);
  p.bot.emit("heart", 1);
  p.mood = clamp(p.mood + 0.008, 0, 1);
  Snd.play("purr");
}

/* ── chase the laser dot ──────────────────────────────────────────────── */
function toggleChase() {
  lastInteract = NOW();
  wakeAll();
  releaseHome();
  if (dot) { stopChase(false); return; }
  clearActivities("chase");
  const el = document.getElementById("dot");
  el.hidden = false;
  dot = {
    x: clamp(cursor.x + 90, MARGIN, W - MARGIN),
    y: clamp(cursor.y, 110, groundY() - 40),
    el, t0: NOW(), until: NOW() + 20_000,
  };
  for (const p of PETS) { p.winId = null; p.called = false; }
  Snd.play("peek");
  paintDock();
}

function stopChase(silent) {
  if (!dot) return;
  dot.el.hidden = true;
  dot = null;
  if (!silent) Snd.play("blip");
  paintDock();
}

/* ── tricks ───────────────────────────────────────────────────────────── */
function doTrickFor(p) {
  if (!p || p.home || p.asleep || p.carried) return false;
  p.trick = { until: NOW() + 2700 };
  p.winId = null;
  p.vx = 0;
  p.bot.tg.sit = 0;
  const kind = Math.floor(Math.random() * 5);
  if (kind === 0) {
    p.bot.roll(1250, 1);
    p.bot.emote("proud", 1700, true);
  } else if (kind === 1) {
    p.bot.anim("tilt", [[0.16, 180, E.out], [-0.16, 260, E.inOut], [0.16, 260, E.inOut], [0, 240, E.inOut]]);
    p.bot.anim("sy", [[0.9, 160, E.out], [1.08, 200, E.inOut], [0.94, 200, E.inOut], [1, 220, E.back]]);
    p.hopV = 340;
    p.bot.emote("happy", 1800, true);
  } else if (kind === 2) {
    p.bot.anim("tilt", [[0.2, 260, E.out], [0.2, 900, E.lin], [0, 320, E.inOut]]);
    p.bot.emote("wink", 1600, true);
  } else if (kind === 3) {
    p.bot.anim("stretch", [[0.18, 220, E.out], [0.18, 800, E.lin], [0, 280, E.inOut]]);
    p.bot.emote("proud", 1600, true);
  } else {
    /* a little bow, then up again */
    p.bot.anim("tilt", [[0.3, 260, E.out], [0.3, 700, E.lin], [0, 340, E.back]]);
    p.bot.anim("sy", [[0.88, 240, E.out], [0.88, 600, E.lin], [1, 320, E.back]]);
    p.bot.emote("proud", 1800, true);
  }
  p.bot.emit("spark", 4);
  Snd.play("proud");
  const other = p === nemo ? nini : nemo;
  if (!other.home && !other.asleep) {
    other.bot.emote("happy", 1400, true);
    other.bot.emit("heart", 1);
    other.mood = clamp(other.mood + 0.02, 0, 1);
  }
  paintDock();
  return true;
}

/* No button: every so often, when the desktop is calm and they are in view,
   one of them shows off on its own and the other applauds. */
function autoTrick(now) {
  if (sleeping || cuddle || kiss || ride || duo) return;
  if (toy || ball || dot || brushing || held || now < callUntil) return;
  const cand = PETS.filter((p) => !p.home && !p.asleep && !p.carried && !p.trick && now > p.petUntil);
  const visible = cand.filter((p) => !coveredAt(p.x, p.feetY - FOOT + BODY));
  if (!visible.length) return;
  const p = visible[Math.floor(Math.random() * visible.length)];
  if (doTrickFor(p)) nextTrick = now + 50_000 + Math.random() * 55_000;
}

/* ── the two of them playing together ─────────────────────────────────── */
function startDuo(auto) {
  if (duo || kiss || ride || cuddle) return;
  lastInteract = NOW();
  if (!auto) { wakeAll(); releaseHome(); if (sleeping) setSleeping(false); }
  if (nemo.home || nini.home) return;
  clearActivities("duo");
  for (const p of PETS) { p.winId = null; p.called = false; p.duoMeet = false; p.nextNuzzle = 0; }
  duo = {
    phase: "meet", t0: NOW(), until: NOW() + 14_000,
    midX: clamp((nemo.x + nini.x) / 2, MARGIN + 70, W - MARGIN - 70),
    auto: !!auto,
  };
  Snd.play("purr");
  paintDock();
}

/* A tiny three-act play: meet in the middle, dance around each other, nuzzle. */
function duoTick(now) {
  if (!duo) return;
  const age = now - duo.t0;
  if (now > duo.until) { endDuo(false); return; }
  if (duo.phase === "meet" && age > 2600) {
    duo.phase = "dance";
    duo.t0 = now;
    for (const p of PETS) { p.duoMeet = false; p.bot.emote("happy", 900, true); }
    Snd.play("peek");
  } else if (duo.phase === "dance" && age > 4800) {
    duo.phase = "nuzzle";
    duo.t0 = now;
    for (const p of PETS) { p.bot.emote("love", 1400, true); p.bot.emit("heart", 2); }
    Snd.play("love");
  } else if (duo.phase === "nuzzle" && age > 3200) {
    endDuo(false);
  }
}

function endDuo(silent) {
  if (!duo) return;
  const wasAuto = duo.auto;
  duo = null;
  for (const p of PETS) {
    p.duoMeet = false;
    if (!silent && !p.home) {
      p.bot.emote("happy", 1400, true);
      p.bot.emit("heart", 2);
      p.mood = clamp(p.mood + 0.04, 0, 1);
    }
  }
  if (!silent) Snd.play("love");
  nextDuo = NOW() + 85_000 + Math.random() * 70_000;
  if (!silent && wasAuto && Math.random() < 0.4) nextKiss = NOW() + 4500 + Math.random() * 3000;
  save();
  paintDock();
}

/* ── calling ──────────────────────────────────────────────────────────── */
function callPets() {
  lastInteract = NOW();
  wakeAll();
  releaseHome();
  clearActivities("call");
  callX = clamp(cursor.x, MARGIN, W - MARGIN);
  callUntil = NOW() + 5000;
  for (const p of PETS) { p.called = false; p.winId = null; }
  Snd.play("peek");
  Snd.play("greet");
}

/* ── affection: a kiss, a piggyback, a shared nap ──────────────────────
 * All of it is scheduled quietly and only when both are out, awake and the
 * desktop is not covering them — so the moment is always there to be seen. */
function canAffection(now) {
  if (sleeping || cuddle || kiss || ride) return false;
  if (toy || ball || dot || brushing || duo || held) return false;
  if (now < callUntil) return false;
  for (const p of PETS) {
    if (p.asleep || p.carried || p.home || p.trick || now < p.petUntil || p.winId != null) return false;
    const top = p.feetY - FOOT;
    if (coveredAt(p.x, top + BODY)) return false;
  }
  return true;
}

function startKiss(auto) {
  if (kiss || ride || cuddle || sleeping) return;
  lastInteract = NOW();
  if (!auto) {
    wakeAll();
    releaseHome();
    if (sleeping) setSleeping(false);
    if (!canAffection(NOW())) return;
  }
  clearActivities("kiss");
  for (const p of PETS) { p.winId = null; p.called = false; p.trick = 0; }
  kiss = { phase: "approach", t0: NOW(), auto: !!auto, bump: false };
  nemo.vx = 0;
  Snd.play("peek");
  paintDock();
}

function endKiss(silent) {
  if (!kiss) return;
  kiss = null;
  if (!silent) {
    for (const p of PETS) {
      if (p.home) continue;
      p.bot.emote("love", 1600, true);
      p.bot.emit("heart", 3);
      p.mood = clamp(p.mood + 0.06, 0, 1);
    }
    Snd.play("love");
    save();
  }
  nextKiss = NOW() + 120_000 + Math.random() * 90_000;
  if (!silent && Math.random() < 0.5) nextRide = NOW() + 1600 + Math.random() * 1000;
  paintDock();
}

function startRide(auto) {
  if (kiss || ride || cuddle || sleeping) return;
  lastInteract = NOW();
  if (!auto) {
    wakeAll();
    releaseHome();
    if (sleeping) setSleeping(false);
    if (!canAffection(NOW())) return;
  }
  clearActivities("ride");
  for (const p of PETS) { p.winId = null; p.called = false; p.trick = 0; }
  ride = { phase: "approach", t0: NOW(), until: 0, auto: !!auto };
  nini.vx = 0;
  Snd.play("peek");
  paintDock();
}

function endRide(silent) {
  if (!ride) return;
  ride = null;
  if (nini.riding) {
    nini.riding = false;
    nini.x = clamp(nemo.x + (nemo.face > 0 ? 22 : -22), MARGIN, W - MARGIN);
    nini.feetY = Math.max(20, nemo.feetY - HEAD_REST);
    nini.vy = 0;
    nini.hopV = 180;
  }
  if (!silent) {
    for (const p of PETS) {
      if (p.home) continue;
      p.bot.emote("happy", 1400, true);
      p.bot.emit("heart", 2);
      p.mood = clamp(p.mood + 0.05, 0, 1);
    }
    Snd.play("love");
    save();
  }
  nextRide = NOW() + 150_000 + Math.random() * 110_000;
  if (!silent && Math.random() < 0.65) nextDuo = NOW() + 2200 + Math.random() * 1400;
  paintDock();
}

function kissTick(p, now) {
  if (!kiss) return;
  if (kiss.phase === "approach") {
    if (now - kiss.t0 > 9000) { endKiss(true); return; }
    if (p === nini) {
      nini.face = nemo.x > nini.x ? 1 : -1;
      if (Math.abs(nini.x - nemo.x) < 44) {
        kiss.phase = "nuzzle";
        kiss.t0 = now;
        nini.vx = 0;
        nemo.vx = 0;
        nini.face = nemo.x > nini.x ? 1 : -1;
        nemo.face = nini.x > nemo.x ? 1 : -1;
        for (const q of PETS) {
          q.bot.tg.sit = 0;
          q.bot.emote("love", 1200, true);
          q.bot.emit("heart", 2);
        }
        Snd.play("purr");
      }
    } else {
      nemo.face = nini.x > nemo.x ? 1 : -1;
      nemo.vx = 0;
    }
  } else if (kiss.phase === "nuzzle") {
    nini.face = nemo.x > nini.x ? 1 : -1;
    nemo.face = nini.x > nemo.x ? 1 : -1;
    if (now - kiss.t0 > 650) {
      kiss.phase = "kiss";
      kiss.t0 = now;
      kiss.bump = false;
      for (const q of PETS) { q.bot.emote("love", 1600, true); q.bot.emit("heart", 2); }
      nini.hopV = 190;
      Snd.play("love");
    }
  } else {
    nini.face = nemo.x > nini.x ? 1 : -1;
    nemo.face = nini.x > nemo.x ? 1 : -1;
    if (!kiss.bump && now - kiss.t0 > 620) {
      kiss.bump = true;
      nini.bot.emit("heart", 3);
      nemo.bot.emit("heart", 3);
      nini.hopV = 150;
      nemo.bot.emote("love", 1400, true);
      Snd.play("purr");
    }
    if (now - kiss.t0 > 1900) endKiss(false);
  }
}

function rideTick(p, now) {
  if (!ride) return;
  if (ride.phase === "approach") {
    if (now - ride.t0 > 9000) { endRide(true); return; }
    if (p === nini && Math.abs(nini.x - nemo.x) < 28 && nini.hopY <= 0) {
      ride.phase = "hop";
      ride.t0 = now;
      nini.vx = 0;
      nini.hopV = 470;
      nemo.vx = 0;
      nemo.bot.emote("surprised", 700, true);
      Snd.play("pop");
    }
  } else if (ride.phase === "hop") {
    if (now - ride.t0 > 200) {
      ride.phase = "ride";
      ride.until = now + 11_000 + Math.random() * 7000;
      nini.riding = true;
      nini.hopY = 0;
      nini.vy = 0;
      nini.bot.squash();
      nemo.bot.squash();
      nini.bot.emote("happy", 1800, true);
      nemo.bot.emote("proud", 1600, true);
      nini.bot.emit("heart", 2);
      Snd.play("slap");
      Snd.play("love");
    }
  } else if (ride.phase === "ride") {
    if (p === nini && Math.random() < 0.012) {
      nini.bot.emit("heart", 1);
      Snd.play("purr");
    }
    if (now > ride.until) endRide(false);
  }
}

function cuddleTick(now) {
  if (!cuddle) return;
  if (cuddle.phase === "walk") {
    if (Math.abs(nemo.x - nini.x) < 52 || now - cuddle.t0 > 10_000) {
      cuddle.phase = "nuzzle";
      cuddle.t0 = now;
      nemo.vx = 0;
      nemo.face = nini.x > nemo.x ? 1 : -1;
      nemo.bot.tg.sit = 1;
      nemo.bot.emote("love", 1600, true);
      nemo.bot.emit("heart", 2);
      Snd.play("purr");
    }
  } else if (cuddle.phase === "nuzzle") {
    nemo.face = nini.x > nemo.x ? 1 : -1;
    nemo.bot.tg.sit = 1;
    if (now - cuddle.t0 > 1100) {
      nemo.asleep = true;
      nemo.bot.setState("sleeping");
      nemo.bot.tg.asleep = 1;
      cuddle = null;
      Snd.play("sleep");
      save();
      paintDock();
    }
  }
}

/* ── island beds ──────────────────────────────────────────────────────── */
function setIslandMini(v, silent) {
  islandMini = !!v;
  dock.classList.toggle("mini", islandMini);
  if (islandMini) { toggleTreats(false); closeWardrobe(true); }
  if (!silent) Snd.play(islandMini ? "close" : "open");
  save();
  paintDock();
}

function tuckPet(p, silent) {
  if (p.home) return;
  if (p.riding) endRide(true);
  if (kiss) endKiss(true);
  if (cuddle) {
    cuddle = null;
    if (!nemo.asleep) nemo.bot.setState("idle");
  }
  p.home = true;
  p.carried = false;
  p.winId = null;
  p.vx = 0;
  p.vy = 0;
  p.hopY = 0;
  p.hopV = 0;
  p.trick = 0;
  if (press && press.id === p.id) press = null;
  const slot = slotEls[p.id];
  if (slot) {
    const r = slot.getBoundingClientRect();
    p.el.style.transform =
      `translate3d(${(r.left + r.width / 2 - SIZE / 2).toFixed(2)}px,${(r.top + r.height / 2 - SPRITE_H / 2).toFixed(2)}px,0)`;
  }
  p.el.classList.add("home");
  p.el.style.pointerEvents = "none";
  p.el.style.opacity = "";
  p.shadow.style.opacity = "0";
  p.tagEl.classList.remove("on");
  p.bot.tg.sit = 0;
  sleeping = PETS.every(q => q.asleep);
  paintDock();
  save();
  if (!silent) Snd.play("pop");
}

function releasePet(p, silent) {
  if (!p.home) return;
  p.home = false;
  p.asleep = false;
  p.bot.setState("idle");
  p.bot.tg.asleep = 0;
  p.el.classList.remove("home");
  p.el.style.pointerEvents = "";
  const slot = slotEls[p.id];
  const r = slot ? slot.getBoundingClientRect() : dock.getBoundingClientRect();
  p.x = clamp(r.left + r.width / 2, MARGIN, W - MARGIN);
  p.feetY = Math.max(40, (r.top + r.height / 2) + 30);
  p.floorY = groundY();
  p.vy = 0;
  p.hopY = 0;
  p.hopV = 0;
  p.winId = null;
  p.vx = 0;
  p.hidden = false;
  sleeping = PETS.every(q => q.asleep);
  lastInteract = NOW();
  paintDock();
  save();
  if (!silent) Snd.play("peek");
}

function releaseHome() {
  for (const p of PETS) if (p.home) releasePet(p, true);
}

function toggleHome(id) {
  const p = id === "nini" ? nini : nemo;
  lastInteract = NOW();
  if (p.home) releasePet(p, false);
  else tuckPet(p, false);
}

function islandSlotAt(x, y) {
  const r = dock.getBoundingClientRect();
  return x > r.left - 12 && x < r.right + 12 && y > r.top - 14 && y < r.bottom + 22;
}

/* ── per-frame update ─────────────────────────────────────────────────── */
function localGaze(p, wx, wy) {
  const top = p.feetY - FOOT - p.hopY;
  const dx = wx - p.x, dy = wy - (top + BODY);
  return {
    x: clamp((dx / 230) * p.face, -0.9, 0.9),
    y: clamp(dy / 230, -0.8, 0.8),
  };
}

/* A pet does not stare at the cursor. It looks around, sometimes at its
   friend, sometimes at you, and looks where it is walking. */
function idleGaze(p, now) {
  if (now > p.nextGaze) {
    p.nextGaze = now + 1700 + Math.random() * 3100;
    const other = p === nemo ? nini : nemo;
    const r = Math.random();
    if (r < 0.22) {
      const g = localGaze(p, cursor.x, cursor.y);
      p.gazeX = g.x; p.gazeY = g.y;
    } else if (r < 0.4 && !other.home && !other.asleep) {
      const g = localGaze(p, other.x, other.feetY - FOOT + BODY);
      p.gazeX = g.x; p.gazeY = g.y;
    } else if (r < 0.56) {
      p.gazeX = 0.34; p.gazeY = 0.04 + Math.random() * 0.12;
    } else {
      p.gazeX = (Math.random() * 2 - 1) * 0.48;
      p.gazeY = (Math.random() * 2 - 1) * 0.22;
    }
  }
  return { x: p.gazeX, y: p.gazeY };
}

function think(p, now, dt) {
  const bot = p.bot;
  const sup = supportOf(p);
  p.floorY = sup.y;

  /* Nini riding on Nemo's head: she is not standing on the desktop. */
  if (p.riding) {
    const nm = nemo;
    p.x = nm.x;
    p.feetY = nm.feetY - nm.hopY - HEAD_REST + Math.sin(now / 240) * 1.2;
    p.vx = 0; p.vy = 0; p.hopY = 0; p.hopV = 0;
    p.face = nm.face;
    p.gait = 0;
    p.walk = lerp(p.walk, 0, 1 - Math.pow(0.001, dt));
    p.bot.tg.sit = 0;
    p.bot.tg.hold = 0;
    const g = localGaze(p, nm.x - nm.face * 70, nm.feetY - FOOT + 20);
    p.bot.look.x = g.x * 0.5;
    p.bot.look.y = -0.05;
    applyPose(p);
    return;
  }

  /* gravity: fall onto whatever is underneath — the taskbar, or a window top */
  if (!p.carried) {
    if (p.feetY < sup.y - 0.6) {
      p.vy += GRAV * dt;
      const next = p.feetY + p.vy * dt;
      if (next >= sup.y) {
        p.feetY = sup.y;
        if (p.vy > 260) { bot.squash(); Snd.play("slap"); }
        p.vy = 0;
      } else p.feetY = next;
    } else {
      p.feetY = sup.y;
      p.vy = 0;
    }
  }

  const top = p.feetY - FOOT - p.hopY;
  const cx = p.x, cy = top + BODY;

  /* asleep: drawn closed-eyed, breathing, with a little zzz */
  if (p.asleep) {
    if (bot.state !== "sleeping") bot.setState("sleeping");
    bot.look.x = 0; bot.look.y = -0.15;
    p.walk = lerp(p.walk, 0, 1 - Math.pow(0.001, dt));
    p.vx = 0;
    bot.tg.sit = 0;
    bot.tg.hold = 0;
    bot.tg.asleep = 1;
    applyPose(p);
    return;
  }
  if (bot.state === "sleeping") bot.setState("idle");
  bot.tg.asleep = 0;

  /* carried: hangs from the cursor, legs dangling */
  if (p.carried) {
    p.x = clamp(cursor.x, 26, W - 26);
    p.feetY = clamp(cursor.y + (FOOT - BODY), 4, groundY());
    p.vx = 0; p.vy = 0;
    p.walk = lerp(p.walk, 0, 1 - Math.pow(0.001, dt));
    bot.tg.sit = 0;
    bot.tg.hold = 1;
    bot.look.x = 0.18 * p.face;
    bot.look.y = 0.2;
    applyPose(p);
    return;
  }
  bot.tg.hold = 0;

  /* hops within arm's reach of the butterfly */
  if (p.hopY > 0 || p.hopV > 0) {
    p.hopY += p.hopV * dt;
    p.hopV -= GRAV * dt;
    if (p.hopY <= 0) { p.hopY = 0; p.hopV = 0; }
  }

  /* a trick in progress: stay put and finish it */
  if (p.trick) {
    if (now > p.trick.until) {
      p.trick = 0;
      p.mood = clamp(p.mood + 0.05, 0, 1);
      paintDock();
    } else {
      p.vx = lerp(p.vx, 0, 1 - Math.pow(0.001, dt));
      p.bot.tg.sit = 0;
      applyPose(p);
      return;
    }
  }

  const near = Math.hypot(cursor.x - cx, cursor.y - cy) < 120;

  /* choose what to do */
  let mode = "wander";
  let target = p.goalX;
  if (cuddle && p === nemo) {
    mode = "cuddle";
    target = cuddle.phase === "walk"
      ? clamp(nini.x + cuddle.side * 46, sup.x0, sup.x1)
      : p.x;
  } else if (kiss) {
    mode = "kiss";
    if (p === nini) {
      const side = nini.x < nemo.x ? -1 : 1;
      target = clamp(nemo.x + side * 40, sup.x0, sup.x1);
    } else target = p.x;
  } else if (ride) {
    if (p === nini) { mode = "ride"; target = nemo.x; }
    else if (ride.phase === "ride") mode = "wander";
    else { mode = "ridewait"; target = p.x; }
  } else if (now < p.petUntil) {
    mode = "pet"; target = p.x;
  } else if (ball) {
    mode = "ball";
    if (ball.held === p) target = clamp(cursor.x, MARGIN, W - MARGIN);
    else if (ball.held) { mode = "look"; target = p.x; }
    else target = ball.x;
  } else if (dot) {
    mode = "chase";
    target = dot.x + (p.id === "nini" ? 22 : -22);
  } else if (duo) {
    mode = "duo";
    const other = p === nemo ? nini : nemo;
    if (duo.phase === "meet") {
      target = p.id === "nemo" ? duo.midX - 34 : duo.midX + 34;
      if (Math.abs(p.x - target) < 16) {
        p.duoMeet = true;
        p.face = p.x < other.x ? 1 : -1;
        p.vx = 0;
      } else p.duoMeet = false;
    } else if (duo.phase === "dance") {
      /* they swing past each other, a happy little orbit */
      const dir = p.id === "nemo" ? 1 : -1;
      target = duo.midX + Math.sin((now - duo.t0) / 430) * 52 * dir;
      p.duoMeet = true;
      p.face = p.x < other.x ? 1 : -1;
      if (now > (p.nextNuzzle || 0)) {
        p.nextNuzzle = now + 1100 + Math.random() * 700;
        p.bot.emote("happy", 900, true);
        p.bot.emit("spark", 1);
      }
    } else {
      /* nuzzle: they lean together and share a few hearts */
      target = duo.midX + (p.id === "nemo" ? -20 : 20);
      if (Math.abs(p.x - target) < 18) {
        p.duoMeet = true;
        p.face = p.x < other.x ? 1 : -1;
        p.vx = 0;
        if (now > (p.nextNuzzle || 0)) {
          p.nextNuzzle = now + 1300 + Math.random() * 900;
          p.bot.emote("love", 1300, true);
          p.bot.emit("heart", 1);
          Snd.play("purr");
          p.mood = clamp(p.mood + 0.02, 0, 1);
        }
      } else p.duoMeet = false;
    }
  } else if (toy) {
    mode = "play";
    target = toy.x + (p.id === "nini" ? 44 : -44);
  } else if (held) {
    mode = "treat"; target = p.x;
  } else if (now < callUntil) {
    mode = "call";
    target = callX + (p.id === "nini" ? 30 : -30);
  } else if (near) {
    mode = "look"; target = p.x;
  } else {
    if (!p.nextWander || now > p.nextWander) {
      p.nextWander = now + 3000 + Math.random() * 4200;
      p.goalX = clamp(p.x + (Math.random() * 2 - 1) * 180, sup.x0, sup.x1);
      p.pauseUntil = now + 900 + Math.random() * 1700;
    }
    target = p.goalX;
  }

  /* steer — a speed, not a position, so the legs match the ground */
  const dist = target - p.x;
  let speed = WALK;
  if (mode === "play" || mode === "chase") speed = RUN;
  else if (mode === "food" || mode === "call" || mode === "ball" || mode === "duo" ||
    mode === "kiss" || mode === "ride" || mode === "cuddle") speed = TROT;
  if (ride && p === nemo && ride.phase === "ride") speed *= 0.7;
  const wantV = (mode === "pet" || mode === "look" || mode === "treat" ||
    mode === "kiss" && kiss && kiss.phase === "kiss" ||
    mode === "ridewait" || mode === "cuddle" && cuddle && cuddle.phase === "nuzzle" ||
    mode === "duo" && duo && duo.phase === "nuzzle" && Math.abs(dist) < 22 ||
    Math.abs(dist) < 7)
    ? 0
    : Math.sign(dist) * Math.min(speed, Math.abs(dist) * 3);

  const acc = wantV === 0 ? ACC * 1.9 : ACC;
  p.vx += clamp(wantV - p.vx, -acc * dt, acc * dt);
  if (wantV === 0 && Math.abs(p.vx) < 9) p.vx = 0;

  p.x += p.vx * dt;
  if (p.x < sup.x0) { p.x = sup.x0; p.vx = Math.max(0, p.vx); }
  if (p.x > sup.x1) { p.x = sup.x1; p.vx = Math.min(0, p.vx); }

  if (Math.abs(p.vx) > 9) p.face = p.vx > 0 ? 1 : -1;

  p.gait += Math.abs(p.vx) * dt / 38;
  p.walk = lerp(p.walk, clamp(Math.abs(p.vx) / WALK, 0, 1), 1 - Math.pow(0.0006, dt));

  /* sitting when they have been still for a while */
  const moving = Math.abs(p.vx) > 10;
  if (moving) p.idleSince = now;
  const wantSit = !toy && !held && !ball && !dot && !duo && !brushing && !p.trick &&
    !kiss && !ride && !cuddle &&
    (mode === "wander" || mode === "look") && !moving &&
    now - p.idleSince > 3800;
  bot.tg.sit = wantSit ? 1 : 0;

  /* reach the thing that was asked for */
  if (mode === "ball" && ball) {
    if (ball.held === p && Math.abs(p.x - target) < 38) deliverBall(p);
    else if (!ball.held && Math.abs(p.x - ball.x) < 34 && ball.y > groundY() - 90) grabBall(p);
  } else if (mode === "chase" && dot && now > p.nextHop && Math.abs(p.x - dot.x) < 46 && p.hopY <= 0) {
    p.nextHop = now + 700 + Math.random() * 700;
    p.hopV = 300;
    if (Math.random() < 0.4) p.bot.emote("proud", 900, true);
  } else if (mode === "play" && toy && now > p.nextHop && Math.abs(toy.x - p.x) < 120 && p.hopY <= 0) {
    p.nextHop = now + 650 + Math.random() * 900;
    p.hopV = 430;
  } else if (mode === "call" && !p.called && Math.abs(p.x - target) < 30) {
    p.called = true;
    bot.emote("happy", 1200, true);
    p.bot.emit("heart", 2);
    p.hopV = 360;
    p.mood = clamp(p.mood + 0.02, 0, 1);
  }

  /* petting while the pointer is held on them */
  if (mode === "pet" && !brushing) petTick(p, now);

  /* affection choreography runs after the feet have moved */
  kissTick(p, now);
  rideTick(p, now);

  /* eyes */
  let look;
  const other = p === nemo ? nini : nemo;
  if (kiss && (p === nini || p === nemo)) {
    look = localGaze(p, other.x, other.feetY - FOOT + BODY);
    look.x *= 0.7;
  } else if (ride && p === nini && nini.riding) {
    look = { x: 0.25, y: 0.05 };
  } else if (dot) {
    look = localGaze(p, dot.x, dot.y);
  } else if (toy) {
    look = localGaze(p, toy.x, toy.y);
  } else if (ball) {
    look = localGaze(p, ball.x, ball.y);
  } else if (held) {
    look = localGaze(p, cursor.x, cursor.y);
  } else if (now < callUntil) {
    look = localGaze(p, callX, p.feetY - 20);
  } else if (near || now < p.petUntil) {
    look = localGaze(p, cursor.x, cursor.y);
  } else if (moving) {
    look = { x: 0.34, y: 0.04 + Math.min(0.15, Math.abs(p.vx) / 1400) };
  } else {
    look = idleGaze(p, now);
  }
  bot.look.x = look.x;
  bot.look.y = look.y;

  applyPose(p);
}

function applyPose(p) {
  const bot = p.bot;
  bot.s.face = p.face; bot.tg.face = p.face;
  bot.s.gait = p.gait; bot.tg.gait = p.gait;
  bot.s.walk = p.walk; bot.tg.walk = p.walk;
  bot.s.legs = 1; bot.tg.legs = 1;
}

function place(p, now) {
  const visible = petVisible(p, now);
  p.hidden = !visible;
  p.el.style.opacity = visible ? "1" : "0";
  p.el.style.pointerEvents = visible ? "auto" : "none";

  const top = p.feetY - FOOT - p.hopY;
  p.el.style.transform =
    `translate3d(${(p.x - SIZE / 2).toFixed(2)}px,${top.toFixed(2)}px,0)`;

  const air = p.riding ? 0 : Math.max(0, p.floorY - p.feetY) + p.hopY;
  const k = clamp(1 - air / 260, 0.3, 1);
  p.shadow.style.transform =
    `translate3d(${p.x.toFixed(2)}px,${(p.floorY - 2).toFixed(2)}px,0) translate(-50%,-50%) scale(${k.toFixed(3)})`;
  p.shadow.style.opacity = p.riding ? "0" : String((visible ? (p.asleep ? 0.55 : 0.9) : 0) * k);

  const petting = NOW() < p.petUntil;
  const cx = p.x, cy = top + BODY;
  const near = Math.hypot(cursor.x - cx, cursor.y - cy) < 120;
  const show = visible && (petting || p.carried || (near && !p.asleep));
  p.tagEl.classList.toggle("on", show);
  p.tagEl.style.transform =
    `translate3d(${p.x.toFixed(2)}px,${(top - 6).toFixed(2)}px,0) translate(-50%,-100%)`;

  const filled = Math.round(p.mood * 3);
  if (filled !== p.filled) {
    p.filled = filled;
    p.tagEl.querySelector(".hearts").innerHTML =
      [0, 1, 2].map(i => `<span class="${i < filled ? "on" : ""}">♥</span>`).join("");
  }
}

/* ── island chrome ────────────────────────────────────────────────────── */
function paintDock() {
  dock.querySelectorAll("[data-act]").forEach((b) => {
    const act = b.dataset.act;
    let on = false;
    if (act === "sleep") on = sleeping;
    else if (act === "play") on = !!toy;
    else if (act === "ball") on = !!ball;
    else if (act === "chase") on = !!dot;
    else if (act === "brush") on = brushing;
    else if (act === "treats") on = !!held || treatsEl.classList.contains("on");
    else if (act === "style") on = wardrobeOpen;
    b.classList.toggle("on", on);
  });
  dock.classList.toggle("mini", islandMini);
  foldEl.title = islandMini ? "Open the island" : "Fold the island";
  for (const p of PETS) {
    const slot = slotEls[p.id];
    if (!slot) continue;
    slot.classList.toggle("filled", p.home);
    slot.classList.toggle("dozing", p.home && p.asleep);
  }
}

function toggleTreats(open) {
  const on = open === undefined ? !treatsEl.classList.contains("on") : open;
  treatsEl.classList.toggle("on", on);
  dock.querySelector('[data-act="treats"]').classList.toggle("on", on || !!held);
  if (on) hint.classList.remove("on");
}

/* ── updates: a wordless ring in the island ───────────────────────────── */
let pendingUpdate = null;
let updating = false;
let updReady = false;
let updTimer = 0;

function setUpd(mode, pct) {
  clearTimeout(updTimer);
  updEl.classList.remove("err", "ok", "spin", "ready", "on");
  if (!mode) return;
  updEl.classList.add("on");
  if (mode === "spin") updEl.classList.add("spin");
  else if (mode === "ready") updEl.classList.add("ready");
  else if (mode === "err") updEl.classList.add("err");
  else if (mode === "ok") updEl.classList.add("ok");
  if (mode === "progress") {
    updEl.style.setProperty("--p", String(clamp(pct, 0, 1)));
  } else updEl.style.setProperty("--p", "0");
  if (mode === "err" || mode === "ok") {
    updTimer = setTimeout(() => setUpd(null), 2600);
  }
}

async function checkUpdates(manual) {
  if (!TAU || updating) return;
  try {
    const up = await checkUpdate();
    if (!up) {
      if (manual) setUpd("ok");
      return;
    }
    pendingUpdate = up;
    updReady = true;
    setUpd("ready");
    if (manual) installUpdate();
  } catch (_) {
    if (manual) setUpd("err");
  }
}

async function installUpdate() {
  const up = pendingUpdate;
  if (!up || updating) return;
  updating = true;
  updReady = false;
  setUpd("spin");
  let total = 0, got = 0;
  try {
    await up.downloadAndInstall((ev) => {
      if (ev.event === "Started") {
        total = ev.data.contentLength || 0;
      } else if (ev.event === "Progress") {
        got += ev.data.chunkLength || 0;
        if (total) setUpd("progress", got / total);
        else setUpd("spin");
      } else if (ev.event === "Finished") {
        setUpd("progress", 1);
      }
    });
    setUpd("ok");
    await new Promise((r) => setTimeout(r, 1000));
    await relaunchApp();
  } catch (_) {
    updating = false;
    pendingUpdate = null;
    updReady = false;
    setUpd("err");
  }
}

/* ── dock interactions ────────────────────────────────────────────────── */
dock.addEventListener("pointerdown", () => { lastInteract = NOW(); unlock(); }, true);
dock.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  lastInteract = NOW();
  unlock();
  hint.classList.remove("on");
  if (wardrobeOpen && b.dataset.act !== "style") closeWardrobe(true);

  if (b.id === "fold") { setIslandMini(!islandMini); return; }
  if (b.dataset.slot) { toggleHome(b.dataset.slot); Snd.play("blip"); return; }
  if (b.id === "upd") {
    if (updating) return;
    if (pendingUpdate) installUpdate();
    else checkUpdates(true);
    return;
  }

  const act = b.dataset.act;
  if (!act) return;
  if (act !== "treats" && held) cancelTreat(true);
  if (act === "treats") toggleTreats();
  else if (act === "play") startPlay();
  else if (act === "ball") throwBall();
  else if (act === "brush") toggleBrush();
  else if (act === "chase") toggleChase();
  else if (act === "call") callPets();
  else if (act === "sleep") setSleeping(!sleeping);
  else if (act === "style") { if (wardrobeOpen) closeWardrobe(); else openWardrobe(); }
  Snd.play("blip");
});

/* the wardrobe itself */
if (wardrobeEl) wardrobeEl.addEventListener("click", (e) => {
  const tab = e.target.closest("[data-look-tab]");
  if (tab) {
    wardrobeTab = tab.dataset.lookTab;
    renderWardrobe();
    if (previewBot) { previewBot.piste = wardrobeTab; previewBot.emote("happy", 800, true); }
    Snd.play("blip");
    return;
  }
  if (e.target.closest("#wd-close")) { closeWardrobe(); return; }
  if (e.target.closest("#wd-reset")) { resetLook(wardrobeTab); return; }
  if (e.target.closest("#wd-random")) { randomLook(wardrobeTab); return; }
  const b = e.target.closest("[data-look]");
  if (!b) return;
  const key = b.dataset.look, val = b.dataset.value;
  if (!(key in looks[wardrobeTab])) return;
  lastInteract = NOW();
  looks[wardrobeTab][key] = val;
  applyLook(wardrobeTab);
  markLook();
  save();
  Snd.play("blip");
});

treatsEl.addEventListener("click", (e) => {
  const b = e.target.closest("[data-treat]");
  if (!b) return;
  lastInteract = NOW();
  unlock();
  holdTreat(b.dataset.treat);
  toggleTreats(false);
  Snd.play("blip");
});

window.addEventListener("pointerdown", (e) => {
  if (wardrobeOpen && !e.target.closest("#wardrobe") && !e.target.closest('[data-act="style"]')) closeWardrobe(true);
  if (e.target.closest(".pet")) return;
  if (treatsEl.classList.contains("on") &&
    !e.target.closest("#treats") && !e.target.closest('[data-act="treats"]')) {
    toggleTreats(false);
  }
  if (held && !e.target.closest("#dock") && !e.target.closest("#treats")) {
    cancelTreat(false);
  }
}, true);

window.addEventListener("contextmenu", (e) => {
  if (!held) return;
  e.preventDefault();
  cancelTreat(false);
});

window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  toggleTreats(false);
  if (held) cancelTreat(false);
  if (wardrobeOpen) closeWardrobe();
});

/* ── pointer: pet, boop, carry, feed, tuck ────────────────────────────── */
let press = null;

function unlock() {
  if (Snd.on) return;
  Snd.vol = 0.55;
  Snd.on = true;
  Snd.init();
}
window.addEventListener("pointerdown", unlock, true);

for (const p of PETS) {
  p.el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    unlock();
    lastInteract = NOW();
    cursor.x = e.clientX; cursor.y = e.clientY;

    /* a treat in hand: this click is a bite, not a drag */
    if (held) {
      busy = true; busyAt = performance.now();
      report(true);
      giveTreat(p);
      busy = false;
      report(true);
      return;
    }

    const now = NOW();
    if (p.boopAt && now - p.boopAt < 360) {
      p.boopAt = 0;
      boop(p);
      return;
    }
    p.boopAt = now;

    press = { id: p.id, sx: e.clientX, sy: e.clientY, t: now, drag: false };
    try { p.el.setPointerCapture(e.pointerId); } catch (_) {}
    busy = true; busyAt = performance.now();
    report(true);
    petStart(p);
    hint.classList.remove("on");
  });
}

window.addEventListener("pointermove", (e) => {
  cursor.x = e.clientX; cursor.y = e.clientY;
  lastX = cursor.x; lastY = cursor.y; known = true;
  refreshTreatTarget();
  report(false);
  if (!press) return;
  const p = press.id === "nemo" ? nemo : nini;
  const dx = e.clientX - press.sx, dy = e.clientY - press.sy;
  if (!press.drag && Math.hypot(dx, dy) > 9) {
    press.drag = true;
    p.carried = true;
    p.winId = null;
    p.vy = 0;
    p.bot.tg.sit = 0;
    Snd.play("peek");
  }
  if (press.drag) p.carried = true;
  else { p.petUntil = NOW() + 1000; petStart(p); }
}, { passive: true });

function endPress() {
  if (!press) return;
  const p = press.id === "nemo" ? nemo : nini;
  if (press.drag) {
    if (islandSlotAt(cursor.x, cursor.y)) {
      p.carried = false;
      tuckPet(p, false);
      press = null;
      busy = false;
      report(true);
      return;
    }
    p.carried = false;
    p.vy = 0;
    const w = perchAt(p.x, p.feetY);
    if (w) {
      p.winId = w.id;
      p.x = clamp(p.x, w.x + 18, w.x + w.w - 18);
      p.feetY = Math.min(p.feetY, w.y + 2);
    }
    Snd.play("pop");
  } else {
    p.petUntil = NOW() + 1400;
  }
  press = null;
  busy = false;
  report(true);
}
window.addEventListener("pointerup", endPress);
window.addEventListener("pointercancel", endPress);
window.addEventListener("blur", () => { press = null; busy = false; report(true); });
window.addEventListener("focus", () => report(true));

/* ── the real desktop bridge ──────────────────────────────────────────── */
let ignore = true;         // last pass-through state we reported
let busy = false;          // a pointer is down: keep the mouse
let busyAt = 0;
let lastX = -1, lastY = -1;
let known = false;
let lastReport = 0;

function hitTest(x, y) {
  for (const p of PETS) {
    if (p.home || p.hidden) continue;
    const top = p.feetY - FOOT - p.hopY;
    const cx = p.x, cy = top + BODY;
    const nx = (x - cx) / HIT_RX, ny = (y - cy) / HIT_RY;
    if (nx * nx + ny * ny <= 1) return true;
  }
  if (dockVisible()) {
    const r = dock.getBoundingClientRect();
    if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) return true;
    if (treatsEl.classList.contains("on")) {
      const t = treatsEl.getBoundingClientRect();
      if (x >= t.left - 6 && x <= t.right + 6 && y >= t.top - 6 && y <= t.bottom + 6) return true;
    }
  }
  if (wardrobeOpen) {
    const w = wardrobeEl.getBoundingClientRect();
    if (x >= w.left - 8 && x <= w.right + 8 && y >= w.top - 8 && y <= w.bottom + 8) return true;
  }
  return false;
}

function wanted() {
  if (busy && performance.now() - busyAt < 8000) return false;
  if (!known) return true;
  return !hitTest(lastX, lastY);
}

function report(force) {
  const want = wanted();
  const now = performance.now();
  if (!force) {
    if (want === ignore || now - lastReport < 40) return;
  }
  lastReport = now;
  ignore = want;
  try {
    if (TAU && TAU.core) TAU.core.invoke("set_click_through", { ignore: want }).catch(() => {});
  } catch (_) {}
}

function layout() {
  W = window.innerWidth;
  H = window.innerHeight;
  dock.style.top = "14px";
  dock.style.bottom = "auto";
  hint.style.top = "78px";
  hint.style.bottom = "auto";
  if (!layout.done) {
    layout.done = true;
    nemo.x = clamp(W * 0.38, MARGIN, W - MARGIN);
    nini.x = clamp(W * 0.62, MARGIN, W - MARGIN);
    nemo.goalX = nemo.x;
    nini.goalX = nini.x;
    nemo.feetY = nini.feetY = groundY();
  }
}

function hydrateHome() {
  for (const p of PETS) {
    if (!p.home) continue;
    p.el.classList.add("home");
    p.el.style.pointerEvents = "none";
    const slot = slotEls[p.id];
    if (slot) {
      const r = slot.getBoundingClientRect();
      p.el.style.transform =
        `translate3d(${(r.left + r.width / 2 - SIZE / 2).toFixed(2)}px,${(r.top + r.height / 2 - SPRITE_H / 2).toFixed(2)}px,0)`;
    }
  }
  dock.classList.toggle("mini", islandMini);
}

if (TAU && TAU.event) {
  TAU.event.listen("desktop:update", (e) => {
    const d = e.payload || {};
    const next = Number(d.taskbar_h) || 0;
    if (Math.abs(next - taskbar) > 0.5) { taskbar = next; layout(); }
    const wasStart = startOpen;
    startOpen = !!d.start_open;
    if (startOpen && !wasStart) {
      toggleTreats(false);
      closeWardrobe(true);
      if (held) cancelTreat(true);
      if (brushing) endBrush(true);
    }
    const fresh = (Array.isArray(d.windows) ? d.windows : []).filter(
      (w) => !w.minimized && w.w > 140 && w.h > 90 && w.title !== "Nemo & Nini",
    );
    /* Carry perched pets by the exact distance their window moved, so a
       dragged window never leaves them behind. */
    const before = new Map(wins.map((w) => [w.id, w]));
    for (const w of fresh) {
      const old = before.get(w.id);
      if (!old) continue;
      const dx = w.x - old.x, dy = w.y - old.y;
      if (!dx && !dy) continue;
      for (const p of PETS) {
        if (p.winId !== w.id || p.carried) continue;
        p.x = clamp(p.x + dx, MARGIN, W - MARGIN);
        p.feetY += dy;
        p.goalX = clamp(p.goalX + dx, MARGIN, W - MARGIN);
      }
    }
    allWins = fresh;
    wins = allWins.filter((w) => w.y > 2);
  });
  TAU.event.listen("desktop:cursor", (e) => {
    const p = e.payload || {};
    if (typeof p.x !== "number" || typeof p.y !== "number") return;
    cursor.x = p.x; cursor.y = p.y;
    lastX = p.x; lastY = p.y; known = true;
    report(false);
  });
  TAU.event.listen("pets:feed", () => holdTreat("cookie"));
  TAU.event.listen("pets:play", () => startPlay());
  TAU.event.listen("pets:call", () => callPets());
  TAU.event.listen("pets:kiss", () => startKiss(false));
  TAU.event.listen("pets:ride", () => startRide(false));
  TAU.event.listen("pets:sleep", () => setSleeping(!sleeping));
  TAU.event.listen("pets:update", () => {
    if (pendingUpdate) installUpdate();
    else checkUpdates(true);
  });
}

window.addEventListener("resize", () => { layout(); report(true); });

/* ── intro & hint ─────────────────────────────────────────────────────── */
function firstRun() {
  if (introDone) {
    hint.classList.remove("on");
    return;
  }
  introDone = true;
  save();
  hint.classList.add("on");
  setTimeout(() => hint.classList.remove("on"), 11_000);
}

/* ── the loop ─────────────────────────────────────────────────────────── */
let lastT = NOW();

function frame(now) {
  const dt = clamp((now - lastT) / 1000, 0, 0.05);
  lastT = now;

  W = window.innerWidth;
  H = window.innerHeight;

  /* the butterfly wanders around your cursor, so moving the mouse leads them */
  if (toy) {
    const t = (now - toy.t0) / 1000;
    toy.ax = lerp(toy.ax, clamp(cursor.x, 190, W - 190), 1 - Math.pow(0.35, dt));
    toy.x = toy.ax + Math.sin(t * 1.25) * Math.min(W * 0.30, 360);
    toy.y = groundY() - 158 + Math.sin(t * 2.15) * 46;
    toy.el.style.transform =
      `translate3d(${toy.x.toFixed(2)}px,${toy.y.toFixed(2)}px,0) translate(-50%,-50%)`;
    toy.el.classList.toggle("occluded", coveredAt(toy.x, toy.y));
    if (now > toy.until) stopPlay();
  }

  /* the thrown ball: gravity, bounce, roll, and carried in a pet's paws */
  if (ball) {
    if (ball.held) {
      const p = ball.held;
      const top = p.feetY - FOOT - p.hopY;
      ball.el.style.transform =
        `translate3d(${(p.x + p.face * 20).toFixed(2)}px,${(top + BODY + 18).toFixed(2)}px,0) translate(-50%,-50%)`;
    } else {
      const floor = groundY() - 10;
      ball.vy += 2300 * dt;
      ball.vx *= Math.pow(0.55, dt);        // air drag
      ball.vy *= Math.pow(0.85, dt);
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      if (ball.y > floor) {
        ball.y = floor;
        if (ball.vy > 220) { ball.sq = clamp(ball.vy / 1800, 0, 0.42); Snd.play("slap"); }
        ball.vy *= -0.5;
        ball.vx *= 0.9;
        if (Math.abs(ball.vy) < 80) ball.vy = 0;
      }
      if (ball.y >= floor - 1) {
        ball.vx *= Math.pow(0.22, dt);      // rolling friction
        if (Math.abs(ball.vx) < 12) ball.vx = 0;
      }
      if (ball.x < MARGIN) { ball.x = MARGIN; ball.vx = Math.abs(ball.vx) * 0.72; }
      if (ball.x > W - MARGIN) { ball.x = W - MARGIN; ball.vx = -Math.abs(ball.vx) * 0.72; }
      if (ball.y < 4) { ball.y = 4; ball.vy = Math.abs(ball.vy) * 0.5; }
      /* squash on impact springs back; the ball rolls as it travels */
      ball.sq = lerp(ball.sq || 0, 0, 1 - Math.pow(0.00002, dt));
      ball.rot = (ball.rot || 0) + ball.vx * dt / 9;
      const sq = ball.sq || 0;
      ball.el.style.transform =
        `translate3d(${ball.x.toFixed(2)}px,${ball.y.toFixed(2)}px,0) translate(-50%,-50%) ` +
        `rotate(${ball.rot.toFixed(1)}deg) scale(${(1 + sq).toFixed(3)},${(1 - sq).toFixed(3)})`;
      if (now - ball.t0 > 25_000) stopBall(false);
    }
    ball.el.classList.toggle("occluded", !ball.held && coveredAt(ball.x, ball.y));
  }

  /* the brush follows the cursor and grooms whoever is under it */
  if (brushing) {
    brushEl.style.transform =
      `translate3d(${cursor.x.toFixed(2)}px,${cursor.y.toFixed(2)}px,0) translate(-50%,-50%) rotate(-24deg)`;
    for (const p of PETS) {
      if (p.asleep || p.carried || p.home) continue;
      const top = p.feetY - FOOT - p.hopY;
      if (Math.hypot(cursor.x - p.x, cursor.y - (top + BODY)) < 92) brushTick(p, now);
    }
  }

  /* the laser dot follows the cursor on a soft spring: quick, but with a
     gentle glide and a hint of wobble instead of frame-quantised lag */
  if (dot) {
    const t = (now - dot.t0) / 1000;
    const tx = clamp(cursor.x + Math.sin(t * 1.7) * 90, MARGIN, W - MARGIN);
    const ty = clamp(cursor.y + Math.cos(t * 1.3) * 48, 90, groundY() - 30);
    dot.vx = (dot.vx || 0) + (tx - dot.x) * 300 * dt;
    dot.vy = (dot.vy || 0) + (ty - dot.y) * 300 * dt;
    const damp = Math.pow(0.0009, dt);
    dot.vx *= damp;
    dot.vy *= damp;
    dot.x += dot.vx * dt;
    dot.y += dot.vy * dt;
    dot.el.style.transform =
      `translate3d(${dot.x.toFixed(2)}px,${dot.y.toFixed(2)}px,0) translate(-50%,-50%)`;
    dot.el.classList.toggle("occluded", coveredAt(dot.x, dot.y));
    if (now > dot.until) stopChase(false);
  }

  /* the treat in your hand rides the cursor; a bitten treat arcs to the mouth */
  if (held) {
    tickTreat(dt);
    if (now - held.t > 30_000) cancelTreat(false);
  }
  if (treatFly) {
    const f = treatFly;
    const u = clamp((now - f.t0) / f.dur, 0, 1);
    const e = u * u * (3 - 2 * u);
    const x1 = f.pet.x + f.pet.face * 10;
    const y1 = f.pet.feetY - FOOT - f.pet.hopY + BODY + 4;
    const x = lerp(f.x0, x1, e);
    const y = lerp(f.y0, y1, e) - Math.sin(u * Math.PI) * 48;
    f.el.style.transform =
      `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) translate(-50%,-100%) rotate(${(u * 240).toFixed(1)}deg)`;
    if (u >= 1) {
      f.el.hidden = true;
      f.el.classList.remove("held");
      eatTreat(f.pet, f.kind);
      treatFly = null;
    }
  }

  /* pet-to-pet play runs its own little script */
  if (duo) duoTick(now);

  /* affection, only when the two of them are out in the open */
  if (now > nextKiss && canAffection(now)) startKiss(true);
  else if (now > nextRide && canAffection(now)) startRide(true);

  /* and now and then one of them shows off all by itself */
  if (now > nextTrick) autoTrick(now);

  if (!duo && now > nextDuo && !toy && !ball && !held && !dot && !brushing && !sleeping &&
      !kiss && !ride && now > callUntil &&
      PETS.every((p) => !p.asleep && !p.carried && !p.home && !p.trick && now > p.petUntil)) {
    startDuo(true);
  }

  for (const p of PETS) {
    if (p.home) continue;
    if (!p.asleep) {
      p.mood = clamp(p.mood - dt * 0.00022, 0.15, 1);
    }
    think(p, now, dt);
    if (p === nemo && cuddle) cuddleTick(now);
    p.bot.update();
    p.bot.draw();
    place(p, now);
  }

  if (wardrobeOpen && previewBot) { previewBot.update(); previewBot.draw(); }

  /* the island is part of the desktop too: it hides behind windows and the
     Start menu, and peeks back when the pointer comes to the top. */
  dock.classList.toggle("away", !dockVisible());

  updatePerch();
  refreshTreatTarget();

  const hour = new Date().getHours();
  const night = hour >= 22 || hour < 7;
  if (!sleeping && now - lastInteract > (night ? 150_000 : 240_000)) setSleeping(true);

  requestAnimationFrame(frame);
}

/* a soft purr, added to the shared sound library */
Snd.lib.purr = function () {
  this.tone({ f: 230, to: 185, d: 0.42, type: "triangle", g: 0.018, vib: 16, vibf: 7 });
};

/* ── boot ─────────────────────────────────────────────────────────────── */
/* A tiny opt-in state probe for the headless checks (never active in the app). */
if (location.search.includes("debug")) {
  window.__petsDebug = () => ({
    duo: duo && duo.phase,
    kiss: kiss && kiss.phase,
    ride: ride && ride.phase,
    trick: PETS.filter((p) => p.trick).map((p) => p.id),
    flyingTreat: !!treatFly,
    riding: nini.riding,
    wardrobe: wardrobeOpen ? wardrobeTab : null,
    looks: { nemo: { ...looks.nemo }, nini: { ...looks.nini } },
    styles: { nemo: nemo.bot.style, nini: nini.bot.style },
  });
}
load();
layout();
paintDock();
hydrateHome();
for (const p of PETS) { p.bot.tg.sit = 0; }
requestAnimationFrame(frame);
setTimeout(() => { report(true); firstRun(); }, 60);
setTimeout(() => checkUpdates(false), 15_000);
setInterval(() => checkUpdates(false), 6 * 3600 * 1000);
setInterval(save, 5000);
window.addEventListener("beforeunload", save);

/* after a long absence, they are just happy you are back — hearts, no words */
setTimeout(() => {
  if (awayHours < 3 || sleeping || startOpen) return;
  for (const p of PETS) {
    if (p.home) continue;
    p.bot.emote("love", 1800, true);
    p.bot.emit("heart", 3);
    p.mood = clamp(p.mood + 0.04, 0, 1);
  }
  Snd.play("love");
}, 2200);
