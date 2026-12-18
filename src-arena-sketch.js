// noprotect  (tells the p5 web editor not to rewrite our loops)
// =====================================================================
//  PROMPT & PLAY · MASCOT ARENA (projector / big screen)
//  Every mascot that joins from Mascot Lab or a tablet takes a seat in the
//  stands. One at a time, each mascot gets a turn in the spotlight on the
//  STAGE, while its maker shows off its moods with the tablet's sensors.
//  Facilitator: → next · ← back · Space pause · click a mascot = on stage now
//
//  Why it doesn't lag with 25+ mascots:
//  - Each mascot's code arrives ONCE (when it joins). After that players
//    only send tiny "mood" messages, and only when the mood changes.
//  - Each mascot is drawn once per mood into a saved picture, and the arena
//    background is drawn once into a saved picture too. Every frame the
//    arena just moves pictures around, which is very cheap.
// =====================================================================

// ---------------- SETTINGS ----------------
const ABLY_KEY = "PASTE_YOUR_ABLY_KEY_HERE"; // same key as the other sketches
const LOBBY = "pp:lobby";         // players send here
const LOBBY_CTL = "pp:lobby-ctl"; // the arena talks back here (roll call)
const GONE_AFTER = 25000;         // ms with no sign of life before a mascot leaves
const MAX_MASCOTS = 40;
const PIC = 240;                  // size of each saved mascot picture (pixels)
const STAGE_TIME = 20000;         // how long each mascot's turn on stage lasts (ms)

const SENSORS = ["shake", "tilt", "shout", "cover", "tap"];
const ACTIONS = ["none", "bounce", "spin", "wiggle", "grow", "shrink", "float", "flash"];
const C = { bg1: "#1B0D22", bg2: "#3A1D47", yellow: "#EBE24A", pink: "#FF8FB1", blue: "#7FB2E5", green: "#7EE0A1", plum: "#3D2245", line: "#5A3A63" };

// Things the AI sometimes adds that would break the game (blank screen, frozen
// sketch, new canvas). Inside the mascot's code these names do nothing.
const BLOCKED = ["createCanvas", "resizeCanvas", "background", "clear", "noLoop", "loop", "redraw", "frameRate", "noCanvas", "remove", "fullscreen", "setup", "draw", "windowResized"];
const NOOP = () => {};

// Mascot code may only draw: reject code that reaches outside the mascot (same check as Mascot Lab)
const NOT_ALLOWED = /\b(document|window|globalThis|fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|eval|import|require|loadImage|loadSound|loadJSON|loadStrings|createButton|createInput|createElement|createSelect|createCapture|navigator|cookie)\b/;
function codeProblem(src) {
  const plain = src.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""');
  const m = plain.match(NOT_ALLOWED);
  if (m) return `uses "${m[1]}"`;
  if (/while\s*\(\s*(true|1)\s*\)|for\s*\(\s*;\s*;\s*\)/.test(plain)) return "has a loop that never ends";
  return "";
}

// ---------------- STATE ----------------
let players = new Map(); // id → { info, pics, mood, last, born, x, y, s, tx, ty, ts, onStage }
let queue = [];          // joins waiting to be drawn into pictures
let ticker = [];         // announcer messages
let sparks = [];         // confetti bursts
let stageId = null;      // the mascot on stage now
let stageOrder = [];     // whose turn is next (ids, in the order they joined)
let stageStart = 0, paused = false, pausedLeft = 0;
let ably = null, ctl = null, status = "connecting…";
let lastRollCall = -99999, lastRank = 0;
let arenaBg = null;      // the arena background, drawn once per screen size
let geo = {};            // layout sizes for this screen

