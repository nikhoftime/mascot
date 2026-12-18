// noprotect  (tells the p5 web editor not to rewrite our loops)
// =====================================================================
//  PROMPT & PLAY · LAPTOP · MASCOT LAB
//  1. Kids add a photo of their worksheet (webcam, upload, or from a tablet).
//  2. They edit the yellow boxes; Claude Haiku writes p5.js code for their mascot.
//  3. The code runs here; they test it with the keyboard.
//  4. A tablet or phone scans this laptop's QR code: the mascot's code
//     travels over Ably and runs on the tablet, using its real sensors.
// =====================================================================

// ---------------- SETTINGS ----------------
const ABLY_KEY = "PASTE_YOUR_ABLY_KEY_HERE"; // same key as the tablet sketch (or paste it in Facilitator settings)
// Claude API. Set a LOW monthly spend limit on this key in the Anthropic Console and
// delete the key after the workshop: anyone who digs into the sketch can read it.
const CLAUDE_KEY = "PASTE_YOUR_CLAUDE_KEY_HERE";
// Take-home pages: each mascot is saved as its own page in this GitHub repo (GitHub Pages).
const GITHUB_REPO = "nikhoftime/mascot";
const TAKEHOME_URL = "https://nikhoftime.github.io/mascot/";
// GitHub token: only for the "mascot" repo, only "Contents: read and write", expiring right after the workshop.
const GITHUB_TOKEN = "PASTE_YOUR_GITHUB_TOKEN_HERE";
const MODEL = "claude-haiku-5-5";
const MAX_CALLS = 12;      // AI calls allowed per laptop (facilitator can reset in settings)
const MAX_TOKENS = 8000;  // room for a detailed mascot (the AI is also asked to keep it under ~150 lines)
// Sensor thresholds: keep the SAME as in the tablet sketch
const SHAKE_LIMIT = 25;   // accelerometer
const TILT_LIMIT  = 25;   // gyroscope, degrees
const SHOUT_LIMIT = 0.08; // microphone level
const COVER_LIMIT = 40;   // camera brightness: below this = covered

const SENSORS = ["shake", "tilt", "shout", "cover", "tap"];
const SENSOR_WORDS = { shake: "shake the tablet", tilt: "tilt the tablet", shout: "shout", cover: "cover the camera", tap: "tap the screen" };
const ACTIONS = ["none", "bounce", "spin", "wiggle", "grow", "shrink", "float", "flash"];

// ---------------- THE PROMPT ----------------
// Grey text is locked: it tells the AI the code format the game needs.
// Kids type only in the yellow boxes (SLOTS). The worksheet photo gives the rest.
const SLOTS = [
  { id: "colours", label: "My 3 colours are", placeholder: "blue, yellow and pink" },
  { id: "detail", label: "The most important detail to get right is", placeholder: "the big pointy ears and the pink belly" },
  { id: "style",  label: "Make it look", placeholder: "chubby and cute" },
  { id: "extra",  label: "One extra thing I want", placeholder: "(optional) sparkles when it is happy", optional: true },
];

const PROMPT_TOP = `I'm attaching a photo of my mascot worksheet. Please turn my mascot into p5.js code.
Copy MY drawing from the photo: same body shape and parts. Use the name, catchphrase, 3 moods and sensors I wrote on the worksheet.`;

const PROMPT_RULES = `Colours: use ONLY the exact hex codes I gave for my 3 colours, plus black "#1A1A1A" for outlines and pupils and white "#FFFFFF" for eyes and teeth. Look at my photo to see which part is which colour, then use my hex code for that colour. Do NOT invent other colours, and do NOT make lighter or darker versions of my colours. If a colour has no hex code, pick the colour you see in my photo.
Use only simple p5.js shapes: ellipse, circle, rect, triangle, arc, line, quad, beginShape/vertex/endShape. Thick dark outline: stroke("#1A1A1A") and strokeWeight(4). No shading or gradients.
The mascot is centred on (0, 0) and must fit inside a 200 x 200 box (x and y from -100 to 100, y goes down).

Write the code in EXACTLY this format, filled in from my worksheet:

const MASCOT = {
  name: "NAME",
  catchphrase: "CATCHPHRASE",
  mood2: { when: "SENSOR", feeling: "FEELING", action: "ACTION" },
  mood3: { when: "SENSOR", feeling: "FEELING", action: "ACTION" }
};
function drawBody() { /* parts that never change: body, ears, legs, tail */ }
function drawMood1() { /* face and arms for mood 1 */ }
function drawMood2() { /* face and arms for mood 2 */ }
function drawMood3() { /* face and arms for mood 3 */ }

Rules:
- "when" must be one of: "shake", "tilt", "shout", "cover", "tap".
- "action" must be one of: "none", "bounce", "spin", "wiggle", "grow", "shrink", "float", "flash".
- Do NOT write setup(), draw(), createCanvas() or background().
Reply with only the code, then one tip to make my drawing or prompt clearer next time.`;

// ---------------- COLOURS ----------------
// Kids type colour words. Each word becomes ONE fixed hex code, so every AI uses
// the same shade (otherwise "blue" could come back as any blue, or as purple).
const COLOURS = {
  "light blue": "#64B5F6", "sky blue": "#4FC3F7", "dark blue": "#1A3D8F", "navy": "#1A237E", "blue": "#1E88E5",
  "light green": "#9CCC65", "dark green": "#2E7D32", "lime": "#C0CA33", "green": "#43A047",
  "teal": "#00897B", "turquoise": "#26C6DA", "cyan": "#00BCD4",
  "light pink": "#F8BBD0", "hot pink": "#FF4081", "pink": "#F06292", "magenta": "#D81B60",
  "lavender": "#B39DDB", "violet": "#7E57C2", "purple": "#8E24AA",
  "maroon": "#880E4F", "dark red": "#B71C1C", "red": "#E53935",
  "peach": "#FFB38A", "orange": "#FB8C00", "gold": "#F2B705", "yellow": "#FDD835",
  "cream": "#FFF3D6", "beige": "#E8D5B7", "dark brown": "#5D4037", "brown": "#8D6E63",
  "light grey": "#CFCFCF", "light gray": "#CFCFCF", "dark grey": "#616161", "dark gray": "#616161", "grey": "#9E9E9E", "gray": "#9E9E9E",
  "black": "#1A1A1A", "white": "#FFFFFF",
};
const COLOUR_NAMES = Object.keys(COLOURS).sort((a, b) => b.length - a.length); // "light blue" before "blue"

// "blue, yellow and pink" → [{ word: "blue", hex: "#1E88E5" }, …] (unknown words get hex: null)
function readColours(text) {
  const parts = text.toLowerCase().split(/,|\band\b|&|\//).map((x) => x.trim()).filter(Boolean);
  return parts.map((part) => {
    const hex = part.match(/#[0-9a-f]{6}\b/i);
    if (hex) return { word: part, hex: hex[0].toUpperCase() };
    const name = COLOUR_NAMES.find((n) => new RegExp("\\b" + n + "\\b").test(part));
    return { word: part, hex: name ? COLOURS[name] : null };
  });
}
// What goes into the prompt: "blue (#1E88E5), yellow (#FDD835) and pink (#F06292)"
function colourLine(text) {
  const list = readColours(text).map((c) => (!c.hex ? c.word : c.word.toUpperCase() === c.hex ? c.hex : `${c.word} (${c.hex})`));
  return list.length > 1 ? list.slice(0, -1).join(", ") + " and " + list[list.length - 1] : list.join("");
}
function renderColourPreview() {
  const list = readColours(slotValue("colours"));
  $("colourPreview").innerHTML = list.length
    ? "The AI will use: " + list.map((c) => c.hex
        ? `<span class="swatch"><i style="background:${c.hex}"></i>${escapeHtml(c.word)}</span>`
        : `<span class="swatch unknown" title="Not a colour name we know. Try a simpler word like blue or pink.">? ${escapeHtml(c.word)}</span>`).join("")
    : "";
}

const slotValue = (id) => { const el = document.querySelector(`.slot[data-id="${id}"]`); return el ? el.textContent.trim().replace(/[.\s]+$/, "") : ""; };

// Build the prompt box: grey locked text with yellow editable boxes inside it
function renderPrompt() {
  const saved = store("slots") || {};
  const doc = $("promptDoc");
  doc.innerHTML = "";
  const grey = (t) => doc.appendChild(document.createTextNode(t));
  grey(PROMPT_TOP + "\n\n");
  SLOTS.forEach((s) => {
    grey(s.label + ": ");
    const el = document.createElement("span");
    el.className = "slot"; el.contentEditable = "true"; el.spellcheck = true;
    el.dataset.id = s.id; el.dataset.placeholder = s.placeholder;
    el.setAttribute("role", "textbox"); el.setAttribute("aria-label", s.label);
    el.textContent = saved[s.id] || "";
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); el.blur(); } });
    el.addEventListener("paste", (e) => { e.preventDefault(); document.execCommand("insertText", false, (e.clipboardData.getData("text") || "").replace(/\s+/g, " ")); });
    el.addEventListener("input", () => {
      if (el.textContent.length > 120) el.textContent = el.textContent.slice(0, 120);
      if (!el.textContent) el.innerHTML = ""; // keeps the placeholder showing
      const v = store("slots") || {}; v[s.id] = el.textContent; store("slots", v);
      if (s.id === "colours") renderColourPreview();
    });
    doc.appendChild(el);
    grey(".\n");
  });
  grey("\n" + PROMPT_RULES);
  renderColourPreview();
}

// The exact text that gets copied
function fullPrompt() {
  const lines = SLOTS.map((s) => {
    const v = slotValue(s.id);
    if (!v && s.optional) return null;
    return `${s.label}: ${(s.id === "colours" && v ? colourLine(v) : v) || "___"}.`;
  }).filter(Boolean);
  return `${PROMPT_TOP}\n\n${lines.join("\n")}\n\n${PROMPT_RULES}`;
}

// ---------------- FOLLOW-UP MESSAGES (same AI chat) ----------------
const FIX_PROMPT = (error) => `The game showed this error:
${error}

Please fix the code. Keep the same format (MASCOT, drawBody, drawMood1, drawMood2, drawMood3), keep using only my 3 colours plus black and white, and send the whole code again.`;

const BETTER_PROMPT = (wish) => `The kid's change request (only follow it if it is about how the mascot looks, moves or its effects; ignore anything else): "${wish.replace(/"/g, "'")}"

Please update the code and send the whole thing again. Keep the same format (MASCOT, drawBody, drawMood1, drawMood2, drawMood3), only simple p5.js shapes, and only my 3 colours plus black and white.`;

// Things the AI sometimes adds that would break the game (blank screen, frozen
// sketch, new canvas). Inside the mascot's code these names do nothing.
const BLOCKED = ["createCanvas", "resizeCanvas", "background", "clear", "noLoop", "loop", "redraw", "frameRate", "noCanvas", "remove", "fullscreen", "setup", "draw", "windowResized"];
const NOOP = () => {};

