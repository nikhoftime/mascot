// noprotect  (tells the p5 web editor not to rewrite our loops)
// =====================================================================
//  PROMPT & PLAY · TABLET / PHONE · MASCOT PLAYER
//  1. Scan the QR code in Mascot Lab (or type the laptop's code).
//  2. The laptop sends the mascot's code over Ably. It runs HERE.
//  3. The tablet is the microcontroller: its own sensors switch the moods.
// =====================================================================

// ---------------- SETTINGS ----------------
const ABLY_KEY = "PASTE_YOUR_ABLY_KEY_HERE"; // same key as the Mascot Lab sketch
// Sensor thresholds: keep the SAME as in the Mascot Lab sketch
// Sensor thresholds (how strong before the mood changes)
const SHAKE_LIMIT = 12;   // accelerometer: movement strength in m/s² (a quick shake is about 15-25)
const TILT_LIMIT  = 30;   // degrees away from how you were holding it
const SHOUT_LIMIT = 0.08; // microphone loudness (talking ≈ 0.02, shouting ≈ 0.1+)
const COVER_LIMIT = 0.6;  // camera: covered when it's 60% darker than the room
// How long a sensor stays "on" after it triggers, so moods don't flicker
const HOLD = { shake: 600, tilt: 200, shout: 500, cover: 250, tap: 700 };
const KEEP = 2;           // how many mascots this tablet remembers (one per kid in a pair)

const SENSORS = ["shake", "tilt", "shout", "cover", "tap"];
const SENSOR_WORDS = { shake: "shake the tablet", tilt: "tilt the tablet", shout: "shout", cover: "cover the camera", tap: "tap the screen" };
const ACTIONS = ["none", "bounce", "spin", "wiggle", "grow", "shrink", "float", "flash"];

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
let mascots = [];  // [{ info, drawBody, drawMood1, drawMood2, drawMood3, src }]
let current = -1;
let mood = 1, lastMood = 1;
let quest1 = 0, quest3Time = 0, questsDone = false, confetti = [];
let sensorsOn = false;
let mic, micReady = false, cam = null;
let shake = 0, tilt = 0, micLevel = 0, light = 255, room = null, tapAt = -9999;
let gravity = null, baseGrav = null, shakePeak = 0, motionSeen = false;
let sensorState = {}, lastOn = {};
let ably = null;
let scanMode = "mascot"; // what the QR scan is for: "mascot" (get one) or "photo" (send a worksheet photo)
let scanStream = null, scanTimer = null, scanCanvas = null, asking = false;
let stageEl;

const $ = (id) => document.getElementById(id);
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem("ppt-" + k)); localStorage.setItem("ppt-" + k, JSON.stringify(v)); } catch (e) { return null; } };
const mascot = () => mascots[current] || null;

// =====================================================================
//  SETUP
// =====================================================================
function setup() {
  stageEl = $("stage");
  if (!stageEl || typeof Ably === "undefined" || typeof p5.AudioIn === "undefined") return wrongPage();
  createCanvas(stageEl.clientWidth, stageEl.clientHeight).parent(stageEl);
  textAlign(CENTER, CENTER);
  new ResizeObserver(() => { if (!backstage) resizeCanvas(stageEl.clientWidth, stageEl.clientHeight); }).observe(stageEl);

  $("startBtn").onclick = start;
  $("scanBtn").onclick = () => { closeMenu(); scanMode = "mascot"; openScan(); };
  $("typeBtn").onclick = () => { closeMenu(); scanMode = "mascot"; openType(); };
  $("photoSendBtn").onclick = () => { closeMenu(); scanMode = "photo"; say("Scan the QR code in step 1 of Mascot Lab (tap From a tablet / phone)."); openScan(); };
  $("snapSend").onclick = snapAndSend;
  $("closePhoto").onclick = closePhotoCam;
  $("lobbyBtn").onclick = () => { closeMenu(); lobbyToggle(); };
  $("menuBtn").onclick = openMenu;
  $("navScan").onclick = () => $("scanBtn").onclick();
  $("menuType").onclick = () => $("typeBtn").onclick();
  $("menuPhoto").onclick = () => $("photoSendBtn").onclick();
  $("bsGo").onclick = enterBackstage;
  $("bsBack").onclick = exitBackstage;
  $("bsArena").onclick = lobbyToggle;
  $("closeMenu").onclick = closeMenu;
  $("recentreBtn").onclick = () => { recentre(); closeMenu(); say("Sensors re-centred. Hold still, then play!"); };
  $("closeScan").onclick = closeScan;
  $("scanToType").onclick = () => { closeScan(); openType(); };
  $("closeType").onclick = () => ($("typeOv").hidden = true);
  $("codeForm").onsubmit = (e) => { e.preventDefault(); $("typeOv").hidden = true; afterCode($("codeInput").value); };

  // bring back the mascots from last time
  (store("mascots") || []).forEach((src) => loadMascot(src, true));
  renderChips();
}

// Two layouts: no mascot = big Scan button · mascot = mascot fills the screen, buttons in the menu
// No mascot: big Scan buttons in the middle. Mascot: it fills the screen, with a bottom bar of big buttons.
function renderMode() {
  const has = !!mascot();
  $("empty").hidden = has;
  $("nav").hidden = !has;
  $("top").hidden = mascots.length < 2; // name buttons only when there are 2 mascots to switch between
}
function openMenu() { $("menuOv").hidden = false; }
function closeMenu() { $("menuOv").hidden = true; }

function wrongPage() {
  createCanvas(windowWidth, windowHeight);
  background("#2A1530"); fill("#EBE24A"); textAlign(CENTER, CENTER); textSize(18);
  text("Almost there! Replace this sketch's\nindex.html with the one from\nthe TABLET files.\n(It loads p5 1.9.4, p5.sound, Ably and jsQR.)", width / 2, height / 2);
  noLoop(); window.draw = () => {};
}

// Sensors need one tap from a person before the browser allows them
function start() {
  const go = () => {
    mic = new p5.AudioIn();
    mic.start(() => (micReady = true), () => say("Microphone is off: SHOUT won't work.", true));
    userStartAudio();
    startFrontCam();
    sensorsOn = true;
    $("startOv").hidden = true;
    setTimeout(recentre, 600); // remember how the tablet is held
    setTimeout(() => { if (!motionSeen) say("No motion sensor found: SHAKE and TILT won't work on this device.", true); }, 2500);
  };
  // iPhone / iPad ask for motion permission (same as Kalian Joget-Joget). Android just works.
  const asks = [];
  if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") asks.push(DeviceMotionEvent.requestPermission());
  if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") asks.push(DeviceOrientationEvent.requestPermission());
  Promise.allSettled(asks).then(go);
}

