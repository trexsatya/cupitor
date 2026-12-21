import {
  overviewModel, effectiveGroup, fromLanguageLog, fromMusicEntries, languageWeekAt, musicWeekAt, parseNumber, weekOrdinal,
} from './practice-overview.js';

const NOW = new Date(2026, 11, 21);   // Monday of 2026-W52
const rec = (status, extra = {}) => ({ goal: 'g', status, ...extra });
const log = weeks => ({ weeks });
const model = (weeks, options = {}) =>
  overviewModel(fromLanguageLog(log(weeks)), { now: NOW, weekAt: languageWeekAt, ...options });

describe('parseNumber', () => {
  test.each([
    ['92', 92], ['92 bpm', 92], ['15 min', 15], ['1,5', 1.5], ['1.5', 1.5], [' -3 ', -3],
    ['', null], ['   ', null], [null, null], ['Bb major', null], ['RH', null],
  ])('%j -> %j', (input, out) => { expect(parseNumber(input)).toBe(out); });
});

describe('week numbers', () => {
  test('a Monday starts a new week and Sunday belongs to the week before', () => {
    const monday = Date.UTC(2026, 11, 21) / 86400000;
    expect(weekOrdinal(monday)).toBe(weekOrdinal(monday - 1) + 1);
    expect(weekOrdinal(monday + 6)).toBe(weekOrdinal(monday));
  });
  test('weekAt names a week with no rows', () => {
    expect(languageWeekAt(weekOrdinal(Date.UTC(2026, 11, 7) / 86400000)).short).toBe('W50');
    expect(musicWeekAt(weekOrdinal(Date.UTC(2026, 11, 7) / 86400000)).key).toBe('2026-12-07');
  });
});

describe('empty input', () => {
  test('no rows gives an empty model', () => {
    for (const input of [[], null, undefined]) {
      const m = overviewModel(input, { now: NOW });
      expect(m.empty).toBe(true);
      expect(m.weekly).toEqual([]);
      expect(m.tiles).toMatchObject({ weeksLogged: 0, streak: 0, doneRate: null, topItem: null });
    }
  });
  test('a log with only untouched items is empty', () => {
    expect(overviewModel(fromLanguageLog(log({ '2026-W50': { Reading: { status: 'not_started' } } })), { now: NOW }).empty).toBe(true);
  });
});

describe('streak', () => {
  test('counts consecutive active weeks up to last week when this week has nothing yet', () => {
    const m = model({
      '2026-W49': { Reading: rec('done') }, '2026-W50': { Reading: rec('in_progress') }, '2026-W51': { Reading: rec('done') },
      '2026-W52': { Reading: rec('not_started') },
    });
    expect(m.tiles.streak).toBe(3);
  });
  test('this week adds to the streak once it has activity', () => {
    const m = model({ '2026-W51': { Reading: rec('done') }, '2026-W52': { Reading: rec('in_progress') } });
    expect(m.tiles.streak).toBe(2);
  });
  test('stops at a week with no entries', () => {
    const m = model({ '2026-W47': { Reading: rec('done') }, '2026-W50': { Reading: rec('done') }, '2026-W51': { Reading: rec('done') } });
    expect(m.tiles.streak).toBe(2);
  });
  test('a week where everything was skipped keeps the streak going without adding to it', () => {
    const m = model({
      '2026-W48': { Reading: rec('done') }, '2026-W49': { Reading: rec('skipped'), Writing: rec('skipped') },
      '2026-W50': { Reading: rec('done') }, '2026-W51': { Reading: rec('done') },
    });
    expect(m.tiles.streak).toBe(3);
  });
  test('a week with only planned items breaks it', () => {
    const m = model({ '2026-W49': { Reading: rec('done') }, '2026-W50': { Reading: rec('not_started') }, '2026-W51': { Reading: rec('done') } });
    expect(m.tiles.streak).toBe(1);
  });
  test('is 0 when the last activity is older than last week', () => {
    expect(model({ '2026-W48': { Reading: rec('done') } }).tiles.streak).toBe(0);
  });
  test('without a clock it counts back from the latest active week', () => {
    const rows = fromLanguageLog(log({ '2026-W40': { Reading: rec('done') }, '2026-W41': { Reading: rec('done') } }));
    expect(overviewModel(rows).tiles.streak).toBe(2);
  });
});