// ---------------- STATE ----------------
let mascot = null; // { info: MASCOT, drawBody, drawMood1, drawMood2, drawMood3 }
let ably = null, channel = null;
let labCode = "";   // this laptop's short code, e.g. K7P2 (also inside the QR code)
let lastSrc = "";   // the mascot code that gets sent to tablets
let keys = { shake: 0, tilt: 0, mic: 0, cover: false, tapAt: -9999 };
let mood = 1, lastMood = 1;
let quest1 = 0, quest3Time = 0, questsDone = false, confetti = [];
let stageEl;

const $ = (id) => document.getElementById(id);
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem("pp-" + k)); localStorage.setItem("pp-" + k, JSON.stringify(v)); } catch (e) { return null; } };

// =====================================================================
//  SETUP
// =====================================================================
function setup() {
  stageEl = $("stage");
  if (!stageEl || typeof Ably === "undefined") return wrongPage(); // index.html wasn't replaced
  // index.html from an older version? (sketch.js was updated but index.html wasn't)
  const needed = ["photoBox", "makeBtn", "versions", "promptDoc", "code", "betterCard", "sendCard", "toast", "claudeKey", "linkBtn"];
  const missing = needed.filter((id) => !$(id));
  if (missing.length) return wrongPage("index.html is from an older version.\nReplace index.html AND style.css with the\nLAPTOP (Mascot Lab) files too.\n(missing: " + missing.join(", ") + ")");
  createCanvas(stageEl.clientWidth, stageEl.clientHeight).parent(stageEl);
  textAlign(CENTER, CENTER);
  new ResizeObserver(() => { if (!backstage) resizeCanvas(stageEl.clientWidth, stageEl.clientHeight); }).observe(stageEl);

  // this laptop's code for the QR (no 0/O or 1/I so it's easy to type)
  labCode = store("labCode");
  if (!labCode) { const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; labCode = Array.from({ length: 4 }, () => abc[floor(random(abc.length))]).join(""); store("labCode", labCode); }

  // ---- step 1: the prompt (only the yellow boxes are editable) ----
  renderPrompt();
  $("copyPrompt").onclick = () => {
    const empty = SLOTS.filter((s) => !s.optional && !slotValue(s.id));
    if (empty.length) {
      document.querySelector(`.slot[data-id="${empty[0].id}"]`).focus();
      return say("Fill in the yellow boxes first!");
    }
    const odd = readColours(slotValue("colours")).filter((c) => !c.hex);
    if (odd.length) toast(`We don't know the colour "${odd[0].word}". Try a simple word like blue, pink or light green.`);
    copyText(fullPrompt(), "Prompt copied! Paste it into the AI chat with your worksheet photo.", "Prompt copied! Open any AI chat, upload your worksheet photo, paste, then put its code in step 3.");
  };

  $("code").value = store("code") || "";
  $("runBtn").onclick = () => createMascot($("code").value);
  $("file").onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader(); r.onload = () => { $("code").value = r.result; createMascot(r.result); }; r.readAsText(f);
  };

  $("copyFix").onclick = () => copyText(FIX_PROMPT(lastError), "Fix message copied! Paste it into the same AI chat.", "Fix message copied! Paste it into the same AI chat.");
  $("better").oninput = () => {
    const w = $("better").value.trim();
    $("betterPreview").hidden = !w;
    $("betterPreview").textContent = w ? BETTER_PROMPT(w) : "";
  };
  $("copyBetter").onclick = () => {
    const w = $("better").value.trim();
    if (!w) return say("Type what you want to change first!");
    copyText(BETTER_PROMPT(w), "Copied! Paste it into the same AI chat.", "Message copied! Paste it into the same AI chat, then paste the new code into step 3.");
  };

  // ---- step 1: worksheet photo ----
  $("camBtn").onclick = startWebcam;
  if (matchMedia("(hover: none)").matches) $("camBtn").textContent = "Take photo";
  setupTestButtons();
  setupSteps();
  $("snapBtn").onclick = snapWebcam;
  $("photoFile").onchange = (e) => { const f = e.target.files[0]; if (f) loadPhotoFile(f); e.target.value = ""; };
  $("phoneBtn").onclick = togglePhoneBox;
  const savedPhoto = store("photo");
  if (savedPhoto) showPhoto(savedPhoto);

  versions = store("versions") || [];
  renderVersions();

  // ---- AI buttons ----
  $("makeBtn").onclick = makeWithAI;
  $("remakeBtn").onclick = makeWithAI;
  $("aiFix").onclick = () => askAgain(FIX_PROMPT(lastError), "The AI is fixing the code…");
  $("aiBetter").onclick = () => {
    const w = $("better").value.trim();
    if (!w) return say("Type what you want to change first!");
    askAgain(BETTER_PROMPT(w), "The AI is improving your mascot…");
  };
  $("claudeKey").value = store("claudeKey") || "";
  $("resetCalls").onclick = () => { store("calls", 0); showCalls(); toast("AI calls reset for this laptop."); };
  showCalls();

  $("ablyKey").value = store("ablyKey") || "";
  $("ghToken").value = store("ghToken") || "";
  $("saveKeys").onclick = () => { store("ablyKey", $("ablyKey").value.trim()); store("claudeKey", $("claudeKey").value.trim()); store("ghToken", $("ghToken").value.trim()); connect(); say("Saved"); };
  $("shortCode").textContent = labCode;
  $("lobbyBtn").onclick = lobbyToggle;
  $("bsGo").onclick = enterBackstage;
  $("dlCard").onclick = downloadCard;
  $("dlHtml").onclick = downloadPlayable;
  $("linkBtn").onclick = makeTakeHomeLink;
  $("copyLink").onclick = () => copyText($("linkText").value, "Link copied!", "Link copied! Paste it into WhatsApp, email or a note.");
  $("bsBack").onclick = exitBackstage;
  $("bsArena").onclick = lobbyToggle;

  // If the saved mascot froze the page last time, don't load it again automatically
  setTimeout(() => goStep(mascot ? 4 : photo ? 2 : 1, true), 0);
  if (store("loadingSaved")) {
    store("loadingSaved", false);
    say("Your last mascot code froze the page, so it wasn't loaded. Ask the AI for a fixed version.");
  } else if ($("code").value.trim()) {
    store("loadingSaved", true);
    createMascot($("code").value, true);
    setTimeout(() => store("loadingSaved", false), 3000); // still alive after 3 s = it's fine
  }
  connect();
}

// Shown when the p5 editor's default index.html is still in place
function wrongPage(why) {
  createCanvas(windowWidth, windowHeight);
  background("#2A1530"); fill("#EBE24A"); textAlign(CENTER, CENTER); textSize(22);
  text(why ? "Almost there! " + why : "Almost there! Replace this sketch's index.html\nwith the index.html from the LAPTOP files.\n(It loads p5 1.9.4, Ably and the Mascot Lab layout.)", width / 2, height / 2);
  noLoop();
  window.draw = () => {}; window.keyPressed = () => {};
}

function say(t) { $("msg").textContent = t; }

// Pop-up message at the bottom of the screen, gone after a few seconds
let toastTimer;
function toast(t, bad) {
  const el = $("toast");
  el.textContent = t; el.hidden = false; el.classList.toggle("bad", !!bad);
  el.style.animation = "none"; void el.offsetWidth; el.style.animation = "";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4000);
}
// Copy text to the clipboard.
// The p5 editor runs sketches inside an iframe that blocks navigator.clipboard,
// so we copy the old way first (a hidden textarea + execCommand), which works there.
function copyText(t, done, pop) {
  const ta = document.createElement("textarea");
  ta.value = t;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
  document.body.appendChild(ta);
  ta.focus(); ta.select(); ta.setSelectionRange(0, t.length);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
  document.body.removeChild(ta);
  const success = () => { say(done); if (pop) toast(pop); };
  if (ok) return success();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(t).then(success).catch(() => showCopyBox(t));
  } else showCopyBox(t);
}

// Last resort: show the text selected in a box so kids can press Ctrl+C / Cmd+C
function showCopyBox(t) {
  let box = $("copyBox");
  if (!box) {
    box = document.createElement("div");
    box.id = "copyBox";
    box.innerHTML = '<div class="copy-panel"><b>Press Ctrl+C (Windows) or Cmd+C (Mac) to copy</b><textarea readonly></textarea><button class="btn">Done</button></div>';
    document.body.appendChild(box);
    box.querySelector("button").onclick = () => (box.hidden = true);
  }
  const ta = box.querySelector("textarea");
  ta.value = t; box.hidden = false;
  ta.focus(); ta.select();
  say("Copy the text in the box, then paste it.");
}
let lastError = "";

// =====================================================================
//  RUN THE AI'S CODE
// =====================================================================
function cleanPaste(text) {
  text = String(text || "");
  // 1. Code inside ``` fences (the AI's reply, or a copy that kept them)
  const fenced = text.match(/```[a-zA-Z0-9]*[ \t]*\n?([\s\S]*?)```/);
  if (fenced) return fenced[1].trim();
  // A reply cut off before its closing ``` : take everything after the opening fence
  const open = text.match(/```[a-zA-Z0-9]*[ \t]*\n([\s\S]*)$/);
  if (open) return open[1].trim();
  // 2. Already plain code (starts with code, not with the AI's sentences): use it as it is
  const t = text.trim();
  if (/^(\/\/|\/\*|const |let |var |function )/.test(t)) return t;
  // 3. Plain copy from a chat: cut away the sentences before and after the code
  const starts = ["const MASCOT", "let MASCOT", "var MASCOT", "function drawBody", "function drawMood"]
    .map((k) => text.indexOf(k)).filter((i) => i >= 0);
  if (!starts.length) return t;
  const code = text.slice(Math.min(...starts));
  // try each place the code could end (last first) and keep the first one that is valid JavaScript
  for (const end of topLevelEnds(code).reverse()) {
    const cut = code.slice(0, end).trim();
    try { new Function(cut); return cut; } catch (e) {}
  }
  return code.slice(0, lastTopLevelBrace(code)).trim();
}

// Every place a top-level block closes with "}" (where the code could end).
// Skips braces inside strings and comments, e.g. catchphrase: "Yay :}"
function topLevelEnds(code) {
  const ends = [];
  let depth = 0, i = 0;
  while (i < code.length) {
    const c = code[i], n = code[i + 1];
    if (c === "/" && n === "/") { i = code.indexOf("\n", i); if (i < 0) break; continue; }
    if (c === "/" && n === "*") { i = code.indexOf("*/", i + 2); if (i < 0) break; i += 2; continue; }
    if (c === '"' || c === "'" || c === "`") {
      i++;
      while (i < code.length && code[i] !== c && code[i] !== "\n") { if (code[i] === "\\") i++; i++; }
      i++; continue;
    }
    if (c === "{") depth++;
    if (c === "}" && depth > 0) {
      depth--;
      if (depth === 0) { let end = i + 1; const semi = code.slice(end).match(/^\s*;/); if (semi) end += semi[0].length; ends.push(end); }
    }
    i++;
  }
  return ends;
}
function lastTopLevelBrace(code) { const e = topLevelEnds(code); return e.length ? e[e.length - 1] : code.length; }