// Pop-up message at the top, gone after a few seconds
let toastTimer;
function say(t, bad) {
  const el = $("toast");
  if (!t) { el.hidden = true; return; }
  el.textContent = t; el.classList.toggle("bad", !!bad); el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), bad ? 6000 : 3500);
}

// =====================================================================
//  CAMERAS: front camera = light sensor, back camera = QR scanner
//  (most tablets can only use one camera at a time, so we swap)
// =====================================================================
function startFrontCam() {
  if (cam) return;
  const mine = createCapture({ video: { facingMode: "user" }, audio: false }, (stream) => {
    // the camera finished starting AFTER we turned it off: switch it off for real
    if (cam !== mine && stream) stream.getTracks().forEach((t) => t.stop());
  });
  cam = mine;
  cam.size(32, 24);
  cam.hide();
}
function stopFrontCam() {
  if (!cam) return;
  const s = cam.elt.srcObject;
  if (s) s.getTracks().forEach((t) => t.stop());
  cam.remove(); cam = null; light = 255;
}

function openScan() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say("This browser can't use the camera. Tap Type code instead.", true); return openType(); }
  if (typeof jsQR === "undefined") { say("The QR scanner didn't load. Tap Type code instead.", true); return openType(); }
  stopFrontCam();
  $("scanOv").hidden = false;
  navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
    .then((stream) => {
      scanStream = stream;
      const v = $("scanVideo");
      v.srcObject = stream; v.play();
      scanCanvas = scanCanvas || document.createElement("canvas");
      scanTimer = setInterval(scanFrame, 180);
    })
    .catch(() => { closeScan(); say("Couldn't open the camera. Tap Type code instead.", true); openType(); });
}

function scanFrame() {
  const v = $("scanVideo");
  if (!v.videoWidth) return;
  const k = Math.min(1, 640 / v.videoWidth);
  const w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
  scanCanvas.width = w; scanCanvas.height = h;
  const ctx = scanCanvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(v, 0, 0, w, h);
  const found = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
  if (!found) return;
  const m = found.data.match(/PP-([A-Z0-9]{4})/i);
  if (!m) return say("That's not a Mascot Lab QR code.", true);
  closeScan(scanMode === "photo");
  afterCode(m[1]);
}

// keepCamOff = true when the back camera is needed next (photo), so the front camera doesn't grab it
function closeScan(keepCamOff) {
  clearInterval(scanTimer); scanTimer = null;
  if (scanStream) scanStream.getTracks().forEach((t) => t.stop());
  scanStream = null;
  $("scanVideo").srcObject = null;
  $("scanOv").hidden = true;
  if (sensorsOn && !keepCamOff) startFrontCam();
}

function openType() {
  $("typeOv").hidden = false;
  $("codeInput").value = "";
  setTimeout(() => $("codeInput").focus(), 50);
}

// =====================================================================
//  ABLY: ask the laptop for its mascot
//  tablet → "hello"   laptop → "mascot" (the code)   tablet → "got"
// =====================================================================
function getAbly() {
  if (ably) return ably;
  const key = ABLY_KEY.startsWith("PASTE") ? "" : ABLY_KEY;
  if (!key) return null;
  if (!ably) ably = new Ably.Realtime(key);
  return ably;
}

async function askLaptop(raw) {
  const code = String(raw || "").toUpperCase().replace(/^PP-/, "").replace(/[^A-Z0-9]/g, "");
  if (code.length !== 4) return say("The code has 4 letters or numbers, like K7P2.", true);
  const a = getAbly();
  if (!a) return say("Facilitator: paste the Ably key at the top of this sketch.", true);
  if (asking) return;
  asking = true;
  say(`Asking laptop ${code} for its mascot…`);
  const ch = a.channels.get("pp:lab-" + code);
  const nonce = Math.random().toString(36).slice(2, 10);
  let timer;
  const finish = () => { asking = false; clearTimeout(timer); ch.unsubscribe("mascot", onMascot); };
  const onMascot = (msg) => {
    const d = msg.data || {};
    if (d.nonce !== nonce) return; // an answer for another tablet
    finish();
    if (d.error) return say(d.error, true);
    const res = loadMascot(d.src);
    ch.publish("got", { nonce, ok: res.ok, name: res.name, error: res.error, device: isPhone() ? "phone" : "tablet" });
    if (res.ok) { say(`${res.name} has arrived! ${capitalize(SENSOR_WORDS[mascot().info.mood2.when])} to change its mood.`); makeConfetti(); }
    else say(`Couldn't load the mascot: ${res.error}`, true);
  };
  timer = setTimeout(() => { finish(); say(`Laptop ${code} didn't answer. Check the code, and that Mascot Lab is open with the mascot made.`, true); }, 8000);
  try {
    await ch.subscribe("mascot", onMascot);
    await ch.publish("hello", { nonce });
  } catch (e) { finish(); say("No internet connection to Ably. Check the Wi-Fi.", true); }
}
const isPhone = () => min(screen.width, screen.height) < 600;

