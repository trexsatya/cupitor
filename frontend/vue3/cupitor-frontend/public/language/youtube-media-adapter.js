// Present the IFrame API as the media clock consumed by the shared subtitle UI.
// Stop polling when the main-page player is minimized or a study view opens.
const HOLD_MS = 2500;
export function createYoutubeMediaAdapter(getPlayer, onSeek = () => {}) {
  const events = new EventTarget();
  let timer = null;
  let lastPaused;
  let hold = null;
  const media = {
    get currentTime() { return Number(getPlayer()?.getCurrentTime?.()) || 0; },
    set currentTime(time) { onSeek(time); getPlayer()?.seekTo?.(time, true); },
    get paused() { return ![1, 3].includes(getPlayer()?.getPlayerState?.()); },
    get playbackRate() { return getPlayer()?.getPlaybackRate?.() || 1; },
    set playbackRate(rate) { getPlayer()?.setPlaybackRate?.(rate); },
    get isConnected() { return !!timer; },
    play() { media.cancelHold(); getPlayer()?.playVideo?.(); return Promise.resolve(); },
    pause() { getPlayer()?.pauseVideo?.(); },
    // Goes to `time` and stays paused. YouTube plays a video that had not
    // started, or had ended, when it is sought, so such a one is watched for a
    // moment and paused once if it starts. cancelHold() ends the watch.
    holdAt(time) {
      media.cancelHold();
      const state = getPlayer()?.getPlayerState?.();
      media.pause();
      media.currentTime = time;
      media.pause();
      if (state === 1 || state === 2) return;
      const until = Date.now() + HOLD_MS;
      hold = setInterval(() => {
        const started = getPlayer()?.getPlayerState?.() === 1;
        if (started) media.pause();
        if (started || Date.now() > until) media.cancelHold();
      }, 100);
    },
    cancelHold() { clearInterval(hold); hold = null; },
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
