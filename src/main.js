import { setupInteractions } from "./interactions.js";
import { defaultPersonality, lineFor, rerollPersonality } from "./personality.js";

window.addEventListener("error", (e) => {
  console.error("clawd boot error:", e.error || e.message);
  document.body.setAttribute("data-boot-error", String(e.error || e.message));
});
window.addEventListener("unhandledrejection", (e) => {
  console.error("clawd boot rejection:", e.reason);
  document.body.setAttribute("data-boot-error", String(e.reason));
});

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const shell = document.getElementById("pet-shell");
const clawd = document.getElementById("clawd");
const notif = document.getElementById("notif");
const notifContent = notif.querySelector(".notif-content");
const menu = null; // context menu is a separate Tauri window now

let config;
try {
  config = await invoke("get_config");
} catch (err) {
  console.warn("clawd: get_config failed, using defaults:", err);
  config = { scale: 1, speech_bubble: true, idle_wander: true, sleep_timeout_minutes: 5 };
}

let personality = defaultPersonality(config);
let currentState = "idle";
let previousState = "idle";
let currentPayload = { state: "idle" };
let lastInteraction = Date.now();
let pausedForSleep = false;

// Notification state
let unreadCount = 0;
let unreadSeverity = null;
let notifExpanded = false;
let notifAutoCollapseTimer = 0;

// Home position for return-bias wander
let homePosition = null;
// Track last wander direction to enforce cardinal alternation
let lastWanderDirection = null; // "left" | "right" | "up" | "down" | null

async function persistPersonality() {
  config.personality_seed = personality.seed;
  config.personality_preset = personality.preset;
  config.pet_name = personality.name;
  try { await invoke("save_config", { config }); } catch (err) { console.warn(err); }
}

if (!config.personality_seed || !config.personality_preset || !config.pet_name) {
  await persistPersonality();
}

// ============ CLICK-THROUGH ZONE REPORTING ============
// Computes which on-screen regions should accept mouse clicks (Clawd's body,
// the notification dot, the active panel). Sends them to Rust, which polls
// the global cursor and toggles click-through accordingly.
async function reportInteractiveZones() {
  try {
    const win = window.__TAURI__.window.getCurrentWindow();
    const winPos = await win.outerPosition(); // physical px, screen-relative
    const dpr = window.devicePixelRatio || 1;

    const elements = [clawd, notif];
    // Include menu and settings only when visible
    if (menuEl && !menuEl.hidden) elements.push(menuEl);
    if (settingsPanel && !settingsPanel.hidden) elements.push(settingsPanel);
    if (typeof bubble !== "undefined" && bubble && bubble.classList.contains("visible")) {
      elements.push(bubble);
    }

    const zones = [];
    for (const el of elements) {
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      // Window-relative client px -> physical screen px
      const pad = 4; // tiny pad so edge clicks register
      zones.push({
        x: Math.round(winPos.x + (rect.left - pad) * dpr),
        y: Math.round(winPos.y + (rect.top - pad) * dpr),
        width: Math.round((rect.width + pad * 2) * dpr),
        height: Math.round((rect.height + pad * 2) * dpr),
      });
    }
    await invoke("set_interactive_zones", { zones });
  } catch (err) {
    console.warn("reportInteractiveZones failed:", err);
  }
}

// Push zones whenever they might change.
function scheduleZoneReport() {
  // Debounce — only one call per animation frame
  if (scheduleZoneReport._pending) return;
  scheduleZoneReport._pending = true;
  requestAnimationFrame(() => {
    scheduleZoneReport._pending = false;
    reportInteractiveZones();
  });
}

// Re-report on initial layout settle and periodically as Clawd may move
// (idle wander, dragging, summon).
setTimeout(reportInteractiveZones, 100);
setInterval(reportInteractiveZones, 200);

function applyPetScale(scale) {
  // Scale the SVG by adjusting its width/height. Doesn't conflict with
  // CSS animation transforms because we're not setting `transform`.
  if (!clawd) return;
  const baseW = 90;
  const baseH = 70;
  clawd.style.width = `${baseW * scale}px`;
  clawd.style.height = `${baseH * scale}px`;
}

applyPetScale(config.scale || 1);

