# Clawd Art Generation Prompts

Generate frames using Higgsfield, Midjourney, or DALL-E with these specs:

- Style: chibi 3D render, soft plastic look, matte
- Body color: blue (#5B6DD8 base, lighter highlights)
- Background: TRANSPARENT (export as PNG with alpha)
- Resolution: 256x256
- Character: friendly Claude mascot - round body, small arms,
  simple eyes (`> <` ASCII-style mouth optional), no human features

## Per-state prompts

(8 keyframes per state, will be interpolated to 30 with scripts/interpolate-frames.js)

- idle: standing, gentle breathing pose
- thinking: tilted head, finger-to-chin or floating "?" particles
- working: arms moving like typing or scribbling
- waiting: concerned look, small wave
- done: jumping with arms up, sparkles
- error: hunched, "X_X" eyes, sweat drop
- sleeping: curled, "z z z"
- walking: side-view, 16 frames of a walk cycle
- pet-reaction: happy wiggle, heart particle

After generation: drop PNGs into the corresponding folder, run
`node scripts/interpolate-frames.js` to expand to 30 frames + convert to WebP.