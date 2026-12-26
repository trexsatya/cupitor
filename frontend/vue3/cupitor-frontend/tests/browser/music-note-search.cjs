// The Notes search on the music page: a group of note names, found where they sound together or
// (within a beat) as a broken chord that crosses a bar line. Opening a result lights the matched notes.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { serveFixtures } = require('./language-dialogs.cjs');
const { enterLibraryEdit } = require('./music-page.cjs');

const note = (name, dur, tie = '', voice = 1) => `<note><pitch><step>${name[0]}</step>${name[1] === '#' ? '<alter>1</alter>' : ''}<octave>4</octave></pitch><duration>${dur}</duration>${tie ? `<tie type="${tie}"/>` : ''}<voice>${voice}</voice><type>eighth</type></note>`;
const rest = (dur, voice = 1) => `<note><rest/><duration>${dur}</duration><voice>${voice}</voice></note>`;
const xml = bars => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i === 0 ? '<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>' : ''}${b}</measure>`).join('')}</part></score-partwise>`;
// C starts on the last beat of bar 1 and rings over the bar line; D and F# follow on the next downbeat.
const back = d => `<backup><duration>${d}</duration></backup>`;
const across = xml([rest(6) + note('C', 2, 'start'), note('C', 4, 'stop') + back(4) + note('D', 1, '', 2) + note('F#', 1, '', 2) + rest(2, 2)]);
const without = xml([note('D', 4) + back(4) + note('E', 2, '', 2) + rest(2, 2) + rest(4, 2), rest(8)]);
const sources = { across, without, older: across };
const detailOf = id => ({ format: 'musicxml', source: sources[id], voices: [], meta: { id, title: id, key: 'C' } });