function setVisualState(state) {
  currentState = state;
  const facingLeft = clawd.classList.contains("facing-left");
  clawd.setAttribute("class", `clawd ${state}${facingLeft ? " facing-left" : ""}`);

  if (state === "done" || state === "error" || state === "pet-reaction") {
    const duration = state === "pet-reaction" ? 600 : state === "done" ? 850 : 700;
    setTimeout(() => {
      if (currentState === state) {
        setVisualState(state === "pet-reaction" ? previousState : "idle");
      }
    }, duration + 50);
  }
}

function wake() {
  lastInteraction = Date.now();
  if (pausedForSleep) pausedForSleep = false;
  // If Clawd was visually asleep, wake him visually too
  if (currentState === "sleeping") {
    setVisualState("idle");
  }
}

// ============ NOTIFICATION (square ↔ pill) ============
//
// Event log: small in-memory queue of unread waiting/error/done events.
// Each entry: { state, tool, message, ts (updated_at from payload), at (Date.now()) }
// Capped at NOTIF_LOG_MAX; oldest pushed off when full.
const NOTIF_LOG_MAX = 10;
let notifLog = [];
let lastBumpedTs = null; // dedupe key — never bump the same updated_at twice

function bumpNotif(state, payload) {
  if (!["waiting", "error", "done"].includes(state)) return;
  if (notifExpanded) return; // user is reading; don't accumulate
  const ts = payload?.updated_at || null;
  // Dedupe: same updated_at shouldn't fire twice (poll fallback re-emits)
  if (ts && ts === lastBumpedTs) return;
  lastBumpedTs = ts;

  notifLog.push({
    state,
    tool: payload?.tool || null,
    message: payload?.message || null,
    ts,
    at: Date.now(),
  });
  if (notifLog.length > NOTIF_LOG_MAX) notifLog.shift();

  unreadCount = notifLog.length;
  unreadSeverity = state; // latest event wins (drives dot color)
  renderNotif();

  // Pulse for visibility on color change
  notif.classList.remove("notif-pulse");
  void notif.offsetWidth;
  notif.classList.add("notif-pulse");
}

function clearNotifLog() {
  notifLog = [];
  unreadCount = 0;
  unreadSeverity = null;
}

