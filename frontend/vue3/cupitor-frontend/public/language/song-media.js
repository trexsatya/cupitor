// One media interface for the music panels. The panels ask for the time, seek,
// pause, mute and duration; they do not care whether a YouTube player or a
// local <audio>/<video> element is playing.
//
//   createSongMedia({ youtube: () => player })
//   createSongMedia({ element: () => HTMLMediaElement })
//
// rate() is the playback speed (1 when unknown).
// playing() is true while the media is actually playing.
// duration() is null until the length is a finite number (an audio file has a
// NaN duration until its metadata loads).
//
// holdMute() mutes and returns a release function. Holds stack: the media is
// unmuted only when every hold is released, and an element that was muted
// before the first hold stays muted. YouTube keeps youtube-mute.js.
import { youtubeMuteHolds } from './youtube-mute.js'

const rateOr1 = (r) => (typeof r === 'number' && Number.isFinite(r) && r > 0 ? r : 1)
const finiteOrNull = (n) => (typeof n === 'number' && Number.isFinite(n) ? n : null)

// Holds per element, shared by every interface made over the same element.
const elementHolds = new WeakMap()

function holdElementMute(el) {
  if (!el) return () => {}
  let st = elementHolds.get(el)
  if (!st) { st = { holds: new Set(), wasMuted: false }; elementHolds.set(el, st) }
  if (!st.holds.size) st.wasMuted = !!el.muted
  const token = {}
  st.holds.add(token)
  el.muted = true
  return function release() {
    if (!st.holds.delete(token)) return
    if (!st.holds.size && !st.wasMuted) el.muted = false
  }
}

export function createSongMedia({ youtube, element } = {}) {
  if (element) {
    return {
      kind: 'local',
      time: () => { const e = element(); return e ? Number(e.currentTime) || 0 : 0 },
      seek: (t) => { const e = element(); if (e) try { e.currentTime = t } catch (_) {} },
      play: () => {
        const e = element()
        if (!e) return
        try { const p = e.play(); if (p && p.catch) p.catch(() => {}) } catch (_) {}
      },
      pause: () => { const e = element(); if (e) try { e.pause() } catch (_) {} },
      holdMute: () => holdElementMute(element()),
      duration: () => { const e = element(); return e ? finiteOrNull(e.duration) : null },
      playing: () => { const e = element(); return !!e && !e.paused && !e.ended },
      rate: () => { const e = element(); return rateOr1(e && e.playbackRate) },
    }
  }
  return {
    kind: 'youtube',
    time: () => youtube().getCurrentTime(),
    seek: (t) => { try { youtube().seekTo(t, true) } catch (_) {} },
    play: () => { try { youtube().playVideo() } catch (_) {} },
    pause: () => { try { youtube().pauseVideo() } catch (_) {} },
    holdMute: () => youtubeMuteHolds.hold(youtube()),
    duration: () => { try { return finiteOrNull(youtube().getDuration()) } catch (_) { return null } },
    playing: () => { try { return youtube().getPlayerState() === 1 } catch (_) { return false } },
    rate: () => { try { return rateOr1(youtube().getPlaybackRate()) } catch (_) { return 1 } },
  }
}