// =====================================================================
//  RUN THE MASCOT'S CODE (same checks as Mascot Lab)
// =====================================================================
function loadMascot(src, quiet) {
  const bad = codeProblem(String(src || ""));
  if (bad) return { ok: false, error: "this code " + bad };
  let m;
  try {
    const make = new Function(...BLOCKED, src + `
;return {
  info: typeof MASCOT !== "undefined" ? MASCOT : null,
  drawBody: typeof drawBody === "function" ? drawBody : null,
  drawMood1: typeof drawMood1 === "function" ? drawMood1 : null,
  drawMood2: typeof drawMood2 === "function" ? drawMood2 : null,
  drawMood3: typeof drawMood3 === "function" ? drawMood3 : null
};`);
    m = make(...BLOCKED.map(() => NOOP));
  } catch (e) { return { ok: false, error: e.message }; }
  const missing = ["drawBody", "drawMood1", "drawMood2", "drawMood3"].filter((f) => !m[f]);
  if (!m.info) missing.unshift("MASCOT");
  if (missing.length) return { ok: false, error: "missing " + missing.join(", ") };
  const info = m.info;
  info.name = String(info.name || "My Mascot").slice(0, 20);
  [info.mood2, info.mood3].forEach((md, i) => {
    if (!md || typeof md !== "object") { info["mood" + (i + 2)] = md = {}; }
    if (!SENSORS.includes(md.when)) md.when = ["shake", "cover"][i];
    if (!ACTIONS.includes(md.action)) md.action = "bounce";
    md.feeling = String(md.feeling || ["Surprised", "Happy"][i]).slice(0, 20);
  });
  if (info.mood2.when === info.mood3.when) info.mood3.when = SENSORS.find((s) => s !== info.mood2.when);
  for (const fn of ["drawBody", "drawMood1", "drawMood2", "drawMood3"]) {
    push();
    try { m[fn](); } catch (e) { pop(); return { ok: false, name: info.name, error: `${fn}(): ${e.message}` }; }
    pop();
  }
  m.src = src;
  // same name again = updated version of that mascot
  mascots = mascots.filter((x) => x.info.name !== info.name);
  mascots.push(m);
  while (mascots.length > KEEP) { mascots.shift(); }
  current = mascots.length - 1;
  store("mascots", mascots.map((x) => x.src));
  resetQuests();
  if (!quiet) { renderChips(); recentre(); lobbyJoin(true); }
  return { ok: true, name: info.name };
}

function resetQuests() { quest1 = 0; quest3Time = 0; questsDone = false; mood = 1; lastMood = 1; }

// One button per mascot on this tablet: tap to switch
function renderChips() {
  renderMode();
  $("chips").innerHTML = "";
  mascots.forEach((m, i) => {
    const b = document.createElement("button");
    b.className = "chip" + (i === current ? " on" : "");
    b.textContent = m.info.name;
    b.onclick = () => { const was = mascot(); if (was) lobbyMood(was.src, 1); current = i; resetQuests(); renderChips(); recentre(); say(`${m.info.name}'s turn!`); };
    $("chips").appendChild(b);
  });
}
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// =====================================================================
//  SENSORS → MOOD   (this is the "microcontroller" rule!)
// =====================================================================
// Motion: our own listener, so it works on phones and tablets with or without a
// gyroscope. "accelerationIncludingGravity" = movement + which way is down.
window.addEventListener("devicemotion", (e) => {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x === null) return;
  motionSeen = true;
  if (!gravity) gravity = { x: g.x, y: g.y, z: g.z };
  // low-pass filter: keep only the slow part = gravity (which way is down)
  gravity.x += (g.x - gravity.x) * 0.15;
  gravity.y += (g.y - gravity.y) * 0.15;
  gravity.z += (g.z - gravity.z) * 0.15;
  // movement without gravity (use the phone's own value if it has one)
  const a = e.acceleration && e.acceleration.x !== null ? e.acceleration : { x: g.x - gravity.x, y: g.y - gravity.y, z: g.z - gravity.z };
  shakePeak = Math.max(shakePeak, Math.hypot(a.x || 0, a.y || 0, a.z || 0));
});

// Remember "normal": how the tablet is held now, and how bright the room is
function recentre() {
  baseGrav = gravity ? { ...gravity } : null;
  room = null;
  lastOn = {};
}

const angleBetween = (p, q) => {
  const d = (p.x * q.x + p.y * q.y + p.z * q.z) / (Math.hypot(p.x, p.y, p.z) * Math.hypot(q.x, q.y, q.z) || 1);
  return degrees(Math.acos(constrain(d, -1, 1)));
};

function readSensors() {
  // SHAKE (accelerometer): strongest movement since last frame.
  // Jumps up straight away, then fades slowly (smoothing, like KJJ's lerp).
  shake = max(shakePeak, shake * 0.9);
  shakePeak = 0;

  // TILT (motion sensor): how many degrees away from the "normal" way you hold it.
  // Works however the tablet is held: flat, upright, portrait or landscape.
  if (gravity) {
    if (!baseGrav) baseGrav = { ...gravity };
    tilt = angleBetween(gravity, baseGrav);
    // small changes in how you hold it slowly become the new "normal"
    if (tilt < TILT_LIMIT * 0.4) for (const k of ["x", "y", "z"]) { baseGrav[k] += (gravity[k] - baseGrav[k]) * 0.01; }
  }

  // SHOUT (microphone): loudness, held briefly so one shout counts
  const lv = micReady ? mic.getLevel() : 0;
  micLevel = max(lv, micLevel * 0.88);

  // COVER (front camera as a light sensor): average brightness of a tiny picture
  if (cam && cam.width > 0) {
    cam.loadPixels();
    if (cam.pixels.length) {
      let sum = 0, n = 0;
      for (let i = 0; i < cam.pixels.length; i += 16) { sum += (cam.pixels[i] + cam.pixels[i + 1] + cam.pixels[i + 2]) / 3; n++; }
      light = lerp(light, sum / n, 0.35); // smooth out camera noise
      // "room" = normal brightness, learned slowly while the camera isn't covered
      if (room === null) room = max(light, 30);
      else if (light > room * 0.5) room = lerp(room, light, 0.02);
    }
  }

  // Which sensors are on right now? A sensor stays on for HOLD ms after it triggers.
  const raw = {
    shake: shake > SHAKE_LIMIT,
    tilt: tilt > (sensorState.tilt ? TILT_LIMIT * 0.75 : TILT_LIMIT),          // easier to stay on than to turn on
    shout: micLevel > (sensorState.shout ? SHOUT_LIMIT * 0.6 : SHOUT_LIMIT),
    cover: room !== null && darkness() > (sensorState.cover ? COVER_LIMIT * 0.8 : COVER_LIMIT),
    tap: millis() - tapAt < 80,
  };
  for (const s of SENSORS) {
    if (raw[s]) lastOn[s] = millis();
    sensorState[s] = millis() - (lastOn[s] ?? -1e9) < HOLD[s];
  }
}
const darkness = () => (room ? constrain(1 - light / room, 0, 1) : 0); // 0 = normal, 1 = fully covered

function moodFrom(m) {
  const on2 = sensorState[m.info.mood2.when], on3 = sensorState[m.info.mood3.when];
  if (mood === 3 && on3) return 3; // stay in a mood while its sensor is still on
  if (on2) return 2;
  if (on3) return 3;
  return 1;
}

// Touching the mascot area = TAP sensor (buttons above still work normally)
function touchStarted(e) { if (e && e.target && e.target.tagName === "CANVAS") { tapAt = millis(); return false; } }
function mousePressed(e) { if (e && e.target && e.target.tagName === "CANVAS") tapAt = millis(); }