function formatRelativeTime(at) {
  const secs = Math.floor((Date.now() - at) / 1000);
  if (secs < 5) return "just now";
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

function titleFor(entry) {
  if (entry.state === "error") return `Error · ${entry.tool || "tool"}`;
  if (entry.state === "waiting") return "Permission needed";
  if (entry.state === "done") return entry.tool ? `${entry.tool} finished` : "Done";
  return entry.state;
}

function statusIconFor(entry) {
  if (entry.state === "error") return "✕";
  if (entry.state === "waiting") return "?";
  if (entry.state === "done") return "✓";
  return "·";
}

function statusClassFor(entry) {
  if (entry.state === "error") return "ev-error";
  if (entry.state === "waiting") return "ev-waiting";
  if (entry.state === "done") return "ev-done";
  return "";
}

function renderNotif() {
  notif.classList.remove("color-red", "color-green", "color-gray", "has-count", "two-digit", "collapsed", "expanded", "rich");

  if (notifExpanded) {
    notif.classList.add("expanded");
    // If we have an event log, render it. Otherwise show current state text.
    if (notifLog.length > 0) {
      notif.classList.add("rich");
      // Build rich content: featured (most recent) + collapsible list of older
      const latest = notifLog[notifLog.length - 1];
      const older = notifLog.slice(0, -1).reverse(); // newest of older first
      let html = "";
      html += `<div class="ev-featured ${statusClassFor(latest)}">`;
      html += `  <div class="ev-row">`;
      html += `    <div class="ev-title">${escapeHtml(titleFor(latest))}</div>`;
      html += `    <span class="ev-status">${statusIconFor(latest)}</span>`;
      html += `  </div>`;
      if (latest.message) {
        html += `  <div class="ev-summary">${escapeHtml(latest.message)}</div>`;
      }
      html += `  <div class="ev-time">${formatRelativeTime(latest.at)}</div>`;
      html += `</div>`;
      if (older.length > 0) {
        html += `<div class="ev-divider"></div>`;
        html += `<div class="ev-list">`;
        for (const ev of older.slice(0, 4)) {
          html += `<div class="ev-row ${statusClassFor(ev)}">`;
          html += `  <span class="ev-status-mini">${statusIconFor(ev)}</span>`;
          html += `  <span class="ev-line">${escapeHtml(titleFor(ev))}</span>`;
          html += `  <span class="ev-time-mini">${escapeHtml(formatRelativeTime(ev.at))}</span>`;
          html += `</div>`;
        }
        if (older.length > 4) {
          html += `<div class="ev-more">+${older.length - 4} more</div>`;
        }
        html += `</div>`;
      }
      notifContent.innerHTML = html;
    } else {
      // No unread events — show current state line (e.g. "thinking", "idle")
      const text = lineFor(currentState, currentPayload, personality) || "…";
      notifContent.textContent = text;
    }
  } else {
    notif.classList.add("collapsed");
    if (unreadCount > 0) {
      notif.classList.add("has-count");
      if (unreadCount >= 10) notif.classList.add("two-digit");
      if (unreadSeverity === "error") notif.classList.add("color-red");
      else if (unreadSeverity === "waiting") notif.classList.add("color-gray");
      else if (unreadSeverity === "done") notif.classList.add("color-green");
      notifContent.textContent = unreadCount > 99 ? "99" : String(unreadCount);
    } else {
      notifContent.textContent = "";
    }
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function expandNotif() {
  notifExpanded = true;
  renderNotif();
  // Auto-collapse after 8s (longer for rich content)
  clearTimeout(notifAutoCollapseTimer);
  notifAutoCollapseTimer = setTimeout(() => {
    collapseNotif();
    // After user collapses, treat events as read
    clearNotifLog();
    renderNotif();
  }, 8000);
}

function collapseNotif() {
  notifExpanded = false;
  clearTimeout(notifAutoCollapseTimer);
  // Collapsing manually = events have been seen
  clearNotifLog();
  renderNotif();
}

renderNotif();

// ============ STATE CHANGES FROM RUST ============

// Inactivity decay: Claude Code does not emit any hook event when the user
// presses ESC to interrupt, or clicks Deny on a permission dialog. The last
// authoritative state persists indefinitely. Per-state thresholds reflect the
// natural duration of each state — short for thinking/waiting (interrupts are
// common; legit durations are brief), long for working (tools can run minutes).
const INACTIVITY_DECAY_MS = { thinking: 20000, waiting: 25000, working: 120000 };
let inactivityTimer = 0;

function applyState(payload) {
  wake();
  if (!payload || !payload.state) return;
  currentPayload = payload;
  const newState = payload.state;
  if (newState !== "idle") cancelWander();
  previousState = newState;
  setVisualState(newState);
  bumpNotif(newState, payload);

  clearTimeout(inactivityTimer);
  const decayMs = INACTIVITY_DECAY_MS[newState];
  if (decayMs) {
    inactivityTimer = setTimeout(() => {
      if (currentState === newState) {
        currentPayload = { ...payload, state: "idle", message: null };
        setVisualState("idle");
      }
    }, decayMs);
  }

  if (notifExpanded) renderNotif();
}

try {
  applyState(await invoke("current_state"));
} catch (err) {
  console.warn("clawd: current_state failed:", err);
  applyState({ state: "idle" });
}

try {
  await listen("clawd:state-changed", (event) => applyState(event.payload));
} catch (err) {
  console.warn("clawd: listen failed:", err);
}

// ============ UI STATE MACHINE ============
// The main window can be in exactly one of three UI modes:
//   "compact"  — 140×180, just Clawd + notification dot
//   "menu"     — 340×220, Clawd + right-click menu beside him
//   "settings" — 440×380, Clawd + settings panel beside him
// Transitions are explicit; modes are mutually exclusive.

// Window is fixed at 460×400. Panels are absolutely positioned; "mode" just
// controls which one is visible.
const menuEl = document.getElementById("context-menu");
const settingsPanel = document.getElementById("settings-panel");
const sStatus = document.getElementById("settings-inline-status");
const sPersonality = document.getElementById("cfg-personality");
const sScale = document.getElementById("cfg-scale");
const sIdleWander = document.getElementById("cfg-idle_wander");
const sSleepTimeout = document.getElementById("cfg-sleep_timeout");
const sAlwaysOnTop = document.getElementById("cfg-always_on_top");
const settingsCloseBtn = document.getElementById("settings-close");

let uiMode = "compact";

function syncSettingsFromConfig() {
  sPersonality.value = config.personality_preset || "chill";
  sScale.value = String(config.scale ?? 1);
  sIdleWander.value = String(config.idle_wander === true);
  sSleepTimeout.value = String(config.sleep_timeout_minutes ?? 5);
  sAlwaysOnTop.value = String(config.always_on_top !== false);
}

function setUIMode(next) {
  menuEl.hidden = true;
  settingsPanel.hidden = true;
  menuEl.style.display = "none";
  settingsPanel.style.display = "none";
  if (next === "menu") {
    menuEl.hidden = false;
    menuEl.style.display = "flex";
  } else if (next === "settings") {
    syncSettingsFromConfig();
    settingsPanel.hidden = false;
    settingsPanel.style.display = "flex";
  }
  uiMode = next;
  // Layout changed — repush interactive zones so click-through is correct.
  setTimeout(() => { if (typeof reportInteractiveZones === "function") reportInteractiveZones(); }, 0);
}

async function saveSettingsInline() {
  config.personality_preset = sPersonality.value;
  config.scale = Number(sScale.value);
  config.idle_wander = sIdleWander.value === "true";
  config.sleep_timeout_minutes = Number(sSleepTimeout.value);
  config.always_on_top = sAlwaysOnTop.value === "true";
  try {
    await invoke("save_config", { config });
    await invoke("apply_runtime_settings");
    personality = rerollPersonality(config.personality_preset);
    config.personality_seed = personality.seed;
    config.pet_name = personality.name;
    await invoke("save_config", { config });
    applyPetScale(config.scale || 1);
    sStatus.textContent = "Saved.";
    setTimeout(() => { sStatus.textContent = ""; }, 1500);
  } catch (err) {
    sStatus.textContent = "Save failed";
    console.warn("save failed:", err);
  }
}

// Settings → save on change
for (const el of [sPersonality, sScale, sIdleWander, sSleepTimeout, sAlwaysOnTop]) {
  el.addEventListener("change", saveSettingsInline);
}

// Settings × button closes settings (back to compact)
settingsCloseBtn.addEventListener("click", () => setUIMode("compact"));

// Esc closes whichever panel is open
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && uiMode !== "compact") setUIMode("compact");
});

