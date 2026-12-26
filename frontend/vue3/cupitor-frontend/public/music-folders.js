// public/music-folders.js
// Library folders. A piece's `folder` is a path of names joined by '/'; absent or '' is the top level.
// A folder exists only while a piece is in it.

export function normalizeFolder(path) {
  return String(path || '').split('/').map(s => s.trim()).filter(Boolean).join('/');
}

const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' });

// { folders: [{ name, path, count, folders, pieces }], pieces }. Folders sort A–Z, pieces keep their
// input order, and count covers every level below a folder.
export function buildFolderTree(entries) {
  const root = { folders: [], pieces: [] };
  for (const entry of entries || []) {
    let node = root;
    let path = '';
    for (const name of normalizeFolder(entry.folder).split('/').filter(Boolean)) {
      path = path ? `${path}/${name}` : name;
      let child = node.folders.find(f => f.name === name);
      if (!child) node.folders.push(child = { name, path, count: 0, folders: [], pieces: [] });
      child.count += 1;
      node = child;
    }
    node.pieces.push(entry);
  }
  const sort = (node) => { node.folders.sort((a, b) => byName(a.name, b.name)); node.folders.forEach(sort); };
  sort(root);
  return root;
}

// The new folder of every entry in `from` or below it, as [{ id, folder }].
export function renameFolder(entries, from, to) {
  const source = normalizeFolder(from);
  const target = normalizeFolder(to);
  if (!source || source === target) return [];
  const changes = [];
  for (const entry of entries || []) {
    const folder = normalizeFolder(entry.folder);
    if (folder === source || folder.startsWith(`${source}/`)) {
      changes.push({ id: entry.id, folder: normalizeFolder(target + folder.slice(source.length)) });
    }
  }
  return changes;
}

// Every folder path, ancestors included, sorted.
export function folderPaths(entries) {
  const paths = new Set();
  for (const entry of entries || []) {
    const names = normalizeFolder(entry.folder).split('/').filter(Boolean);
    names.forEach((_, i) => paths.add(names.slice(0, i + 1).join('/')));
  }
  return [...paths].sort(byName);
}