// =====================================================================
function setup() {
  createCanvas(windowWidth, windowHeight);
  pixelDensity(1); // projectors don't need retina pixels: 4× less work
  textAlign(CENTER, CENTER);
  textFont("system-ui");
  buildArena();
  makeControls();
  window.focus();
  if (typeof Ably === "undefined") { status = "Replace index.html with the ARENA one (it loads Ably)."; return; }
  const key = ABLY_KEY.startsWith("PASTE") ? "" : ABLY_KEY;
  if (!key) { status = "Paste the Ably key at the top of the arena sketch."; return; }
  ably = new Ably.Realtime(key);
  ably.connection.on((s) => (status = s.current === "connected" ? "online" : s.current));
  const ch = ably.channels.get(LOBBY);
  ctl = ably.channels.get(LOBBY_CTL, { modes: ["PUBLISH"] });
  ch.subscribe("join", (m) => onJoin(m.data || {}));
  ch.subscribe("mood", (m) => onMood(m.data || {}));
  ch.subscribe("ping", (m) => onPing(m.data || {}));
  ch.subscribe("leave", (m) => ((m.data && m.data.ids) || []).forEach((id) => leave(id)));
  // Arena just (re)started: ask everyone already in it to say hello again
  ably.connection.once("connected", () => setTimeout(rollCall, 800));
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); buildArena(); }

function rollCall() {
  if (!ctl || millis() - lastRollCall < 4000) return;
  lastRollCall = millis();
  ctl.publish("rollcall", {});
}

// ---------------- messages ----------------
function onJoin(d) {
  if (!d.id || typeof d.src !== "string" || d.src.length > 20000) return;
  const p = players.get(d.id);
  if (p && p.src === d.src) { p.last = millis(); p.mood = d.mood || 1; return; } // already here
  if (!p && players.size >= MAX_MASCOTS) return;
  queue.push(d);
}
function onMood(d) {
  const p = players.get(d.id);
  if (!p) return rollCall(); // a mascot we don't know yet (arena was reloaded)
  const m = [1, 2, 3].includes(d.mood) ? d.mood : 1;
  if (m !== 1 && m !== p.mood) burst(p.x, p.y - p.s * 0.3, p.onStage ? 24 : 5);
  p.mood = m;
  p.last = millis();
}
function onPing(d) {
  let unknown = false;
  (d.ids || []).forEach((id) => { const p = players.get(id); if (p) p.last = millis(); else unknown = true; });
  if (unknown) rollCall();
}
function leave(id) {
  const p = players.get(id);
  if (p) say(`${p.info.name} left the arena`);
  players.delete(id);
  stageOrder = stageOrder.filter((x) => x !== id);
  if (stageId === id) { stageId = null; nextTurn(0); }
}
function say(text) { ticker.push({ text, t: millis() }); ticker = ticker.slice(-3); }

// ---------------- turn code into 3 pictures (runs once per join) ----------------
function compile(src) {
  if (codeProblem(src)) throw new Error("not allowed");
  const make = new Function(...BLOCKED, src + `
;return {
  info: typeof MASCOT !== "undefined" ? MASCOT : null,
  drawBody: typeof drawBody === "function" ? drawBody : null,
  drawMood1: typeof drawMood1 === "function" ? drawMood1 : null,
  drawMood2: typeof drawMood2 === "function" ? drawMood2 : null,
  drawMood3: typeof drawMood3 === "function" ? drawMood3 : null
};`);
  const m = make(...BLOCKED.map(() => NOOP));
  if (!m.info || !m.drawBody || !m.drawMood1 || !m.drawMood2 || !m.drawMood3) throw new Error("incomplete mascot");
  const info = m.info;
  info.name = String(info.name || "Mascot").slice(0, 20);
  [info.mood2, info.mood3].forEach((md, i) => {
    if (!md || typeof md !== "object") { info["mood" + (i + 2)] = md = {}; }
    if (!SENSORS.includes(md.when)) md.when = ["shake", "cover"][i];
    if (!ACTIONS.includes(md.action)) md.action = "bounce";
    md.feeling = String(md.feeling || ["Surprised", "Happy"][i]).slice(0, 20);
  });
  return m;
}

