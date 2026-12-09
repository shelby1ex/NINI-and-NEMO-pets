/* Nemo & Nini — desktop pets.
 *
 * Two companions live at the bottom of the real Windows desktop. They wander,
 * sit, nap, look at your cursor, get petted, eat cookies and chase a butterfly.
 *
 * This page is the whole front end of the Tauri overlay: the Rust side makes the
 * window transparent, always-on-top and click-through, streams the real taskbar
 * height and the real cursor, and exposes `set_click_through`. Everything else
 * happens here.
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

let W = window.innerWidth;
let H = window.innerHeight;
let taskbar = 0;                     // real taskbar height, CSS px (0 = none)
const groundY = () => H - taskbar - 2;

const cursor = { x: W / 2, y: H / 2 };
let wins = [];                       // real top-level windows, from desktop:update

/* ── state ────────────────────────────────────────────────────────────── */
const KEY = "nemo-nini.pets.v1";
let sleeping = false;
let introDone = false;
let lastInteract = NOW();
let nextChat = NOW() + 42_000;

let cookie = null;                   // { x, kind, el, t }
let toy = null;                      // { x, y, ax, el, t0, until }
let callX = 0, callUntil = 0;
let ball = null;                     // { x, y, vx, vy, el, held, t0 }
let dot = null;                      // { x, y, el, t0, until }
let brushing = false;                // brush follows the cursor
let duo = null;                      // { until, auto }
let nextDuo = NOW() + 95_000;        // when the two may start playing on their own

const nemo = makePet("nemo");
const nini = makePet("nini");
const PETS = [nemo, nini];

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
    asleep: false, carried: false,
    petUntil: 0, lastHeart: 0, happyT: 0,
    nextHop: 0, called: false,
    trick: 0, hasBall: false, duoMeet: false, nextNuzzle: 0, lastBrush: 0,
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

/* ── persistence ──────────────────────────────────────────────────────── */
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      mood: { nemo: nemo.mood, nini: nini.mood },
      sleeping,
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
    const hours = Math.max(0, (Date.now() - s.lastSeen) / 3_600_000);
    const drop = Math.min(0.28, hours * 0.012);
    nemo.mood = clamp(nemo.mood - drop, 0.15, 1);
    nini.mood = clamp(nini.mood - drop, 0.15, 1);
  }
  introDone = !!s.seenIntro;
  if (s.sleeping) setTimeout(() => setSleeping(true, true), 60);
}

/* ── wake / sleep ─────────────────────────────────────────────────────── */
function setSleeping(v, silent) {
  if (v) {
    if (toy) stopPlay(true);
    if (ball) stopBall(true);
    if (dot) stopChase(true);
    if (brushing) endBrush(true);
    if (duo) endDuo(true);
    if (cookie) clearTreat();
    for (const p of PETS) { p.trick = 0; p.hasBall = false; }
  }
  for (const p of PETS) {
    p.asleep = v;
    if (v) { p.vx = 0; p.petUntil = 0; p.carried = false; }
    p.bot.setState(v ? "sleeping" : "idle");
  }
  sleeping = v;
  paintDock();
  save();
  if (!silent) Snd.play(v ? "yawn" : "greet");
}

function wakeAll() { if (sleeping) setSleeping(false); }

function wakePet(p) {
  if (!p.asleep) return;
  p.asleep = false;
  p.bot.setState("idle");
  p.bot.look.x = 0; p.bot.look.y = -0.2;
  sleeping = PETS.every(q => q.asleep);
  paintDock();
  Snd.play("peek");
}

/* ── petting ──────────────────────────────────────────────────────────── */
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

/* ── treats ───────────────────────────────────────────────────────────── */
const TREATS = {
  cookie:     { name: "cookie",     mood: 0.16 },
  donut:      { name: "donut",      mood: 0.20 },
  strawberry: { name: "strawberry", mood: 0.22 },
};
const FAVE = { nemo: "cookie", nini: "strawberry" };