describe('done rate', () => {
  const weeks = {
    '2026-W50': { Reading: rec('done'), Writing: rec('in_progress'), Listening: rec('skipped'), Speaking: rec('not_started') },
    '2026-W52': { Reading: rec('done'), Writing: rec('done') },
  };
  test('ignores skipped items and the week in progress', () => {
    const m = model(weeks);
    expect(m.tiles.doneRate).toBe(33);   // 1 done of 3 counted in W50
    expect(m.tiles.doneRateNote).toMatch(/this week/);
  });
  test('counts every week when there is no clock', () => {
    const m = overviewModel(fromLanguageLog(log(weeks)));
    expect(m.tiles.doneRate).toBe(60);   // 3 done of 5
  });
  test('is null when nothing counts', () => {
    expect(model({ '2026-W50': { Reading: rec('skipped') } }).tiles.doneRate).toBeNull();
  });
});

describe('most active item', () => {
  test('is the item active in most weeks', () => {
    const m = model({
      '2026-W49': { Reading: rec('done'), Writing: rec('done') }, '2026-W50': { Reading: rec('done'), Writing: rec('not_started') },
    });
    expect(m.tiles.topItem).toEqual({ name: 'Reading', weeks: 2 });
  });
  test('ties go to the item with more done weeks, then to the name', () => {
    const a = model({ '2026-W49': { Writing: rec('in_progress'), Reading: rec('done') } });
    expect(a.tiles.topItem.name).toBe('Reading');
    const b = model({ '2026-W49': { Writing: rec('done'), Reading: rec('done') } });
    expect(b.tiles.topItem.name).toBe('Reading');
  });
  test('skipped and planned weeks do not count', () => {
    expect(model({ '2026-W49': { Reading: rec('skipped'), Writing: rec('not_started') } }).tiles.topItem).toBeNull();
  });
});

describe('weekly rows and grid', () => {
  const weeks = {
    '2026-W49': { Reading: rec('done'), Writing: rec('in_progress') }, '2026-W51': { Reading: rec('done') },
    '2026-W52': { Reading: rec('not_started') },
  };
  test('newest first, with the gap week named and the current week marked', () => {
    const rows = model(weeks).weekly;
    expect(rows.map(w => w.short)).toEqual(['W52', 'W51', 'W50', 'W49']);
    expect(rows[0].current).toBe(true);
    expect(rows[2].total).toBe(0);
    expect(rows[2].aria).toMatch(/no entries/);
  });
  test('aria label lists the non-zero counts', () => {
    const w49 = model(weeks).weekly.find(w => w.short === 'W49');
    expect(w49.aria).toBe('Week 49 (30 Nov–6 Dec): 1 done, 1 in progress');
    expect(model(weeks).weekly[0].aria).toBe('This week, Week 52 (21–27 Dec): 1 planned');
  });
  test('limits the weeks shown, newest kept, tiles keep the full history', () => {
    const m = model(weeks, { weeks: 2 });
    expect(m.weekly.map(w => w.short)).toEqual(['W52', 'W51']);
    expect(m.grid.weeks.map(w => w.short)).toEqual(['W51', 'W52']);
    expect(m.tiles.weeksLogged).toBe(3);
  });
  test('grid has one cell per item and week, oldest week first', () => {
    const { grid } = model(weeks);
    expect(grid.weeks.map(w => w.short)).toEqual(['W49', 'W50', 'W51', 'W52']);
    const reading = grid.items.find(i => i.name === 'Reading');
    expect(reading.cells.map(c => c && c.status)).toEqual(['done', null, 'done', 'planned']);
    expect(grid.items.find(i => i.name === 'Writing').cells.map(c => c && c.status)).toEqual(['progress', null, null, null]);
  });
  test('works with rows in any order and without a gap filler', () => {
    const rows = fromMusicEntries([
      { week: '2026-12-14', pieceTitle: 'B', status: 'done' }, { week: '2026-11-30', pieceTitle: 'A', status: 'planned' },
    ]);
    const m = overviewModel(rows, { now: NOW });
    expect(m.weekly.map(w => w.short)).toEqual(['Dec 14', 'Nov 30']);
  });
  test('two rows for one item and week show the furthest status', () => {
    const rows = fromMusicEntries([
      { week: '2026-12-14', pieceTitle: 'A', status: 'planned' }, { week: '2026-12-14', pieceTitle: 'A', status: 'done' },
    ]);
    expect(overviewModel(rows, { now: NOW }).grid.items[0].cells[0]).toMatchObject({ status: 'done', percent: 100 });
  });
});