// The kid's code draws with normal p5 functions onto the main canvas,
// so we draw it in the corner, copy that square out, then wipe it.
function bake(m) {
  const pics = [];
  for (let mood = 1; mood <= 3; mood++) {
    clear();
    push();
    translate(PIC / 2, PIC / 2);
    scale((PIC * 0.86) / 200);
    stroke("#1A1A1A"); strokeWeight(4); fill(255);
    push(); m.drawBody(); pop();
    push(); m["drawMood" + mood](); pop();
    pop();
    pics.push(get(0, 0, PIC, PIC));
  }
  clear();
  return pics;
}

function processQueue() {
  // at most 2 new mascots per frame so a big rush of joins never freezes the screen
  for (let n = 0; n < 2 && queue.length; n++) {
    const d = queue.shift();
    try {
      const m = compile(d.src);
      const pics = bake(m);
      const old = players.get(d.id);
      const p = { info: m.info, pics, src: d.src, mood: d.mood || 1, last: millis(), born: old ? old.born : millis(), seed: random(1000),
        // new mascots walk in from the middle of the arena floor
        x: old ? old.x : width / 2, y: old ? old.y : height * 0.92, s: old ? old.s : 10, tx: 0, ty: 0, ts: 0 };
      players.set(d.id, p);
      if (!old) {
        say(`${m.info.name} entered the arena!`); burst(width / 2, height * 0.85, 30);
        stageOrder.push(d.id);
        if (!stageId) { stageId = d.id; stageStart = millis(); } // the first one goes straight on stage
      }
      lastRank = 0; // re-seat everyone
    } catch (e) { /* broken mascot: skip it, the arena keeps running */ }
  }
}

// =====================================================================
//  THE ARENA BACKGROUND (drawn once into a picture, then reused every frame)
// =====================================================================
function buildArena() {
  const W = width, H = height;
  geo = { W, H, titleH: max(90, H * 0.12), standsTop: max(150, H * 0.19), standsBottom: H * 0.55, floorY: H * 0.70 };
  const g = createGraphics(W, H);
  g.pixelDensity(1);
  // sky: dark at the top, plum near the floor
  for (let y = 0; y < H; y += 4) { g.noStroke(); g.fill(lerpColor(color(C.bg1), color(C.bg2), y / H)); g.rect(0, y, W, 4); }
  // the stands: curved steps, back to front
  const rows = 6;
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    const y = lerp(geo.standsTop + 10, geo.standsBottom + 30, t);
    g.noStroke(); g.fill(lerpColor(color("#2A1534"), color("#3F2250"), t));
    g.arc(W / 2, y + H * 0.55, W * (1.25 + t * 0.15), H * 1.2, PI + 0.05, TWO_PI - 0.05, CHORD);
    g.stroke(255, 255, 255, 14); g.strokeWeight(2); g.noFill();
    g.arc(W / 2, y + H * 0.55, W * (1.25 + t * 0.15), H * 1.2, PI + 0.05, TWO_PI - 0.05);
  }
  // the arena floor
  g.noStroke();
  g.fill("#4A2758"); g.ellipse(W / 2, H * 0.98, W * 1.3, H * 0.62);
  g.fill("#55306A"); g.ellipse(W / 2, H * 0.99, W * 1.0, H * 0.44);
  g.stroke(235, 226, 74, 60); g.strokeWeight(3); g.noFill(); g.ellipse(W / 2, H * 0.99, W * 0.8, H * 0.32);
  // the STAGE: a raised platform at the front, with lights along the edge
  const sw = W * 0.5, sh = H * 0.11, sx = W / 2, sy = H * 0.86;
  geo.stage = { x: sx, top: sy, w: sw, h: sh };
  g.noStroke();
  g.fill(0, 0, 0, 90); g.ellipse(sx, sy + sh * 0.9, sw * 1.15, sh * 0.6);
  g.fill("#2A1530"); g.rect(sx - sw / 2, sy, sw, sh, 0, 0, 16, 16);
  g.fill("#6B3A7E"); g.ellipse(sx, sy, sw, sh * 0.7);
  g.fill("#7E4A92"); g.ellipse(sx, sy - 3, sw * 0.94, sh * 0.58);
  for (let i = 0; i <= 12; i++) { g.fill(i % 2 ? C.yellow : "#FFFFFF"); g.circle(sx - sw * 0.46 + (sw * 0.92 * i) / 12, sy + sh * 0.55, max(6, sh * 0.1)); }

  // pennants on a string across the top
  g.stroke(255, 255, 255, 60); g.strokeWeight(2); g.noFill();
  g.beginShape(); for (let x = 0; x <= W; x += 20) { g.vertex(x, geo.titleH + 8 + sin((x / W) * PI) * 26); } g.endShape();
  const cols = [C.yellow, C.pink, C.blue, C.green];
  g.noStroke();
  for (let i = 0; 30 + i * 60 < W - 20; i++) { const x = 30 + i * 60;
    const y = geo.titleH + 8 + sin((x / W) * PI) * 26;
    g.fill(cols[i % 4]); g.triangle(x - 14, y, x + 14, y, x, y + 26);
  }
  // title banner
  g.fill(0, 0, 0, 90); g.rect(0, 0, W, geo.titleH);
  g.textAlign(CENTER, CENTER); g.textFont("system-ui"); g.textStyle(BOLD);
  g.fill(C.yellow); g.textSize(min(64, geo.titleH * 0.55)); g.text("MASCOT ARENA", W / 2, geo.titleH * 0.46);
  g.fill("#CDB8D4"); g.textStyle(NORMAL); g.textSize(min(18, geo.titleH * 0.17));
  g.text("Everyone gets a turn on stage: show off your mascot's moods with your tablet!", W / 2, geo.titleH * 0.84);
  arenaBg = g;
}

