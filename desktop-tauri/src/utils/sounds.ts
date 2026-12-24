/**
 * Authentic T3 Code Nightly & KX3 Code audio engine.
 * Plays the real extracted `.mp3` chimes from `public/assets/sounds/`.
 */
const cache = new Map<string, HTMLAudioElement>();

function playAudio(src: string, volume = 0.55) {
  try {
    let audio = cache.get(src);
    if (!audio) {
      audio = new Audio(src);
      cache.set(src, audio);
    }
    audio.volume = volume;
    audio.currentTime = 0;
    void audio.play().catch(() => {});
  } catch {
    // ignore autoplay restriction in headless/unfocused frames
  }
}

export function playCompletionSound() {
  playAudio("/assets/sounds/notification-completion.mp3", 0.52);
}

export function playInputNeededSound() {
  playAudio("/assets/sounds/notification-input.mp3", 0.58);
}

export function playSnapshotSound() {
  playAudio("/assets/sounds/snap-shot-click.mp3", 0.6);
  window.setTimeout(() => {
    playAudio("/assets/sounds/snap-shot-whoosh.mp3", 0.42);
  }, 140);
}

export function playUiTap() {
  playAudio("/assets/sounds/tap_soft_a.mp3", 0.25);
}