// =====================================================================
//  DRAW
// =====================================================================
function draw() {
  background("#2A1530");
  if (sensorsOn) readSensors();
  const m = mascot();

  if (!m) { drawMeters(null, false); return; } // the Scan buttons sit on top (HTML)

  mood = moodFrom(m);
  if (mood !== lastMood) { if (mood === 2) quest1++; lastMood = mood; lobbyMood(m.src, mood); if (backstage && mood !== 1) bsBurst(width / 2, height * 0.5, 30); }
  if (mood === 3) quest3Time += deltaTime; else quest3Time = 0;
  if (backstage) return drawBackstage();

  // the mascot gets almost the whole screen
  const top = 108, bottom = height - 96;
  const size = min(width * 0.86, (bottom - top) * 0.9);
  const cy = (top + bottom) / 2;
  const ms = size * 0.82, my = cy - size * 0.02;
  stageBackdrop(width / 2, my + ms * 0.5, min(width * 0.9, ms * 1.9), mood !== 1);
  drawMascot(m, width / 2, my, ms);
  drawQuests(m);
  drawMeters(m, true);
  drawConfetti();
}

// =====================================================================
//  STAGE BACKDROP: a mini arena (curtains, bunting, stands, a stage to stand on).
//  Drawn once into a picture and reused every frame, so it costs almost nothing.
// =====================================================================
let stBg = null, stKey = "";
function stageBackdrop(cx, footY, platW, lit) {
  const k = [width, height, round(cx), round(footY), round(platW)].join(",");
  if (stKey !== k) { if (stBg) stBg.remove(); stBg = buildStageBg(cx, footY, platW); stKey = k; }
  image(stBg, 0, 0, width, height);
  // two moving spotlights aimed at the stage (brighter when a mood is on)
  const t = millis() / 1000; noStroke();
  [0.12, 0.88].forEach((fx, i) => {
    const aim = cx + sin(t * 1.1 + i * 2) * platW * 0.12, sx = fx * width;
    fill(255, 245, 200, lit ? 30 : 14);
    triangle(sx - 14, 0, sx + 14, 0, aim + platW * 0.3, footY);
    triangle(sx - 14, 0, aim - platW * 0.3, footY, aim + platW * 0.3, footY);
  });
}
function buildStageBg(cx, footY, platW) {
  const W = width, H = height, g = createGraphics(W, H);
  g.pixelDensity(1); g.noStroke();
  for (let y = 0; y < H; y += 4) { g.fill(lerpColor(color("#1E0F26"), color("#3A1D47"), y / H)); g.rect(0, y, W, 4); }
  // stands behind the stage
  for (let r = 0; r < 4; r++) {
    const f = r / 3; g.fill(lerpColor(color("#2A1534"), color("#3B2049"), f));
    g.arc(cx, footY + H * 0.1 - f * H * 0.18, W * (1.5 - f * 0.25), H * (1.3 - f * 0.3), PI + 0.08, TWO_PI - 0.08, CHORD);
  }
  // little crowd lights
  randomSeed(7);
  for (let i = 0; i < 70; i++) { g.fill(255, 255, 255, random(25, 70)); g.circle(random(W), random(H * 0.12, footY - 10), random(2, 4)); }
  randomSeed();
  // bunting
  const cols = ["#EBE24A", "#FF8FB1", "#7FB2E5", "#7EE0A1"], by = 8, gap = 40;
  g.stroke(255, 255, 255, 50); g.strokeWeight(1.5); g.noFill(); g.beginShape();
  for (let x = 0; x <= W; x += 10) { g.vertex(x, by + sin((x / W) * PI) * 16); } g.endShape(); g.noStroke();
  for (let i = 0; 20 + i * gap < W - 10; i++) { const x = 20 + i * gap, y = by + sin((x / W) * PI) * 16; g.fill(cols[i % 4]); g.triangle(x - 9, y, x + 9, y, x, y + 16); }
  // curtains
  const cw = min(W * 0.07, 70);
  for (const side of [0, 1]) { for (let k = 0; k < 4; k++) { g.fill(k % 2 ? "#8E1F3E" : "#A8264A"); g.rect(side ? W - cw + (k * cw) / 4 : (k * cw) / 4, 0, cw / 4 + 1, H); } }
  // the stage the mascot stands on
  const ph = max(18, platW * 0.16);
  g.fill(0, 0, 0, 80); g.ellipse(cx, footY + ph * 0.9, platW * 1.15, ph * 0.9);
  g.fill("#2A1530"); g.rect(cx - platW / 2, footY, platW, ph, 0, 0, 12, 12);
  g.fill("#6B3A7E"); g.ellipse(cx, footY, platW, ph * 0.9);
  g.fill("#7E4A92"); g.ellipse(cx, footY - 2, platW * 0.94, ph * 0.72);
  for (let i = 0; i <= 8; i++) { g.fill(i % 2 ? "#EBE24A" : "#FFFFFF"); g.circle(cx - platW * 0.44 + (platW * 0.88 * i) / 8, footY + ph * 0.66, max(5, ph * 0.16)); }
  return g;
}

// Draw the kid's code, scaled from its 200 × 200 box, with the mood's action
function drawMascot(m, x, y, size) {
  const t = millis() / 1000;
  const action = mood === 1 ? "none" : m.info["mood" + mood].action;
  push();
  translate(x, y);
  noStroke(); fill(0, 0, 0, 60); ellipse(0, size * 0.5, size * 0.7, size * 0.1);
  scale(size / 200);
  const b = sin(t * 2.2) * 0.025; scale(1 + b, 1 - b);
  if (action === "bounce") translate(0, -abs(sin(t * 10)) * 22);
  if (action === "spin") rotate(t * 8);
  if (action === "wiggle") rotate(sin(t * 25) * 0.18);
  if (action === "grow") scale(1.25);
  if (action === "shrink") scale(0.7);
  if (action === "float") translate(0, -18 + sin(t * 3) * 6);
  if (action === "flash" && floor(t * 8) % 2) drawingContext.globalAlpha = 0.45;
  stroke("#1A1A1A"); strokeWeight(4); fill(255);
  try {
    push(); m.drawBody(); pop();
    push(); m["drawMood" + mood](); pop();
  } catch (e) {
    pop(); pop(); drawingContext.globalAlpha = 1;
    mascots.splice(current, 1); current = mascots.length - 1;
    store("mascots", mascots.map((x) => x.src)); renderChips(); lobbyJoin(true);
    say(`The mascot's code crashed: ${e.message}. Fix it in Mascot Lab and send it again.`, true);
    return;
  }
  drawingContext.globalAlpha = 1;
  pop();
}

