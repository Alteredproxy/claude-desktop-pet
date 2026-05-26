export class SpeechBubble {
  constructor(element) {
    this.element = element;
    this.timer = 0;
    this.enabled = true;
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) this.hide();
  }

  show(text, duration = 3000) {
    if (!this.enabled || !text) return;
    clearTimeout(this.timer);
    this.element.textContent = text;
    this.element.classList.add("visible");
    if (duration > 0) {
      this.timer = setTimeout(() => this.hide(), duration);
    }
  }

  hide() {
    clearTimeout(this.timer);
    this.element.classList.remove("visible");
  }
}