// =====================================================================
//  WHO SITS WHERE
// =====================================================================
function seatEveryone() {
  const list = [...players.values()];
  list.forEach((p) => (p.onStage = false));
  const W = geo.W, H = geo.H;
  // the mascot on stage: big, standing on the stage
  const star = players.get(stageId);
  if (star) {
    star.onStage = true;
    star.ts = min(H * 0.34, W * 0.2);
    star.tx = geo.stage.x; star.ty = geo.stage.top - star.ts * 0.4;
  }

  // everyone else: in the stands, an arch around the stage (middle high, ends lower).
  // Front row first, earliest joiners in the middle seats.
  const fans = list.filter((p) => !p.onStage).sort((a, b) => a.born - b.born);
  let base = min(W / 12, (geo.standsBottom - geo.standsTop) / 3.1);
  let rows;
  for (let tries = 0; tries < 14; tries++) {
    rows = [];
    let y = geo.standsBottom - base * 0.6;
    [1, 0.86, 0.74, 0.64].forEach((k, r) => {
      const s = base * k;
      if (r > 0) y -= (rows[r - 1].s * 0.5 + s * 0.55 + s * 0.3); // room for the name plate of the row in front
      if (y - s * 0.5 < geo.standsTop - base * 0.2) return;      // no room for this row
      rows.push({ s, y, cap: max(1, floor((W * 0.94) / (s * 1.12))) });
    });
    if (rows.reduce((a, r) => a + r.cap, 0) >= fans.length) break;
    base *= 0.9;
  }
  let i = 0;
  for (const row of rows) {
    const here = fans.slice(i, i + row.cap);
    i += here.length;
    // seats in this row, from the middle outwards (first to join get the middle seats)
    const n = here.length;
    const seats = [...Array(n).keys()].sort((u, v) => abs(u - (n - 1) / 2) - abs(v - (n - 1) / 2) || u - v);
    here.forEach((p, k) => {
      const x = W / 2 + (seats[k] - (n - 1) / 2) * row.s * 1.12;
      const dx = (x - W / 2) / (W / 2);
      p.tx = x; p.ty = row.y + dx * dx * row.s * 1.1; p.ts = row.s; // the ends come down, around the stage
    });
  }
}