// Name + mood tag and the two quests
function drawQuests(m) {
  const feeling = mood === 1 ? "Normal" : m.info["mood" + mood].feeling;
  const big = min(width, height) > 600;
  textSize(big ? 22 : 18); textStyle(BOLD);
  const label = `${m.info.name} · ${feeling}`;
  const th = big ? 44 : 38;
  noStroke(); fill(mood === 1 ? "#5A3A63" : "#EBE24A");
  rect(width / 2 - textWidth(label) / 2 - 20, 8, textWidth(label) + 40, th, th / 2);
  fill(mood === 1 ? "#FFFFFF" : "#2A1530"); text(label, width / 2, 8 + th / 2);

  const a = m.info.mood2, b = m.info.mood3;
  const q1 = min(quest1, 5), q2 = min(quest3Time / 3000, 1);
  const done = q1 >= 5 && q2 >= 1;
  if (done && !questsDone) { questsDone = true; makeConfetti(); }
  const gap = 8, w = min((width - 20 - gap) / 2, 320), x0 = width / 2 - w - gap / 2, y = 8 + th + 8;
  quest(x0, y, w, `${capitalize(SENSOR_WORDS[a.when])} ×5`, q1 / 5);
  quest(x0 + w + gap, y, w, `${capitalize(SENSOR_WORDS[b.when])} for 3 s`, q2);
  if (done) { noStroke(); fill("#7EE0A1"); textSize(big ? 22 : 17); textStyle(BOLD); text("Quests complete!", width / 2, height - 112); }
  textStyle(NORMAL);
}
function quest(x, y, w, label, k) {
  noStroke(); fill(k >= 1 ? "#2E6B4F" : "#3D2245"); rect(x, y, w, 40, 12);
  fill("#5A3A63"); rect(x, y + 34, w, 6, 3);
  fill(k >= 1 ? "#7EE0A1" : "#EBE24A"); rect(x, y + 34, w * constrain(k, 0, 1), 6, 3);
  textStyle(BOLD); textSize(w < 200 ? 12 : 14); fill(255);
  text((k >= 1 ? "✓ " : "") + label, x + w / 2, y + 17);
  textStyle(NORMAL);
}

// Live sensor meters: yellow = sensor is on.
// While playing, only the mascot's 2 sensors are shown (bigger); with no mascot, all 5.
function drawMeters(m, onlyUsed) {
  const all = {
    shake: [shake, 30, SHAKE_LIMIT, "accelerometer"],
    tilt: [tilt, 90, TILT_LIMIT, "motion sensor"],
    shout: [micLevel, 0.3, SHOUT_LIMIT, "microphone"],
    cover: [darkness(), 1, COVER_LIMIT, "camera"],
    tap: [sensorState.tap ? 1 : 0, 1, 0.5, "touch screen"],
  };
  const names = onlyUsed && m ? [m.info.mood2.when, m.info.mood3.when] : SENSORS;
  const n = names.length, gap = 8;
  const w = min((width - 20 - gap * (n - 1)) / n, onlyUsed ? 340 : 220), h = onlyUsed ? 72 : 64;
  const x0 = width / 2 - (w * n + gap * (n - 1)) / 2, y = height - h - 10;
  names.forEach((name, i) => {
    const [v, max, lim, part] = all[name];
    const x = x0 + i * (w + gap), on = !!sensorState[name];
    fill(on ? "#4A3A20" : "#3D2245"); stroke(on ? "#EBE24A" : "#5A3A63"); strokeWeight(2); rect(x, y, w, h, 14); noStroke();
    textStyle(BOLD); textSize(w < 90 ? 11 : 14); fill(on ? "#EBE24A" : "#FFFFFF");
    text(name.toUpperCase(), x + w / 2, y + 16);
    if (w >= 90) { textStyle(NORMAL); textSize(11); fill("#CDB8D4"); text(part, x + w / 2, y + 33); }
    const by = y + h - 20;
    fill("#5A3A63"); rect(x + 10, by, w - 20, 10, 5);
    fill(on ? "#EBE24A" : "#7FB2E5"); rect(x + 10, by, (w - 20) * constrain(v / max, 0, 1), 10, 5);
    fill(255); rect(x + 10 + (w - 20) * constrain(lim / max, 0, 1) - 1, by - 4, 2.5, 18);
  });
  textStyle(NORMAL);
}

function makeConfetti() { confetti = Array.from({ length: 90 }, () => ({ x: random(width), y: random(-200, 0), vy: random(2, 5), r: random(TWO_PI), c: random(["#EBE24A", "#7FB2E5", "#FF8FB1", "#7EE0A1", "#FFFFFF"]) })); }
function drawConfetti() { noStroke(); confetti.forEach((p) => { p.y += p.vy; p.r += 0.1; push(); translate(p.x, p.y); rotate(p.r); fill(p.c); rect(-5, -3, 10, 6); pop(); }); confetti = confetti.filter((p) => p.y < height + 20); }

// =====================================================================
//  LOBBY: show this mascot on the big screen (the Lobby sketch)
//  Sends the code ONCE, then only tiny "mood" messages when the mood changes.
// =====================================================================
const LOBBY = "pp:lobby", LOBBY_CTL = "pp:lobby-ctl";
let lobbyOn = false, lobbyCh = null, lobbyCtl = null, lobbyTimer = null;
let lobbyJoinAt = -99999, lobbyMoodAt = 0, lobbyMoodWait = null, lobbySent = [];
const hashSrc = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; } return "m" + (h >>> 0).toString(36) + s.length.toString(36); };

function lobbyToggle() {
  if (lobbyOn) return lobbyLeave();
  const a = lobbyAbly();
  if (!a) return lobbySay("Facilitator: the Ably key is missing, so the Arena is off.", true);
  if (!lobbyList().length) return lobbySay("Make a mascot first!", true);
  lobbyOn = true;
  lobbyCh = a.channels.get(LOBBY, { modes: ["PUBLISH"] }); // publish only: we don't download everyone else's moods
  lobbyCtl = a.channels.get(LOBBY_CTL);
  lobbyCtl.subscribe("rollcall", () => setTimeout(() => lobbyJoin(true), Math.random() * 1500)); // spread out the replies
  lobbyTimer = setInterval(() => lobbyCh.publish("ping", { ids: lobbySent }), 8000);
  lobbyJoin(true);
  lobbyButton();
  lobbySay("You're in the Mascot Arena! When it's your turn on stage, show off your moods!");
}

