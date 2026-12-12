// Subtitle file formats: recognise a downloaded body and read its cues.
//
// Players fetch their subtitles as WebVTT, SRT or TTML (DFXP, IMSC and
// EBU-TT-D are all TTML). The capture reads every text response the page
// receives and hands it here; anything that is not clearly one of these
// formats is left alone.
//
// No DOM: TTML is read with patterns, not DOMParser, because DOMParser is a
// Trusted Types sink on sites that enforce them, and so this file can be
// tested in plain node.
(function () {
  const shared = window.__cupShared || (window.__cupShared = {});

  const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};
  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
      }
      const named = ENTITIES[e.toLowerCase()];
      return named === undefined ? all : named;
    });
  }
  // One cue's markup to plain text. Line breaks stay as newlines. In TTML only
  // <br/> breaks a line: other whitespace, newlines included, is one space.
  function cleanText(s, onlyBrBreaks) {
    if (onlyBrBreaks) s = s.replace(/\s+/g, ' ');
    return decodeEntities(s.replace(/<(?:[\w-]+:)?br\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ''))
      .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  }

  // "01:02:03.456", "02:03.456" or "01:02:03,456" to seconds.
  function clockToSec(t) {
    const parts = t.replace(',', '.').split(':');
    let s = 0;
    for (const p of parts) s = s * 60 + parseFloat(p);
    return s;
  }

  const CUE_TIME = /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;

  // WebVTT and SRT share the cue layout: a timing line, then text lines up to
  // a blank line. SRT adds a number line before each timing line.
  function readTimedBlocks(text) {
    const lines = text.split(/\r\n|\r|\n/);
    const cues = [];
    let i = 0;
    while (i < lines.length) {
      const m = CUE_TIME.exec(lines[i++]);
      if (!m) continue;
      const buf = [];
      while (i < lines.length && lines[i].trim() !== '') buf.push(lines[i++]);
      const txt = cleanText(buf.join('\n'));
      const start = clockToSec(m[1]), end = clockToSec(m[2]);
      if (txt && end >= start) cues.push({start, end, text: txt});
    }
    return cues;
  }

  // ---- TTML ----
  function attr(tag, name) {
    // Matches the name with or without a namespace prefix (tts:, ttp:).
    const m = new RegExp('\\s(?:[\\w-]+:)?' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i').exec(tag);
    return m ? (m[2] !== undefined ? m[2] : m[3]) : null;
  }
  function ttmlTimeReader(rootTag) {
    const frameRate = parseFloat(attr(rootTag, 'frameRate')) || 30;
    const multiplier = (attr(rootTag, 'frameRateMultiplier') || '1 1').split(/\s+/).map(Number);
    const fps = frameRate * ((multiplier[0] || 1) / (multiplier[1] || 1));
    const tickRate = parseFloat(attr(rootTag, 'tickRate')) || (attr(rootTag, 'frameRate') ? fps : 1);
    return function toSec(v) {
      if (v == null) return null;
      v = v.trim();
      let m = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(v);
      if (m) return (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
      m = /^(\d+):(\d{2}):(\d{2}):(\d+(?:\.\d+)?)$/.exec(v);
      if (m) return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + parseFloat(m[4]) / fps;
      m = /^(\d+(?:\.\d+)?)(h|ms|m|s|f|t)$/.exec(v);
      if (!m) return null;
      const n = parseFloat(m[1]);
      switch (m[2]) {
        case 'h': return n * 3600;
        case 'm': return n * 60;
        case 's': return n;
        case 'ms': return n / 1000;
        case 'f': return n / fps;
        default: return n / tickRate;
      }
    };
  }
  function readTtml(text) {
    const root = /<(?:[\w-]+:)?tt[\s>][^>]*>?/i.exec(text);
    if (!root) return [];
    const toSec = ttmlTimeReader(root[0]);
    const cues = [];
    const para = /<((?:[\w-]+:)?p)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
    let m;
    while ((m = para.exec(text))) {
      const tag = m[2], inner = m[3];
      // An empty <p/> has no text; read on from just after it.
      if (/\/\s*$/.test(tag)) { para.lastIndex = m.index + m[0].indexOf('>') + 1; continue; }
      let start = toSec(attr(tag, 'begin'));
      let end = toSec(attr(tag, 'end'));
      const dur = toSec(attr(tag, 'dur'));
      if (start == null) {
        // EBU-TT-D and some broadcasters time the spans inside the paragraph.
        const spans = [...inner.matchAll(/<(?:[\w-]+:)?span\b([^>]*)>/gi)]
          .map(s => [toSec(attr(s[1], 'begin')), toSec(attr(s[1], 'end'))])
          .filter(([b]) => b != null);
        if (!spans.length) continue;
        start = Math.min(...spans.map(s => s[0]));
        const ends = spans.map(s => s[1]).filter(e => e != null);
        if (end == null && ends.length) end = Math.max(...ends);
      }
      if (end == null && dur != null) end = start + dur;
      if (end == null) end = start + 3;
      const txt = cleanText(inner, true);
      if (txt && end >= start) cues.push({start, end, text: txt});
    }
    return cues;
  }

  // What kind of subtitle file this is, or '' when it is not one. Strict on
  // purpose: every response the page receives passes through here.
  function sniffCaptionFormat(body) {
    if (typeof body !== 'string' || body.length < 10) return '';
    const head = body.slice(0, 4096).replace(/^\uFEFF/, '').replace(/^\s+/, '');
    if (/^WEBVTT(?:[ \t\r\n]|$)/.test(head)) return 'vtt';
    if (/^\d+[ \t]*\r?\n[ \t]*(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3}[ \t]*-->/.test(head)) return 'srt';
    if (head[0] === '<' && /<(?:[\w-]+:)?tt[\s>]/i.test(head) &&
        /xmlns(?::[\w-]+)?\s*=\s*["']http:\/\/www\.w3\.org\/ns\/ttml/i.test(head)) return 'ttml';
    return '';
  }

  // Reads a subtitle body. Returns {format, cues} in time order, or null when
  // the body is not a subtitle file or holds no cues.
  function parseCaptionBody(body) {
    const format = sniffCaptionFormat(body);
    if (!format) return null;
    const cues = format === 'ttml' ? readTtml(body) : readTimedBlocks(body);
    if (!cues.length) return null;
    cues.sort((a, b) => a.start - b.start || a.end - b.end);
    return {format, cues};
  }

  shared.cleanCaptionText = s => cleanText(String(s || ''));
  shared.sniffCaptionFormat = sniffCaptionFormat;
  shared.parseCaptionBody = parseCaptionBody;
})();
