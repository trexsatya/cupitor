import { youtubeMuteHolds } from './youtube-mute.js'

// Present the IFrame API as the media clock consumed by the shared subtitle UI.
// Stop polling when the main-page player is minimized or a study view opens.
// How long a held video may take to start, and how long while it is buffering.
const HOLD_MS = 2500;
const HOLD_BUFFERING_MS = 15000;
export function createYoutubeMediaAdapter(getPlayer, onSeek = () => {}) {
  const events = new EventTarget();
  let timer = null;
  let lastPaused;
  let hold = null;
  let unsilence = null; // ends the mute for the start of a held video
  const media = {
    get currentTime() { return Number(getPlayer()?.getCurrentTime?.()) || 0; },
    set currentTime(time) { onSeek(time); getPlayer()?.seekTo?.(time, true); },
    get paused() { return ![1, 3].includes(getPlayer()?.getPlayerState?.()); },
    get playbackRate() { return getPlayer()?.getPlaybackRate?.() || 1; },
    set playbackRate(rate) { getPlayer()?.setPlaybackRate?.(rate); },
    get isConnected() { return !!timer; },
    play() { media.cancelHold(); getPlayer()?.playVideo?.(); return Promise.resolve(); },
    pause() { getPlayer()?.pauseVideo?.(); },
    // Goes to `time` and stays paused. A video that has not started (or has
    // ended) starts to play when it is sought, and YouTube gets stuck when it is
    // paused before that. So let it start, without sound, then pause it and go
    // back to `time`. cancelHold() ends the watch.
    holdAt(time) {
      clearInterval(hold);
      const player = getPlayer(), state = player?.getPlayerState?.();
      if (state === 1 || state === 2) {
        media.cancelHold();
        media.pause();
        media.currentTime = time;
        media.pause();
        return;
      }
      if (!unsilence) unsilence = youtubeMuteHolds.hold(player);
      media.currentTime = time;
      const from = Date.now();
      hold = setInterval(() => {
        const now = getPlayer()?.getPlayerState?.(), started = now === 1;
        if (started) { media.pause(); media.currentTime = time; }
        if (started || Date.now() - from > (now === 3 ? HOLD_BUFFERING_MS : HOLD_MS)) media.cancelHold();
      }, 50);
    },
    cancelHold() {
      clearInterval(hold); hold = null;
      if (unsilence) { unsilence(); unsilence = null; }
    },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    start() {
      if (timer) return;
      lastPaused = media.paused;
      timer = setInterval(() => {
        const paused = media.paused;
        if (paused !== lastPaused) {
          lastPaused = paused;
          events.dispatchEvent(new Event(paused ? 'pause' : 'play'));
        }
        events.dispatchEvent(new Event('timeupdate'));
      }, 100);
    },
    stop() { media.cancelHold(); clearInterval(timer); timer = null; },
  };
  return media;
}