describe('item filter', () => {
  const weeks = {
    '2026-W50': { Reading: rec('done'), 'Cook dinner': rec('done'), Writing: rec('not_started') },
    '2026-W51': { 'Cook dinner': rec('in_progress') },
  };
  test('counts both kinds of item', () => {
    expect(model(weeks).groups).toEqual({ builtin: 2, custom: 1 });
  });
  test('Custom keeps only user-added items, the weeks stay the same', () => {
    const m = model(weeks, { group: 'custom' });
    expect(m.grid.items.map(i => i.name)).toEqual(['Cook dinner']);
    expect(m.grid.weeks.map(w => w.short)).toEqual(['W50', 'W51', 'W52']);
    expect(m.tiles.topItem.name).toBe('Cook dinner');
    expect(m.groups).toEqual({ builtin: 2, custom: 1 });
  });
  test('Built-in leaves the user-added items out', () => {
    const m = model(weeks, { group: 'builtin' });
    expect(m.grid.items.map(i => i.name)).toEqual(['Reading', 'Writing']);
    expect(m.tiles.weeksLogged).toBe(1);
  });
});

describe('targets', () => {
  const weeks = {
    '2026-W48': { Speaking: rec('not_started', { unit: 'sessions', target: 7, progress: 0 }), Reading: rec('not_started') },
    '2026-W49': { Speaking: rec('in_progress', { unit: 'sessions', target: 7, progress: 3 }), Reading: rec('in_progress', { progress: 40 }) },
    '2026-W50': { Speaking: rec('done', { unit: 'sessions', target: 7, progress: 7 }) },
    '2026-W52': { Speaking: rec('not_started', { unit: 'sessions', target: 7, progress: 0 }) },
  };
  test('leading untouched weeks are left out of an item', () => {
    const speaking = model(weeks).targets.find(t => t.name === 'Speaking');
    expect(speaking.start).toBe(1);
    expect(speaking.cells.map(c => c && c.text)).toEqual(['3/7 sessions', '7/7 sessions', null, '0/7 sessions']);
  });
  test('percent is progress over target, capped at 100', () => {
    const speaking = model(weeks).targets.find(t => t.name === 'Speaking');
    expect(speaking.cells.map(c => c && Math.round(c.percent))).toEqual([43, 100, null, 0]);
  });
  test('items without a target are measured in percent', () => {
    const reading = model(weeks).targets.find(t => t.name === 'Reading');
    expect(reading.cells[0]).toMatchObject({ percent: 40, text: '40%' });
  });
  test('latest is the last past week with progress, not the current week', () => {
    expect(model(weeks).targets.find(t => t.name === 'Speaking').latest).toEqual({ text: '7/7 sessions', week: 'W50' });
  });
  test('items with no recorded progress are not listed', () => {
    expect(model({ '2026-W50': { Writing: rec('done') } }).targets).toEqual([]);
  });
});