// Click outside both panels closes them
document.addEventListener("pointerdown", (e) => {
  if (uiMode === "compact") return;
  if (uiMode === "menu" && !menuEl.contains(e.target)) {
    // But don't close if user is clicking on Clawd or notif dot (they have their own handlers)
    if (!e.target.closest("#clawd, #notif")) {
      setUIMode("compact");
    }
  } else if (uiMode === "settings" && !settingsPanel.contains(e.target)) {
    if (!e.target.closest("#clawd, #notif")) {
      setUIMode("compact");
    }
  }
});

// Right-click toggles menu (compact ↔ menu). If settings is open, also closes back to compact.
window.addEventListener("clawd:request-menu", () => {
  if (uiMode === "compact") setUIMode("menu");
  else setUIMode("compact");
});

// Menu button actions
menuEl.addEventListener("click", async (event) => {
  const btn = event.target.closest("button[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  try {
    switch (action) {
      case "summon":
        await invoke("summon_to_cursor");
        await setUIMode("compact");
        break;
      case "settings":
        await setUIMode("settings");
        break;
      case "hide":
        await setUIMode("compact");
        await invoke("hide_main_window");
        break;
      case "quit":
        await invoke("quit_app");
        return;
    }
  } catch (e) { console.warn("menu action failed:", action, e); }
});

// Tray right-click event from Rust → open menu
try {
  await listen("clawd:open-menu", () => setUIMode("menu"));
} catch {}

// ============ NOTIF CLICK INTERACTION ============

notif.addEventListener("pointerdown", (e) => {
  e.stopPropagation();
  e.preventDefault();
  if (notifExpanded) collapseNotif();
  else expandNotif();
});

// ============ DRAG / PET / CONTEXT MENU ============

// Track rapid clicks for click-spam personality reaction
let clickTimes = [];
function recordClick() {
  const now = Date.now();
  clickTimes = clickTimes.filter((t) => now - t < 2000);
  clickTimes.push(now);
  return clickTimes.length;
}