/* Only one game runs at a time: starting something new puts the rest away. */
function clearActivities(except) {
  if (except !== "play" && toy) stopPlay(true);
  if (except !== "food" && cookie) clearTreat();
  if (except !== "ball" && ball) stopBall(true);
  if (except !== "chase" && dot) stopChase(true);
  if (except !== "brush" && brushing) endBrush(true);
  if (except !== "duo" && duo) endDuo(true);
  if (except !== "trick") for (const p of PETS) p.trick = 0;
}

/* ── feeding ──────────────────────────────────────────────────────────── */
function clearTreat() {
  if (!cookie) return;
  const el = cookie.el;
  cookie = null;
  el.classList.add("eaten");
  setTimeout(() => { el.hidden = true; el.classList.remove("eaten"); }, 420);
}

function dropTreat(kind = "cookie") {
  lastInteract = NOW();
  wakeAll();
  if (sleeping) setSleeping(false);
  clearActivities("food");
  for (const p of PETS) { p.winId = null; p.called = false; }   // they hop down from the windows
  if (cookie) { // only one at a time: nudge the one already down
    cookie.el.classList.remove("pulse");
    void cookie.el.offsetWidth;
    cookie.el.classList.add("pulse");
    Snd.play("blip");
    return;
  }
  const k = kind in TREATS ? kind : "cookie";
  const t = TREATS[k];
  const x = clamp(cursor.x, MARGIN + 26, W - MARGIN - 26);
  const el = document.getElementById("cookie");
  el.dataset.kind = k;
  el.hidden = false;
  el.classList.remove("eaten");
  el.style.transform = `translate3d(${x}px,${groundY()}px,0) translate(-50%,-100%)`;
  cookie = { x, kind: k, el, t: NOW() };
  Snd.play("blip");
  Snd.play("peek");
  if (Math.random() < 0.55) {
    const emoji = k === "cookie" ? "🍪" : k === "donut" ? "🍩" : "🍓";
    say("nini", `A ${t.name}! ${emoji}`, 1700);
  }
}

function dropCookie() { dropTreat("cookie"); }

function eatCookie(p) {
  if (!cookie) return;
  const c = cookie;
  cookie = null;
  c.el.classList.add("eaten");
  setTimeout(() => { c.el.hidden = true; c.el.classList.remove("eaten"); }, 420);

  const fav = FAVE[p.id] === c.kind;
  p.bot.squash();
  p.bot.emote(fav ? "love" : "happy", 1700, true);
  p.bot.emit("heart", fav ? 6 : 4);
  p.bot.emit("spark", 3);
  p.mood = clamp(p.mood + (TREATS[c.kind]?.mood || 0.16) * (fav ? 1.4 : 1), 0, 1);
  Snd.play("gulp");
  if (fav) {
    Snd.play("love");
    say(p.id, p.id === "nemo" ? "My favourite! 💖" : "Strawberries are mine! 💖", 2000);
  }
  const other = p === nemo ? nini : nemo;
  other.bot.emote("surprised", 850, true);
  save();
}

/* ── playing ──────────────────────────────────────────────────────────── */
function startPlay() {
  lastInteract = NOW();
  wakeAll();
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
  if (Math.random() < 0.7) say("nemo", "Catch the butterfly! 🦋", 2100);
  paintDock();
}