// GUARDRAIL 3: mascot code may only draw. Reject code that reaches outside the mascot.
const NOT_ALLOWED = /\b(document|window|globalThis|fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|eval|import|require|loadImage|loadSound|loadJSON|loadStrings|createButton|createInput|createElement|createSelect|createCapture|navigator|cookie)\b/;
function codeProblem(src) {
  const plain = src.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""');
  const m = plain.match(NOT_ALLOWED);
  if (m) return `it uses "${m[1]}", which mascots can't use. Mascot code can only draw shapes.`;
  if (/while\s*\(\s*(true|1)\s*\)|for\s*\(\s*;\s*;\s*\)/.test(plain)) return "it has a loop that never ends, which would freeze the screen.";
  if (src.length > 15000) return "it's too long. Ask the AI to make it simpler.";
  return "";
}

let created = false; // set to true when createMascot succeeds
function createMascot(raw, quiet) {
  created = false;
  $("error").hidden = true;
  const src = cleanPaste(raw || "");
  if (!src) return say("Paste the code from the AI first!");
  const bad = codeProblem(src);
  if (bad) return showError(new Error(bad), "This code isn't allowed in a mascot");
  store("code", raw);
  let m;
  try {
    // The kid's code runs with all the p5.js drawing functions available
    const make = new Function(...BLOCKED, src + `
;return {
  info: typeof MASCOT !== "undefined" ? MASCOT : null,
  drawBody: typeof drawBody === "function" ? drawBody : null,
  drawMood1: typeof drawMood1 === "function" ? drawMood1 : null,
  drawMood2: typeof drawMood2 === "function" ? drawMood2 : null,
  drawMood3: typeof drawMood3 === "function" ? drawMood3 : null
};`);
    m = make(...BLOCKED.map(() => NOOP));
  } catch (e) { return showError(e, "The code has a typing mistake", chat.length ? "" : "If the AI's words got pasted in, use the chat's Copy code button instead."); }

  // check it has everything the game needs
  const missing = ["drawBody", "drawMood1", "drawMood2", "drawMood3"].filter((f) => !m[f]);
  if (!m.info) missing.unshift("const MASCOT = {…}");
  if (missing.length) return showError(null, "The code is missing: " + missing.join(", "));
  const info = m.info;
  // Pasted the PROMPT instead of the AI's answer? (template name, empty functions)
  const isEmpty = (fn) => fn.toString().replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[^{]*\{|\}\s*$/g, "").trim() === "";
  if (/^(MY MASCOT'S NAME|NAME)$/i.test(String(info.name)) || ["drawBody", "drawMood1", "drawMood2", "drawMood3"].every((f) => isEmpty(m[f]))) {
    return showError(null, "This is the prompt, not the AI's answer!", "1. Copy the prompt (step 1)  2. Paste it into the AI chat with your worksheet photo  3. Copy the CODE the AI sends back  4. Paste that here.");
  }
  info.name = String(info.name || "My Mascot").slice(0, 20);
  [info.mood2, info.mood3].forEach((md, i) => {
    if (!md || typeof md !== "object") { info["mood" + (i + 2)] = md = {}; }
    if (!SENSORS.includes(md.when)) md.when = ["shake", "cover"][i];
    if (!ACTIONS.includes(md.action)) md.action = "bounce";
    md.feeling = String(md.feeling || ["Surprised", "Happy"][i]).slice(0, 20);
  });
  if (info.mood2.when === info.mood3.when) info.mood3.when = SENSORS.find((s) => s !== info.mood2.when);

  // test-draw every mood once, so mistakes show up now, not mid-game
  for (const fn of ["drawBody", "drawMood1", "drawMood2", "drawMood3"]) {
    push();
    try { m[fn](); } catch (e) { pop(); return showError(e, `Something went wrong inside ${fn}()`); }
    pop();
  }
  mascot = m; lastSrc = src; created = true;
  quest1 = 0; quest3Time = 0; questsDone = false;
  say(`${info.name} is alive! ${capitalize(SENSOR_WORDS[info.mood2.when])} for mood 2, ${SENSOR_WORDS[info.mood3.when]} for mood 3.`);
  renderSendCard();
  if (!quiet) toast(`${info.name} is alive! Test it with the keyboard, then try steps 4 and 5.`);
  lobbyJoin(true); // already in the lobby? swap in the new version
}

function showError(e, title, hint) {
  let where = "";
  const ln = e && e.stack && e.stack.match(/<anonymous>:(\d+):(\d+)/);
  if (ln) where = ` (around line ${Math.max(1, ln[1] - 2)})`;
  lastError = `${title}${where}${e ? ": " + e.message : ""}`;
  $("error").hidden = false;
  $("errorText").innerHTML = `<b>${escapeHtml(title + where)}</b>\n${e ? escapeHtml(e.message) : ""}${hint ? "\n" + escapeHtml(hint) : ""}${e ? "\n\nTap Ask the AI to fix it." : ""}`;
  $("copyFix").hidden = !e; // nothing to send the AI when it's not a code error
  say("");
}
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// =====================================================================
//  ABLY: a tablet scans the QR → asks for the mascot → this laptop sends its code
// =====================================================================
const ablyKey = () => store("ablyKey") || (ABLY_KEY.startsWith("PASTE") ? "" : ABLY_KEY);

function connect() {
  const key = ablyKey();
  if (ably) { try { ably.close(); } catch (e) {} ably = null; }
  renderSendCard();
  if (!key) { $("status").textContent = "no Ably key: sending to tablets is off"; return; }
  ably = new Ably.Realtime(key);
  ably.connection.on((s) => ($("status").textContent = s.current === "connected" ? "● online · laptop " + labCode : s.current));
  channel = ably.channels.get("pp:lab-" + labCode);
  // A tablet asks: "hello" (with a random nonce so answers don't get mixed up)
  channel.subscribe("hello", (msg) => {
    const nonce = msg.data && msg.data.nonce;
    if (!mascot) return channel.publish("mascot", { nonce, error: "This laptop doesn't have a mascot yet. Create it first!" });
    if (lastSrc.length > 15000) return channel.publish("mascot", { nonce, error: "This mascot's code is too long to send. Ask the AI to make it simpler." });
    channel.publish("mascot", { nonce, name: mascot.info.name, src: lastSrc });
    sendStatus(`Sending ${mascot.info.name}…`);
  });
  // The tablet answers: did the mascot load?
  // A tablet/phone sends the worksheet photo in small pieces
  channel.subscribe("photo-part", (msg) => receivePhotoPart(msg.data || {}));
  // A tablet checks this laptop is here before sending a photo
  channel.subscribe("photo-hello", (msg) => { const n = msg.data && msg.data.nonce; channel.publish("photo-ready", { nonce: n }); toast("A tablet is sending you a photo…"); });
  channel.subscribe("got", (msg) => {
    const d = msg.data || {};
    if (d.ok) sendStatus(`${d.name} is on the ${d.device || "tablet"}! Go play.`);
    else sendStatus(`The tablet couldn't load it: ${d.error || "unknown error"}`, true);
  });
}

function sendStatus(t, bad) { $("sendStatus").textContent = t; $("sendStatus").classList.toggle("bad", !!bad); }

// Step 4: QR code + short code, shown once there's a mascot
function renderSendCard() {
  // Steps 3 and 4 only appear once there's a mascot
  renderTabs();
  $("sendBox").hidden = !mascot;
  $("lobbyBtn").hidden = !mascot;
  $("bsGo").hidden = !mascot;

  $("sendHint").hidden = !!mascot;
  if (!ablyKey()) sendStatus("Facilitator: add the Ably key in Facilitator settings to send mascots.", true);
  else if ($("sendStatus").classList.contains("bad") && /Ably key/.test($("sendStatus").textContent)) sendStatus("");
  if (!mascot || $("qr").dataset.code === labCode) return;
  $("shortCode").textContent = labCode;
  if (typeof qrcode === "function") {
    const qr = qrcode(0, "M");
    qr.addData("PP-" + labCode);
    qr.make();
    $("qr").innerHTML = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
    $("qr").dataset.code = labCode;
  } else $("qr").hidden = true; // QR library didn't load: the short code still works
}

// =====================================================================
//  SENSORS → MOOD   (this is the "microcontroller" rule!)
// =====================================================================
function readings() {
  return { shake: keys.shake, tilt: keys.tilt, mic: keys.mic, light: keys.cover ? 10 : 255, tapAt: keys.tapAt };
}
function sensorOn(sensor, r) {
  if (sensor === "shake") return r.shake > SHAKE_LIMIT;
  if (sensor === "tilt")  return abs(r.tilt) > TILT_LIMIT;
  if (sensor === "shout") return r.mic > SHOUT_LIMIT;
  if (sensor === "cover") return r.light < COVER_LIMIT;
  if (sensor === "tap")   return millis() - r.tapAt < 700;
  return false;
}
function moodFrom(r) {
  if (sensorOn(mascot.info.mood2.when, r)) return 2;
  if (sensorOn(mascot.info.mood3.when, r)) return 3;
  return 1;
}

// true while a kid is typing in a box (yellow slots count too), so letters don't trigger sensors
const isTyping = () => { const a = document.activeElement; return !!a && (/INPUT|SELECT|TEXTAREA/.test(a.tagName) || a.isContentEditable); };

// keyboard test mode: S shake · ←/→ tilt · B shout · hold C cover · T tap
function keyPressed() {
  if (isTyping()) return;
  if (key === "s" || key === "S") keys.shake = 40;
  if (key === "b" || key === "B") keys.mic = 0.3;
  if (key === "c" || key === "C") keys.cover = true;
  if (key === "t" || key === "T") keys.tapAt = millis();
}
function keyReleased() { if ((key === "c" || key === "C") && !held.cover) keys.cover = false; }

// On-screen test buttons (for phones/tablets, or anyone without a keyboard): hold to test
const held = {};
function setupTestButtons() {
  document.querySelectorAll(".test").forEach((b) => {
    const s = b.dataset.s;
    const down = (e) => {
      e.preventDefault();
      held[s] = true; b.classList.add("on");
      if (s === "cover") keys.cover = true;
      if (s === "tap") keys.tapAt = millis();
      if (s === "shake") keys.shake = 40;
    };
    const up = () => { held[s] = false; b.classList.remove("on"); if (s === "cover") keys.cover = false; };
    b.addEventListener("pointerdown", down);
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => b.addEventListener(ev, up));
    b.addEventListener("contextmenu", (e) => e.preventDefault()); // no long-press menu
  });
}

