import { ExchangeError } from './ai-exchange.js'
import { exportRefinePart, keptMessage, lineId, parseLineId, partClipLineCount, partLineCount, planRefineParts, readRefineAnswer,
  refineInstructions, reviewRefine, skippedSummary } from './ai-subtitle-refine.js'

const cues = count => Array.from({ length: count }, (_, i) => ({ index: String(i + 1), text: `rad ${i + 1}` }))
const video = (link, count, clipIndexes) => ({ link, title: `Video ${link}`, cues: cues(count), clipIndexes })

describe('line ids', () => {
  test('given a link and a number, when joined and split, then both come back', () => {
    expect(parseLineId(lineId('abc-_1', 42))).toEqual({ link: 'abc-_1', index: '42' })
  })
  test('given a link with a colon, when split, then the number is what follows the last colon', () => {
    expect(parseLineId('local:file:7')).toEqual({ link: 'local:file', index: '7' })
  })
  test.each(['', 'abc', ':3', 'abc:', null])('given %p, when split, then it is not an id', value => {
    expect(parseLineId(value)).toBeNull()
  })
})

describe('planRefineParts', () => {
  test('given one clip in the middle, when planned, then it has 3 lines on each side, marked as context', () => {
    const [part] = planRefineParts([video('v', 20, ['10'])])
    const lines = part.videos[0].lines
    expect(lines.map(line => line.id)).toEqual(['v:7', 'v:8', 'v:9', 'v:10', 'v:11', 'v:12', 'v:13'])
    expect(lines.filter(line => !line.context).map(line => line.id)).toEqual(['v:10'])
    expect(partClipLineCount(part)).toBe(1)
    expect(partLineCount(part)).toBe(7)
  })
  test('given a clip at the start of the file, when planned, then the context stops at the file edge', () => {
    const [part] = planRefineParts([video('v', 20, ['1'])])
    expect(part.videos[0].lines.map(line => line.id)).toEqual(['v:1', 'v:2', 'v:3', 'v:4'])
  })
  test('given two clips with overlapping context, when planned, then each line is listed once', () => {
    const [part] = planRefineParts([video('v', 30, ['10', '12'])])
    const ids = part.videos[0].lines.map(line => line.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toHaveLength(9)
    expect(part.videos[0].lines.filter(line => !line.context).map(line => line.id)).toEqual(['v:10', 'v:12'])
  })
  test('given a line that is context for one clip and a clip line for another, when planned, then it is a clip line', () => {
    const [part] = planRefineParts([video('v', 30, ['10', '11'])])
    expect(part.videos[0].lines.find(line => line.id === 'v:11').context).toBeUndefined()
  })
  test('given clips of the same video far apart, when planned, then each stretch is its own entry', () => {
    const [part] = planRefineParts([video('v', 100, ['10', '80'])])
    expect(part.videos.map(entry => [entry.video, entry.lines.length])).toEqual([['v', 7], ['v', 7]])
    expect(part.videos[1].lines[0].id).toBe('v:77')
  })
  test('given a pause between captions, when planned, then context stops at the pause', () => {
    const timed = { ...video('v', 20, ['10']), cues: cues(20).map((cue, i) => ({ ...cue, start: i * 2 + (i >= 12 ? 10 : 0), end: i * 2 + 1.5 + (i >= 12 ? 10 : 0) })) }
    const [part] = planRefineParts([timed], { gap: 2.5 })
    expect(part.videos[0].lines.map(line => line.id)).toEqual(['v:7', 'v:8', 'v:9', 'v:10', 'v:11', 'v:12'])
  })
  test('given more lines than fit in a part, when planned, then stretches are split across parts without breaking one', () => {
    const parts = planRefineParts([video('a', 100, ['10', '50', '90']), video('b', 100, ['10'])], { size: 15 })
    expect(parts.map(part => part.number)).toEqual([1, 2])
    expect(parts.map(partLineCount)).toEqual([14, 14])
    expect(parts[0].videos.map(entry => entry.video)).toEqual(['a', 'a'])
    expect(parts[1].videos.map(entry => entry.video)).toEqual(['a', 'b'])
  })
  test('given a clip line the file does not have, when planned, then nothing is listed for it', () => {
    expect(planRefineParts([video('v', 5, ['99'])])).toEqual([])
  })
})

describe('exportRefinePart', () => {
  const [part] = planRefineParts([video('v', 20, ['10'])])
  const file = exportRefinePart({ language: 'swedish', languageName: 'Swedish', scopeName: 'Cooking', part, total: 1 })
  const body = JSON.parse(file.text)

  test('given a part, when exported, then the rules come first and the header names the kind', () => {
    expect(Object.keys(body)[0]).toBe('instructions')
    expect(body).toMatchObject({ cupitor: 'subtitle-refine', version: 1, language: 'swedish', exportId: file.exportId, scope: { name: 'Cooking', part: 1, parts: 1 } })
    expect(body.instructions.join(' ')).toMatch(/Never merge, split, add or remove lines, and never change timestamps/)
  })
  test('given a part, when exported, then every line has an id and its text, and only context lines are marked', () => {
    expect(body.videos[0]).toMatchObject({ video: 'v', title: 'Video v' })
    expect(body.videos[0].lines[3]).toEqual({ id: 'v:10', text: 'rad 10' })
    expect(body.videos[0].lines[0]).toEqual({ id: 'v:7', text: 'rad 7', context: true })
  })
  test('given a part, when exported, then it remembers what each line said', () => {
    expect(new Map(file.items).get('v:10')).toEqual({ text: 'rad 10', context: false })
    expect(new Map(file.items).get('v:7')).toEqual({ text: 'rad 7', context: true })
  })
  test('given a part, when exported, then the file name is safe and says which part', () => {
    expect(file.fileName).toBe('Cooking - Swedish subtitles 1 of 1.json')
  })
  test('given a reply language, when the rules are made, then they say to talk in it and not to translate the subtitle lines', () => {
    const rules = refineInstructions({ language: 'swedish', languageName: 'Swedish', scope: {}, exportId: 'e1', replyLanguage: { name: 'Hindi', source: 'browser' } })
    expect(rules[1]).toBe("Talk to me in Hindi. If you're not sure that's the language I prefer, ask me first. The language we talk in doesn't change the language or form of the corrected subtitle lines; follow the rules for those. Only your messages to me are in Hindi.")
  })
  test('given the reply template in the rules, when an AI quotes it, then it is not read as an answer', () => {
    const template = refineInstructions({ language: 'swedish', languageName: 'Swedish', scope: {}, exportId: 'e1' }).find(rule => rule.startsWith('Reply with one JSON'))
    expect(() => readRefineAnswer(template, { language: 'swedish' })).toThrow(ExchangeError)
  })
})

describe('readRefineAnswer', () => {
  const answer = extra => ({ cupitor: 'subtitle-refine', version: 1, language: 'swedish', exportId: 'e1', scope: { part: 2 }, lines: [{ id: 'v:1', text: 'x' }], ...extra })
  const fenced = value => `Here you go.\n\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\`\n`

  test('given a reply with prose and a code fence, when read, then the export id, part and rows come out', () => {
    expect(readRefineAnswer(fenced(answer()), { language: 'swedish' })).toEqual({ exportId: 'e1', part: 2, rows: [{ id: 'v:1', text: 'x' }] })
  })
  test('given an AI that wrote the language in capitals or the version as text, when read, then it is accepted', () => {
    expect(readRefineAnswer(fenced(answer({ language: 'Swedish', version: '1' })), { language: 'swedish' }).rows).toHaveLength(1)
  })
  test('given text with no subtitle block, when read, then it says so', () => {
    expect(() => readRefineAnswer('Hello', { language: 'swedish' })).toThrow(/doesn't look like corrected subtitle lines/)
  })
  test('given the file that was handed out, when read, then it says to paste the answer instead', () => {
    expect(() => readRefineAnswer(JSON.stringify({ instructions: ['x'], ...answer() }), { language: 'swedish' })).toThrow(/not its answer/)
  })
  test('given another language, when read, then it names both', () => {
    expect(() => readRefineAnswer(fenced(answer({ language: 'spanish' })), { language: 'swedish' })).toThrow('This answer is for Spanish subtitles, but you\'re learning Swedish.')
  })
  test('given two blocks with different export ids, when read, then it asks for one part at a time', () => {
    expect(() => readRefineAnswer(fenced(answer()) + fenced(answer({ exportId: 'e2' })), { language: 'swedish' })).toThrow(/mixes two parts/)
  })
  test('given a reply split into two blocks of one export, when read, then the rows are joined', () => {
    const text = fenced(answer()) + fenced(answer({ lines: [{ id: 'v:2', text: 'y' }] }))
    expect(readRefineAnswer(text, { language: 'swedish' }).rows.map(row => row.id)).toEqual(['v:1', 'v:2'])
  })
})

describe('reviewRefine', () => {
  const texts = { 'v:1': 'Jag vill ha kaffe', 'v:2': 'rad två', 'v:3': 'rad tre', 'w:1': 'annan video' }
  const snapshot = new Map([['v:1', { text: 'Jag vill ha kaffe', context: false }], ['v:2', { text: 'rad två', context: false }],
    ['v:3', { text: 'rad tre', context: true }], ['w:1', { text: 'annan video', context: false }]])
  const base = { current: (link, index) => texts[`${link}:${index}`] ?? null, snapshot, isReadOnly: link => link === 'w' }
  const run = (rows, over = {}) => reviewRefine({ rows, ...base, ...over })
  const reasons = result => result.skipped.map(item => item.reason)

  test('given a corrected line, when reviewed, then it is offered ticked with before and after', () => {
    const { entries, skipped } = run([{ id: 'v:1', text: ' Jag vill gärna ha kaffe ' }])
    expect(skipped).toEqual([])
    expect(entries).toEqual([{ id: 'v:1', link: 'v', index: '1', before: 'Jag vill ha kaffe', after: 'Jag vill gärna ha kaffe', ticked: true }])
  })
  test('given an id that was not in the file, when reviewed, then it is skipped as not in the file', () => {
    const result = run([{ id: 'v:99', text: 'x' }])
    expect(result.entries).toEqual([])
    expect(reasons(result)).toEqual(["This line wasn't in the file you gave the AI."])
  })
  test('given an empty snapshot, when reviewed, then every line is skipped as not in the file', () => {
    const result = run([{ id: 'v:1', text: 'x' }], { snapshot: new Map() })
    expect(reasons(result)).toEqual(["This line wasn't in the file you gave the AI."])
  })
  test('given a line edited in the app after the file was made, when reviewed, then it is skipped', () => {
    const result = run([{ id: 'v:2', text: 'rad 2 rättad' }], { current: () => 'redan ändrad' })
    expect(result.entries).toEqual([])
    expect(reasons(result)[0]).toMatch(/You changed this line after downloading/)
  })
  test('given a line that has gone from the subtitles, when reviewed, then it is skipped as gone', () => {
    expect(reasons(run([{ id: 'v:2', text: 'x' }], { current: () => null }))).toEqual(["This line isn't in your subtitles any more."])
  })
  test('given empty or blank text, when reviewed, then it is skipped', () => {
    expect(reasons(run([{ id: 'v:1', text: '  ' }, { id: 'v:2', text: '' }]))).toEqual(['The AI gave no text for this line.', 'The AI gave no text for this line.'])
  })
  test('given text equal to the current line, when reviewed, then it is skipped as unchanged', () => {
    expect(reasons(run([{ id: 'v:1', text: 'Jag vill ha kaffe ' }]))).toEqual(["The AI didn't change this line."])
  })
  test('given a line of a read-only video, when reviewed, then it is skipped', () => {
    expect(reasons(run([{ id: 'w:1', text: 'ändrad' }]))).toEqual(["This video is from another user's library and is read-only."])
  })
  test('given a line listed twice, when reviewed, then only the first is used', () => {
    const result = run([{ id: 'v:1', text: 'a' }, { id: 'v:1', text: 'b' }])
    expect(result.entries.map(entry => entry.after)).toEqual(['a'])
    expect(reasons(result)).toEqual(['The AI listed this line twice. Only the first is used.'])
  })
  test.each([[{ text: 'x' }], [{ id: 'v:1' }], [{ id: 5, text: 'x' }], [null], ['text']])('given the row %p, when reviewed, then it is skipped as unusable', row => {
    const result = run([row])
    expect(result.entries).toEqual([])
    expect(reasons(result)).toEqual(["This row has no line id or no text, so it couldn't be used."])
  })
  test('given a context line, when reviewed, then it is offered like any other line', () => {
    const { entries, skipped } = run([{ id: 'v:3', text: 'rad 3' }])
    expect(skipped).toEqual([])
    expect(entries.map(entry => [entry.id, entry.before, entry.after, entry.ticked])).toEqual([['v:3', 'rad tre', 'rad 3', true]])
  })
  test.each([
    ['a blank line', 'rad två\n\n7\nny'],
    ['a blank line with spaces', 'rad två\n  \nny'],
    ['a timestamp arrow', 'rad två --> ny'],
    ['a timestamp block', '2\n00:00:09,000 --> 00:00:10,000'],
    ['more lines than the line has', 'rad\ntvå'],
  ])('given text with %s, when reviewed, then it is skipped as breaking the subtitle file', (_name, text) => {
    const result = run([{ id: 'v:2', text }])
    expect(result.entries).toEqual([])
    expect(reasons(result)).toEqual(["The AI's text would break the subtitle file, so it wasn't used."])
  })
  test('given a two-line line, when the AI keeps two lines, then it is offered with a line break', () => {
    const result = run([{ id: 'v:5', text: 'ett\r\ntvå!' }], { current: () => 'ett\ntvå', snapshot: new Map([['v:5', { text: 'ett\ntvå', context: false }]]) })
    expect(result.entries.map(entry => [entry.before, entry.after])).toEqual([['ett\ntvå', 'ett\ntvå!']])
  })
  test('given an empty line in the app, when the AI fills it in, then it is offered', () => {
    const result = run([{ id: 'v:4', text: 'nu med text' }], { current: () => '', snapshot: new Map([['v:4', { text: '', context: false }]]) })
    expect(result.entries.map(entry => [entry.before, entry.after])).toEqual([['', 'nu med text']])
  })
  test('given nothing is changed in the app or the reply, when reviewed, then nothing is changed here', () => {
    const rows = [{ id: 'v:1', text: 'x' }]
    run(rows)
    expect(rows).toEqual([{ id: 'v:1', text: 'x' }])
  })
})

describe('messages', () => {
  test('given skipped lines, when summarised, then each reason is one sentence with a count when repeated', () => {
    const skipped = [{ reason: 'A.' }, { reason: 'B.' }, { reason: 'A.' }]
    expect(skippedSummary(skipped)).toEqual(['A. (2 lines)', 'B.'])
  })
  test('given kept lines, when told, then it says where they are and what to press', () => {
    expect(keptMessage(1)).toBe('Kept 1 line on this device. Press Sync to send them to GitHub.')
    expect(keptMessage(3, 1)).toBe('Kept 3 lines on this device. Press Sync to send them to GitHub. 1 line could not be saved.')
  })
})