function stopPlay(silent) {
  if (!toy) return;
  toy.el.hidden = true;
  toy = null;
  if (!silent) {
    for (const p of PETS) {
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
  if (sleeping) setSleeping(false);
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
    el, held: null, t0: NOW(),
  };
  Snd.play("pop");
  if (Math.random() < 0.7) say("nemo", "Throw the ball! 🎾", 1900);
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
  other.bot.emote("happy", 900, true);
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
  say(p.id, "Got it! 🎾", 2000);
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
  say("nini", "Brush me! 🪮", 1800);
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
  say("nemo", "Laser dot! 🔴", 1800);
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
const TRICK_LINES = {
  nemo: ["Watch this! ✨", "Ta-da! 🐾", "I can spin!"],
  nini: ["Look at me! ✨", "Dance with me!", "Ta-da! 🦋"],
};

function doTrick() {
  lastInteract = NOW();
  wakeAll();
  if (sleeping) setSleeping(false);
  clearActivities("trick");
  const p = PETS.reduce((a, b) => {
    const da = Math.hypot(cursor.x - a.x, cursor.y - (a.feetY - FOOT + BODY));
    const db = Math.hypot(cursor.x - b.x, cursor.y - (b.feetY - FOOT + BODY));
    return db < da ? b : a;
  });
  p.trick = { until: NOW() + 2200 };
  p.winId = null;
  p.vx = 0;
  p.bot.tg.sit = 0;
  const kind = Math.floor(Math.random() * 4);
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
  } else {
    p.bot.anim("stretch", [[0.18, 220, E.out], [0.18, 800, E.lin], [0, 280, E.inOut]]);
    p.bot.emote("proud", 1600, true);
  }
  p.bot.emit("spark", 4);
  Snd.play("proud");
  if (Math.random() < 0.85) say(p.id, TRICK_LINES[p.id][Math.floor(Math.random() * 3)], 2000);
  const other = p === nemo ? nini : nemo;
  other.bot.emote("happy", 1400, true);
  other.bot.emit("heart", 1);
  other.mood = clamp(other.mood + 0.02, 0, 1);
  paintDock();
}

/* ── the two of them playing together ─────────────────────────────────── */
function startDuo(auto) {
  if (duo) return;
  lastInteract = NOW();
  if (!auto) { wakeAll(); if (sleeping) setSleeping(false); }
  clearActivities("duo");
  for (const p of PETS) { p.winId = null; p.called = false; p.duoMeet = false; }
  duo = { until: NOW() + 9000, auto: !!auto };
  Snd.play("purr");
  if (!auto && Math.random() < 0.6) say("nini", "Let's play together! 🐾", 1900);
  paintDock();
}

function endDuo(silent) {
  if (!duo) return;
  duo = null;
  for (const p of PETS) {
    p.duoMeet = false;
    if (!silent) {
      p.bot.emote("happy", 1400, true);
      p.bot.emit("heart", 2);
      p.mood = clamp(p.mood + 0.04, 0, 1);
    }
  }
  if (!silent) Snd.play("love");
  nextDuo = NOW() + 110_000 + Math.random() * 90_000;
  save();
  paintDock();
}

/* ── calling ──────────────────────────────────────────────────────────── */
function callPets() {
  lastInteract = NOW();
  wakeAll();
  clearActivities("call");
  callX = clamp(cursor.x, MARGIN, W - MARGIN);
  callUntil = NOW() + 5000;
  for (const p of PETS) { p.called = false; p.winId = null; }
  Snd.play("peek");
  Snd.play("greet");
}

/* ── per-frame update ─────────────────────────────────────────────────── */
function think(p, now, dt) {
  const bot = p.bot;
  const sup = supportOf(p);
  p.floorY = sup.y;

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

  const focus = dot || ball || toy || cursor;
  const dx = focus.x - cx, dy = focus.y - cy;
  const near = Math.hypot(cursor.x - cx, cursor.y - cy) < 120;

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

  /* the renderer mirrors the whole body with `face`, so the gaze does too:
     without this the pets look away from the cursor while facing left. */
  bot.look.x = clamp((dx / 260) * p.face, -0.85, 0.85);
  bot.look.y = clamp(dy / 260, -0.85, 0.85);

  /* carried: hangs from the cursor, legs dangling */
  if (p.carried) {
    p.x = clamp(cursor.x, 26, W - 26);
    p.feetY = clamp(cursor.y + (FOOT - BODY), 4, groundY());
    p.vx = 0; p.vy = 0;
    p.walk = lerp(p.walk, 0, 1 - Math.pow(0.001, dt));
    bot.tg.sit = 0;
    bot.tg.hold = 1;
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

  /* choose what to do */
  let mode = "wander";
  let target = p.goalX;
  if (now < p.petUntil) {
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
    const mid = (p.x + other.x) / 2;
    target = p.id === "nemo" ? mid - 30 : mid + 30;
    if (Math.abs(p.x - target) < 16) {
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
  } else if (toy) {
    mode = "play";
    target = toy.x + (p.id === "nini" ? 44 : -44);
  } else if (cookie) {
    mode = "food";
    target = cookie.x + (p.id === "nini" ? 26 : -26);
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
  const far = Math.abs(dist) > 170;
  const speed = (mode === "play" || mode === "chase") ? RUN
    : (mode === "food" || mode === "call" || mode === "ball" || mode === "duo") ? TROT
    : WALK;
  const wantV = (mode === "pet" || mode === "look" || Math.abs(dist) < 7)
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
  const wantSit = !toy && !cookie && !ball && !dot && !duo && !brushing && !p.trick &&
    (mode === "wander" || mode === "look") && !moving &&
    now - p.idleSince > 3800;
  bot.tg.sit = wantSit ? 1 : 0;

  /* reach the thing that was asked for */
  if (mode === "food" && cookie && Math.abs(p.x - cookie.x) < 34) eatCookie(p);
  else if (mode === "ball" && ball) {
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

  applyPose(p);
}

function applyPose(p) {
  const bot = p.bot;
  bot.s.face = p.face; bot.tg.face = p.face;
  bot.s.gait = p.gait; bot.tg.gait = p.gait;
  bot.s.walk = p.walk; bot.tg.walk = p.walk;
  bot.s.legs = 1; bot.tg.legs = 1;
}

function place(p) {
  const top = p.feetY - FOOT - p.hopY;
  p.el.style.transform =
    `translate3d(${(p.x - SIZE / 2).toFixed(2)}px,${top.toFixed(2)}px,0)`;

  const air = Math.max(0, p.floorY - p.feetY) + p.hopY;
  const k = clamp(1 - air / 260, 0.3, 1);
  p.shadow.style.transform =
    `translate3d(${p.x.toFixed(2)}px,${(p.floorY - 2).toFixed(2)}px,0) translate(-50%,-50%) scale(${k.toFixed(3)})`;
  p.shadow.style.opacity = String((p.asleep ? 0.55 : 0.9) * k);

  const petting = NOW() < p.petUntil;
  const cx = p.x, cy = top + BODY;
  const near = Math.hypot(cursor.x - cx, cursor.y - cy) < 120;
  const show = petting || p.carried || (near && !p.asleep);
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

/* ── ambient speech ───────────────────────────────────────────────────── */
const bubble = document.getElementById("bubble");
let bubbleTarget = null;
let bubbleTimer = 0;

function say(id, text, ms = 2200) {
  const p = id === "nini" ? nini : id === "nemo" ? nemo : null;
  bubbleTarget = p;
  bubble.textContent = text;
  bubble.classList.add("on");
  placeBubble();
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubble.classList.remove("on"), ms);
}

function placeBubble() {
  if (!bubble.classList.contains("on") || !bubbleTarget) return;
  const p = bubbleTarget;
  const top = p.feetY - FOOT - p.hopY;
  bubble.style.transform =
    `translate3d(${p.x.toFixed(2)}px,${(top - 2).toFixed(2)}px,0) translate(-50%,-100%)`;
}

const CHAT = {
  nemo: ["I'm hungry… 🍪", "Pet me? Please?", "Do you like my fluff?", "I found a good spot on the taskbar.",
         "Nini stole my cookie.", "Want to play? 🦋", "I'm the brave one, you know.", "Boop my nose. Go on."],
  nini: ["My butterfly says hi 🦋", "Can we play?", "I'm not sleepy. You're sleepy.",
         "This desktop is comfy.", "Feed Nemo, he's dramatic.", "Pet me behind the ears.",
         "I saw a cursor. It looked at me.", "Let's take a nap together 🌙"],
};

function maybeChat(now) {
  if (now < nextChat) return;
  nextChat = now + 55_000 + Math.random() * 65_000;
  if (toy || cookie || ball || dot || brushing || duo || sleeping) return;
  const awake = PETS.filter(p => !p.asleep && !p.carried && now > p.petUntil);
  if (!awake.length) return;
  const p = awake[Math.floor(Math.random() * awake.length)];
  const lines = CHAT[p.id];
  say(p.id, lines[Math.floor(Math.random() * lines.length)]);
}

/* ── dock ─────────────────────────────────────────────────────────────── */
const dock = document.getElementById("dock");
const hint = document.getElementById("hint");
const perchEl = document.getElementById("perch");
const brushEl = document.getElementById("brush");
const treatsEl = document.getElementById("treats");

function paintDock() {
  dock.querySelector('[data-act="sleep"]').classList.toggle("on", sleeping);
  dock.querySelector('[data-act="play"]').classList.toggle("on", !!toy);
  dock.querySelector('[data-act="ball"]').classList.toggle("on", !!ball);
  dock.querySelector('[data-act="chase"]').classList.toggle("on", !!dot);
  dock.querySelector('[data-act="brush"]').classList.toggle("on", brushing);
  dock.querySelector('[data-act="duo"]').classList.toggle("on", !!duo);
  dock.querySelector('[data-act="trick"]').classList.toggle("on", PETS.some((p) => !!p.trick));
}

function toggleTreats(open) {
  const on = open === undefined ? !treatsEl.classList.contains("on") : open;
  treatsEl.classList.toggle("on", on);
  dock.querySelector('[data-act="treats"]').classList.toggle("on", on);
  if (on) hint.classList.remove("on");
}

dock.addEventListener("pointerdown", () => { lastInteract = NOW(); unlock(); }, true);
dock.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  lastInteract = NOW();
  unlock();
  hint.classList.remove("on");
  const act = b.dataset.act;
  if (act === "treats") toggleTreats();
  else if (act === "play") startPlay();
  else if (act === "ball") throwBall();
  else if (act === "brush") toggleBrush();
  else if (act === "trick") doTrick();
  else if (act === "chase") toggleChase();
  else if (act === "duo") startDuo(false);
  else if (act === "call") callPets();
  else if (act === "sleep") setSleeping(!sleeping);
  Snd.play("blip");
});

treatsEl.addEventListener("click", (e) => {
  const b = e.target.closest("[data-treat]");
  if (!b) return;
  lastInteract = NOW();
  unlock();
  dropTreat(b.dataset.treat);
  toggleTreats(false);
  Snd.play("blip");
});

window.addEventListener("pointerdown", (e) => {
  if (!treatsEl.classList.contains("on")) return;
  if (e.target.closest("#treats") || e.target.closest('[data-act="treats"]')) return;
  toggleTreats(false);
}, true);

/* ── pointer: pet, stroke, carry ──────────────────────────────────────── */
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
    press = { id: p.id, sx: e.clientX, sy: e.clientY, t: NOW(), drag: false };
    try { p.el.setPointerCapture(e.pointerId); } catch (_) {}
    cursor.x = e.clientX; cursor.y = e.clientY;
    busy = true; busyAt = performance.now();
    report(true);
    petStart(p);
    if (bubble.classList.contains("on")) bubble.classList.remove("on");
    hint.classList.remove("on");
  });
}

