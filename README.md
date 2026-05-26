# Clawd

A tiny pixel-pet that lives on your desktop and reacts to Claude Code activity in real time. He shakes when Claude is using a tool, waves when a permission prompt appears, jumps when work is done, and curls up to sleep when you've been idle.

Built with Tauri (Rust + HTML/CSS/JS). Windows-only for now.

> Inspired by Anthropic's "Welcome, Claw'd" character. Unaffiliated fan project — not endorsed by Anthropic.

## What it does

- **9 animation states** driven by Claude Code hook events: idle, thinking, working, waiting (permission prompt), done, error, sleeping, walking, pet-reaction.
- **Always-on-top, click-through transparent window** — empty pixels around the pet pass clicks to whatever's behind.
- **Notification dot** that morphs into a pill on click and shows a rich event log (last event featured, list of older events below).
- **Right-click menu and inline settings panel** that grow the window to fit, then shrink back.
- **Tray icon** with quit/show controls.
- **`Ctrl+Alt+P` global hotkey** to summon Clawd to your cursor.
- **Bounded idle wandering** — stays on the visible work area.
- **Personality presets** (cheerful, chill, sassy, formal) that shape the quip tone.
- **Configurable sleep timeout** (1, 5, 15, 30 min, or never) based on your interaction with the pet.

## Requirements

- Windows 10/11
- [Claude Code](https://code.claude.com) (for hook events to drive the animations — Clawd still works as a static pet without it)
- [Rust](https://rustup.rs) toolchain and [Node.js](https://nodejs.org) (only if building from source)
- Visual Studio Build Tools with C++ workload and Windows SDK

## Install (build from source)

```powershell
git clone https://github.com/Alteredproxy/claude-desktop-pet.git
cd claude-desktop-pet
npm install
npx tauri build --no-bundle
```

The binary lands at `src-tauri/target/release/clawd.exe`. Copy it anywhere (a common spot is `%LOCALAPPDATA%\Clawd\clawd.exe`) and launch it.

## Wire up the hooks

This is what makes Clawd react to Claude Code activity.

1. Copy the hook scripts to `~/.claude/clawd/hooks/`:
   ```powershell
   New-Item -ItemType Directory -Force $HOME\.claude\clawd\hooks
   Copy-Item hooks\*.sh $HOME\.claude\clawd\hooks\
   ```

2. Merge the contents of [`hooks/settings.example.json`](hooks/settings.example.json) into your `~/.claude/settings.json` under the `hooks` key. (If you already have hooks defined, add the Clawd entries alongside yours; don't replace the whole block.)

3. Launch Clawd. Start a Claude Code session. The pet should immediately react.

## How the state machine works

Claude Code fires hook events. Each hook script writes a small JSON file at `~/.claude/clawd/state.json`. Clawd watches that file and re-renders.

| State | Hook trigger |
|---|---|
| working | PreToolUse, SubagentStart |
| thinking | UserPromptSubmit, PostToolUse, SessionStart |
| waiting | PermissionRequest (Claude Code is asking for your approval) |
| done | Stop, SubagentStop |
| error | PostToolUseFailure, StopFailure |
| sleeping | (the pet's own idle timer — driven by your interaction, not Claude session lifecycle) |

Claude Code does **not** emit hook events for ESC interrupts or user-deny of a permission dialog. To prevent the pet getting stuck on those, Clawd has a per-state inactivity decay (thinking: 20s, waiting: 25s, working: 120s) that returns the pet to idle if no new event arrives.

## Configuration

Right-click the pet to open settings inline. You can change:

- Pet name and personality (cheerful, chill, sassy, formal)
- Scale (size)
- Sleep timeout
- Whether the pet wanders when idle
- Always-on-top

Config persists at `~/.claude/clawd/config.json`.

## Test without Claude Code

In another terminal:

```powershell
'{"state":"thinking","tool":null,"message":null,"session_id":null,"updated_at":"2026-05-26T00:00:00Z","thinking_preview":null}' | Set-Content -Encoding UTF8 $HOME\.claude\clawd\state.json
```

Change `"state"` to any of `idle`, `thinking`, `working`, `waiting`, `done`, `error`, `sleeping` to preview each animation.

## Known limitations

- **Windows-only.** macOS and Linux would each need their own Tauri tray and click-through handling.
- **No side-profile when walking.** The pet faces forward even while moving sideways — a side-view sprite hasn't been drawn yet.
- **Pet sprite is placeholder pixel art.** Real frame-based art would replace the current CSS animations (frames go in `src/assets/clawd/<state>/`).

## License

MIT — see [LICENSE](LICENSE).