function lobbyLeave() {
  if (lobbyCh && lobbySent.length) lobbyCh.publish("leave", { ids: lobbySent });
  clearInterval(lobbyTimer);
  if (lobbyCtl) lobbyCtl.unsubscribe();
  lobbyOn = false; lobbySent = [];
  lobbyButton();
  lobbySay("Left the Arena.");
}

// Send every mascot on this device (again). force = skip the 2-second guard.
function lobbyJoin(force) {
  if (!lobbyOn || (!force && millis() - lobbyJoinAt < 2000)) return;
  lobbyJoinAt = millis();
  const list = lobbyList();
  const ids = list.map((m) => hashSrc(m.src));
  const gone = lobbySent.filter((id) => !ids.includes(id));
  if (gone.length) lobbyCh.publish("leave", { ids: gone });
  list.forEach((m, i) => lobbyCh.publish("join", { id: ids[i], src: m.src, mood: m.mood || 1 }));
  lobbySent = ids;
}

// Mood changed: tell the lobby, at most 5 times a second
function lobbyMood(src, mood) {
  if (!lobbyOn || !src) return;
  clearTimeout(lobbyMoodWait);
  const send = () => { lobbyMoodAt = millis(); lobbyCh.publish("mood", { id: hashSrc(src), mood }); };
  const wait = 200 - (millis() - lobbyMoodAt);
  if (wait <= 0) send(); else lobbyMoodWait = setTimeout(send, wait);
}

// --- how the tablet plugs into the lobby code above ---
// Both mascots on this tablet go to the lobby; only the one on screen gets live moods.
const lobbyAbly = () => getAbly();
const lobbyList = () => mascots.map((m, i) => ({ src: m.src, mood: i === current ? mood : 1 }));
const lobbySay = (t, bad) => say(t, bad);
function lobbyButton() {
  $("arenaLabel").textContent = lobbyOn ? "In Arena ✓" : "Arena";
  $("bsArena").textContent = lobbyOn ? "In the Arena ✓" : "Join the Arena";
  $("lobbyBtn").classList.toggle("on", lobbyOn); $("bsArena").classList.toggle("on", lobbyOn);
}

// =====================================================================
//  SEND A WORKSHEET PHOTO to a laptop's Mascot Lab (for kids who use a
//  tablet or phone camera). The photo travels in small pieces over Ably.
// =====================================================================
let photoStream = null, photoCode = "";