window.addEventListener("pointermove", (e) => {
  cursor.x = e.clientX; cursor.y = e.clientY;
  lastX = cursor.x; lastY = cursor.y; known = true;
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
    const top = p.feetY - FOOT - p.hopY;
    const cx = p.x, cy = top + BODY;
    const nx = (x - cx) / HIT_RX, ny = (y - cy) / HIT_RY;
    if (nx * nx + ny * ny <= 1) return true;
  }
  const r = dock.getBoundingClientRect();
  if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) return true;
  if (treatsEl.classList.contains("on")) {
    const t = treatsEl.getBoundingClientRect();
    if (x >= t.left - 6 && x <= t.right + 6 && y >= t.top - 6 && y <= t.bottom + 6) return true;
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
  hint.style.top = "74px";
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

if (TAU && TAU.event) {
  TAU.event.listen("desktop:update", (e) => {
    const d = e.payload || {};
    const next = Number(d.taskbar_h) || 0;
    if (Math.abs(next - taskbar) > 0.5) { taskbar = next; layout(); }
    wins = (Array.isArray(d.windows) ? d.windows : []).filter(
      (w) => !w.minimized && w.w > 140 && w.h > 90 && w.y > 2 && w.title !== "Nemo & Nini",
    );
  });
  TAU.event.listen("desktop:cursor", (e) => {
    const p = e.payload || {};
    if (typeof p.x !== "number" || typeof p.y !== "number") return;
    cursor.x = p.x; cursor.y = p.y;
    lastX = p.x; lastY = p.y; known = true;
    report(false);
  });
  TAU.event.listen("pets:feed", () => dropCookie());
  TAU.event.listen("pets:play", () => startPlay());
  TAU.event.listen("pets:call", () => callPets());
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
  setTimeout(() => say("nemo", "Hi! I'm Nemo 🐾", 2400), 900);
  setTimeout(() => say("nini", "and I'm Nini 🦋", 2400), 3500);
  setTimeout(() => say("nemo", "Pet us, feed us, or play with us!", 3400), 6300);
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
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      if (ball.y > floor) {
        ball.y = floor;
        ball.vy *= -0.42;
        ball.vx *= 0.86;
        if (Math.abs(ball.vy) < 70) ball.vy = 0;
        if (Math.abs(ball.vx) < 14) ball.vx = 0;
      }
      if (ball.x < MARGIN) { ball.x = MARGIN; ball.vx = Math.abs(ball.vx) * 0.7; }
      if (ball.x > W - MARGIN) { ball.x = W - MARGIN; ball.vx = -Math.abs(ball.vx) * 0.7; }
      if (ball.y < 4) { ball.y = 4; ball.vy = Math.abs(ball.vy) * 0.5; }
      ball.el.style.transform =
        `translate3d(${ball.x.toFixed(2)}px,${ball.y.toFixed(2)}px,0) translate(-50%,-50%)`;
      if (now - ball.t0 > 25_000) stopBall(false);
    }
  }

  /* the brush follows the cursor and grooms whoever is under it */
  if (brushing) {
    brushEl.style.transform =
      `translate3d(${cursor.x.toFixed(2)}px,${cursor.y.toFixed(2)}px,0) translate(-50%,-50%) rotate(-24deg)`;
    for (const p of PETS) {
      if (p.asleep || p.carried) continue;
      const top = p.feetY - FOOT - p.hopY;
      if (Math.hypot(cursor.x - p.x, cursor.y - (top + BODY)) < 92) brushTick(p, now);
    }
  }

  /* the laser dot slides after the cursor with a little wobble */
  if (dot) {
    const t = (now - dot.t0) / 1000;
    dot.x = lerp(dot.x, clamp(cursor.x + Math.sin(t * 1.7) * 150, MARGIN, W - MARGIN), 1 - Math.pow(0.25, dt));
    dot.y = lerp(dot.y, clamp(cursor.y + Math.cos(t * 1.3) * 70, 90, groundY() - 30), 1 - Math.pow(0.25, dt));
    dot.el.style.transform =
      `translate3d(${dot.x.toFixed(2)}px,${dot.y.toFixed(2)}px,0) translate(-50%,-50%)`;
    if (now > dot.until) stopChase(false);
  }

  /* pet-to-pet play: starts on its own now and then, and ends quietly */
  if (duo && now > duo.until) endDuo(false);
  if (!duo && now > nextDuo && !toy && !ball && !cookie && !dot && !brushing && !sleeping &&
      now > callUntil &&
      PETS.every((p) => !p.asleep && !p.carried && !p.trick && now > p.petUntil)) {
    startDuo(true);
  }

  if (cookie && now - cookie.t > 14_000) {
    const el = cookie.el;
    cookie = null;
    el.classList.add("eaten");
    setTimeout(() => { el.hidden = true; el.classList.remove("eaten"); }, 420);
  }

  for (const p of PETS) {
    if (!p.asleep) {
      p.mood = clamp(p.mood - dt * 0.00022, 0.15, 1);
    }
    think(p, now, dt);
    p.bot.update();
    p.bot.draw();
    place(p);
  }

  if (bubble.classList.contains("on")) placeBubble();
  updatePerch();
  maybeChat(now);

  if (!sleeping && now - lastInteract > 240_000) setSleeping(true);

  requestAnimationFrame(frame);
}

