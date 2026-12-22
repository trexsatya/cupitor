// One subtitle view for native local media and the YouTube IFrame adapter.
// The injected page bundle consumes this same caption-sidebar.js source.
import './caption-sidebar.js';
import { srtToJson } from './srt-parser.js';
import { createSubtitleTranslationLookup } from './subtitle-translation.js';

// A chord line's start with milliseconds: mm:ss.mmm.
const fineTime = sec => {
  const ms = Math.max(0, Math.round((sec || 0) * 1000));
  return `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms % 60000 / 1000)).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};

export function createMediaCaptionPanel({onOpenSubtitles, onClearCues, onMakePlaylist, onWord, onCapture, translateText, onSplitChange, familiarLanguage}) {
  let music = false;
  const ui = window.__cupShared.createSubtitleUI({
    timeLabel: start => (music ? fineTime(start) : null),
    bodyClass: 'cup-local-sub-split',
    shrinkSelectors: [],
    canStayPaused: true,
    onOpenSubtitles, onClearCues, onMakePlaylist, onWord, onCapture, translateText, onSplitChange, familiarLanguage,
  });
  // A music song's lines are its chord track: no SRT is opened for it, and its
  // player keeps room for the chord row and the score even for an audio file,
  // and its line times show milliseconds.
  function open(media, youtube = false, options = {}) {
    music = !!options.music;
    ui.buildSidebar();
    ui.element.id = youtube ? 'youtubeCaptionPanel' : 'localCaptionPanel';
    ui.element.querySelector('[data-act=split]').classList.add('cup-on');
    ui.element.querySelector('[data-act=open-srt]').style.display = youtube || music ? 'none' : '';
    ui.setVideoElement(media);
    ui.setSplit(true);
    {
      let saved;
      try { saved = localStorage.getItem('cupSubVidH'); } catch (_) {}
      if (!(parseFloat(saved) > 0)) {
        document.body.style.setProperty('--cup-vid-h', media?.tagName === 'AUDIO' && !music ? '180px' : '50vh');
        window.dispatchEvent(new Event('resize'));
      }
    }
    const bar = document.getElementById('localSpeakOverBar');
    if (bar) { bar.style.display = youtube ? 'none' : bar.style.display; ui.element.insertBefore(bar, ui.element.querySelector('.cup-sub-list')); }
  }
  // keepView: the same song's lines again (after an edit) keep the list's
  // scroll and the highlighted line.
  function load(sv, en, language, preferred, {keepView = false} = {}) {
    const translate = createSubtitleTranslationLookup({
      preferred: preferred?.cues, language: preferred?.language,
      english: en === sv ? [] : srtToJson(en),
    });
    const cues = srtToJson(sv).map(cue => {
      const translation = translate(cue);
      return {
        start: cue.start.ordinal, end: cue.end.ordinal, text: cue.text.trim(),
        translation: translation?.text, translationLanguage: translation?.language,
        showTranslationLanguage: preferred?.language !== undefined,
      };
    });
    ui.replaceCues(cues, language, {keepView});
    ui.showNotice(cues.length ? '' : (ui.element.id === 'youtubeCaptionPanel'
      ? 'No subtitles available for this video.'
      : music ? 'This song has no chord lines yet.'
      : 'Open an SRT file to see subtitles. Select lines with ☑ and send them with ⤴.'));
    return cues.length;
  }
  // Lines {start, end, text, pending} in seconds, shown as they are. A pending
  // line is greyed: tapped and not kept yet. The line at index `focus` is
  // scrolled into view.
  function showLines(lines, language, focus = -1) {
    ui.replaceCues(lines.map(l => ({ start: l.start, end: l.end, text: String(l.text).trim() })), language, {keepView: true});
    const rows = ui.element.querySelectorAll('.cup-sub-cue');
    lines.forEach((l, i) => {
      if (!rows[i] || !l.pending) return;
      rows[i].classList.add('cup-sub-pending');
      rows[i].title = 'Tapped, not kept yet: press Done';
    });
    ui.showNotice(lines.length ? '' : 'This song has no chord lines yet.');
    if (rows[focus] && rows[focus].scrollIntoView) rows[focus].scrollIntoView({ block: 'nearest' });
  }
  function close() { ui.setSplit(false); ui.setVideoElement(null); }
  return {open, load, showLines, close};
}