describe('language adapter', () => {
  const rows = fromLanguageLog(log({
    '2026-W50': {
      Reading: { status: 'in_progress', goal: 'Chapter 3', notes: 'n', unit: 'pages', target: 20, progress: 5, updatedAt: 1 },
      Writing: { status: 'not_started' },
      Grammar: { status: 'skipped' },
      'Cook dinner': { status: 'done', progress: 100 },
    },
    'bad-label': { Reading: rec('done') },
  }));
  test('maps statuses, skips untouched items and bad week labels', () => {
    expect(rows.map(r => [r.item, r.status])).toEqual([['Reading', 'progress'], ['Grammar', 'skipped'], ['Cook dinner', 'done']]);
  });
  test('takes percent and measure from the progress and target', () => {
    expect(rows[0].percent).toBe(25);
    expect(rows[0].measure).toEqual({ progress: 5, target: 20, unitLabel: 'pages', percent: 25 });
    expect(rows[0]).toMatchObject({ goal: 'Chapter 3', notes: 'n', week: '2026-W50', weekShort: 'W50' });
  });
  test('without a target progress is a percent; a done item with no progress is 100%', () => {
    expect(rows[2].percent).toBe(100);
    expect(rows[2].measure).toMatchObject({ target: null, unitLabel: '%' });
    expect(fromLanguageLog(log({ '2026-W50': { Reading: { status: 'done' } } }))[0]).toMatchObject({ percent: 100, measure: null });
  });
  test('marks items the user added', () => {
    expect(rows.map(r => r.userItem)).toEqual([false, false, true]);
  });
  test('tolerates a missing log', () => {
    expect(fromLanguageLog(null)).toEqual([]);
    expect(fromLanguageLog({})).toEqual([]);
  });
});

describe('music adapter', () => {
  const rows = fromMusicEntries([
    { week: '2026-12-14', pieceTitle: 'Etude', status: 'in-progress', goal: 'slow', custom: [{ name: 'BPM', value: '92 bpm', status: 'done' }] },
    { week: '2026-12-07', pieceTitle: 'Etude', status: 'done' },
    { week: '', pieceTitle: 'No week', status: 'done' },
    { week: '2026-12-07', pieceId: 'p2', status: 'planned' },
  ]);
  test('maps statuses and week labels, skips entries without a week', () => {
    expect(rows.map(r => [r.item, r.status, r.weekShort])).toEqual([
      ['Etude', 'progress', 'Dec 14'], ['Etude', 'done', 'Dec 7'], ['p2', 'planned', 'Dec 7'],
    ]);
    expect(rows[0].weekLabel).toBe('Week of Dec 14, 2026');
    expect(rows[1].percent).toBe(100);
  });
  test('keeps custom fields with their status', () => {
    expect(rows[0].custom).toEqual([{ name: 'BPM', value: '92 bpm', status: 'done' }]);
  });
});

