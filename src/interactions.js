const { invoke } = window.__TAURI__.core;

export function setupInteractions({ shell, menu, onPet, onWake, showBubble, reroll }) {
  let down = null;
  let dragging = false;

  shell.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    // Drag/pet only triggers when the user clicked on Claw'd's SVG body itself,
    // not anywhere else in the window. This prevents accidental "pet" from
    // clicking empty space around Claw'd.
    if (!event.target.closest("#clawd")) return;
    down = { x: event.screenX, y: event.screenY, clientX: event.clientX, clientY: event.clientY };
    dragging = false;
    shell.setPointerCapture(event.pointerId);
    onWake();
  });

  shell.addEventListener("pointermove", async (event) => {
    // updateClickThrough(event);  // disabled for v1 — was breaking all mouse events
    if (!down) return;
    const dx = event.screenX - down.x;
    const dy = event.screenY - down.y;
    if (Math.hypot(dx, dy) > 5) dragging = true;
    if (dragging) {
      const dpr = window.devicePixelRatio || 1;
      const px = Math.round((event.screenX - down.clientX) * dpr);
      const py = Math.round((event.screenY - down.clientY) * dpr);
      await window.__TAURI__.window.getCurrentWindow().setPosition(new window.__TAURI__.dpi.PhysicalPosition(px, py));
    }
  });

  shell.addEventListener("pointerup", async (event) => {
    if (!down) return;
    shell.releasePointerCapture(event.pointerId);
    if (dragging) {
      const dpr = window.devicePixelRatio || 1;
      const px = Math.round((event.screenX - down.clientX) * dpr);
      const py = Math.round((event.screenY - down.clientY) * dpr);
      await invoke("set_position", { x: px, y: py });
      window.dispatchEvent(new CustomEvent("clawd:dragged"));
    } else {
      onPet();
    }
    down = null;
  });

  shell.addEventListener("dblclick", async () => {
    onWake();
    const focused = await invoke("focus_claude_code");
    if (!focused) showBubble("no Claude Code window found.", 3000);
  });

  shell.addEventListener("mouseenter", () => {
    onWake();
    showBubble(null, 0, true);
  });

  // Right-click on Clawd: emit a single event. The UI state machine in main.js
  // handles toggling between compact/menu/settings modes.
  shell.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent("clawd:request-menu"));
  });

  let lastIgnore = null;
  let lastCheck = 0;
  async function updateClickThrough(event) {
    const now = performance.now();
    if (now - lastCheck < 33) return;
    lastCheck = now;
    const rect = shell.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + 132;
    const outside = Math.hypot(event.clientX - cx, event.clientY - cy) > 110;
    if (outside !== lastIgnore) {
      lastIgnore = outside;
      await invoke("set_ignore_cursor_events", { ignore: outside });
    }
  }
}