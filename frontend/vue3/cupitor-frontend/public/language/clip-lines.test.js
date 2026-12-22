import { diffWords, lineHtml, hasCorrections, storedLines, clipLinesHtml } from './clip-lines.js'

test('words that differ from the original are marked with what the subtitles said', () => {
  const { tokens, corrected } = diffWords('Vi dricker vin med Nils', 'Vi dricker vin med Niels')
  expect(corrected).toBe(1)
  expect(tokens.map(t => [t.word, t.fix])).toEqual([['Vi', null], ['dricker', null], ['vin', null], ['med', null], ['Niels', 'Nils']])
})

test('case and punctuation are not corrections', () => {
  expect(diffWords('Hej, och välkommen.', 'hej och välkommen').corrected).toBe(0)
})

test('two words replacing one, and an added word, are each one correction', () => {
  const a = diffWords('en bil kostar', 'en bi l kostar')
  expect(a.corrected).toBe(1)
  expect(a.tokens.filter(t => t.fix !== null).map(t => [t.word, t.fix])).toEqual([['bi', 'bil'], ['l', 'bil']])
  const b = diffWords('jag tror det', 'jag tror inte det')
  expect(b.tokens.find(t => t.word === 'inte')).toMatchObject({ fix: '' })
})

test('a line shows its corrected words in a mark whose title says the original, and escapes everything', () => {
  expect(lineHtml({ text: 'a <b> & c' })).toBe('a &lt;b&gt; &amp; c')
  const html = lineHtml({ text: 'Vi dricker vin med Niels', original: 'Vi dricker vin med Nils' })
  expect(html).toBe('Vi dricker vin med <span class="clip-fix" data-original="Nils" title="Subtitles said: Nils">Niels</span>')
  expect(lineHtml({ text: 'x <i>y', original: 'x z' })).toContain('x <span class="clip-fix" data-original="z" title="Subtitles said: z">&lt;i&gt;y</span>')
})

test('the original text comes back with the undo choice', () => {
  const lines = [{ start: 1, end: 2, text: 'Niels', original: 'Nils' }, { start: 2, end: 3, text: 'Hej' }]
  expect(hasCorrections(lines)).toBe(true)
  expect(hasCorrections([lines[1]])).toBe(false)
  expect(storedLines(lines)).toEqual(lines)
  expect(storedLines([{ start: 1, end: 2, text: 'a', lang: 'en' }])).toEqual([{ start: 1, end: 2, text: 'a', lang: 'en' }])
  expect(storedLines(lines, { useOriginal: true })).toEqual([{ start: 1, end: 2, text: 'Nils' }, { start: 2, end: 3, text: 'Hej' }])
})

test('the block for Player and Practice is empty without lines', () => {
  expect(clipLinesHtml([])).toBe('')
  expect(clipLinesHtml(undefined)).toBe('')
  expect(clipLinesHtml([{ start: 1, end: 2, text: 'Hej' }])).toBe('<div class="clip-lines"><div class="clip-line">Hej</div></div>')
  expect(clipLinesHtml([{ start: 1, end: 2, text: 'Hej' }, { start: 2, end: 3, text: 'Hi', lang: 'en-GB' }], 'sv-SE'))
    .toBe('<div class="clip-lines" lang="sv-SE"><div class="clip-line">Hej</div><div class="clip-line" lang="en-GB">Hi</div></div>')
})