// =====================================================================
//  DRAW
// =====================================================================
function draw() {
  processQueue(); // must run before the background: it borrows the canvas corner
  image(arenaBg, 0, 0);

  for (const [id, p] of players) { if (millis() - p.last > GONE_AFTER) leave(id); }
  // time for the next turn?
  if (paused) stageStart = millis() - (STAGE_TIME - pausedLeft); // the clock stands still while paused
  syncControls();
  if (stageId && !paused && millis() - stageStart > STAGE_TIME && stageOrder.length > 1) nextTurn(1);
  if (!stageId && stageOrder.length) nextTurn(0);
  if (millis() - lastRank > 1500) { seatEveryone(); lastRank = millis(); }

  // everyone glides to their seat
  for (const p of players.values()) {
    const k = 1 - pow(0.001, deltaTime / 1000 / 1.2);
    p.x = lerp(p.x, p.tx, k); p.y = lerp(p.y, p.ty, k); p.s = lerp(p.s, p.ts, k);
  }

  drawSpotlights();
  // stands: back rows first so front rows overlap them
  const fans = [...players.values()].filter((p) => !p.onStage).sort((a, b) => a.y - b.y);
  fans.forEach((p) => drawMascot(p, false));
  const star = players.get(stageId);
  if (star) { drawMascot(star, true); drawStageInfo(star); }
  drawSparks();
  drawInfo();
  if (!players.size) drawEmpty();
}

function drawSpotlights() {
  const t = millis() / 1000;
  noStroke();
  for (let i = 0; i < 3; i++) {
    const fromX = [0.08, 0.5, 0.92][i] * width;
    const aim = i === 1 ? width / 2 + sin(t * 0.5) * width * 0.35 : width / 2 + sin(t * 1.3 + i) * width * 0.04; // side lights stay on the stage
    fill(255, 245, 200, i === 1 ? 10 : 14);
    triangle(fromX - 20, 0, fromX + 20, 0, aim + 160, height);
    triangle(fromX - 20, 0, aim - 160, height, aim + 160, height);
  }
  // a pool of light on the stage
  fill(255, 245, 200, 26); ellipse(geo.stage.x, geo.stage.top, geo.stage.w * 0.7, geo.stage.h * 0.9);
}

// ---------------- turns on stage ----------------
function nextTurn(dir) {
  if (!stageOrder.length) { stageId = null; return; }
  const i = stageOrder.indexOf(stageId);
  stageId = stageOrder[((i < 0 ? 0 : i + dir) % stageOrder.length + stageOrder.length) % stageOrder.length];
  stageStart = millis(); paused = false;
  const p = players.get(stageId);
  if (p) { say(`On stage now: ${p.info.name}!`); if (geo.stage) burst(geo.stage.x, geo.stage.top - 40, 40); }
  lastRank = 0;
}
function putOnStage(id) {
  if (!players.has(id) || id === stageId) return;
  stageId = id; stageStart = millis(); paused = false; lastRank = 0;
  say(`On stage now: ${players.get(id).info.name}!`);
}