function speakLine(stateKey) {
  const text = lineFor(stateKey, currentPayload, personality);
  if (!text) return;
  notifContent.textContent = text;
  notif.classList.remove("collapsed", "color-red", "color-green", "color-gray", "has-count", "two-digit");
  notif.classList.add("expanded");
  notifExpanded = true;
  clearTimeout(notifAutoCollapseTimer);
  notifAutoCollapseTimer = setTimeout(() => collapseNotif(), 2200);
}

setupInteractions({
  shell,
  menu,
  onWake: wake,
  onPet: () => {
    wake();
    previousState = currentState;
    setVisualState("pet-reaction");
    const clicks = recordClick();
    speakLine(clicks >= 4 ? "click-spam" : "pet-reaction");
  },
  showBubble: () => {},
  reroll: async () => {
    personality = rerollPersonality();
    await persistPersonality();
    speakLine("pet-reaction");
  },
});

// Drag-end personality line
window.addEventListener("clawd:dragged", () => {
  speakLine("drag-end");
});

// Occasional idle quips — every 3-5 minutes if Claw'd is idle and unobserved
setInterval(() => {
  if (currentState !== "idle" || pausedForSleep || notifExpanded) return;
  if (unreadCount > 0) return;
  // Only speak if user hasn't interacted in last 60s
  if (Date.now() - lastInteraction < 60_000) return;
  // 30% chance per check (every 3 min) = avg ~10 min between quips
  if (Math.random() > 0.3) return;
  speakLine("idle");
}, 180_000);

// ============ WALKING — cardinal-alternating, monitor-bounded ============

let wanderTimer = 0;
let wanderRAF = 0;
let wanderActive = false;
let wanderCancelled = false;

async function getWindowPosition() {
  try {
    const pos = await window.__TAURI__.window.getCurrentWindow().outerPosition();
    return { x: pos.x, y: pos.y };
  } catch { return null; }
}

async function setWindowPosition(x, y) {
  try {
    await window.__TAURI__.window
      .getCurrentWindow()
      .setPosition(new window.__TAURI__.dpi.PhysicalPosition(Math.round(x), Math.round(y)));
  } catch (err) { console.warn("setPosition failed:", err); }
}

async function getMonitorBounds() {
  // Primary path: ask Windows for the actual work area (excludes taskbar,
  // virtual-monitor space). Authoritative — won't be fooled by extended
  // desktop space.
  try {
    const area = await invoke("get_primary_work_area");
    if (area) {
      return { x: area[0], y: area[1], width: area[2], height: area[3] };
    }
  } catch {}
  // Fallback to Tauri's monitor API
  try {
    const win = window.__TAURI__.window.getCurrentWindow();
    let monitor = await win.currentMonitor();
    if (!monitor) {
      const all = await window.__TAURI__.window.availableMonitors();
      const pos = await getWindowPosition();
      if (pos && all) {
        monitor = all.find((m) =>
          pos.x >= m.position.x && pos.x < m.position.x + m.size.width &&
          pos.y >= m.position.y && pos.y < m.position.y + m.size.height
        ) || all[0];
      }
    }
    if (!monitor) return null;
    return {
      x: monitor.position.x,
      y: monitor.position.y,
      width: monitor.size.width,
      height: monitor.size.height,
    };
  } catch { return null; }
}

function cancelWander() {
  wanderCancelled = true;
  if (wanderRAF) cancelAnimationFrame(wanderRAF);
  if (wanderActive) {
    setVisualState("idle");
    clawd.classList.remove("facing-left");
    wanderActive = false;
  }
}

function pickNextDirection() {
  // Cardinal directions only (left/right/up/down).
  // Rule: must differ from lastWanderDirection.
  const all = ["left", "right", "up", "down"];
  const candidates = all.filter((d) => d !== lastWanderDirection);
  return candidates[Math.floor(Math.random() * candidates.length)];
}