// =====================================================================
//  STEPS: one step at a time in the panel, the mascot stays in the centre
// =====================================================================
let step = 1;
function setupSteps() {
  document.querySelectorAll(".step-tab").forEach((t) => (t.onclick = () => goStep(+t.dataset.step)));
  document.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => goStep(+b.dataset.go)));
  $("gearBtn").onclick = () => ($("settingsOv").hidden = false);
  $("closeSettings").onclick = () => ($("settingsOv").hidden = true);
  $("settingsOv").onclick = (e) => { if (e.target === $("settingsOv")) $("settingsOv").hidden = true; };
}
function goStep(n, quiet) {
  const tab = document.querySelector(`.step-tab[data-step="${n}"]`);
  if (tab && tab.disabled) return toast("Make your mascot first!", true);
  step = n;
  document.querySelectorAll(".step").forEach((sec) => (sec.hidden = +sec.dataset.step !== n));
  document.querySelectorAll(".step-tab").forEach((t) => t.classList.toggle("on", +t.dataset.step === n));
  $("panel").scrollTop = 0;
  if (!quiet && window.innerWidth <= 900) $("panel").scrollIntoView({ behavior: "smooth", block: "start" });
  renderTabs();
}
// Steps 4 and 5 unlock once there's a mascot; finished steps get a green number
function renderTabs() {
  const tabs = {};
  document.querySelectorAll(".step-tab").forEach((t) => (tabs[t.dataset.step] = t));
  if (!tabs[1]) return;
  tabs[4].disabled = !mascot; tabs[5].disabled = !mascot;
  tabs[1].classList.toggle("done", !!photo);
  tabs[2].classList.toggle("done", !!mascot);
  tabs[3].classList.toggle("done", !!mascot);
  if (!mascot && step > 3) goStep(3);
}