// Name, catchphrase, moods, countdown and "up next" for the mascot on stage
function drawStageInfo(p) {
  const S = geo.stage, info = p.info;
  const big = min(44, height * 0.045);
  // name plate on the front of the stage
  textStyle(BOLD); textSize(big);
  const nw = textWidth(info.name) + big * 1.4, ny = S.top + S.h * 0.22;
  fill(C.yellow); stroke("#1A1A1A"); strokeWeight(3); rect(S.x - nw / 2, ny - big * 0.72, nw, big * 1.44, big * 0.72); noStroke();
  fill("#2A1530"); text(info.name, S.x, ny);
  // countdown bar
  const left = constrain(1 - (millis() - stageStart) / STAGE_TIME, 0, 1);
  const bw = S.w * 0.5, by = S.top + S.h * 0.78;
  fill(255, 255, 255, 40); rect(S.x - bw / 2, by, bw, 8, 4);
  fill(paused ? C.pink : C.green); rect(S.x - bw / 2, by, bw * left, 8, 4);

  // catchphrase speech bubble, top right of the mascot
  if (info.catchphrase) {
    const fs = min(26, height * 0.026); textSize(fs); textStyle(BOLD);
    const q = `"${String(info.catchphrase).slice(0, 40)}"`, qw = textWidth(q) + fs * 1.4;
    const bx = constrain(p.x + p.s * 0.5, 20, width - qw - 20), byy = p.y - p.s * 0.12; // beside the mascot, below the stands
    fill("#FFFFFF"); rect(bx, byy - fs, qw, fs * 2, fs);
    triangle(bx + fs * 0.8, byy + fs * 0.6, bx + fs * 2, byy + fs * 0.9, bx - fs * 0.4, byy + fs * 1.7);
    fill("#2A1530"); textAlign(LEFT, CENTER); text(q, bx + fs * 0.7, byy); textAlign(CENTER, CENTER);
  }

  // the two moods and their sensors, left of the stage; the active one lights up
  const ms = min(22, height * 0.022); textSize(ms); textStyle(BOLD);
  const mx = S.x - S.w * 0.5 - ms;
  textAlign(RIGHT, CENTER);
  textSize(ms * 0.8); fill("#CDB8D4"); text("TRY IT ON YOUR TABLET", mx, S.top - ms * 1.2);
  textSize(ms);
  [2, 3].forEach((k, i) => {
    const md = info["mood" + k], on = p.mood === k;
    const label = `${md.when.toUpperCase()} → ${md.feeling}`, w = textWidth(label) + ms * 1.6;
    const y = S.top + ms * 0.8 + i * ms * 2.3;
    fill(on ? C.yellow : "rgba(20,8,26,0.85)"); stroke(on ? "#1A1A1A" : "rgba(255,255,255,0.3)"); strokeWeight(2);
    rect(mx - w, y - ms * 0.95, w, ms * 1.9, ms * 0.95); noStroke();
    fill(on ? "#2A1530" : "#FFFFFF"); text(label, mx - ms * 0.8, y);
  });

  // up next, right of the stage
  const i0 = stageOrder.indexOf(stageId);
  const next = [1, 2, 3].map((k) => players.get(stageOrder[(i0 + k) % stageOrder.length])).filter((x, j, a) => x && x !== p && a.indexOf(x) === j);
  textAlign(LEFT, CENTER);
  const nx = S.x + S.w * 0.5 + ms;
  textSize(ms * 0.8); fill(paused ? C.pink : "#CDB8D4");
  text(paused ? "PAUSED" : next.length ? "UP NEXT" : "", nx, S.top - ms * 1.2);
  next.forEach((n, j) => {
    const y = S.top + ms * 0.8 + j * ms * 2.1;
    imageMode(CENTER); image(n.pics[0], nx + ms * 0.9, y, ms * 1.9, ms * 1.9); imageMode(CORNER);
    fill("#FFFFFF"); textSize(ms * 0.9); text(n.info.name, nx + ms * 2.2, y);
  });
  textAlign(CENTER, CENTER); textStyle(NORMAL);
}

