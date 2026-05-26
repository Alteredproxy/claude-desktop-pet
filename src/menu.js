const { invoke } = window.__TAURI__.core;
const { getCurrentWindow } = window.__TAURI__.window;

async function closeMenu() {
  try {
    await getCurrentWindow().close();
  } catch {}
}

document.querySelectorAll("[data-action]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const action = btn.dataset.action;
    try {
      switch (action) {
        case "summon":
          await invoke("summon_to_cursor");
          break;
        case "settings":
          await invoke("show_settings_window");
          break;
        case "hide":
          await invoke("hide_main_window");
          break;
        case "quit":
          await invoke("quit_app");
          return; // app exits, no need to close menu
      }
    } catch (err) {
      console.warn("menu action failed:", action, err);
    }
    closeMenu();
  });
});

// Close on blur (clicking outside the window)
window.addEventListener("blur", () => closeMenu());

// Close on Escape
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMenu();
});
