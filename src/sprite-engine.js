export class SpriteEngine {
  constructor(canvas, manifest) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.manifest = manifest;
    this.frames = new Map();
    this.state = "idle";
    this.frameIndex = 0;
    this.lastFrameAt = 0;
    this.running = false;
    this.raf = 0;
    this.oneShotCallback = () => {};
    this.usingFrames = false;
  }

  async preload() {
    const first = await this.loadImage("./assets/clawd/idle/frame_001.webp").catch(() => null);
    if (!first) return false;
    this.usingFrames = true;
    for (const [state, meta] of Object.entries(this.manifest.states)) {
      const frames = [];
      for (let i = 1; i <= meta.frames; i += 1) {
        const name = String(i).padStart(3, "0");
        const image = await this.loadImage(`./assets/clawd/${state}/frame_${name}.webp`).catch(() => null);
        if (image) frames.push(image);
      }
      this.frames.set(state, frames);
    }
    return true;
  }

  loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  setState(stateName) {
    if (!this.manifest.states[stateName]) stateName = "idle";
    this.state = stateName;
    this.frameIndex = 0;
    this.lastFrameAt = performance.now();
    this.draw();
  }

  onOneShotComplete(callback) {
    this.oneShotCallback = callback;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const tick = (now) => {
      if (!this.running) return;
      const meta = this.manifest.states[this.state];
      const frameMs = 1000 / meta.fps;
      if (now - this.lastFrameAt >= frameMs) {
        this.lastFrameAt = now;
        this.frameIndex += 1;
        if (this.frameIndex >= meta.frames) {
          if (meta.loop) this.frameIndex = 0;
          else {
            this.frameIndex = meta.frames - 1;
            this.oneShotCallback(this.state);
          }
        }
        this.draw();
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  pause() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  resume() {
    this.start();
  }

  draw() {
    if (!this.usingFrames) return;
    const frames = this.frames.get(this.state) || this.frames.get("idle");
    const image = frames?.[this.frameIndex % frames.length];
    if (!image) return;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(image, 0, 0, this.canvas.width, this.canvas.height);
  }
}