function drawMascot(p, onStage) {
  const t = millis() / 1000 + p.seed;
  const s = p.s, mood = p.mood, md = mood === 1 ? null : p.info["mood" + mood];
  const action = md ? md.action : "none";
  // pedestal (stands) shadow
  noStroke(); fill(0, 0, 0, 70); ellipse(p.x, p.y + s * 0.42, s * 0.7, s * 0.12);
  if (md) { noFill(); stroke(235, 226, 74, 170); strokeWeight(max(2, s * 0.025)); circle(p.x, p.y, s * 1.02); noStroke(); } // glow ring while in a mood

  push();
  translate(p.x, p.y);
  const b = sin(t * 2.2) * 0.025; scale(1 + b, 1 - b);
  if (action === "bounce") translate(0, -abs(sin(t * 10)) * s * 0.1);
  if (action === "spin") rotate(t * 8);
  if (action === "wiggle") rotate(sin(t * 25) * 0.18);
  if (action === "grow") scale(1.18);
  if (action === "shrink") scale(0.75);
  if (action === "float") translate(0, -s * 0.08 + sin(t * 3) * s * 0.03);
  if (action === "flash" && floor(t * 8) % 2) tint(255, 110);
  imageMode(CENTER);
  image(p.pics[mood - 1], 0, 0, s, s);
  noTint(); imageMode(CORNER);
  pop();

  if (onStage) return; // the stage shows its own name plate and moods

  // name plate
  const fs = constrain(s * 0.14, 11, 26);
  textSize(fs); textStyle(BOLD);
  const name = p.info.name, w = textWidth(name) + fs * 1.1, ny = p.y + s * 0.5 + fs * 0.2;
  fill("rgba(20,8,26,0.85)"); stroke("rgba(255,255,255,0.25)"); strokeWeight(1);
  rect(p.x - w / 2, ny - fs * 0.75, w, fs * 1.5, fs * 0.75); noStroke();
  fill("#FFFFFF"); text(name, p.x, ny);

  // feeling bubble, when big enough to read
  if (md && s > 90) {
    const f2 = fs * 0.8; textSize(f2);
    const fw = textWidth(md.feeling) + f2 * 1.2, fy = p.y - s * 0.56;
    fill(C.yellow); rect(p.x - fw / 2, fy - f2 * 0.7, fw, f2 * 1.4, f2 * 0.7);
    fill("#2A1530"); text(md.feeling, p.x, fy);
  }
  textStyle(NORMAL);
}

// confetti bursts (capped so it never slows down)
function burst(x, y, n) {
  const cols = [C.yellow, C.pink, C.blue, C.green, "#FFFFFF"];
  for (let i = 0; i < n && sparks.length < 400; i++) {
    const a = random(TWO_PI), v = random(2, 7);
    sparks.push({ x, y, vx: cos(a) * v, vy: sin(a) * v - 3, life: 1, c: random(cols), r: random(TWO_PI) });
  }
}
function drawSparks() {
  noStroke();
  for (const sp of sparks) {
    sp.x += sp.vx; sp.y += sp.vy; sp.vy += 0.18; sp.life -= 0.012; sp.r += 0.15;
    push(); translate(sp.x, sp.y); rotate(sp.r); fill(sp.c); rect(-4, -2.5, 8, 5); pop();
  }
  sparks = sparks.filter((sp) => sp.life > 0 && sp.y < height + 20);
}

function drawInfo() {
  // count, top right
  textAlign(RIGHT, CENTER); textStyle(BOLD); fill(C.yellow); textSize(min(46, geo.titleH * 0.42));
  text(players.size, width - 24, geo.titleH * 0.42);
  textStyle(NORMAL); textSize(13); fill("#CDB8D4");
  text(players.size === 1 ? "mascot" : "mascots", width - 24, geo.titleH * 0.78);
  // connection, top left
  textAlign(LEFT, CENTER); fill(status === "online" ? C.green : C.pink); textSize(13);
  text(status === "online" ? "● online" : status, 20, geo.titleH * 0.5);
  textAlign(CENTER, CENTER);
  // announcer, bottom left
  ticker = ticker.filter((m) => millis() - m.t < 6000);
  ticker.forEach((m, i) => {
    const a = constrain((6000 - (millis() - m.t)) / 600, 0, 1);
    textSize(18); textStyle(BOLD);
    const w = textWidth(m.text) + 36, y = height - 34 - (ticker.length - 1 - i) * 48;
    fill(235, 226, 74, 255 * a); rect(20, y - 20, w, 40, 20);
    fill(42, 21, 48, 255 * a); textAlign(LEFT, CENTER); text(m.text, 38, y); textAlign(CENTER, CENTER);
    textStyle(NORMAL);
  });
}