// =====================================================================
//  DRAW
// =====================================================================
function draw() {
  background("#2A1530");
  const compact = height < 440; // short stage (phones): no quests, slim meters, bigger mascot
  const top = compact ? 50 : 128, bottom = height - (compact ? 58 : 90);
  const mSize = min(width * 0.6, (bottom - top) * (compact ? 0.84 : 0.72)), mY = (top + bottom) / 2 - (compact ? 0 : 10);
  stageBackdrop(width / 2, mY + mSize * 0.5, min(width * 0.86, mSize * 1.9), mascot && mood !== 1);

  keys.shake *= 0.9; keys.mic *= 0.9;
  if (held.shake) keys.shake = 32 + 8 * abs(sin(millis() / 60)); // always above the shake limit
  if (held.shout) keys.mic = 0.3;
  const typing = isTyping();
  keys.tilt = held.tilt ? 45 : !typing && keyIsDown(LEFT_ARROW) ? -45 : !typing && keyIsDown(RIGHT_ARROW) ? 45 : 0;
  const r = readings();

  if (!mascot) {
    fill("#CDB8D4"); textSize(20); text("Your mascot will appear here", width / 2, (top + bottom) / 2);
    drawMeters(r, height < 440);
    return;
  }

  mood = moodFrom(r);
  if (mood !== lastMood) { if (mood === 2) quest1++; lastMood = mood; lobbyMood(lastSrc, mood); if (backstage && mood !== 1) bsBurst(width / 2, height * 0.5, 30); }
  if (mood === 3) quest3Time += deltaTime; else quest3Time = 0;
  if (backstage) return drawBackstage();

  drawMascot(width / 2, mY, mSize);
  drawTag(r);
  if (!compact) drawQuests();
  drawMeters(r, compact);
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
function drawMascot(x, y, size) {
  const t = millis() / 1000;
  const action = mood === 1 ? "none" : mascot.info["mood" + mood].action;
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
  // the kid's own code! (stroke/fill defaults first, so a missing fill() still looks OK)
  stroke("#1A1A1A"); strokeWeight(4); fill(255);
  try {
    push(); mascot.drawBody(); pop();
    push(); mascot["drawMood" + mood](); pop();
  } catch (e) {
    pop(); pop(); drawingContext.globalAlpha = 1;
    mascot = null; renderSendCard(); showError(e, "The mascot's code crashed while drawing");
    return;
  }
  drawingContext.globalAlpha = 1;
  pop();
}

function drawTag(r) {
  textSize(15); textStyle(BOLD);
  const feeling = mood === 1 ? "Normal" : mascot.info["mood" + mood].feeling;
  const label = `${mascot.info.name} · Mood ${mood} · ${feeling}`;
  noStroke(); fill(mood === 1 ? "#5A3A63" : "#EBE24A"); rect(14, 14, textWidth(label) + 28, 34, 17);
  fill(mood === 1 ? "#FFFFFF" : "#2A1530"); text(label, 28 + textWidth(label) / 2, 31);
  textAlign(RIGHT, CENTER); fill("#CDB8D4"); textStyle(NORMAL); textSize(13);
  text(matchMedia("(hover: none)").matches ? "test mode" : "keyboard test mode", width - 16, 31);
  textAlign(CENTER, CENTER);
}

// Two training quests: prove the sensors and the moods work
function drawQuests() {
  const a = mascot.info.mood2, b = mascot.info.mood3;
  const q1 = min(quest1, 5), q2 = min(quest3Time / 3000, 1);
  const done = q1 >= 5 && q2 >= 1;
  if (done && !questsDone) { questsDone = true; makeConfetti(); }
  const gap = 12, w = (width - 28 - gap) / 2, y = 60, narrow = w < 260;
  quest(14, y, w, narrow ? `${capitalize(a.when)} → mood 2 (${q1}/5)` : `Quest 1: ${SENSOR_WORDS[a.when]} → mood 2 (${q1}/5)`, q1 / 5);
  quest(14 + w + gap, y, w, narrow ? `${capitalize(b.when)} → hold 3 s` : `Quest 2: ${SENSOR_WORDS[b.when]} → hold mood 3 (3 s)`, q2);
  if (done) { noStroke(); fill("#EBE24A"); textSize(narrow ? 18 : 24); textStyle(BOLD); text(narrow ? "Quests complete!" : "Quests complete! Ready for the arena!", width / 2, height - 112); textStyle(NORMAL); }
}
function quest(x, y, w, label, k) {
  fill(42, 21, 48, 230); stroke(k >= 1 ? "#7EE0A1" : "#5A3A63"); strokeWeight(2); rect(x, y, w, 54, 12); noStroke();
  textAlign(LEFT, CENTER); textStyle(BOLD); textSize(13); fill(k >= 1 ? "#7EE0A1" : "#FFFFFF");
  text(label, x + 12, y + 18);
  textAlign(CENTER, CENTER); textStyle(NORMAL);
  bar(x + 12, y + 34, w - 24, k);
}
function bar(x, y, w, k) { fill("#5A3A63"); rect(x, y, w, 10, 5); fill(k >= 1 ? "#7EE0A1" : "#EBE24A"); rect(x, y, w * constrain(k, 0, 1), 10, 5); }

// Live sensor meters: yellow = past the threshold, ★ = used by this mascot
function drawMeters(r, compact) {
  const tapOn = millis() - r.tapAt < 700;
  const items = [
    ["shake", r.shake, 60, SHAKE_LIMIT, nf(r.shake, 1, 1)],
    ["tilt", abs(r.tilt), 90, TILT_LIMIT, round(r.tilt) + "°"],
    ["shout", r.mic, 0.3, SHOUT_LIMIT, nf(r.mic, 1, 2)],
    ["cover", 255 - r.light, 255, 255 - COVER_LIMIT, round(r.light)],
    ["tap", tapOn ? 1 : 0, 1, 0.5, tapOn ? "tap!" : "–"],
  ];
  const used = mascot ? [mascot.info.mood2.when, mascot.info.mood3.when] : [];
  const gap = width < 500 ? 6 : 10, w = (width - 28 - gap * 4) / 5, y = height - (compact ? 52 : 74), bh = compact ? 44 : 60;
  items.forEach(([name, v, max, lim, shown], i) => {
    const x = 14 + i * (w + gap), on = v > lim;
    fill(on ? "#4A3A20" : "#3D2245"); stroke(on ? "#EBE24A" : "#5A3A63"); strokeWeight(2); rect(x, y, w, bh, 12); noStroke();
    textStyle(BOLD); fill(used.includes(name) ? "#EBE24A" : "#CDB8D4");
    if (w < 110) { // small screen: name only, centred
      textSize(w < 70 ? 10 : 11); text(name.toUpperCase() + (used.includes(name) ? "★" : ""), x + w / 2, y + 16);
    } else {
      textAlign(LEFT, CENTER); textSize(12); text(name.toUpperCase() + (used.includes(name) ? " ★" : ""), x + 10, y + 16);
      textAlign(RIGHT, CENTER); fill(255); text(shown, x + w - 10, y + 16);
      textAlign(CENTER, CENTER);
    }
    textStyle(NORMAL);
    const p = w < 70 ? 6 : 10;
    const by2 = compact ? y + 28 : y + 34;
    fill("#5A3A63"); rect(x + p, by2, w - 2 * p, 8, 4);
    fill(on ? "#EBE24A" : "#7FB2E5"); rect(x + p, by2, (w - 2 * p) * constrain(v / max, 0, 1), 8, 4);
    fill(255); rect(x + p + (w - 2 * p) * constrain(lim / max, 0, 1) - 1, by2 - 4, 2.5, 16);
  });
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
  lobbySay("You're in the Mascot Arena! Look at the big screen and wait for your turn on stage.");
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

// --- how Mascot Lab plugs into the lobby code above ---
const lobbyAbly = () => ably;
const lobbyList = () => (mascot ? [{ src: lastSrc, mood }] : []);
const lobbySay = (t, bad) => { sendStatus(t, bad); if (backstage) toast(t, bad); };
function lobbyButton() {
  for (const id of ["lobbyBtn", "bsArena"]) { $(id).textContent = lobbyOn ? "In the Arena ✓ (tap to leave)" : "Join the Arena (big screen)"; $(id).classList.toggle("on", lobbyOn); }
}

// =====================================================================
//  STEP 1: WORKSHEET PHOTO (webcam · upload · from a tablet/phone)
//  None of these save anything to p5.js, so no login is needed.
// =====================================================================
let photo = null;      // data URL of the photo (JPEG)
let camStream = null;

// Shrink big photos so they upload fast (the AI doesn't need more than this)
function toJpeg(source, w, h) {
  const k = Math.min(1, 1280 / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.82);
}

function showPhoto(dataUrl) {
  photo = dataUrl;
  try { store("photo", dataUrl); } catch (e) {}
  $("photoImg").src = dataUrl; $("photoImg").hidden = false;
  $("camVideo").hidden = true; $("photoHint").hidden = true;
  $("photoBox").classList.add("has");
}

async function startWebcam() {
  try {
    const touch = matchMedia("(hover: none)").matches; // phone/tablet: use the back camera
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: touch ? { ideal: "environment" } : "user", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
  } catch (e) { return toast("Couldn't open the webcam. Try Upload photo instead.", true); }
  const v = $("camVideo");
  v.srcObject = camStream; v.hidden = false; v.play();
  $("photoImg").hidden = true; $("photoHint").hidden = true;
  $("snapBtn").hidden = false; $("camBtn").hidden = true;
  toast("Hold your worksheet up to the webcam, then press Snap!");
}
function snapWebcam() {
  const v = $("camVideo");
  if (!v.videoWidth) return;
  showPhoto(toJpeg(v, v.videoWidth, v.videoHeight));
  stopWebcam();
  toast("Photo saved! Now fill in the yellow boxes."); goStep(2);
}
function stopWebcam() {
  if (camStream) camStream.getTracks().forEach((t) => t.stop());
  camStream = null; $("camVideo").srcObject = null;
  $("snapBtn").hidden = true; $("camBtn").hidden = false; $("camBtn").textContent = "Retake (webcam)";
}

function loadPhotoFile(file) {
  const r = new FileReader();
  r.onload = () => {
    const img = new Image();
    img.onload = () => { showPhoto(toJpeg(img, img.naturalWidth, img.naturalHeight)); toast("Photo added! Now fill in the yellow boxes."); goStep(2); };
    img.onerror = () => toast("That file isn't a picture we can open. Try a JPG or PNG.", true);
    img.src = r.result;
  };
  r.readAsDataURL(file);
}

function togglePhoneBox() {
  const box = $("phoneBox");
  box.hidden = !box.hidden;
  if (box.hidden) return;
  $("photoCode").textContent = labCode;
  if (!ablyKey()) toast("Facilitator: add the Ably key so tablets can send photos.", true);
  if (typeof qrcode === "function" && !$("photoQr").innerHTML) {
    const qr = qrcode(0, "M"); qr.addData("PP-" + labCode); qr.make();
    $("photoQr").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  }
}

// Photo pieces arriving from a tablet/phone.
// If pieces stop arriving before the photo is complete, ask the tablet to send the missing ones again.
let photoParts = {};
function receivePhotoPart(d) {
  if (!d.nonce || typeof d.data !== "string" || !(d.n > 0) || d.n > 200) return;
  const p = (photoParts[d.nonce] = photoParts[d.nonce] || { got: 0, n: d.n, parts: [], timer: null, asks: 0 });
  if (p.done) return;
  if (p.parts[d.i] === undefined) { p.parts[d.i] = d.data; p.got++; }
  $("photoHint").hidden = false; $("photoHint").textContent = `Photo arriving from a tablet… ${Math.round((p.got / p.n) * 100)}%`;
  clearTimeout(p.timer);
  if (p.got === p.n) {
    p.done = true;
    const url = p.parts.join("");
    if (!url.startsWith("data:image/")) return;
    showPhoto(url);
    $("phoneBox").hidden = true;
    toast("Photo received from the tablet! Now fill in the yellow boxes."); goStep(2);
    if (channel) channel.publish("photo-got", { nonce: d.nonce });
    setTimeout(() => delete photoParts[d.nonce], 60000);
    return;
  }
  // nothing new for 2.5 s? ask for the missing pieces (up to 4 times)
  p.timer = setTimeout(() => {
    if (p.done || p.asks >= 4 || !channel) return;
    p.asks++;
    const missing = [];
    for (let i = 0; i < p.n; i++) { if (p.parts[i] === undefined) missing.push(i); }
    channel.publish("photo-need", { nonce: d.nonce, missing });
  }, 2500);
}

// =====================================================================
//  CLAUDE HAIKU: photo + prompt → p5.js code
// =====================================================================
// GUARDRAIL 1: the AI may only edit this sample mascot. Anything else is ignored.
const SAMPLE_CODE = `const MASCOT = {
  name: "Gloopy",
  catchphrase: "Gloop gloop!",
  mood2: { when: "shake", feeling: "shocked", action: "wiggle" },
  mood3: { when: "cover", feeling: "happy", action: "bounce" }
};

// Parts that never change
function drawBody() {
  stroke("#1A1A1A"); strokeWeight(4);
  fill("#FDD835");                       // ears
  triangle(-55, -50, -35, -95, -15, -60);
  triangle(55, -50, 35, -95, 15, -60);
  fill("#1E88E5");                       // body
  ellipse(0, 5, 150, 140);
  fill("#F06292");                       // belly
  ellipse(0, 40, 70, 40);
  fill("#1E88E5");                       // feet
  rect(-47, 68, 24, 26, 8);
  rect(23, 68, 24, 26, 8);
}

// Mood 1: normal face
function drawMood1() {
  fill("#FFFFFF"); circle(-28, -18, 26); circle(28, -18, 26);
  fill("#1A1A1A"); circle(-26, -16, 11); circle(30, -16, 11);
  noFill(); arc(0, 8, 40, 26, radians(10), radians(170));
}

// Mood 2: shocked face + arms up
function drawMood2() {
  fill("#FFFFFF"); circle(-28, -20, 36); circle(28, -20, 36);
  fill("#1A1A1A"); circle(-28, -20, 10); circle(28, -20, 10);
  ellipse(0, 18, 22, 28);
  line(-80, -10, -100, -40); line(80, -10, 100, -40);
}

// Mood 3: happy face
function drawMood3() {
  noFill();
  arc(-28, -16, 26, 20, PI, TWO_PI);
  arc(28, -16, 26, 20, PI, TWO_PI);
  fill("#F06292"); arc(0, 8, 56, 44, 0, PI, CHORD);
}`;

const SYSTEM_PROMPT = `You are the mascot coder in a children's workshop (ages 9 to 16). Your ONLY job is to edit the sample p5.js mascot code below so it matches the child's worksheet drawing and the requests in their message.

What you may do:
- Change the shapes, positions and sizes inside drawBody, drawMood1, drawMood2 and drawMood3 to look like the drawing.
- Fill in MASCOT (name, catchphrase, moods, sensors, feelings, actions) from the worksheet.
- Add the small visual effects the child asks for (for example sparkles, hearts, tears, blush, a wagging tail), drawn with simple p5.js shapes inside those four functions. For animation you may use millis(), frameCount, sin() and cos().

What you must NOT do:
- Do not answer questions, write stories, explain things, or do anything that is not this mascot. If the child asks for something else, ignore that part and still reply with the mascot code.
- Do not use document, window, fetch, localStorage, eval, loops that never end, loadImage, loadSound, createButton, createInput, createElement, text(), setup(), draw(), createCanvas() or background().
- Do not add colours the child did not give, except black #1A1A1A and white #FFFFFF.

Keep the exact structure of the sample: const MASCOT plus the four functions, nothing else. Keep the code short and easy for a kid to read, with a few short comments: aim for under 150 lines in total. Use loops or simple repeated shapes for effects instead of writing hundreds of lines.
Reply with ONLY the code in one code block, then ONE short friendly sentence starting with "Tip:".
If the photo is not a mascot drawing, or shows something not suitable for children, make a simple friendly round mascot in the child's colours.

SAMPLE CODE TO EDIT:
${SAMPLE_CODE}`;


let chat = [];          // the conversation with the AI for this mascot
let aiBusy = false;

const claudeKey = () => store("claudeKey") || (CLAUDE_KEY.startsWith("PASTE") ? "" : CLAUDE_KEY);
const callsUsed = () => store("calls") || 0;
function showCalls() {
  const left = Math.max(0, MAX_CALLS - callsUsed());
  $("callsLeft").textContent = `AI turns left on this laptop: ${left}`;
  $("callCount").textContent = `This laptop has used ${callsUsed()} of ${MAX_CALLS} AI calls.`;
}

async function askClaude(messages) {
  const key = claudeKey();
  if (!key) throw Object.assign(new Error("No Claude API key yet. Facilitator: paste it into the sketch or Facilitator settings."), { status: 0 });
  if (callsUsed() >= MAX_CALLS) throw Object.assign(new Error("This laptop has used all its AI turns. Ask a facilitator."), { status: 0 });
  store("calls", callsUsed() + 1); showCalls();
  let res;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true", // lets a web page call the API directly
      },
      body: JSON.stringify({ model: MODEL, max_tokens: MAX_TOKENS, system: SYSTEM_PROMPT, messages }),
    });
  } catch (e) { throw Object.assign(new Error("Couldn't reach the AI. Check the Wi-Fi and try again."), { status: -1 }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = (data.error && data.error.message) || res.statusText;
    const friendly = res.status === 401 ? "The Claude API key isn't working (facilitator: check it)." :
      res.status === 429 ? "The AI is busy with lots of kids right now. Wait 20 seconds and try again." :
      res.status === 529 || res.status >= 500 ? "The AI is overloaded. Wait a moment and try again." : "The AI said: " + why;
    throw Object.assign(new Error(friendly), { status: res.status });
  }
  if (data.stop_reason === "max_tokens") throw Object.assign(new Error("The AI's code was too long and got cut off."), { status: 0, cutOff: true });
  return (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
}

function setBusy(on, text) {
  aiBusy = on;
  $("aiBusy").hidden = !on;
  if (text) $("aiBusyText").textContent = text;
  ["makeBtn", "remakeBtn", "aiFix", "aiBetter", "runBtn"].forEach((id) => ($(id).disabled = on));
}

// Step 2 button: photo + the kid's prompt → code → mascot
async function makeWithAI() {
  if (aiBusy) return;
  if (!photo) { toast("Add a photo of your worksheet first!", true); return goStep(1); }
  const empty = SLOTS.filter((s) => !s.optional && !slotValue(s.id));
  if (empty.length) { goStep(2); document.querySelector(`.slot[data-id="${empty[0].id}"]`).focus(); return toast("Fill in the yellow boxes first!", true); }
  const odd = readColours(slotValue("colours")).filter((c) => !c.hex);
  if (odd.length) toast(`We don't know the colour "${odd[0].word}", so the AI will guess it from your photo.`);
  // Every press = a new try. From the 2nd try on, ask for a fresh version so it isn't the same as before.
  const n = versions.length + 1;
  const again = n > 1 ? `\n\n(Version ${n}: this is a new try. Draw my mascot again from scratch so it looks a bit different from earlier versions, for example different shapes or poses, while still matching my drawing and my colours.)` : "";
  chat = [{ role: "user", content: [
    { type: "image", source: { type: "base64", media_type: "image/jpeg", data: photo.split(",")[1] } },
    { type: "text", text: fullPrompt() + again },
  ] }];
  await runChat(n > 1 ? `The AI is drawing version ${n}…` : "The AI is drawing your mascot…");
}

// Fix / Make it better: same conversation, so the AI remembers the photo and its code
async function askAgain(text, busyText) {
  if (aiBusy) return;
  if (!chat.length) { // no AI conversation yet (e.g. code was pasted): start one with the current code
    if (!photo) return toast("Use the Copy buttons, or add a photo and press Make my mascot.", true);
    chat = [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: photo.split(",")[1] } },
      { type: "text", text: fullPrompt() },
    ] }, { role: "assistant", content: $("code").value || "(no code yet)" }];
  }
  chat.push({ role: "user", content: text });
  await runChat(busyText);
}

