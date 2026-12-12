// Subtitle files the page downloads: XHR and fetch hooks.
//
// Installed as soon as the bundle runs, before the caption capture itself
// (70-caption-capture.js), which waits for a page body and a <video>. A
// player that keeps its own reference to window.fetch takes it while it
// loads; hooking later misses every file it fetches (RTVE's player does
// this). Files that arrive before the capture is ready wait in a short
// queue, and the capture reads them when it starts.
//
// Every body is offered to 35-caption-formats.js, which accepts only WebVTT,
// SRT and TTML. Video, audio, image, font, JSON and event-stream responses
// are never read, nor anything larger than a subtitle file.
(function () {
  const shared = window.__cupShared || (window.__cupShared = {});
  // Once per page. Later bundles reuse these hooks: they call into
  // window.__cupShared, which every bundle version shares.
  if (window.__cupCapsNetworkHooked) return;
  window.__cupCapsNetworkHooked = true;

  const MAX_SUBTITLE_BYTES = 5 * 1024 * 1024;
  const SNIFF_BYTES = 4096;
  const MAX_QUEUED = 20;
  const queue = [];
  const mayBeSubtitles = type => !type ||
    (/^\s*text\/|xml|ttml|vtt|srt|subrip|octet-stream/i.test(type) && !/event-stream/i.test(type));
  const sniff = text => typeof shared.sniffCaptionFormat === 'function' && !!shared.sniffCaptionFormat(text);

  // Storyboards, chapter lists and HLS segments are never read by the
  // capture, so they are not kept for it either.
  const NOT_SPEECH_FILE = /chapter|thumbnail|storyboard|sprite/i;
  const pageAddress = () => location.href.split('#')[0];
  // Hands a subtitle body to the capture, or keeps it until there is one.
  function deliver(body, url) {
    if (typeof body !== 'string' || body.length > MAX_SUBTITLE_BYTES || !sniff(body)) return;
    if (typeof shared.onCaptionBody === 'function') {
      try { shared.onCaptionBody(body, url); } catch (e) { console.warn('[captions] subtitle file not read', e); }
      return;
    }
    if (NOT_SPEECH_FILE.test(String(url || '').split(/[?#]/)[0].split('/').pop()) ||
        /X-TIMESTAMP-MAP=/.test(body.slice(0, 1024))) return;
    // The address it came with: a file from an earlier page of the same
    // window belongs to that page, not to a video that appears later.
    queue.push({body, url, page: pageAddress()});
    if (queue.length > MAX_QUEUED) queue.shift();
  }
  // The capture calls this when it starts: the files that came before it on
  // the page it is on.
  shared.takeQueuedCaptionBodies = () => {
    const here = pageAddress();
    return queue.splice(0, queue.length).filter(file => file.page === here);
  };

  // A binary response: decode its start first, and the whole body only when
  // the start looks like a subtitle file.
  function deliverBytes(buffer, url) {
    if (!buffer || buffer.byteLength > MAX_SUBTITLE_BYTES) return;
    const decoder = new TextDecoder();
    const head = decoder.decode(new Uint8Array(buffer, 0, Math.min(SNIFF_BYTES, buffer.byteLength)));
    if (sniff(head)) deliver(decoder.decode(buffer), url);
  }
  function joinChunks(chunks, size) {
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.byteLength; }
    return all;
  }
  // A fetched body, read as a stream: the rest is read only when the start
  // looks like a subtitle file, and never past MAX_SUBTITLE_BYTES, so a
  // video stream or an endless response is let go early.
  async function readFetchedBody(response, url) {
    const reader = response.body && response.body.getReader ? response.body.getReader() : null;
    if (!reader) return;
    const chunks = [];
    let size = 0, sniffed = false;
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.byteLength;
        if (size > MAX_SUBTITLE_BYTES) return;
        if (!sniffed && size >= SNIFF_BYTES) {
          sniffed = true;
          if (!sniff(new TextDecoder().decode(joinChunks(chunks, size).subarray(0, SNIFF_BYTES)))) return;
        }
      }
    } finally {
      reader.cancel().catch(() => {});
    }
    deliver(new TextDecoder().decode(joinChunks(chunks, size)), url);
  }

  const oOpen = XMLHttpRequest.prototype.open;
  const oSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) { this.__cupSvtUrl = String(u || ''); return oOpen.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('load', () => {
      try {
        if (!mayBeSubtitles(this.getResponseHeader('content-type'))) return;
        const url = this.__cupSvtUrl;
        const type = this.responseType;
        if (type === '' || type === 'text') {
          deliver(this.responseText, url);
        } else if (type === 'document') {
          // A player can ask for TTML as an XML document.
          const doc = this.responseXML;
          const root = doc && doc.documentElement;
          if (root && /^(?:[\w-]+:)?tt$/i.test(root.nodeName)) {
            deliver(new XMLSerializer().serializeToString(doc), url);
          }
        } else if (type === 'arraybuffer') {
          deliverBytes(this.response, url);
        } else if (type === 'blob') {
          const blob = this.response;
          if (blob && blob.size <= MAX_SUBTITLE_BYTES && mayBeSubtitles(blob.type)) {
            blob.slice(0, SNIFF_BYTES).text()
              .then(head => sniff(head) ? blob.text().then(t => deliver(t, url)) : null)
              .catch(() => {});
          }
        }
      } catch (_) {}
    });
    return oSend.apply(this, arguments);
  };
  const oFetch = window.fetch;
  if (oFetch) {
    window.fetch = function (input, init) {
      const p = oFetch.apply(this, arguments);
      let url = '';
      try { url = typeof input === 'string' ? input : String((input && input.url) || input || ''); } catch (_) {}
      p.then(r => {
        if (!r || !r.clone) return;
        const headers = r.headers;
        const size = Number(headers && headers.get('content-length')) || 0;
        if (!mayBeSubtitles(headers && headers.get('content-type')) || size > MAX_SUBTITLE_BYTES) return;
        return readFetchedBody(r.clone(), url);
      }).catch(() => {});
      return p;
    };
  }
})();
