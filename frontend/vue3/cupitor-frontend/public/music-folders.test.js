// public/music-folders.test.js
import { normalizeFolder, buildFolderTree, renameFolder, folderPaths } from './music-folders.js';

const lib = [
  { id: 'loose' },                                  // published before folders existed
  { id: 'b', folder: 'Chords' },
  { id: 'a', folder: 'Chords/Seventh' },
  { id: 'c', folder: 'Chords/Seventh/Drop' },
  { id: 'x', folder: 'ChordsX' },
  { id: 'm', folder: 'arpeggios' },
  { id: 'top', folder: '' },
];

describe('normalizeFolder', () => {
  test('trims segments and drops empty ones', () => {
    expect(normalizeFolder(' Chords//Seventh/ ')).toBe('Chords/Seventh');
    expect(normalizeFolder(' Chords / Seventh ')).toBe('Chords/Seventh');
    expect(normalizeFolder('')).toBe('');
    expect(normalizeFolder('/')).toBe('');
    expect(normalizeFolder(undefined)).toBe('');
  });
});

describe('buildFolderTree', () => {
  const tree = buildFolderTree(lib);

  test('puts pieces without a folder at the top level, in input order', () => {
    expect(tree.pieces.map(e => e.id)).toEqual(['loose', 'top']);
  });

  test('nests folders, sorted A-Z ignoring case, and counts every level', () => {
    expect(tree.folders.map(f => [f.name, f.path, f.count])).toEqual([
      ['arpeggios', 'arpeggios', 1], ['Chords', 'Chords', 3], ['ChordsX', 'ChordsX', 1],
    ]);
    const chords = tree.folders[1];
    expect(chords.pieces.map(e => e.id)).toEqual(['b']);
    expect(chords.folders.map(f => [f.name, f.path, f.count])).toEqual([['Seventh', 'Chords/Seventh', 2]]);
    expect(chords.folders[0].folders[0].pieces.map(e => e.id)).toEqual(['c']);
  });

  test('keeps the input order of the pieces of a folder', () => {
    const t = buildFolderTree([{ id: 'z', folder: 'f' }, { id: 'a', folder: 'f' }]);
    expect(t.folders[0].pieces.map(e => e.id)).toEqual(['z', 'a']);
  });
});

describe('renameFolder', () => {
  test('moves the folder and its subfolders, not siblings with a shared prefix', () => {
    expect(renameFolder(lib, 'Chords', ' Harmony/ Chords ')).toEqual([
      { id: 'b', folder: 'Harmony/Chords' },
      { id: 'a', folder: 'Harmony/Chords/Seventh' },
      { id: 'c', folder: 'Harmony/Chords/Seventh/Drop' },
    ]);
  });

  test('an empty new path moves the contents up to the top level', () => {
    expect(renameFolder(lib, 'Chords/Seventh', '')).toEqual([
      { id: 'a', folder: '' },
      { id: 'c', folder: 'Drop' },
    ]);
  });

  test('changes nothing for the top level or an unchanged path', () => {
    expect(renameFolder(lib, '', 'New')).toEqual([]);
    expect(renameFolder(lib, 'Chords', 'Chords/')).toEqual([]);
  });
});

describe('folderPaths', () => {
  test('lists every folder and its ancestors, sorted', () => {
    expect(folderPaths([{ folder: 'b/c/d' }, { folder: 'A' }, {}, { folder: 'b' }]))
      .toEqual(['A', 'b', 'b/c', 'b/c/d']);
  });
});
