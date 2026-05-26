const presets = ["cheerful", "chill", "sassy", "formal"];
const names = ["Clawd", "Claudia", "Codex", "Sprite", "Pixel", "Mochi"];

// Each preset has a distinct VOICE:
// - cheerful: warm, exclamation-heavy, emoji-friendly
// - chill: terse, lowercase, no exclamations
// - sassy: snarky, teasing, dramatic
// - formal: clinical, no contractions, polite
const lines = {
  cheerful: {
    thinking:       ["thinking real hard!", "brain go brrr ✨", "hmm, let me cook!", "thinking thinking thinking!"],
    working:        ["{tool} time! 🔧", "yay, running {tool}!", "doing the thing!", "on it boss!"],
    waiting:        ["I need a yes/no please!", "your call! 💭", "permission to proceed?", "wait wait wait!"],
    done:           ["done! 🎉", "all done!! ✨", "ta-daaa!", "fresh from the oven!"],
    error:          ["uh oh!", "oh no D:", "broke a little", "oopsie!"],
    "pet-reaction": ["♡", "yay!", "more pets please!", "you're the best!"],
    idle:           ["just vibing!", "here when you need me!", "all quiet, all good!", "ready to help! ✨"],
    "click-spam":   ["okay okay!", "stop tickling me 😂", "easy easy!", "I'm flattered!"],
    "drag-end":     ["nice spot!", "thanks for the lift!", "ooh, fancy view!", "cozy!"],
  },
  chill: {
    thinking:       ["thinking", "one sec", "working on it", "..."],
    working:        ["{tool}", "running {tool}", "on it", "in progress"],
    waiting:        ["need a yes or no", "your move", "pause", "stuck"],
    done:           ["done", "shipped", "wrapped", "ok"],
    error:          ["broke", "didn't work", "no go", "hit a wall"],
    "pet-reaction": ["thanks", "noted", "mm.", "sure"],
    idle:           ["here.", "standing by", "no signal", "..."],
    "click-spam":   ["ok.", "still here.", "mm.", "right."],
    "drag-end":     ["k.", "fine.", "this works.", "good spot."],
  },
  sassy: {
    thinking:       ["scheming…", "ugh, fine. thinking.", "plotting", "give me a minute, drama"],
    working:        ["fine, {tool} it is", "wrangling {tool}", "ugh, {tool}", "doing your bidding"],
    waiting:        ["I'm WAITING", "say yes or no, oh great one", "permission? really?", "make up your mind"],
    done:           ["finally", "done done done", "you're welcome", "ship it already"],
    error:          ["welp.", "oof, that's on you", "told you so", "well that didn't work"],
    "pet-reaction": ["oh hi", "tickled out", "you spoil me", "more, peasant"],
    idle:           ["I'm bored.", "build something already", "is this it?", "wake me up later"],
    "click-spam":   ["ENOUGH", "stop touching me 🙄", "okay drama queen", "rude."],
    "drag-end":     ["new spot, who dis", "fancy", "this'll do", "you have taste"],
  },
  formal: {
    thinking:       ["Analyzing.", "Considering options.", "Reviewing context.", "Processing."],
    working:        ["Executing {tool}.", "Running {tool}.", "Task in progress.", "Operation underway."],
    waiting:        ["Approval required.", "Awaiting input.", "Decision needed.", "Please confirm."],
    done:           ["Complete.", "Task finished.", "Operation delivered.", "Done."],
    error:          ["Error encountered.", "Operation failed.", "Review required.", "Anomaly detected."],
    "pet-reaction": ["Acknowledged.", "Appreciated.", "Thank you.", "Noted."],
    idle:           ["Standing by.", "No events.", "Idle.", "Ready."],
    "click-spam":   ["Received.", "Acknowledged.", "Logged.", "Processed."],
    "drag-end":     ["Position updated.", "Logged.", "Repositioned.", "Coordinates recorded."],
  },
};

export function defaultPersonality(config = {}) {
  let seed = config.personality_seed ?? Date.now();
  const pick = (list) => list[Math.abs(Math.floor(seed++)) % list.length];
  return {
    seed,
    preset: config.personality_preset || pick(presets),
    name: config.pet_name || pick(names),
  };
}

export function rerollPersonality(preset = null) {
  const seed = Date.now();
  return defaultPersonality({
    personality_seed: seed,
    personality_preset: preset,
  });
}

export function lineFor(state, payload, personality) {
  const preset = personality?.preset || "chill";
  const options = lines[preset]?.[state] || [];
  if (!options.length) return "";
  const item = options[Math.floor(Math.random() * options.length)];
  return item.replace("{tool}", payload?.tool || "tool");
}

export function presetList() {
  return presets.slice();
}
