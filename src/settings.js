const { invoke } = window.__TAURI__.core;
const { getCurrentWindow } = window.__TAURI__.window;

let config;
try {
  config = await invoke("get_config");
} catch {
  config = {};
}

const personality = document.getElementById("personality");
const scale = document.getElementById("scale");
const idleWander = document.getElementById("idle_wander");
const sleepTimeout = document.getElementById("sleep_timeout");
const alwaysOnTop = document.getElementById("always_on_top");
const status = document.getElementById("settings-status");

personality.value = config.personality_preset || "chill";
scale.value = String(config.scale ?? 1);
idleWander.value = String(config.idle_wander === true);
sleepTimeout.value = String(config.sleep_timeout_minutes ?? 5);
alwaysOnTop.value = String(config.always_on_top !== false);

async function save() {
  config.personality_preset = personality.value;
  config.scale = Number(scale.value);
  config.idle_wander = idleWander.value === "true";
  config.sleep_timeout_minutes = Number(sleepTimeout.value);
  config.always_on_top = alwaysOnTop.value === "true";
  try {
    await invoke("save_config", { config });
    await invoke("apply_runtime_settings");
    status.textContent = "Saved.";
    setTimeout(() => (status.textContent = ""), 1500);
  } catch (err) {
    status.textContent = "Save failed: " + err;
  }
}

document.getElementById("save-btn").addEventListener("click", save);
document.getElementById("close-btn").addEventListener("click", () => {
  getCurrentWindow().close();
});

// Auto-save on change too
for (const element of [personality, scale, idleWander, sleepTimeout, alwaysOnTop]) {
  element.addEventListener("change", save);
}