/* ── updates ────────────────────────────────────────────────────────────
 * The app ships with an updater pointed at the GitHub release feed
 * (`latest.json`). A quiet check runs shortly after launch; the tray's
 * "Check for updates" asks for one on demand. Installation is in-place and the
 * app relaunches itself — no installer window, no lost pets. */
let pendingUpdate = null;
let updating = false;

function setBubbleText(text) {
  bubble.textContent = text;
  bubble.classList.add("on");
  placeBubble();
}

async function checkUpdates(manual) {
  if (!TAU) {
    if (manual) say("nini", "Updates only work in the desktop app 🌙", 2600);
    return;
  }
  if (updating) return;
  try {
    const up = await checkUpdate();
    if (!up) {
      if (manual) say("nini", "I'm already up to date ✨", 2800);
      return;
    }
    pendingUpdate = up;
    if (manual) installUpdate();
    else say("nini", `Version ${up.version} is ready! Right-click my tray icon → "Install update".`, 6500);
  } catch (_) {
    if (manual) say("nemo", "I couldn't check for updates 😕", 3200);
  }
}

async function installUpdate() {
  const up = pendingUpdate;
  if (!up || updating) return;
  updating = true;
  clearTimeout(bubbleTimer);
  setBubbleText("Downloading my new collar…");
  let total = 0, got = 0;
  try {
    await up.downloadAndInstall((ev) => {
      if (ev.event === "Started") {
        total = ev.data.contentLength || 0;
      } else if (ev.event === "Progress") {
        got += ev.data.chunkLength || 0;
        const pct = total ? Math.round((got / total) * 100) : 0;
        setBubbleText(`Updating… ${pct}%`);
      } else if (ev.event === "Finished") {
        setBubbleText("Installing…");
      }
    });
    setBubbleText("All done! I'll be right back 🐾");
    await new Promise((r) => setTimeout(r, 1200));
    await relaunchApp();
  } catch (_) {
    updating = false;
    pendingUpdate = null;
    say("nemo", "That update didn't finish. I'll try again later.", 4200);
  }
}

/* ── boot ─────────────────────────────────────────────────────────────── */
load();
layout();
paintDock();
for (const p of PETS) { p.bot.tg.sit = 0; }
requestAnimationFrame(frame);
setTimeout(() => { report(true); firstRun(); }, 60);
setTimeout(() => checkUpdates(false), 15_000);
setInterval(() => checkUpdates(false), 6 * 3600 * 1000);
setInterval(save, 5000);
window.addEventListener("beforeunload", save);

/* a soft purr, added to the shared sound library */
Snd.lib.purr = function () {
  this.tone({ f: 230, to: 185, d: 0.42, type: "triangle", g: 0.018, vib: 16, vibf: 7 });
};