let indexJson = [];
async function serve(route) {
  const url = new URL(route.request().url());
  if (url.hostname === 'code.jquery.com') return route.fulfill({ body: fs.readFileSync(require.resolve('jquery/dist/jquery.min.js')), contentType: 'application/javascript' });
  if (url.pathname.includes('/db/music/')) {
    if (url.pathname.endsWith('/index.json')) return route.fulfill({ json: indexJson });
    if (url.pathname.endsWith('/details/gone.json')) return route.fulfill({ status: 404, body: 'Not found' });
    if (url.pathname.includes('/details/')) return route.fulfill({ json: detailOf(url.pathname.split('/').pop().replace('.json', '')) });
    return route.fulfill({ json: [] });
  }
  return serveFixtures(route);
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(20000);
    await page.route('**/*', serve);
    // Index the pieces the way Rebuild does; one more entry is from before the timeline field existed.
    await page.goto('http://127.0.0.1:3000/music.html');
    indexJson = await page.evaluate(async (pieces) => {
      const { computeChanges } = await import('./music-index.js');
      const { index } = computeChanges({ system: 'western', pieces: pieces.map(p => ({ id: p.id, title: p.id, format: 'musicxml', source: p.source, key: 'C' })), currentIndex: [] });
      const older = index.find(e => e.id === 'older'); delete older.search.noteTimeline;   // indexed before the field existed
      const gone = JSON.parse(JSON.stringify(older)); gone.id = 'gone'; gone.title = 'gone'; delete gone.search.noteTimeline;   // its detail file is missing
      return [...index, gone];
    }, Object.keys(sources).map(id => ({ id, source: sources[id] })));
    await page.reload();
    await page.locator('#searchMode').selectOption('notes');
    await page.locator('#notesMode').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#chordMode').isVisible(), false);
    const search = async (text, toggles = []) => {
      await page.locator('#notesTokens').fill(text);
      for (const id of ['notesBeat', 'notesExact', 'notesAnyKey', 'notesOrdered']) {
        const on = toggles.includes(id);
        if ((await page.locator('#' + id).isChecked()) !== on) await page.locator(`.btn.toggle[data-for="${id}"]`).click();
      }
      await page.locator('#searchBtn').click();
    };

    // One note is refused.
    await search('C');
    assert((await page.locator('#searchMsg').textContent()).includes('Pick two or more notes'));

    // Sounding together: the broken chord is not one moment, so nothing matches; the old entry is reported.
    await search('C D F#');
    assert((await page.locator('#searchMsg').textContent()).includes('0 matches'));
    assert((await page.locator('#searchMsg').textContent()).includes('2 pieces are not searched yet'), 'says how many pieces need Rebuild');
    assert((await page.locator('#searchMsg').textContent()).includes('Rebuild in Manage library with nothing ticked'));

    // Within a beat: found across the bar line.
    await search('C D F#', ['notesBeat']);
    const rows = page.locator('#results .resultRow');
    assert.equal(await rows.count(), 1, 'the entry without a timeline is not searched');
    const text = await rows.first().textContent();
    assert(text.includes('across') && text.includes('bars 1–2') && text.includes('1 match'), text);
    assert.equal(await rows.first().locator('.key-badge').count(), 1, 'the result shows the piece key');
    assert(/^[A-G]/.test((await rows.first().locator('.key-badge').textContent()).trim()), 'the key badge names a key');

    // Opening it lights the three matched notes.
    await rows.first().click();
    await page.waitForFunction(() => document.querySelectorAll('#osmdPreview path[data-chord-orig]').length > 0);
    const lit = await page.evaluate(() => new Set([...document.querySelectorAll('#osmdPreview path[data-chord-orig]')].map(p => p.closest('.vf-notehead') || p.parentElement)).size);
    assert.equal(lit, 3, 'the three matched notes are highlighted');
    assert((await page.locator('#previewMsg').textContent()).includes('measures 1–2'));
    assert.equal(await page.locator('#osmdPreview .measure-hl-layer').count(), 0, 'a segment shown on its own gets no background band');

    // Rebuild with nothing ticked adds the timeline to the old entry, then it is searched too.
    await page.locator('#tbLibrary').click();
    await enterLibraryEdit(page);
    assert.equal(await page.locator('.sel:checked').count(), 0);
    await page.locator('#rebuildBtn').click();
    await page.waitForFunction(() => /Encoded 1 piece/.test(document.body.innerText));
    assert(/1 piece could not be rebuilt: gone/.test(await page.evaluate(() => document.body.innerText)), 'names the piece that could not be rebuilt');
    await page.locator('#tbSearch').click();
    await search('C D F#', ['notesBeat']);
    assert.equal(await page.locator('#results .resultRow').count(), 2);
    assert((await page.locator('#searchMsg').textContent()).includes('1 piece is not searched yet'), 'the missing one is still counted');

    // Any key: E F# has the same shape (two semitones apart, stacked) as C D and D E.
    await search('E F#', ['notesBeat']);
    assert.equal(await page.locator('#results .resultRow').count(), 0);
    await search('E F#', ['notesBeat', 'notesAnyKey']);
    assert.equal(await page.locator('#results .resultRow').count(), 3);

    // Low to high: in "across" (and its rebuilt copy) C4 still rings when D4 starts, C below D.
    await search('C D');
    assert.equal(await page.locator('#results .resultRow').count(), 2);
    await search('C D', ['notesOrdered']);
    assert.equal(await page.locator('#results .resultRow').count(), 2, 'C is below D');
    await search('D C', ['notesOrdered']);
    assert.equal(await page.locator('#results .resultRow').count(), 0, 'there is no C above the D');

    // Octave numbers: exact pitches (every note in these pieces is in octave 4).
    await search('C4 D4 F#4', ['notesBeat']);
    assert.equal(await page.locator('#results .resultRow').count(), 2);
    await search('C3 D4 F#4', ['notesBeat']);
    assert.equal(await page.locator('#results .resultRow').count(), 0, 'another octave does not match');
    await search('C4 D F#', ['notesBeat']);
    assert((await page.locator('#searchMsg').textContent()).includes('Give an octave for every note, or for none'));
    // The melody box takes octaves too: the first voice of "across" starts C4.
    await page.locator('#searchMode').selectOption('melody');
    await page.locator('#melodyTokens').fill('C4');
    await page.locator('#searchBtn').click();
    await page.waitForFunction(() => /match/.test(document.getElementById('searchMsg').textContent));
    const melodyHits = await page.locator('#results .resultRow').count();
    assert(melodyHits >= 1, 'C4 is found as a melody note');
    await page.locator('#melodyTokens').fill('C5');
    await page.locator('#searchBtn').click();
    await page.waitForFunction(() => /^0 match/.test(document.getElementById('searchMsg').textContent));

    assert.deepEqual(errors, []);
    console.log('Notes search: one-note refusal, rebuild message, within a beat across a bar line, the Rebuild backfill, the sheet highlight and any key passed');
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