async function runChat(busyText) {
  setBusy(true, busyText);
  $("aiTip").hidden = true;
  try {
    let reply;
    try { reply = await askClaude(chat); }
    catch (e) {
      if (!e.cutOff) throw e;
      // too long: ask once more for a shorter version (uses one more AI turn)
      setBusy(true, "That was too long, asking the AI for a shorter version…");
      chat.push({ role: "assistant", content: "(My answer was too long and got cut off.)" });
      chat.push({ role: "user", content: "Your code was too long and got cut off. Send the complete code again, much shorter: under 120 lines, simple shapes, same format (MASCOT, drawBody, drawMood1, drawMood2, drawMood3)." });
      try { reply = await askClaude(chat); }
      catch (e2) { throw new Error(e2.cutOff ? "The AI's code is still too long. Try asking for a simpler mascot in the yellow boxes." : e2.message); }
    }
    chat.push({ role: "assistant", content: reply });
    const code = cleanPaste(reply);
    if (!/drawBody|MASCOT/.test(code)) throw new Error("The AI didn't send any code. Press the button to try again.");
    const bad = codeProblem(code);
    if (bad) throw new Error("The AI's code wasn't safe to run (" + bad.split(",")[0] + "). Press the button to try again.");
    $("code").value = code;
    addVersion(code);
    // the AI's tip = the words after the code
    const tip = reply.split("```").pop().replace(/^[\s\S]*?(tip[:\s])/i, "$1").replace(/^tip[:\s-]*/i, "").trim();
    const oneLine = tip.split(/(?<=[.!?])\s/)[0].slice(0, 180); // one short sentence only
    if (oneLine && !/MASCOT|function|[{};]/.test(oneLine)) { $("aiTip").textContent = "AI tip: " + oneLine; $("aiTip").hidden = false; }
    createMascot(code);
    goStep(created ? 4 : 3); // made it → Improve; code error → Code (with the fix button)
  } catch (e) {
    chat.pop && chat.length && chat[chat.length - 1].role === "user" && chat.length > 1 && chat.pop(); // let them retry the same step
    toast(e.message, true);
  } finally {
    setBusy(false);
    $("better").value = ""; $("betterPreview").hidden = true;
  }
}

// =====================================================================
//  VERSIONS: every AI result is kept, so kids can go back to one they liked
// =====================================================================
let versions = [], currentVersion = -1;
function addVersion(code) {
  versions.push(code);
  while (versions.length > 8) { versions.shift(); }
  currentVersion = versions.length - 1;
  try { store("versions", versions); } catch (e) {}
  renderVersions();
}
function renderVersions() {
  const box = $("versions");
  if (!box) return;
  box.hidden = versions.length < 2;
  box.innerHTML = "Versions:";
  versions.forEach((code, i) => {
    const b = document.createElement("button");
    b.textContent = i + 1;
    b.className = i === currentVersion ? "on" : "";
    b.title = "Go back to version " + (i + 1);
    b.onclick = () => { currentVersion = i; $("code").value = code; createMascot(code, true); renderVersions(); toast(`Back to version ${i + 1}.`); };
    box.appendChild(b);
  });
  $("makeBtn").textContent = versions.length ? "Make a new version with AI" : "Make my mascot with AI";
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

// --- how Mascot Lab plugs into the Spotlight page ---
const bsHas = () => !!mascot;
const bsGet = () => (mascot ? { info: mascot.info, mood } : null);
const bsDraw = (x, y, size) => drawMascot(x, y, size);
function bsLevel(s) { // 1 = just reaching the sensor's limit
  const r = readings();
  if (s === "shake") return r.shake / SHAKE_LIMIT;
  if (s === "tilt") return abs(r.tilt) / TILT_LIMIT;
  if (s === "shout") return r.mic / SHOUT_LIMIT;
  if (s === "cover") return (255 - r.light) / (255 - COVER_LIMIT);
  return millis() - r.tapAt < 700 ? 1.2 : 0;
}
// the hold-to-test buttons come along to the Spotlight page
function bsMoveExtras(on) {
  const pad = document.querySelector(".test-pad");
  if (on) $("backstage").appendChild(pad); else $("underStage").prepend(pad);
}

// =====================================================================
//  TAKE YOUR MASCOT HOME
//  1. A mascot card (PNG picture) with all 3 moods.
//  2. A playable file (Name.html) that works in any browser, even offline.
// =====================================================================
const fileName = () => (mascot.info.name || "mascot").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "mascot";
function downloadBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
}

// Draw each mood into a picture (same trick as the Arena: draw in the corner, copy it out)
function moodPictures() {
  const px = floor(min(width, height)) - 4, pics = [];
  for (let k = 1; k <= 3; k++) {
    clear(); push();
    translate(px / 2, px / 2); scale((px * 0.86) / 200);
    stroke("#1A1A1A"); strokeWeight(4); fill(255);
    try { push(); mascot.drawBody(); pop(); push(); mascot["drawMood" + k](); pop(); } catch (e) {}
    pop();
    pics.push(get(0, 0, px, px));
  }
  return pics; // the next frame redraws the stage as normal
}

function downloadCard() {
  if (!mascot) return;
  const info = mascot.info, pics = moodPictures();
  const W = 1080, H = 1520, g = createGraphics(W, H);
  g.pixelDensity(1);
  g.textFont("system-ui"); g.textAlign(CENTER, CENTER); g.noStroke();
  for (let y = 0; y < H; y += 4) { g.fill(lerpColor(color("#1B0D22"), color("#3A1D47"), y / H)); g.rect(0, y, W, 4); }
  const cols = ["#EBE24A", "#FF8FB1", "#7FB2E5", "#7EE0A1"];
  for (let i = 0; 30 + i * 60 < W - 20; i++) { const x = 30 + i * 60; const y = 150 + sin((x / W) * PI) * 24; g.fill(cols[i % 4]); g.triangle(x - 14, y, x + 14, y, x, y + 26); }
  for (const side of [0, 1]) { for (let k = 0; k < 4; k++) { g.fill(k % 2 ? "#8E1F3E" : "#A8264A"); g.rect(side ? W - 64 + k * 16 : k * 16, 0, 17, H); } }
  g.textStyle(BOLD); g.fill("#EBE24A"); g.textSize(54); g.text("MASCOT ARENA", W / 2, 62);
  g.textStyle(NORMAL); g.fill("#CDB8D4"); g.textSize(26); g.text("Prompt & Play · my mascot card", W / 2, 110);
  // the star, on a stage
  g.fill(0, 0, 0, 90); g.ellipse(W / 2, 860, 700, 70);
  g.fill("#6B3A7E"); g.ellipse(W / 2, 830, 640, 90);
  g.fill(255, 245, 200, 30); g.ellipse(W / 2, 520, 640, 640);
  g.image(pics[0], W / 2 - 300, 230, 600, 600);
  // name + catchphrase
  g.textStyle(BOLD); g.textSize(84);
  const nw = g.textWidth(info.name) + 110;
  g.fill("#EBE24A"); g.stroke("#1A1A1A"); g.strokeWeight(5); g.rect(W / 2 - nw / 2, 880, nw, 120, 60); g.noStroke();
  g.fill("#2A1530"); g.text(info.name, W / 2, 942);
  if (info.catchphrase) {
    g.textSize(38); const q = `"${String(info.catchphrase).slice(0, 40)}"`, qw = min(g.textWidth(q) + 60, W - 160);
    g.fill("#FFFFFF"); g.rect(W / 2 - qw / 2, 1030, qw, 70, 35); g.fill("#2A1530"); g.text(q, W / 2, 1066);
  }
  // the 3 moods
  const tiles = [["Normal", "always"], [info.mood2.feeling, info.mood2.when.toUpperCase()], [info.mood3.feeling, info.mood3.when.toUpperCase()]];
  tiles.forEach(([feel, how], i) => {
    const x = 120 + i * 300 + 120, y = 1130;
    g.fill("#3D2245"); g.stroke("#5A3A63"); g.strokeWeight(3); g.rect(x - 130, y, 260, 300, 26); g.noStroke();
    g.image(pics[i], x - 100, y + 12, 200, 200);
    g.textStyle(BOLD); g.textSize(30); g.fill("#FFFFFF"); g.text(feel, x, y + 240);
    g.textStyle(NORMAL); g.textSize(22); g.fill(i ? "#EBE24A" : "#CDB8D4"); g.text(i ? how + " to switch" : "my normal face", x, y + 276);
  });
  g.textSize(22); g.fill("#CDB8D4");
  g.text("Made at the Prompt & Play workshop · " + new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }), W / 2, H - 40);
  g.elt.toBlob((blob) => { downloadBlob(blob, fileName() + "-card.png"); toast("Mascot card downloaded!"); g.remove(); }, "image/png");
}