describe('custom fields of music pieces', () => {
  const entry = (week, piece, custom) => ({ week, pieceTitle: piece, status: 'in-progress', custom });
  const rows = fromMusicEntries([
    entry('2026-11-30', 'Etude', [{ name: 'BPM', value: '80 bpm', status: 'done' }, { name: 'Hands', value: 'RH', status: 'planned' }]),
    entry('2026-12-14', 'Etude', [{ name: 'BPM', value: '92', status: 'done' }, { name: 'Hands', value: 'both', status: 'done' }]),
    entry('2026-12-14', 'Waltz', [{ name: 'BPM', value: '1,5', status: 'planned' }, { name: 'Empty', value: '', status: 'planned' }]),
  ]);
  const m = overviewModel(rows, { now: NOW, weekAt: musicWeekAt });
  const field = name => m.custom.fields.find(f => f.name === name);
  test('lists fields that have values, most used first', () => {
    expect(m.custom.fields.map(f => f.name)).toEqual(['BPM', 'Hands']);
    expect(m.custom.selected).toBe('BPM');
  });
  test('detects numbers and text', () => {
    expect(field('BPM').numeric).toBe(true);
    expect(field('Hands').numeric).toBe(false);
  });
  test('builds a series per item across the weeks, gap weeks stay empty', () => {
    const etude = field('BPM').series.find(s => s.item === 'Etude');
    expect(etude.points.map(p => [p.index, p.value])).toEqual([[0, 80], [2, 92]]);
    expect(m.grid.weeks.map(w => w.short)).toEqual(['Nov 30', 'Dec 7', 'Dec 14', 'Dec 21']);
    expect(field('BPM').series.find(s => s.item === 'Waltz').points[0]).toMatchObject({ index: 2, value: 1.5 });
  });
  test('knows the unit when every value has the same one', () => {
    expect(field('BPM').unit).toBe('bpm');
    const same = overviewModel(fromMusicEntries([entry('2026-12-14', 'A', [{ name: 'Time', value: '15 min', status: 'done' }]),
      entry('2026-12-07', 'A', [{ name: 'Time', value: '10 min', status: 'done' }])]), { now: NOW });
    expect(same.custom.fields[0].unit).toBe('min');
  });
  test('counts field statuses', () => {
    expect(field('BPM').status).toEqual({ done: 2, progress: 0, planned: 1 });
  });
  test('text fields become an item by week table', () => {
    const hands = field('Hands');
    expect(hands.items).toHaveLength(1);
    expect(hands.items[0].cells.map(c => c && c.value)).toEqual(['RH', null, 'both', null]);
  });
  test('mostly-text values are not numeric', () => {
    const mixed = overviewModel(fromMusicEntries([entry('2026-12-14', 'A', [{ name: 'Key', value: 'Bb', status: 'done' }]),
      entry('2026-12-07', 'A', [{ name: 'Key', value: '3 flats', status: 'done' }])]), { now: NOW });
    expect(mixed.custom.fields[0].numeric).toBe(false);
  });
  test('no custom fields gives an empty list', () => {
    expect(overviewModel(fromMusicEntries([{ week: '2026-12-14', pieceTitle: 'A', status: 'done' }]), { now: NOW }).custom.fields).toEqual([]);
  });
});