function afterCode(raw) {
  if (scanMode !== "photo") return askLaptop(raw);
  const code = String(raw || "").toUpperCase().replace(/^PP-/, "").replace(/[^A-Z0-9]/g, "");
  if (code.length !== 4) return say("The code has 4 letters or numbers, like K7P2.", true);
  photoCode = code;
  openPhotoCam();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPhotoCam() {
  stopFrontCam();
  $("photoOv").hidden = false;
  $("photoTip").textContent = `Sending to laptop ${photoCode}. Fit the whole worksheet in the box.`;
  await sleep(400); // give the phone a moment to let go of the other camera
  // Try the back camera; if the phone says no, wait and try again, then try any camera
  const tries = [
    { video: { facingMode: { ideal: "environment" } }, audio: false },
    { video: { facingMode: { ideal: "environment" } }, audio: false },
    { video: true, audio: false },
  ];
  let lastErr;
  for (const t of tries) {
    try {
      photoStream = await navigator.mediaDevices.getUserMedia(t);
      const v = $("photoVideo"); v.srcObject = photoStream; await v.play().catch(() => {});
      return;
    } catch (e) { lastErr = e; stopFrontCam(); await sleep(700); }
  }
  closePhotoCam();
  say(`Couldn't open the camera (${lastErr && lastErr.name}). Close other apps using the camera and try again.`, true);
}

function closePhotoCam() {
  if (photoStream) photoStream.getTracks().forEach((t) => t.stop());
  photoStream = null; $("photoVideo").srcObject = null;
  $("photoOv").hidden = true;
  if (sensorsOn) startFrontCam();
}

// Wait for one message with our nonce (or give up after ms)
function waitFor(ch, name, nonce, ms) {
  return new Promise((resolve) => {
    let t;
    const on = (msg) => { if (msg.data && msg.data.nonce === nonce) { clearTimeout(t); ch.unsubscribe(name, on); resolve(true); } };
    t = setTimeout(() => { ch.unsubscribe(name, on); resolve(false); }, ms);
    ch.subscribe(name, on);
  });
}

async function snapAndSend() {
  const v = $("photoVideo");
  if (!v.videoWidth) return say("The camera isn't ready yet. Wait a second and tap Snap again.", true);
  // small enough to send quickly, big enough for the AI to read the worksheet
  const k = Math.min(1, 900 / Math.max(v.videoWidth, v.videoHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  let url = c.toDataURL("image/jpeg", 0.65);
  if (url.length > 250000) url = c.toDataURL("image/jpeg", 0.45);
  closePhotoCam();

  const a = getAbly();
  if (!a) return say("Facilitator: paste the Ably key at the top of this sketch.", true);
  if (a.connection.state !== "connected") say("Connecting…");
  const ch = a.channels.get("pp:lab-" + photoCode);
  const nonce = Math.random().toString(36).slice(2, 10);

  // 1. Is the laptop there?
  say(`Looking for laptop ${photoCode}…`);
  try { await ch.attach(); } catch (e) { return say("Couldn't connect to Ably. Check the Wi-Fi (and the Ably key).", true); }
  const readyP = waitFor(ch, "photo-ready", nonce, 6000);
  await ch.publish("photo-hello", { nonce });
  if (!(await readyP)) return say(`Couldn't find laptop ${photoCode}. Check the code, and that Mascot Lab says "● online" at the top.`, true);

  // 2. Send the photo in small pieces, a few at a time
  const SIZE = 10000; // each piece stays well under Ably's message size limit
  const parts = [];
  for (let i = 0; i < url.length; i += SIZE) { parts.push(url.slice(i, i + SIZE)); }
  const sendPiece = (i) => ch.publish("photo-part", { nonce, i, n: parts.length, data: parts[i] });
  // the laptop may ask for pieces it missed
  const onNeed = (msg) => {
    const d = msg.data || {};
    if (d.nonce !== nonce || !Array.isArray(d.missing)) return;
    say(`Re-sending ${d.missing.length} missing piece(s)…`);
    d.missing.filter((i) => i >= 0 && i < parts.length).forEach((i) => sendPiece(i).catch(() => {}));
  };
  ch.subscribe("photo-need", onNeed);
  const gotP = waitFor(ch, "photo-got", nonce, 60000); // listen from the start
  try {
    let sent = 0;
    for (let i = 0; i < parts.length; i += 4) {
      await Promise.all(parts.slice(i, i + 4).map((_, j) => sendPiece(i + j)));
      sent = Math.min(parts.length, i + 4);
      say(`Sending your photo… ${Math.round((sent / parts.length) * 100)}%`);
    }
  } catch (e) { ch.unsubscribe("photo-need", onNeed); return say("The photo stopped sending. Check the Wi-Fi and try again.", true); }

  // 3. Did it arrive? (wait up to 20 s AFTER sending, while the laptop catches up or asks for missing pieces)
  say("Photo sent, waiting for the laptop…");
  const ok = await Promise.race([gotP, sleep(20000).then(() => false)]);
  ch.unsubscribe("photo-need", onNeed);
  if (ok) say("Photo sent! Look at your laptop.");
  else say(`Laptop ${photoCode} didn't confirm the photo. Check the laptop: if the photo isn't there, try again.`, true);
}

// =====================================================================
//  SPOTLIGHT: a full-screen page in the same style as the Mascot Arena.
//  Your mascot stands on the stage; practise your show before (or instead
//  of) the big screen. Uses the same drawing code as the normal page.
// =====================================================================
let backstage = false, bsBg = null, bsSparks = [];

function enterBackstage() {
  if (!bsHas()) return;
  backstage = true;
  $("backstage").hidden = false;
  $("bsCanvasHolder").appendChild(drawingContext.canvas);
  bsMoveExtras(true);
  bsBg = null; // rebuilt at the new size on the next frame
  resizeCanvas(windowWidth, windowHeight);
  lobbyButton();
  bsBurst(width / 2, height * 0.6, 50);
}
function exitBackstage() {
  backstage = false;
  $("backstage").hidden = true;
  stageEl.appendChild(drawingContext.canvas);
  bsMoveExtras(false);
  resizeCanvas(stageEl.clientWidth, stageEl.clientHeight);
}
function windowResized() { if (backstage) { resizeCanvas(windowWidth, windowHeight); bsBuild(); } }

// The arena look, drawn once into a picture (cheap to reuse every frame)
function bsBuild() {
  const W = width, H = height, portrait = H > W;
  const g = createGraphics(W, H);
  g.pixelDensity(1);
  for (let y = 0; y < H; y += 4) { g.noStroke(); g.fill(lerpColor(color("#1B0D22"), color("#3A1D47"), y / H)); g.rect(0, y, W, 4); }
  // empty stands with a crowd of little lights
  for (let r = 0; r < 5; r++) {
    const t = r / 4, y = lerp(H * 0.2, H * 0.62, t);
    g.noStroke(); g.fill(lerpColor(color("#2A1534"), color("#3F2250"), t));
    g.arc(W / 2, y + H * 0.55, W * (1.3 + t * 0.2), H * 1.2, PI + 0.05, TWO_PI - 0.05, CHORD);
  }
  randomSeed(7);
  for (let i = 0; i < (portrait ? 70 : 140); i++) {
    g.fill(255, 255, 255, random(20, 70)); g.circle(random(W), random(H * 0.16, H * 0.6), random(2, 5));
  }
  randomSeed();
  // pennants
  const top = portrait ? 64 : 70;
  g.stroke(255, 255, 255, 60); g.strokeWeight(2); g.noFill();
  g.beginShape(); for (let x = 0; x <= W; x += 20) { g.vertex(x, top + sin((x / W) * PI) * 22); } g.endShape();
  const cols = ["#EBE24A", "#FF8FB1", "#7FB2E5", "#7EE0A1"];
  g.noStroke();
  for (let i = 0; 24 + i * 48 < W - 16; i++) { const x = 24 + i * 48; const y = top + sin((x / W) * PI) * 22; g.fill(cols[i % 4]); g.triangle(x - 11, y, x + 11, y, x, y + 20); }
  // curtains
  const cw = W * (portrait ? 0.1 : 0.08);
  for (const side of [0, 1]) { for (let k = 0; k < 5; k++) {
    g.fill(k % 2 ? "#8E1F3E" : "#A8264A");
    const x = side ? W - cw + (k * cw) / 5 : (k * cw) / 5;
    g.rect(x, 0, cw / 5 + 1, H);
  } }
  g.fill("#6E1530"); g.rect(0, 0, W, 16);
  // the stage
  const S = bsStage();
  g.fill(0, 0, 0, 90); g.ellipse(S.x, S.top + S.h * 0.9, S.w * 1.15, S.h * 0.6);
  g.fill("#2A1530"); g.rect(S.x - S.w / 2, S.top, S.w, S.h, 0, 0, 16, 16);
  g.fill("#6B3A7E"); g.ellipse(S.x, S.top, S.w, S.h * 0.7);
  g.fill("#7E4A92"); g.ellipse(S.x, S.top - 3, S.w * 0.94, S.h * 0.58);
  for (let i = 0; i <= 10; i++) { g.fill(i % 2 ? "#EBE24A" : "#FFFFFF"); g.circle(S.x - S.w * 0.45 + (S.w * 0.9 * i) / 10, S.top + S.h * 0.62, max(6, S.h * 0.1)); }
  // title
  g.textAlign(CENTER, CENTER); g.textFont("system-ui"); g.textStyle(BOLD);
  g.fill("#EBE24A"); g.textSize(min(40, W * 0.07)); g.text("SPOTLIGHT", W / 2, portrait ? 112 : 34);
  bsBg = g;
}
function bsStage() {
  const portrait = height > width;
  return { x: width / 2, top: height * (portrait ? 0.76 : 0.79), w: min(width * (portrait ? 0.92 : 0.62), 1000), h: height * 0.1 };
}

function drawBackstage() {
  const P = bsGet();
  if (!P) return exitBackstage();
  const info = P.info, md = P.mood === 1 ? null : info["mood" + P.mood];
  const portrait = height > width, S = bsStage(), t = millis() / 1000;
  if (!bsBg || bsBg.width !== width || bsBg.height !== height) bsBuild(); // (re)build the background when needed
  image(bsBg, 0, 0, width, height);
  // spotlights
  noStroke();
  [0.15, 0.85].forEach((fx, i) => {
    const aim = S.x + sin(t * 1.1 + i * 2) * S.w * 0.08;
    fill(255, 245, 200, 16);
    triangle(fx * width - 18, 0, fx * width + 18, 0, aim + S.w * 0.22, S.top + S.h * 0.3);
    triangle(fx * width - 18, 0, aim - S.w * 0.22, S.top + S.h * 0.3, aim + S.w * 0.22, S.top + S.h * 0.3);
  });
  fill(255, 245, 200, 28); ellipse(S.x, S.top, S.w * 0.6, S.h * 0.9);
  // the mascot on stage
  const size = min(height * (portrait ? 0.38 : 0.44), width * (portrait ? 0.78 : 0.4));
  const my = S.top - size * 0.5; // feet on the stage, above the name plate
  if (md) { noFill(); stroke(235, 226, 74, 170); strokeWeight(4); circle(S.x, my, size * 1.05); noStroke(); }
  bsDraw(S.x, my, size);
  // name plate on the stage front
  const big = min(42, width * 0.08);
  textStyle(BOLD); textSize(big);
  const nw = textWidth(info.name) + big * 1.4, ny = S.top + S.h * 0.28;
  fill("#EBE24A"); stroke("#1A1A1A"); strokeWeight(3); rect(S.x - nw / 2, ny - big * 0.72, nw, big * 1.44, big * 0.72); noStroke();
  fill("#2A1530"); textAlign(CENTER, CENTER); text(info.name, S.x, ny);
  // feeling right now
  if (md) {
    const fs = min(26, width * 0.05); textSize(fs);
    const fw = textWidth(md.feeling) + fs * 1.4, fy = my - size * 0.58;
    fill("#EBE24A"); rect(S.x - fw / 2, fy - fs * 0.75, fw, fs * 1.5, fs * 0.75);
    fill("#2A1530"); text(md.feeling, S.x, fy);
  }
  // catchphrase bubble
  if (info.catchphrase) {
    const fs = min(24, width * 0.042); textSize(fs);
    const q = `"${String(info.catchphrase).slice(0, 40)}"`, qw = textWidth(q) + fs * 1.4;
    let bx, by;
    if (portrait) { bx = constrain(S.x + size * 0.1, 12, width - qw - 12); by = max(my - size * 0.72 - fs * 1.2, 160 + min(20, width * 0.042) * 5.8 + fs * 1.3); } // below the mood chips
    else { bx = min(S.x + size * 0.5, width - qw - width * 0.1); by = my - size * 0.1; }
    fill("#FFFFFF"); rect(bx, by - fs, qw, fs * 2, fs);
    if (!portrait) triangle(bx + fs * 0.8, by + fs * 0.6, bx + fs * 2, by + fs * 0.9, bx - fs * 0.4, by + fs * 1.7);
    fill("#2A1530"); textAlign(LEFT, CENTER); text(q, bx + fs * 0.7, by); textAlign(CENTER, CENTER);
  }
  // mood chips with a level bar for each sensor (the active one lights up)
  const cs = min(20, width * 0.042); textSize(cs);
  [2, 3].forEach((k, i) => {
    const m = info["mood" + k], on = P.mood === k;
    const label = `${m.when.toUpperCase()} → ${m.feeling}`, w = max(textWidth(label) + cs * 1.6, cs * 9);
    let x, y;
    if (portrait) { x = width / 2 - w / 2; y = 160 + i * cs * 3.1; }
    else { x = S.x - S.w / 2 - w + cs * 2; y = S.top - cs * 5.2 + i * cs * 3.2; x = max(x, width * 0.1); }
    fill(on ? "#EBE24A" : "rgba(20,8,26,0.88)"); stroke(on ? "#1A1A1A" : "rgba(255,255,255,0.3)"); strokeWeight(2);
    rect(x, y, w, cs * 2.6, cs * 0.8); noStroke();
    fill(on ? "#2A1530" : "#FFFFFF"); textAlign(LEFT, CENTER); text(label, x + cs * 0.8, y + cs * 0.9); textAlign(CENTER, CENTER);
    const lv = constrain(bsLevel(m.when), 0, 1.5) / 1.5;
    fill(on ? "rgba(42,21,48,0.25)" : "#5A3A63"); rect(x + cs * 0.8, y + cs * 1.75, w - cs * 1.6, cs * 0.4, cs * 0.2);
    fill(on ? "#2A1530" : "#7FB2E5"); rect(x + cs * 0.8, y + cs * 1.75, (w - cs * 1.6) * lv, cs * 0.4, cs * 0.2);
    fill(255); rect(x + cs * 0.8 + (w - cs * 1.6) / 1.5 - 1, y + cs * 1.6, 2, cs * 0.7);
  });
  textStyle(NORMAL);
  // confetti
  for (const sp of bsSparks) { sp.x += sp.vx; sp.y += sp.vy; sp.vy += 0.18; sp.life -= 0.012; push(); translate(sp.x, sp.y); rotate(sp.life * 9); fill(sp.c); rect(-4, -2.5, 8, 5); pop(); }
  bsSparks = bsSparks.filter((sp) => sp.life > 0 && sp.y < height + 20);
}
function bsBurst(x, y, n) {
  const cols = ["#EBE24A", "#FF8FB1", "#7FB2E5", "#7EE0A1", "#FFFFFF"];
  for (let i = 0; i < n && bsSparks.length < 300; i++) { const a = random(TWO_PI), v = random(2, 8); bsSparks.push({ x, y, vx: cos(a) * v, vy: sin(a) * v - 3, life: 1, c: random(cols) }); }
}

// --- how Mascot Player plugs into the Spotlight page (real sensors) ---
const bsHas = () => !!mascot();
const bsGet = () => { const m = mascot(); return m ? { info: m.info, mood } : null; };
const bsDraw = (x, y, size) => drawMascot(mascot(), x, y, size);
function bsLevel(s) { // 1 = just reaching the sensor's limit
  if (s === "shake") return shake / SHAKE_LIMIT;
  if (s === "tilt") return tilt / TILT_LIMIT;
  if (s === "shout") return micLevel / SHOUT_LIMIT;
  if (s === "cover") return darkness() / COVER_LIMIT;
  return sensorState.tap ? 1.2 : 0;
}
function bsMoveExtras() {}
