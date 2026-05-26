# Contributing to Clawd

Thanks for your interest. This is a small project — issues and PRs are welcome.

## Building locally

You need Rust ([rustup.rs](https://rustup.rs)), Node.js, and Visual Studio Build Tools with the C++ workload and Windows SDK.

```powershell
git clone https://github.com/Alteredproxy/claude-desktop-pet.git
cd claude-desktop-pet
npm install
npx tauri build --no-bundle
```

The binary lands at `src-tauri/target/release/clawd.exe`. A clean build takes ~25 min, incrementals ~3-5 min.

For UI iteration without rebuilding Rust:

```powershell
npx tauri dev
```

## Project layout

| Path | What's in it |
|---|---|
| `src/` | Frontend — HTML, CSS, JS (no framework, just modules). `main.js` is the entry point. |
| `src/style.css` | All animations (`@keyframes`) and state-class styling. |
| `src-tauri/src/` | Rust backend — window management, click-through, tray, state watcher. |
| `hooks/` | Shell scripts that Claude Code invokes to write `state.json`. |

## Testing animation states without Claude Code

Clawd watches `~/.claude/clawd/state.json` and re-renders on every change. To preview any state:

```powershell
'{"state":"waiting","tool":"Bash","message":"needs approval","session_id":null,"updated_at":"2026-05-26T00:00:00Z","thinking_preview":null}' | Set-Content -Encoding UTF8 $HOME\.claude\clawd\state.json
```

Replace `"state"` with any of: `idle`, `thinking`, `working`, `waiting`, `done`, `error`, `sleeping`.

## Adding a new animation state

1. Add the state name to `VALID_STATES` in [`src-tauri/src/state_watcher.rs`](src-tauri/src/state_watcher.rs).
2. Add a `.clawd.<state>` rule and matching `@keyframes` in [`src/style.css`](src/style.css).
3. If the state is terminal (should auto-decay back to idle), add a setTimeout in `setVisualState` in [`src/main.js`](src/main.js) — see the `done`/`error` pattern.

## Wiring new Claude Code hook events

1. Write a shell script in `hooks/` that calls `write_state` from `_common.sh`.
2. Add the hook entry to `hooks/settings.example.json` so users know to wire it.

## Style notes

- The codebase is small and deliberately framework-free. Adding React/Vue/etc. is out of scope.
- Don't add error handling for impossible scenarios. Trust internal invariants.
- Comments should explain *why*, not *what*. Most code shouldn't need them.
- Match existing conventions even if you'd do it differently.

## PRs

- One change per PR. Easier to review, easier to revert if needed.
- Include a screenshot/GIF if you're changing the visual.
- If you're touching `state_watcher.rs` or anything that emits `clawd:state-changed`, please test all 9 states using the snippet above.

## Reporting bugs

Open an issue with:
- Windows version
- Claude Code version (`claude --version`)
- What you expected vs. what happened
- The relevant section of `~/.claude/clawd/hooks.log` if it's a hook issue