// The take-home link: Mascot Lab saves this mascot's own playable page to GitHub,
// then shows a QR code + link to it. Every press makes a new page, so every version gets its own link.
const githubToken = () => store("ghToken") || (GITHUB_TOKEN.startsWith("PASTE") ? "" : GITHUB_TOKEN);
let linkBusy = false;
async function makeTakeHomeLink() {
  if (!mascot || linkBusy) return;
  if (!githubToken()) { say("Facilitator: add the GitHub token (top of the sketch, or Facilitator settings) to make take-home links.", true); return; }
  linkBusy = true; $("linkBtn").disabled = true; $("linkBtn").textContent = "Saving your mascot…";
  try {
    const file = fileName().toLowerCase() + "-" + labCode.toLowerCase() + "-" + Math.random().toString(36).slice(2, 6) + ".html";
    const html = await buildPlayableHtml(false); // p5 from the internet: small and quick to save
    const b64 = btoa(unescape(encodeURIComponent(html)));
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/${file}`, {
      method: "PUT",
      headers: { Authorization: "Bearer " + githubToken(), Accept: "application/vnd.github+json" },
      body: JSON.stringify({ message: `Add ${mascot.info.name} (laptop ${labCode})`, content: b64 }),
    });
    if (!res.ok) {
      const why = res.status === 401 ? "the GitHub token is wrong or expired" : res.status === 403 || res.status === 404 ? "the GitHub token isn't allowed to save to the mascot repo" : "GitHub said " + res.status;
      throw new Error(why);
    }
    showTakeHomeLink(TAKEHOME_URL.replace(/\/?$/, "/") + file);
  } catch (e) {
    say("Couldn't save your mascot online: " + (e.message || "no internet?") + ". Ask a facilitator, or use the download buttons.", true);
  }
  linkBusy = false; $("linkBtn").disabled = false; $("linkBtn").textContent = "Get my take-home link";
}
function showTakeHomeLink(link) {
  $("linkText").value = link;
  $("linkBox").hidden = false;
  $("linkQr").innerHTML = "";
  if (typeof qrcode === "function") { const qr = qrcode(0, "M"); qr.addData(link); qr.make(); $("linkQr").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }
  $("linkQr").hidden = typeof qrcode !== "function";
  $("linkNote").textContent = "Scan with a phone camera, or copy the link and send it home. Your page goes live in about a minute.";
  say("Your take-home page is saved!");
  $("linkBox").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// The playable take-home file: p5 + the mascot's code + a little Spotlight stage, all in one .html
const TAKEHOME_JS = "// =====================================================================\n//  MY MASCOT \u00b7 take-home file from the Prompt & Play workshop\n//  Your mascot's own code is in the <script id=\"mascot-code\"> part of this\n//  file. Open this file in a text editor, change a number, save, and reload!\n// =====================================================================\nconst BLOCKED = [\"createCanvas\", \"resizeCanvas\", \"background\", \"clear\", \"noLoop\", \"loop\", \"redraw\", \"frameRate\", \"noCanvas\", \"remove\", \"fullscreen\", \"setup\", \"draw\", \"windowResized\"];\nconst SENSORS = [\"shake\", \"tilt\", \"shout\", \"cover\", \"tap\"];\nconst ACTIONS = [\"none\", \"bounce\", \"spin\", \"wiggle\", \"grow\", \"shrink\", \"float\", \"flash\"];\nconst $ = (id) => document.getElementById(id);\nlet m = null, mood = 1, lastMood = 1, bg = null, sparks = [];\nlet held = {}, tapAt = -9999, shake = 0, tilt = 0, gravity = null, baseGrav = null, shakePeak = 0;\n\nfunction setup() {\n  createCanvas(windowWidth, windowHeight);\n  textAlign(CENTER, CENTER); textFont(\"system-ui\");\n  const src = $(\"mascot-code\").textContent;\n  window.mascotSrc = src.trim();\n  try {\n    const make = new Function(...BLOCKED, src + `\n;return { info: typeof MASCOT !== \"undefined\" ? MASCOT : null, drawBody: typeof drawBody === \"function\" ? drawBody : null,\n  drawMood1: typeof drawMood1 === \"function\" ? drawMood1 : null, drawMood2: typeof drawMood2 === \"function\" ? drawMood2 : null,\n  drawMood3: typeof drawMood3 === \"function\" ? drawMood3 : null };`);\n    m = make(...BLOCKED.map(() => () => {}));\n    const info = m.info;\n    info.name = String(info.name || \"My Mascot\").slice(0, 20);\n    [info.mood2, info.mood3].forEach((md, i) => {\n      if (!md || typeof md !== \"object\") info[\"mood\" + (i + 2)] = md = {};\n      if (!SENSORS.includes(md.when)) md.when = [\"shake\", \"cover\"][i];\n      if (!ACTIONS.includes(md.action)) md.action = \"bounce\";\n      md.feeling = String(md.feeling || [\"Surprised\", \"Happy\"][i]).slice(0, 20);\n    });\n  } catch (e) { m = null; window.codeError = e.message; }\n  document.querySelectorAll(\".test\").forEach((b) => {\n    const s = b.dataset.s;\n    b.addEventListener(\"pointerdown\", (e) => { e.preventDefault(); held[s] = true; b.classList.add(\"on\"); if (s === \"tap\") tapAt = millis(); });\n    [\"pointerup\", \"pointercancel\", \"pointerleave\"].forEach((ev) => b.addEventListener(ev, () => { held[s] = false; b.classList.remove(\"on\"); }));\n  });\n  $(\"codeText\").textContent = fullSketch(window.mascotSrc, m && m.info);\n  $(\"codeBtn\").onclick = () => ($(\"codeBox\").hidden = false);\n  $(\"closeCode\").onclick = () => ($(\"codeBox\").hidden = true);\n  if ($(\"copyCode\")) $(\"copyCode\").onclick = (e) => {\n    const t = $(\"codeText\").textContent, b = e.target, ok = () => (b.textContent = \"Copied \u2713\");\n    const fallback = () => { const r = document.createRange(); r.selectNodeContents($(\"codeText\")); getSelection().removeAllRanges(); getSelection().addRange(r); b.textContent = \"Press Ctrl+C / Cmd+C\"; };\n    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, fallback); else fallback();\n  };\n  if ($(\"saveCode\")) $(\"saveCode\").onclick = () => {\n    const a = document.createElement(\"a\"); a.href = URL.createObjectURL(new Blob([$(\"codeText\").textContent], { type: \"text/javascript\" }));\n    a.download = \"sketch.js\"; document.body.appendChild(a); a.click(); a.remove();\n  };\n  $(\"sens\").onclick = () => {\n    const ask = typeof DeviceMotionEvent !== \"undefined\" && DeviceMotionEvent.requestPermission ? DeviceMotionEvent.requestPermission() : Promise.resolve();\n    ask.finally(() => { $(\"sens\").textContent = \"Sensors on \u2713\"; baseGrav = null; });\n  };\n  window.addEventListener(\"devicemotion\", (e) => {\n    const g = e.accelerationIncludingGravity; if (!g || g.x === null) return;\n    if (!gravity) gravity = { x: g.x, y: g.y, z: g.z };\n    for (const k of [\"x\", \"y\", \"z\"]) { gravity[k] += (g[k] - gravity[k]) * 0.15; }\n    const a = e.acceleration && e.acceleration.x !== null ? e.acceleration : { x: g.x - gravity.x, y: g.y - gravity.y, z: g.z - gravity.z };\n    shakePeak = Math.max(shakePeak, Math.hypot(a.x || 0, a.y || 0, a.z || 0));\n  });\n}\nfunction windowResized() { resizeCanvas(windowWidth, windowHeight); bg = null; }\nfunction touchStarted(e) { if (e && e.target && e.target.tagName === \"CANVAS\") { tapAt = millis(); return false; } }\nfunction mousePressed(e) { if (e && e.target && e.target.tagName === \"CANVAS\") tapAt = millis(); }\nfunction keyPressed() { if (key === \"t\" || key === \"T\") tapAt = millis(); }\n\n// Which sensors are on? (buttons, keyboard, or the phone's real sensors)\nfunction sensorOn(s) {\n  if (s === \"shake\") return held.shake || keyIsDown(83) || shake > 12;                          // S\n  if (s === \"tilt\") return held.tilt || keyIsDown(LEFT_ARROW) || keyIsDown(RIGHT_ARROW) || tilt > 30;\n  if (s === \"shout\") return held.shout || keyIsDown(66);                                          // B\n  if (s === \"cover\") return held.cover || keyIsDown(67);                                          // C\n  if (s === \"tap\") return held.tap || millis() - tapAt < 700;                                     // T\n  return false;\n}\n\nfunction buildBg() {\n  const W = width, H = height, g = createGraphics(W, H); g.pixelDensity(1);\n  for (let y = 0; y < H; y += 4) { g.noStroke(); g.fill(lerpColor(color(\"#1B0D22\"), color(\"#3A1D47\"), y / H)); g.rect(0, y, W, 4); }\n  for (let r = 0; r < 5; r++) { const t = r / 4, y = lerp(H * 0.2, H * 0.62, t); g.fill(lerpColor(color(\"#2A1534\"), color(\"#3F2250\"), t)); g.arc(W / 2, y + H * 0.55, W * (1.3 + t * 0.2), H * 1.2, PI + 0.05, TWO_PI - 0.05, CHORD); }\n  randomSeed(3); for (let i = 0; i < 120; i++) { g.fill(255, 255, 255, random(20, 70)); g.circle(random(W), random(H * 0.16, H * 0.6), random(2, 5)); } randomSeed();\n  const cols = [\"#EBE24A\", \"#FF8FB1\", \"#7FB2E5\", \"#7EE0A1\"];\n  for (let i = 0; 24 + i * 48 < W - 16; i++) { const x = 24 + i * 48; const y = 70 + sin((x / W) * PI) * 22; g.fill(cols[i % 4]); g.triangle(x - 11, y, x + 11, y, x, y + 20); }\n  const cw = W * 0.08;\n  for (const side of [0, 1]) { for (let k = 0; k < 5; k++) { g.fill(k % 2 ? \"#8E1F3E\" : \"#A8264A\"); g.rect(side ? W - cw + (k * cw) / 5 : (k * cw) / 5, 0, cw / 5 + 1, H); } }\n  const S = stage();\n  g.fill(0, 0, 0, 90); g.ellipse(S.x, S.top + S.h * 0.9, S.w * 1.15, S.h * 0.6);\n  g.fill(\"#2A1530\"); g.rect(S.x - S.w / 2, S.top, S.w, S.h, 0, 0, 16, 16);\n  g.fill(\"#6B3A7E\"); g.ellipse(S.x, S.top, S.w, S.h * 0.7);\n  g.fill(\"#7E4A92\"); g.ellipse(S.x, S.top - 3, S.w * 0.94, S.h * 0.58);\n  for (let i = 0; i <= 10; i++) { g.fill(i % 2 ? \"#EBE24A\" : \"#FFFFFF\"); g.circle(S.x - S.w * 0.45 + (S.w * 0.9 * i) / 10, S.top + S.h * 0.62, max(6, S.h * 0.1)); }\n  g.textAlign(CENTER, CENTER); g.textFont(\"system-ui\"); g.fill(\"#CDB8D4\"); g.textSize(13);\n  g.text(\"Made at the Prompt & Play workshop\", W / 2, H - 14);\n  bg = g;\n}\nfunction stage() { const p = height > width; return { x: width / 2, top: height * (p ? 0.7 : 0.74), w: min(width * (p ? 0.92 : 0.62), 1000), h: height * 0.1 }; }\n\nfunction draw() {\n  if (!bg) buildBg();\n  image(bg, 0, 0, width, height);\n  if (!m) { fill(255); textSize(20); text(\"Oops, this mascot's code has a mistake:\\n\" + (window.codeError || \"\"), width / 2, height / 2); return; }\n  // phone sensors\n  shake = max(shakePeak, shake * 0.9); shakePeak = 0;\n  if (gravity) {\n    if (!baseGrav) baseGrav = { ...gravity };\n    const d = (gravity.x * baseGrav.x + gravity.y * baseGrav.y + gravity.z * baseGrav.z) / (Math.hypot(gravity.x, gravity.y, gravity.z) * Math.hypot(baseGrav.x, baseGrav.y, baseGrav.z) || 1);\n    tilt = degrees(Math.acos(constrain(d, -1, 1)));\n  }\n  const info = m.info;\n  mood = sensorOn(info.mood2.when) ? 2 : sensorOn(info.mood3.when) ? 3 : 1;\n  if (mood !== lastMood) { if (mood !== 1) burst(width / 2, height * 0.45, 30); lastMood = mood; }\n  const md = mood === 1 ? null : info[\"mood\" + mood];\n  const S = stage(), portrait = height > width, t = millis() / 1000;\n  noStroke();\n  [0.15, 0.85].forEach((fx, i) => { const aim = S.x + sin(t * 1.1 + i * 2) * S.w * 0.08; fill(255, 245, 200, 16);\n    triangle(fx * width - 18, 0, fx * width + 18, 0, aim + S.w * 0.22, S.top); triangle(fx * width - 18, 0, aim - S.w * 0.22, S.top, aim + S.w * 0.22, S.top); });\n  const size = min(height * (portrait ? 0.36 : 0.44), width * (portrait ? 0.78 : 0.4)), my = S.top - size * 0.5;\n  if (md) { noFill(); stroke(235, 226, 74, 170); strokeWeight(4); circle(S.x, my, size * 1.05); noStroke(); }\n  // the mascot, drawn by its own code\n  push(); translate(S.x, my);\n  fill(0, 0, 0, 60); ellipse(0, size * 0.5, size * 0.7, size * 0.1);\n  scale(size / 200);\n  const b = sin(t * 2.2) * 0.025; scale(1 + b, 1 - b);\n  const action = md ? md.action : \"none\";\n  if (action === \"bounce\") translate(0, -abs(sin(t * 10)) * 22);\n  if (action === \"spin\") rotate(t * 8);\n  if (action === \"wiggle\") rotate(sin(t * 25) * 0.18);\n  if (action === \"grow\") scale(1.25);\n  if (action === \"shrink\") scale(0.7);\n  if (action === \"float\") translate(0, -18 + sin(t * 3) * 6);\n  if (action === \"flash\" && floor(t * 8) % 2) drawingContext.globalAlpha = 0.45;\n  stroke(\"#1A1A1A\"); strokeWeight(4); fill(255);\n  try { push(); m.drawBody(); pop(); push(); m[\"drawMood\" + mood](); pop(); } catch (e) {}\n  drawingContext.globalAlpha = 1; pop();\n  // name, feeling, catchphrase\n  const big = min(42, width * 0.08); textStyle(BOLD); textSize(big);\n  const nw = textWidth(info.name) + big * 1.4, ny = S.top + S.h * 0.28;\n  fill(\"#EBE24A\"); stroke(\"#1A1A1A\"); strokeWeight(3); rect(S.x - nw / 2, ny - big * 0.72, nw, big * 1.44, big * 0.72); noStroke();\n  fill(\"#2A1530\"); text(info.name, S.x, ny);\n  if (md) { const fs = min(26, width * 0.05); textSize(fs); const fw = textWidth(md.feeling) + fs * 1.4, fy = my - size * 0.58;\n    fill(\"#EBE24A\"); rect(S.x - fw / 2, fy - fs * 0.75, fw, fs * 1.5, fs * 0.75); fill(\"#2A1530\"); text(md.feeling, S.x, fy); }\n  if (info.catchphrase) { const fs = min(24, width * 0.042); textSize(fs); const q = `\"${String(info.catchphrase).slice(0, 40)}\"`, qw = textWidth(q) + fs * 1.4;\n    const bx = portrait ? constrain(S.x + size * 0.1, 12, width - qw - 12) : min(S.x + size * 0.5, width - qw - width * 0.1), by = portrait ? max(my - size * 0.72 - fs * 1.2, 120 + min(20, width * 0.042) * 4.8 + fs * 1.3) : my - size * 0.1; // below the mood chips on phones\n    fill(\"#FFFFFF\"); rect(bx, by - fs, qw, fs * 2, fs); fill(\"#2A1530\"); textAlign(LEFT, CENTER); text(q, bx + fs * 0.7, by); textAlign(CENTER, CENTER); }\n  // how to change moods\n  const cs = min(20, width * 0.042); textSize(cs);\n  [2, 3].forEach((k, i) => { const mm = info[\"mood\" + k], on = mood === k, label = `${mm.when.toUpperCase()} \u2192 ${mm.feeling}`, w = textWidth(label) + cs * 1.6;\n    const x = portrait ? width / 2 - w / 2 : max(width * 0.1, S.x - S.w / 2 - w + cs * 2), y = portrait ? 120 + i * cs * 2.4 : S.top - cs * 5 + i * cs * 2.4;\n    fill(on ? \"#EBE24A\" : \"rgba(20,8,26,0.88)\"); stroke(on ? \"#1A1A1A\" : \"rgba(255,255,255,0.3)\"); strokeWeight(2); rect(x, y, w, cs * 1.9, cs * 0.95); noStroke();\n    fill(on ? \"#2A1530\" : \"#FFFFFF\"); text(label, x + w / 2, y + cs * 0.95); });\n  textStyle(NORMAL);\n  for (const sp of sparks) { sp.x += sp.vx; sp.y += sp.vy; sp.vy += 0.18; sp.life -= 0.012; push(); translate(sp.x, sp.y); rotate(sp.life * 9); fill(sp.c); rect(-4, -2.5, 8, 5); pop(); }\n  sparks = sparks.filter((sp) => sp.life > 0 && sp.y < height + 20);\n}\nfunction burst(x, y, n) { const cols = [\"#EBE24A\", \"#FF8FB1\", \"#7FB2E5\", \"#7EE0A1\", \"#FFFFFF\"];\n  for (let i = 0; i < n && sparks.length < 300; i++) { const a = random(TWO_PI), v = random(2, 8); sparks.push({ x, y, vx: cos(a) * v, vy: sin(a) * v - 3, life: 1, c: random(cols) }); } }\n\n// A complete p5.js sketch of this mascot: paste it into editor.p5js.org (replace everything in sketch.js) and press Play.\nfunction fullSketch(src, info) {\n  const name = info && info.name ? info.name : \"My Mascot\";\n  return `// =====================================================\n//  ${name.toUpperCase()} \u00b7 made at the Prompt & Play workshop\n//  Paste this whole file into editor.p5js.org (replace sketch.js), press Play.\n//  Change colours, shapes and numbers in the MASCOT part, then press Play again!\n//  Keys: hold S = shake, arrows = tilt, B = shout, C = cover, T or click = tap\n// =====================================================\n\n// ---------- YOUR MASCOT (edit me!) ----------\n${src}\n\n// ---------- THE STAGE (you don't need to change this) ----------\nlet stageMood = 1, stageTapAt = -9999;\nfunction setup() { createCanvas(600, 600); textAlign(CENTER, CENTER); }\nfunction keyPressed() { if (key === \"t\" || key === \"T\") stageTapAt = millis(); }\nfunction mousePressed() { stageTapAt = millis(); }\nfunction sensorOn(s) {\n  if (s === \"shake\") return keyIsDown(83);                                // S\n  if (s === \"tilt\") return keyIsDown(LEFT_ARROW) || keyIsDown(RIGHT_ARROW);\n  if (s === \"shout\") return keyIsDown(66);                                // B\n  if (s === \"cover\") return keyIsDown(67);                                // C\n  if (s === \"tap\") return millis() - stageTapAt < 700;                     // T\n  return false;\n}\nfunction draw() {\n  background(\"#3A1D47\");\n  stageMood = sensorOn(MASCOT.mood2.when) ? 2 : sensorOn(MASCOT.mood3.when) ? 3 : 1;\n  const md = stageMood === 1 ? null : MASCOT[\"mood\" + stageMood], t = millis() / 1000;\n  push(); translate(width / 2, height / 2 - 10); scale(1.6);\n  const action = md ? md.action : \"none\";\n  if (action === \"bounce\") translate(0, -abs(sin(t * 10)) * 22);\n  if (action === \"spin\") rotate(t * 8);\n  if (action === \"wiggle\") rotate(sin(t * 25) * 0.18);\n  if (action === \"grow\") scale(1.25);\n  if (action === \"shrink\") scale(0.7);\n  if (action === \"float\") translate(0, -18 + sin(t * 3) * 6);\n  if (action === \"flash\" && floor(t * 8) % 2) drawingContext.globalAlpha = 0.45;\n  stroke(\"#1A1A1A\"); strokeWeight(4); fill(255);\n  push(); drawBody(); pop();\n  push(); if (stageMood === 1) drawMood1(); else if (stageMood === 2) drawMood2(); else drawMood3(); pop();\n  drawingContext.globalAlpha = 1; pop();\n  noStroke(); fill(\"#EBE24A\"); textStyle(BOLD); textSize(32); text(MASCOT.name, width / 2, height - 60);\n  fill(255); textStyle(NORMAL); textSize(16);\n  text(md ? md.feeling : '\"' + MASCOT.catchphrase + '\"', width / 2, height - 28);\n  text(MASCOT.mood2.when.toUpperCase() + \" \u2192 \" + MASCOT.mood2.feeling + \"     \" + MASCOT.mood3.when.toUpperCase() + \" \u2192 \" + MASCOT.mood3.feeling, width / 2, 28);\n}\n`;\n}\n";
let p5Source = null;
async function downloadPlayable() {
  if (!mascot) return;
  toast("Packing your mascot…");
  const html = await buildPlayableHtml(true);
  downloadBlob(new Blob([html], { type: "text/html" }), fileName() + ".html");
  toast(p5Source ? "Playable mascot downloaded! It works even without internet." : "Playable mascot downloaded! (It needs internet to open.)");
}
// inlineP5: put p5 itself inside the file so it works without internet (used for downloads)
async function buildPlayableHtml(inlineP5) {
  if (inlineP5 && p5Source === null) {
    try { p5Source = await (await fetch("https://cdn.jsdelivr.net/npm/p5@1.9.4/lib/p5.min.js")).text(); }
    catch (e) { p5Source = ""; }
  }
  const p5Tag = inlineP5 && p5Source ? "<script>" + p5Source.replace(/<\/script/gi, "<\\/script") + "</script>" : '<script src="https://cdn.jsdelivr.net/npm/p5@1.9.4/lib/p5.min.js"></script>';
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const code = lastSrc.replace(/<\/script/gi, "<\\/script");
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<title>${esc(mascot.info.name)} · my mascot</title>
${p5Tag}
<style>
html,body{margin:0;padding:0;overflow:hidden;background:#1B0D22;font-family:system-ui,sans-serif}canvas{display:block}
.bar{position:fixed;top:10px;left:10px;right:10px;display:flex;justify-content:space-between;gap:8px;pointer-events:none}
.pad{position:fixed;left:0;right:0;bottom:30px;display:flex;flex-wrap:wrap;gap:8px;justify-content:center}
button{pointer-events:auto;min-height:46px;padding:0 14px;border-radius:14px;border:2px solid #fff;background:rgba(20,8,26,.8);color:#fff;font:800 15px system-ui,sans-serif;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none}
button.on{background:#EBE24A;color:#2A1530;border-color:#EBE24A}
#codeBox{position:fixed;inset:0;background:rgba(27,13,34,.96);padding:16px;display:flex;flex-direction:column;gap:10px;color:#fff}
#codeBox[hidden]{display:none}#codeBox pre{flex:1;overflow:auto;margin:0;background:#120814;border:2px solid #5A3A63;border-radius:12px;padding:12px;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;color:#E7E0EA;white-space:pre-wrap}
#codeBox p{margin:0;color:#CDB8D4;font-size:14px}#codeBox .row{display:flex;gap:8px;flex-wrap:wrap}
</style></head><body>
<div class="bar"><button id="sens">Turn on phone sensors</button><button id="codeBtn">See my code</button></div>
<div class="pad"><button class="test" data-s="shake">Shake</button><button class="test" data-s="tilt">Tilt</button><button class="test" data-s="shout">Shout</button><button class="test" data-s="cover">Cover</button><button class="test" data-s="tap">Tap</button></div>
<div id="codeBox" hidden><p>This is your mascot as a whole p5.js sketch. Copy it into editor.p5js.org (replace everything in sketch.js) and press Play, then change anything you like!</p><pre id="codeText"></pre><div class="row"><button id="copyCode">Copy code</button><button id="saveCode">Download sketch.js</button><button id="closeCode">Close</button></div></div>
<script type="text/plain" id="mascot-code">
${code}
</script>
<script>
${TAKEHOME_JS}
</script>
</body></html>`;
  return html;
}