function drawEmpty() {
  fill(255, 255, 255, 200); textStyle(BOLD); textSize(min(34, width * 0.028));
  text("Waiting for mascots…", width / 2, (geo.standsTop + geo.standsBottom) / 2);
  textStyle(NORMAL); textSize(min(20, width * 0.016)); fill("#CDB8D4");
  text("Tap Join the Arena in Mascot Lab or Mascot Player", width / 2, (geo.standsTop + geo.standsBottom) / 2 + 40);
}

// Facilitator keys: → / N next · ← back · Space pause · F full screen · R ask everyone to re-join · X clear
function keyPressed() {
  if (keyCode === RIGHT_ARROW || key === "n" || key === "N") nextTurn(1);
  if (keyCode === LEFT_ARROW) nextTurn(-1);
  if (key === " ") { togglePause(); return false; }
  if (key === "f" || key === "F") goFullscreen();
  if (key === "r" || key === "R") { lastRollCall = -99999; rollCall(); }
  if (key === "x" || key === "X") { players.clear(); stageOrder = []; stageId = null; }
}

function togglePause() {
  if (paused) { paused = false; stageStart = millis() - (STAGE_TIME - pausedLeft); }
  else { pausedLeft = max(0, STAGE_TIME - (millis() - stageStart)); paused = true; }
}
let ctlShown = null;
function syncControls() { if (ctlPause && ctlShown !== paused) { ctlPause.html(paused ? "▶ Play" : "❚❚ Pause"); ctlShown = paused; } }
function goFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
  if (el.requestFullscreen) el.requestFullscreen().catch(() => (status = "Full screen is blocked here: press F11 (Windows) or Ctrl+Cmd+F (Mac) instead"));
}

// On-screen controls (the p5 web page often keeps the keyboard, so keys may not reach the arena)
let ctlPause = null;
function makeControls() {
  const bar = createDiv("").id("ctl");
  const btn = (label, fn) => { const b = createButton(label).parent(bar); b.mousePressed(() => { fn(); window.focus(); }); return b; };
  btn("◀ Back", () => nextTurn(-1));
  ctlPause = btn("❚❚ Pause", togglePause);
  btn("Next ▶", () => nextTurn(1));
  btn("⛶ Full screen", goFullscreen);
  const css = createElement("style", `
    #ctl{position:fixed;right:14px;bottom:14px;display:flex;gap:8px;z-index:5;opacity:.35;transition:opacity .2s}
    #ctl:hover{opacity:1}
    #ctl button{min-height:44px;padding:0 16px;border-radius:14px;border:2px solid #fff;background:rgba(20,8,26,.85);color:#fff;font:800 15px system-ui,sans-serif;cursor:pointer}
    #ctl button:hover{background:#EBE24A;color:#2A1530;border-color:#EBE24A}`);
  css.parent(document.head);
}

// Click a mascot in the stands to put it on stage now
function mousePressed(e) {
  window.focus(); // after one click, the keyboard shortcuts work too
  if (e && e.target && e.target.tagName !== "CANVAS") return;
  let best = null, bd = Infinity;
  for (const [id, p] of players) {
    const d = dist(mouseX, mouseY, p.x, p.y);
    if (!p.onStage && d < p.s * 0.55 && d < bd) { best = id; bd = d; }
  }
  if (best) putOnStage(best);
}