describe('weeks after the current one', () => {
  const weeks = {
    '2026-W51': { Reading: rec('done'), Writing: rec('done') },
    '2026-W53': { Reading: rec('not_started'), Writing: rec('not_started'), Speaking: rec('not_started') },
  };
  test('are left out of the tiles', () => {
    const m = model(weeks, { showNext: true });
    expect(m.tiles).toMatchObject({ weeksLogged: 1, streak: 1, doneRate: 100, topItem: { name: 'Reading', weeks: 1 } });
  });
  test('next week is shown only when asked for, marked, and outside the window limit', () => {
    expect(model(weeks).weekly.map(w => w.short)).toEqual(['W52', 'W51']);
    const m = model(weeks, { showNext: true, weeks: 2 });
    expect(m.weekly.map(w => w.short)).toEqual(['W53', 'W52', 'W51']);
    expect(m.weekly[0]).toMatchObject({ next: true, current: false, total: 3 });
    expect(m.weekly[0].aria).toBe('Next week, Week 53 (28 Dec–3 Jan): 3 planned');
    expect(m.grid.weeks.map(w => w.next)).toEqual([false, false, true]);
    expect(m.grid.items.find(i => i.name === 'Speaking').cells.map(c => c && c.status)).toEqual([null, null, 'planned']);
  });
  test('are not part of targets or custom fields', () => {
    const m = model({
      '2026-W51': { Speaking: rec('done', { unit: 'sessions', target: 7, progress: 7 }) },
      '2026-W53': { Speaking: rec('not_started', { unit: 'sessions', target: 7, progress: 0 }) },
    }, { showNext: true });
    expect(m.targets[0].cells.map(c => c && c.text)).toEqual(['7/7 sessions', null]);
    expect(m.pastWeeks.map(w => w.short)).toEqual(['W51', 'W52']);
  });
  test('further ahead than next week never shows', () => {
    const m = model({ ...weeks, '2027-W01': { Reading: rec('done') }, '2027-W03': { Reading: rec('done') } }, { showNext: true });
    expect(m.weekly.map(w => w.short)).toEqual(['W53', 'W52', 'W51']);
    expect(m.tiles.weeksLogged).toBe(1);
  });
  test('a lone future entry does not make an overview', () => {
    expect(model({ '2027-W03': { Reading: rec('done') } }, { showNext: true }).empty).toBe(true);
    expect(model({ '2026-W53': { Reading: rec('not_started') } }).empty).toBe(true);
  });
  test('a music entry dated far ahead changes nothing', () => {
    const base = [{ week: '2026-12-14', pieceTitle: 'A', status: 'done' }, { week: '2026-12-07', pieceTitle: 'A', status: 'done' }];
    const plain = overviewModel(fromMusicEntries(base), { now: NOW, weekAt: musicWeekAt });
    const withFuture = overviewModel(fromMusicEntries([...base, { week: '2027-03-01', pieceTitle: 'B', status: 'planned' }]), { now: NOW, weekAt: musicWeekAt, showNext: true });
    expect(withFuture.tiles).toEqual(plain.tiles);
    expect(withFuture.weekly.map(w => w.short)).toEqual(['Dec 21', 'Dec 14', 'Dec 7']);
    expect(withFuture.grid.items.map(i => i.name)).toEqual(['A']);
  });
  test('gap weeks are filled up to the current week only, and the limit counts back from it', () => {
    const m = model({ '2026-W40': { Reading: rec('done') }, '2026-W45': { Reading: rec('done') } }, { weeks: 4 });
    expect(m.weekly.map(w => w.short)).toEqual(['W52', 'W51', 'W50', 'W49']);
    expect(m.weekly.every(w => w.total === 0)).toBe(true);
  });
  test('a window of one week shows the current week, not a future one', () => {
    const m = model({ '2026-W51': { Reading: rec('done') }, '2026-W53': { Reading: rec('not_started') } }, { weeks: 1 });
    expect(m.weekly.map(w => w.short)).toEqual(['W52']);
    expect(m.tiles.weeksLogged).toBe(1);
  });
  test('the year boundary: 2026 has 53 weeks, then 2027-W01', () => {
    expect(languageWeekAt(weekOrdinal(Date.UTC(2026, 11, 28) / 86400000))).toMatchObject({ key: '2026-W53', short: 'W53' });
    expect(languageWeekAt(weekOrdinal(Date.UTC(2027, 0, 4) / 86400000))).toMatchObject({ key: '2027-W01', short: 'W1' });
    const crossing = overviewModel(fromLanguageLog(log({ '2026-W52': { Reading: rec('done') }, '2027-W02': { Reading: rec('done') } })),
      { now: new Date(2027, 0, 11), weekAt: languageWeekAt });
    expect(crossing.weekly.map(w => w.short)).toEqual(['W2', 'W1', 'W53', 'W52']);
    expect(crossing.weekly.map(w => w.key)).toEqual(['2027-W02', '2027-W01', '2026-W53', '2026-W52']);
    expect(crossing.tiles.streak).toBe(1);
  });
  test('next week across the boundary', () => {
    const m = overviewModel(fromLanguageLog(log({ '2026-W53': { Reading: rec('done') }, '2027-W01': { Reading: rec('not_started') } })),
      { now: new Date(2026, 11, 29), weekAt: languageWeekAt, showNext: true });
    expect(m.weekly.map(w => w.short)).toEqual(['W1', 'W53']);
    expect(m.weekly[0].next).toBe(true);
    expect(m.weekly[1].current).toBe(true);
    expect(m.tiles.streak).toBe(1);
  });
});

describe('item group choice', () => {
  const groups = { builtin: 2, custom: 1 };
  test('holds only while both kinds of item exist', () => {
    expect(effectiveGroup(groups, 'custom')).toBe('custom');
    expect(effectiveGroup({ builtin: 2, custom: 0 }, 'custom')).toBe('all');
    expect(effectiveGroup({ builtin: 0, custom: 1 }, 'builtin')).toBe('all');
    expect(effectiveGroup(groups, 'all')).toBe('all');
  });
  test('the model falls back to All when the chosen group is empty', () => {
    const m = model({ '2026-W50': { Reading: rec('done') } }, { group: 'custom' });
    expect(m.group).toBe('all');
    expect(m.grid.items.map(i => i.name)).toEqual(['Reading']);
  });
});
