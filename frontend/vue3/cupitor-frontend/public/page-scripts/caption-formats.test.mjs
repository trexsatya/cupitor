// Subtitle file formats (src/35-caption-formats.js): which bodies count as a
// subtitle file, and the cues read from each format.
//
//   node --test public/page-scripts/caption-formats.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const here = path.dirname(fileURLToPath(import.meta.url));
const window = {};
new Function('window', fs.readFileSync(path.join(here, 'src/35-caption-formats.js'), 'utf8'))(window);
const {parseCaptionBody, sniffCaptionFormat, cleanCaptionText} = window.__cupShared;
const cues = body => (parseCaptionBody(body) || {cues: null}).cues;

test('WebVTT: ids, cue settings, tags and entities', () => {
  const body = '﻿WEBVTT - Folge 1\n\nNOTE made by hand\n\nintro\n' +
    '00:01.500 --> 00:03.000 line:90% align:center\n<v Anna>Wie geht&apos;s?</v>\n\n' +
    '01:00:04.000 --> 01:00:06.250\n<c.yellow>Gut &amp; dir?</c>\nAuch gut.\n';
  assert.deepEqual(cues(body), [
    {start: 1.5, end: 3, text: "Wie geht's?"},
    {start: 3604, end: 3606.25, text: 'Gut & dir?\nAuch gut.'},
  ]);
});

test('SRT: Windows line ends, formatting tags', () => {
  const body = '1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hola,</i> ¿qué tal?\r\n\r\n' +
    '2\r\n00:00:03,000 --> 00:00:04,000\r\n<font color="#fff">Muy bien.</font>\r\n';
  assert.equal(sniffCaptionFormat(body), 'srt');
  assert.deepEqual(cues(body), [
    {start: 1, end: 2.5, text: 'Hola, ¿qué tal?'},
    {start: 3, end: 4, text: 'Muy bien.'},
  ]);
});

test('TTML: clock times, offsets, line breaks and a namespace prefix', () => {
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<tt:tt xmlns:tt="http://www.w3.org/ns/ttml" xmlns:tts="http://www.w3.org/ns/ttml#styling" xml:lang="fr">
  <tt:body><tt:div>
    <tt:p begin="00:00:01.000" end="00:00:02.500"><tt:span tts:color="white">Bonjour</tt:span><tt:br/>à tous.</tt:p>
    <tt:p begin="3.5s" dur="1500ms">C&#39;est &#x00E9;t&eacute;.</tt:p>
  </tt:div></tt:body>
</tt:tt>`;
  assert.equal(sniffCaptionFormat(body), 'ttml');
  assert.deepEqual(cues(body), [
    {start: 1, end: 2.5, text: 'Bonjour\nà tous.'},
    {start: 3.5, end: 5, text: "C'est ét&eacute;."},
  ]);
});

test('TTML: ticks, frames and timing carried by spans', () => {
  const ticks = `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter"
    ttp:tickRate="10000000" ttp:frameRate="25"><body><div>
    <p begin="20000000t" end="35000000t">Guten Tag.</p>
    <p begin="00:00:04:05" end="00:00:05:00">Bis bald.</p>
    <p><span begin="00:00:06.000" end="00:00:07.000">Tschüss</span> <span begin="00:00:07.000" end="00:00:08.000">zusammen.</span></p>
  </div></body></tt>`;
  assert.deepEqual(cues(ticks), [
    {start: 2, end: 3.5, text: 'Guten Tag.'},
    {start: 4.2, end: 5, text: 'Bis bald.'},
    {start: 6, end: 8, text: 'Tschüss zusammen.'},
  ]);
});

test('TTML: an empty <p/> does not take the next line', () => {
  const body = `<tt xmlns="http://www.w3.org/ns/ttml"><body><div>
    <p begin="1s" end="2s"/>
    <p begin="3s" end="4s">Danach.</p>
  </div></body></tt>`;
  assert.deepEqual(cues(body), [{start: 3, end: 4, text: 'Danach.'}]);
});

test('TTML: only <br/> breaks a line', () => {
  const body = `<tt xmlns="http://www.w3.org/ns/ttml"><body><div>
    <p begin="1s" end="2s">
      <span>Ein langer</span>
      <span>Satz.</span><br/>Neue Zeile.
    </p>
  </div></body></tt>`;
  assert.deepEqual(cues(body), [{start: 1, end: 2, text: 'Ein langer Satz.\nNeue Zeile.'}]);
});

test('cues come back in time order', () => {
  const body = 'WEBVTT\n\n00:00:05.000 --> 00:00:06.000\nB\n\n00:00:01.000 --> 00:00:02.000\nA\n';
  assert.deepEqual(cues(body).map(c => c.text), ['A', 'B']);
});

test('bodies that are not subtitle files are left alone', () => {
  for (const body of [
    '<!DOCTYPE html><html><body><p>00:00:01,000 --> 00:00:02,000</p></body></html>',
    '{"start": 1, "end": 2, "text": "json"}',
    '#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,URI="subs.m3u8"\n',
    'Notes from the meeting\n00:00:01,000 --> 00:00:02,000\nnot a numbered block',
    // TTML needs its namespace; a bare <tt> could be anything.
    '<tt><p begin="1s" end="2s">no namespace</p></tt>',
    'WEBVTT\n\n',
    '',
  ]) {
    assert.equal(parseCaptionBody(body), null, body.slice(0, 40));
  }
});

test('a text-track cue is cleaned the same way as a file line', () => {
  assert.equal(cleanCaptionText('<i>Tom &amp; Jerry</i>'), 'Tom & Jerry');
  assert.equal(cleanCaptionText(null), '');
});