async function doOneWander() {
  if (currentState !== "idle" || pausedForSleep || !config.idle_wander) return;
  if (wanderActive) return;

  const start = await getWindowPosition();
  if (!start) return;
  if (!homePosition) homePosition = { x: start.x, y: start.y };

  const dpr = window.devicePixelRatio || 1;
  const direction = pickNextDirection();
  const stepDist = (80 + Math.random() * 70) * dpr; // 80-150 CSS px per move

  let dx = 0, dy = 0;
  if (direction === "left") dx = -stepDist;
  else if (direction === "right") dx = stepDist;
  else if (direction === "up") dy = -stepDist;
  else if (direction === "down") dy = stepDist;

  // Soft pull toward home — if Claw'd is far from home, bias 30% of the move back toward home
  const distFromHome = Math.hypot(start.x - homePosition.x, start.y - homePosition.y);
  if (distFromHome > 200 * dpr) {
    dx = dx * 0.6 + (homePosition.x - start.x) * 0.3;
    dy = dy * 0.6 + (homePosition.y - start.y) * 0.3;
  }

  let targetX = start.x + dx;
  let targetY = start.y + dy;

  // Clamp to current monitor — hard block any wander that would put the window off-screen.
  const bounds = await getMonitorBounds();
  if (bounds) {
    const winW = 460 * dpr;
    const winH = 400 * dpr;
    const margin = 8 * dpr;
    const minX = bounds.x + margin;
    const maxX = bounds.x + bounds.width - winW - margin;
    const minY = bounds.y + margin;
    const maxY = bounds.y + bounds.height - winH - margin;
    targetX = Math.min(maxX, Math.max(minX, targetX));
    targetY = Math.min(maxY, Math.max(minY, targetY));
  }

  // If the clamped target is too close to start, skip this wander entirely
  // (otherwise we'd see Claw'd "stutter" against a wall).
  if (Math.hypot(targetX - start.x, targetY - start.y) < 20 * dpr) {
    // Try the opposite direction next time instead of marking this one as "last"
    return;
  }

  const facingLeft = targetX < start.x;
  if (facingLeft) clawd.classList.add("facing-left");
  else clawd.classList.remove("facing-left");

  wanderActive = true;
  wanderCancelled = false;
  lastWanderDirection = direction;
  setVisualState("walking");

  const speed = 80 * dpr;
  const distance = Math.hypot(targetX - start.x, targetY - start.y);
  const duration = Math.max(400, (distance / speed) * 1000);
  const startTime = performance.now();

  return new Promise((resolve) => {
    const step = async (now) => {
      if (wanderCancelled || currentState !== "walking") {
        wanderActive = false;
        resolve();
        return;
      }
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const x = start.x + (targetX - start.x) * ease;
      const y = start.y + (targetY - start.y) * ease;
      await setWindowPosition(x, y);
      if (t >= 1) {
        wanderActive = false;
        clawd.classList.remove("facing-left");
        setVisualState("idle");
        try { await invoke("set_position", { x: Math.round(targetX), y: Math.round(targetY) }); } catch {}
        resolve();
        return;
      }
      wanderRAF = requestAnimationFrame(step);
    };
    wanderRAF = requestAnimationFrame(step);
  });
}

function scheduleWander() {
  clearTimeout(wanderTimer);
  const ms = 30000 + Math.random() * 30000;
  wanderTimer = setTimeout(async () => {
    await doOneWander();
    scheduleWander();
  }, ms);
}
scheduleWander();

// Reset home position when the user manually drags Claw'd
window.addEventListener("clawd:dragged", async () => {
  const pos = await getWindowPosition();
  if (pos) homePosition = pos;
});

// ============ SLEEP / WAKE ============

// Check every 5s: if Clawd has been idle (no state change, no interaction)
// longer than the configured timeout, put him to sleep (visible state change).
// Any interaction or state event wakes him back up via `wake()`.
let sleepingTimerLastTriggered = 0;
setInterval(() => {
  if (currentState === "sleeping") return; // already asleep
  if (currentState !== "idle") return;     // only auto-sleep from idle
  if (pausedForSleep) return;              // already in sleep transition
  const timeoutMins = config.sleep_timeout_minutes || 5;
  if (timeoutMins >= 9999) return;         // "Never" option
  const timeout = timeoutMins * 60 * 1000;
  if (Date.now() - lastInteraction > timeout) {
    pausedForSleep = true;
    sleepingTimerLastTriggered = Date.now();
    setVisualState("sleeping");
  }
}, 5000);

