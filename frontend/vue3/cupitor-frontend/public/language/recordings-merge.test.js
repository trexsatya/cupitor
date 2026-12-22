import {
  isVirtual,
  isManualItem,
  newManualId,
  parseMediaUrl,
  virtualMembers,
  resolveVirtualItems,
  itemsForRecording,
  recordingItemCountIn,
  rowPositionIn,
  youtubeStartSeconds,
  recordingItemCountByName,
  mergeRecordingCollections,
  mergeRecordingsLocalAuthoritative,
  bridgePlaylistsToRecordings,
  isReadOnlyPlaylist,
  persistableRecordings,
  withoutReadOnlyPlaylists,
  withSessionPlaylists,
  tidyReadOnlyPlaylists,
  findStoredManualCard,
  copyForPlaylist,
} from "./recordings-merge";

describe("bridgePlaylistsToRecordings", () => {
  const now = () => 1700000000000;
  const payload = {
    version: 1,
    active_id: "p2",
    playlists: [
      { id: "p1", name: "Chapter notes", created_at: 10, cards: [
        { id: "c1", text: "vad betyder detta?", book_key: "bookA", book_title: "Book A", chapter_idx: 0, chapter_title: "Intro", position: 5, created_at: 11 },
      ] },
      { id: "p2", name: "Hard words", created_at: 20, cards: [
        { id: "c2", text: "annat ord", book_key: "bookB", chapter_idx: 3, position: 9, created_at: 21 },
      ] },
    ],
  };

  test("maps card.text to the front (source), leaves target blank, tags external manual", () => {
    const { recordings } = bridgePlaylistsToRecordings(payload, now);
    const card = recordings["Chapter notes"].items.Manual.Card[0];
    expect(card.source).toBe("vad betyder detta?");
    expect(card.target).toBe("");
    expect(card.manual).toBe(true);
    expect(card.external).toBe(true);
    expect(card.id).toBe("c1");
  });

  test("carries book/chapter metadata, preserving chapter_idx of 0", () => {
    const { recordings } = bridgePlaylistsToRecordings(payload, now);
    const card = recordings["Chapter notes"].items.Manual.Card[0];
    expect(card.book_key).toBe("bookA");
    expect(card.chapter_idx).toBe(0);
    expect(card.chapter_title).toBe("Intro");
  });

  test("marks each playlist external with its ext id and resolves active_id → name", () => {
    const { recordings, activeName } = bridgePlaylistsToRecordings(payload, now);
    expect(recordings["Hard words"].external).toBe(true);
    expect(recordings["Hard words"].extId).toBe("p2");
    expect(activeName).toBe("Hard words");
  });

  test("empty / missing payload yields no recordings and no active", () => {
    expect(bridgePlaylistsToRecordings(null, now)).toEqual({ recordings: {}, activeName: null });
    expect(bridgePlaylistsToRecordings({ playlists: [] }, now)).toEqual({ recordings: {}, activeName: null });
  });
});

const fixedNow = () => 1700000000000;

describe("mergeRecordingsLocalAuthoritative", () => {
  const item = (id, lineIndex) => ({ id, lineIndex, searchText: "s", word: "w" });
  const pl = (items, updatedAt = 1) => ({ items, createdAt: 1, updatedAt });

  test("drops playlists that exist only on remote (deletion propagates)", () => {
    const local = { A: pl({ s: { w: [item("v1", 1)] } }) };
    const remote = { A: pl({ s: { w: [item("v1", 1)] } }), B: pl({ s: { w: [item("v9", 9)] } }) };
    const out = mergeRecordingsLocalAuthoritative(local, remote, fixedNow);
    expect(Object.keys(out).sort()).toEqual(["A"]);
  });

  test("keeps playlists that exist only locally", () => {
    const local = { A: pl({ s: { w: [item("v1", 1)] } }), C: pl({ s: { w: [item("v3", 3)] } }) };
    const remote = { A: pl({ s: { w: [item("v1", 1)] } }) };
    const out = mergeRecordingsLocalAuthoritative(local, remote, fixedNow);
    expect(Object.keys(out).sort()).toEqual(["A", "C"]);
  });

  test("unions items for a playlist present on both sides (keeps other-device captures)", () => {
    const local = { A: pl({ s: { w: [item("v1", 1)] } }, 2) };
    const remote = { A: pl({ s: { w: [item("v2", 2)] } }, 1) };
    const out = mergeRecordingsLocalAuthoritative(local, remote, fixedNow);
    const ids = out.A.items.s.w.map((i) => i.id).sort();
    expect(ids).toEqual(["v1", "v2"]);
  });

  test("empty local drops everything (all deleted)", () => {
    const remote = { A: pl({ s: { w: [item("v1", 1)] } }) };
    expect(mergeRecordingsLocalAuthoritative({}, remote, fixedNow)).toEqual({});
  });
});

describe("isVirtual", () => {
  test("true when the entry has virtual: true", () => {
    const coll = { v: { virtual: true, members: [] }, r: { items: {} } };
    expect(isVirtual(coll, "v")).toBe(true);
    expect(isVirtual(coll, "r")).toBe(false);
  });
  test("false for missing name / empty coll", () => {
    expect(isVirtual({}, "x")).toBe(false);
    expect(isVirtual(null, "x")).toBe(false);
  });
});

describe("isManualItem", () => {
  test("true only when item.manual is truthy", () => {
    expect(isManualItem({ manual: true })).toBe(true);
    expect(isManualItem({ manual: false })).toBe(false);
    expect(isManualItem({})).toBe(false);
    expect(isManualItem(null)).toBe(false);
  });
});

describe("newManualId", () => {
  test("starts with 'mc-' and is deterministic when rand is", () => {
    const id = newManualId(() => 0.5);
    expect(id.startsWith("mc-")).toBe(true);
    // With () => 0.5 each (0.5).toString(36) is "0.i", so the slices
    // pick "i" + "i" → "mc-ii". The point of the test is determinism +
    // the mc- prefix, not the absolute length.
    expect(id).toBe("mc-ii");
  });
  test("produces realistic-length ids when rand returns typical values", () => {
    // Math.random()-like values produce ~12-char ids in production.
    const id = newManualId(() => 0.123456789);
    expect(id.length).toBeGreaterThanOrEqual(10);
  });
  test("two calls with the same rand fn return the same id (deterministic)", () => {
    const r = () => 0.5;
    expect(newManualId(r)).toBe(newManualId(r));
  });
});

describe("parseMediaUrl", () => {
  test("links to media files are plain links, as they always were", () => {
    for (const url of ["https://example.org/talk.mp3", "https://example.org/a/clip.MP4?t=5", "http://example.org/x.wav#t=3"]) {
      expect(parseMediaUrl(url)).toEqual({ kind: "link", url });
    }
  });
  test("null for blank / null input", () => {
    expect(parseMediaUrl("")).toBeNull();
    expect(parseMediaUrl(null)).toBeNull();
    expect(parseMediaUrl(undefined)).toBeNull();
    expect(parseMediaUrl("   ")).toBeNull();
  });
  test("file:// → audio", () => {
    expect(parseMediaUrl("file:///x/y.mp3")).toEqual({ kind: "audio", url: "file:///x/y.mp3" });
  });
  test("youtu.be short link", () => {
    expect(parseMediaUrl("https://youtu.be/aBcDeFgHiJk"))
      .toEqual({ kind: "youtube", id: "aBcDeFgHiJk", url: "https://youtu.be/aBcDeFgHiJk" });
  });
  test("youtube.com/watch?v=", () => {
    expect(parseMediaUrl("https://www.youtube.com/watch?v=aBcDeFgHiJk"))
      .toMatchObject({ kind: "youtube", id: "aBcDeFgHiJk" });
  });
  test("youtube.com/embed/", () => {
    expect(parseMediaUrl("https://www.youtube.com/embed/aBcDeFgHiJk"))
      .toMatchObject({ kind: "youtube", id: "aBcDeFgHiJk" });
  });
  test("youtube shorts", () => {
    expect(parseMediaUrl("https://www.youtube.com/shorts/aBcDeFgHiJk"))
      .toMatchObject({ kind: "youtube", id: "aBcDeFgHiJk" });
  });
  test("given music (local songs), a local song link → 'local', never a web link", () => {
    expect(parseMediaUrl("local:x", { localSongs: true })).toEqual({ kind: "local", link: "local:x", url: "local:x" });
    expect(parseMediaUrl(" local:Moon River - practice ", { localSongs: true })).toMatchObject({ kind: "local", link: "local:Moon River - practice" });
  });
  test("given a speech subject (no local songs), a local: link stays a plain link", () => {
    expect(parseMediaUrl("local:lesson.wav")).toEqual({ kind: "link", url: "local:lesson.wav" });
    expect(parseMediaUrl("local:lesson.wav", { localSongs: false })).toEqual({ kind: "link", url: "local:lesson.wav" });
  });
  test("non-YouTube URL → 'link'", () => {
    expect(parseMediaUrl("https://vimeo.com/12345"))
      .toEqual({ kind: "link", url: "https://vimeo.com/12345" });
  });
  test("trims surrounding whitespace", () => {
    expect(parseMediaUrl("  https://example.com  "))
      .toEqual({ kind: "link", url: "https://example.com" });
  });
});

describe("virtualMembers", () => {
  const coll = {
    v:    { virtual: true, members: ["a", "b", "nope", "vChild"] },
    a:    { items: {} },
    b:    { items: {} },
    vChild: { virtual: true, members: [] },
  };
  test("filters out members that don't exist", () => {
    expect(virtualMembers(coll, "v")).toEqual(["a", "b"]);
  });
  test("excludes nested virtual playlists", () => {
    expect(virtualMembers(coll, "v")).not.toContain("vChild");
  });
  test("returns [] for non-virtual / missing names", () => {
    expect(virtualMembers(coll, "a")).toEqual([]);
    expect(virtualMembers(coll, "nope")).toEqual([]);
  });
});

describe("resolveVirtualItems", () => {
  const it = (id, lineIndex) => ({ id, lineIndex });
  const coll = {
    v: { virtual: true, members: ["a", "b"] },
    a: { items: { search1: { word1: [it("X", 1), it("Y", 2)] } } },
    b: { items: {
      search1: { word1: [it("X", 1), it("Z", 3)] },   // X dup, Z new
      search2: { word2: [it("Q", 4)] },
    } },
  };
  test("unions items across members, deduping by id+lineIndex", () => {
    const out = resolveVirtualItems(coll, "v");
    expect(out.search1.word1.map(i => i.id)).toEqual(["X", "Y", "Z"]);
    expect(out.search2.word2.map(i => i.id)).toEqual(["Q"]);
  });
  test("returns {} when the playlist isn't virtual", () => {
    expect(resolveVirtualItems(coll, "a")).toEqual({});
  });
  test("preserves first-seen order across members (newer-first)", () => {
    const c = {
      v: { virtual: true, members: ["a", "b"] },
      a: { items: { s: { w: [it("A", 1)] } } },
      b: { items: { s: { w: [it("B", 1)] } } },
    };
    expect(resolveVirtualItems(c, "v").s.w.map(i => i.id)).toEqual(["A", "B"]);
  });
  test("keeps an item a member repeats, and still shows an item two members share once", () => {
    const c = {
      v: { virtual: true, members: ["a", "b"] },
      a: { items: { s: { w: [it("X", 1), it("X", 1)] } } },
      b: { items: { s: { w: [it("X", 1), it("Y", 1)] } } },
    };
    expect(resolveVirtualItems(c, "v").s.w.map(i => i.id)).toEqual(["X", "X", "Y"]);
  });
});

describe("itemsForRecording", () => {
  test("returns the items map for a real playlist", () => {
    const coll = { r: { items: { s: { w: [{ id: "X", lineIndex: 1 }] } } } };
    expect(itemsForRecording(coll, "r").s.w[0].id).toBe("X");
  });
  test("resolves a virtual playlist on the fly", () => {
    const coll = {
      v: { virtual: true, members: ["a"] },
      a: { items: { s: { w: [{ id: "X", lineIndex: 1 }] } } },
    };
    expect(itemsForRecording(coll, "v").s.w[0].id).toBe("X");
  });
  test("returns {} for unknown names", () => {
    expect(itemsForRecording({}, "missing")).toEqual({});
  });
});

describe("recordingItemCountIn", () => {
  test("counts all items across all (searchText, word) buckets", () => {
    const items = {
      a: { x: [{}, {}], y: [{}] },
      b: { z: [{}, {}, {}] },
    };
    expect(recordingItemCountIn(items)).toBe(6);
  });
  test("returns 0 for empty / null", () => {
    expect(recordingItemCountIn({})).toBe(0);
    expect(recordingItemCountIn(null)).toBe(0);
  });
});

describe("recordingItemCountByName", () => {
  test("delegates to itemsForRecording then counts", () => {
    const coll = {
      r: { items: { s: { w: [{ id: "X", lineIndex: 1 }, { id: "Y", lineIndex: 2 }] } } }
    };
    expect(recordingItemCountByName(coll, "r")).toBe(2);
  });
  test("returns 0 for unknown name", () => {
    expect(recordingItemCountByName({}, "x")).toBe(0);
  });
});

describe("mergeRecordingCollections", () => {
  const it = (id, lineIndex, extra = {}) => ({ id, lineIndex, ...extra });

  test("a playlist on only one side comes through intact", () => {
    const a = { p1: { items: { s: { w: [it("X", 1)] } }, createdAt: 100, updatedAt: 200 } };
    const b = { p2: { items: { s: { w: [it("Y", 1)] } }, createdAt: 50, updatedAt: 60 } };
    const out = mergeRecordingCollections(a, b, fixedNow);
    expect(out.p1).toBe(a.p1);
    expect(out.p2).toBe(b.p2);
  });

  test("an item repeated in a bucket stays repeated, without gaining a copy", () => {
    const twice = [it("X", 1), it("X", 1, { target: "again" })];
    const a = { p: { items: { s: { w: twice } }, createdAt: 1, updatedAt: 200 } };
    const b = { p: { items: { s: { w: [it("X", 1)] } }, createdAt: 1, updatedAt: 100 } };
    expect(mergeRecordingCollections(a, b, fixedNow).p.items.s.w).toEqual(twice);
    expect(mergeRecordingCollections(b, a, fixedNow).p.items.s.w).toEqual([it("X", 1), it("X", 1, { target: "again" })]);
    expect(mergeRecordingCollections(a, a, fixedNow).p.items.s.w).toEqual(twice);
  });

  test("real playlists union items by (id, lineIndex)", () => {
    const a = { p: { items: { s: { w: [it("X", 1), it("Y", 2)] } }, createdAt: 1, updatedAt: 200 } };
    const b = { p: { items: { s: { w: [it("X", 1), it("Z", 3)] } }, createdAt: 1, updatedAt: 100 } };
    const out = mergeRecordingCollections(a, b, fixedNow);
    expect(out.p.items.s.w.map(i => i.id)).toEqual(["X", "Y", "Z"]);
    expect(out.p.updatedAt).toBe(200);
    expect(out.p.createdAt).toBe(1);
  });

  test("keeps what a playlist carries besides its items", () => {
    // A setting made on this device — the music it plays under, the reminder it
    // is wired to — has to survive the next merge, which for a local change is
    // the next page load.
    const a = { p: { items: { s: { w: [it("X", 1)] } }, createdAt: 1, updatedAt: 200, musicTrackId: "rain", notifKey: "k1" } };
    const b = { p: { items: { s: { w: [it("Y", 2)] } }, createdAt: 1, updatedAt: 100, musicTrackId: "waves", vocabCategory: "verbs" } };
    const out = mergeRecordingCollections(a, b, fixedNow);
    // The newer side answers where both do; the older side is kept where only
    // it has an answer.
    expect(out.p.musicTrackId).toBe("rain");
    expect(out.p.notifKey).toBe("k1");
    expect(out.p.vocabCategory).toBe("verbs");
    // And the items are still the merged ones, not either side's.
    expect(out.p.items.s.w.map(i => i.id)).toEqual(["X", "Y"]);
  });

  test("a field cleared on the newer side stays cleared", () => {
    const a = { p: { items: {}, createdAt: 1, updatedAt: 200 } };
    const b = { p: { items: {}, createdAt: 1, updatedAt: 100, musicTrackId: "waves" } };
    // Nothing distinguishes "never set" from "deleted" in a plain object, so the
    // older side's value comes through. Pinned because it is the known edge of
    // the rule above, not because it is the nicer answer.
    expect(mergeRecordingCollections(a, b, fixedNow).p.musicTrackId).toBe("waves");
  });

  test("newer side wins for ordering ties when same (id, lineIndex) seen first", () => {
    const a = { p: { items: { s: { w: [it("X", 1, { from: "a" })] } }, createdAt: 1, updatedAt: 200 } };
    const b = { p: { items: { s: { w: [it("X", 1, { from: "b" })] } }, createdAt: 1, updatedAt: 100 } };
    const out = mergeRecordingCollections(a, b, fixedNow);
    // Newer (a) is first in the dedup walk, so its X wins.
    expect(out.p.items.s.w[0].from).toBe("a");
  });

  test("virtual ∪ virtual → union of members, newer first", () => {
    const a = { v: { virtual: true, members: ["m1", "m2"], updatedAt: 200, createdAt: 100 } };
    const b = { v: { virtual: true, members: ["m2", "m3"], updatedAt: 100, createdAt: 50 } };
    const out = mergeRecordingCollections(a, b, fixedNow);
    expect(out.v.members).toEqual(["m1", "m2", "m3"]);
    expect(out.v.updatedAt).toBe(200);
    expect(out.v.createdAt).toBe(50);
  });

  test("virtual + real where virtual is newer → virtual wins", () => {
    const a = { x: { virtual: true, members: ["m"], updatedAt: 200, createdAt: 1 } };
    const b = { x: { items: { s: { w: [it("X", 1)] } }, updatedAt: 100, createdAt: 1 } };
    const out = mergeRecordingCollections(a, b, fixedNow);
    expect(out.x.virtual).toBe(true);
    expect(out.x.members).toEqual(["m"]);
  });

  test("virtual + real where real is newer → real wins as-is", () => {
    const a = { x: { virtual: true, members: ["m"], updatedAt: 100, createdAt: 1 } };
    const b = { x: { items: { s: { w: [it("X", 1)] } }, updatedAt: 200, createdAt: 1 } };
    const out = mergeRecordingCollections(a, b, fixedNow);
    expect(out.x).toBe(b.x);
  });

  test("handles null/empty collections", () => {
    expect(mergeRecordingCollections(null, null, fixedNow)).toEqual({});
    const a = { p: { items: {}, updatedAt: 1, createdAt: 1 } };
    expect(mergeRecordingCollections(a, null, fixedNow).p).toBe(a.p);
    expect(mergeRecordingCollections(null, a, fixedNow).p).toBe(a.p);
  });
});

describe('rowPositionIn', () => {
  const items = {
    huset: { hus: [{ id: 'a' }, { id: 'b' }], huset: [{ id: 'c' }] },
    Manual: { Card: [{ id: 'm1' }, { id: 'm2', enabled: false }, { id: 'm3' }] },
  }
  test('counts rows as the review dialog lists them, disabled ones included', () => {
    expect(rowPositionIn(items, 'huset', 'hus', 1)).toEqual({ pos: 2, total: 6 })
    expect(rowPositionIn(items, 'Manual', 'Card', 2)).toEqual({ pos: 6, total: 6 })
  })
  test('an item that is not there has no position', () => {
    expect(rowPositionIn(items, 'Manual', 'Card', 3)).toBeNull()
    expect(rowPositionIn(items, 'nope', 'x', 0)).toBeNull()
    expect(rowPositionIn(null, 'Manual', 'Card', 0)).toBeNull()
  })
})

describe('youtubeStartSeconds', () => {
  test('reads the start a link names', () => {
    expect(youtubeStartSeconds('https://www.youtube.com/watch?v=abcdefghijk&t=95')).toBe(95)
    expect(youtubeStartSeconds('https://youtu.be/abcdefghijk?t=95s')).toBe(95)
    expect(youtubeStartSeconds('https://www.youtube.com/watch?t=1m35s&v=abcdefghijk')).toBe(95)
    expect(youtubeStartSeconds('https://www.youtube.com/watch?v=abcdefghijk#t=1h2m3s')).toBe(3723)
    expect(youtubeStartSeconds('https://www.youtube.com/embed/abcdefghijk?start=42')).toBe(42)
  })
  test('no start, or one it cannot read, is 0', () => {
    expect(youtubeStartSeconds('https://www.youtube.com/watch?v=abcdefghijk')).toBe(0)
    expect(youtubeStartSeconds('https://www.youtube.com/watch?v=abcdefghijk&t=')).toBe(0)
    expect(youtubeStartSeconds('https://www.youtube.com/watch?v=abcdefghijk&tt=9')).toBe(0)
    expect(youtubeStartSeconds(null)).toBe(0)
  })
})

// The other user's playlists (readOnly) are shown beside the user's own but
// must never reach recordings.json, localStorage or the sync base.
describe('read-only (other user) playlists', () => {
  const mine = () => ({ Mine: { items: { a: { w: [{ id: 'x', lineIndex: 1 }] } }, createdAt: 1, updatedAt: 2 } })
  const ext = { Book: { external: true, extId: 7, items: {} } }
  const theirs = { Theirs: { items: { b: {} }, readOnly: true, src: 'other' } }

  test('isReadOnlyPlaylist: only an own-key entry flagged readOnly', () => {
    const coll = { ...mine(), ...theirs }
    expect(isReadOnlyPlaylist(coll, 'Theirs')).toBe(true)
    expect(isReadOnlyPlaylist(coll, 'Mine')).toBe(false)
    expect(isReadOnlyPlaylist(coll, 'missing')).toBe(false)
    expect(isReadOnlyPlaylist(coll, 'toString')).toBe(false)
    expect(isReadOnlyPlaylist(null, 'Theirs')).toBe(false)
    expect(isReadOnlyPlaylist(coll, null)).toBe(false)
    const np = Object.assign(Object.create(null), theirs)
    expect(isReadOnlyPlaylist(np, 'Theirs')).toBe(true)
  })

  test('persistableRecordings drops externals and read-only playlists', () => {
    const coll = { ...mine(), ...ext, ...theirs }
    expect(Object.keys(persistableRecordings(coll))).toEqual(['Mine'])
    expect(persistableRecordings(coll).Mine).toBe(coll.Mine)
    expect(persistableRecordings(null)).toEqual({})
  })

  test('without other playlists: persistable output is byte-identical to the old rule', () => {
    const coll = { ...mine(), ...ext, Two: { virtual: true, members: ['Mine'] } }
    const old = {}
    Object.keys(coll).forEach(n => { if (coll[n] && !coll[n].external) old[n] = coll[n] })
    expect(JSON.stringify(persistableRecordings(coll))).toBe(JSON.stringify(old))
  })

  test("persisted JSON never contains the other user's data", () => {
    const coll = Object.assign(Object.create(null), mine(), theirs)
    const json = JSON.stringify(persistableRecordings(coll))
    expect(json).not.toContain('Theirs')
    expect(json).not.toContain('readOnly')
  })

  test('withoutReadOnlyPlaylists keeps externals (old full-collection save) but not read-only', () => {
    const coll = { ...mine(), ...ext, ...theirs }
    expect(Object.keys(withoutReadOnlyPlaylists(coll))).toEqual(['Mine', 'Book'])
    const noOther = { ...mine(), ...ext }
    expect(JSON.stringify(withoutReadOnlyPlaylists(noOther))).toBe(JSON.stringify(noOther))
  })

  test('withSessionPlaylists puts externals and read-only playlists back after a merge', () => {
    const current = { ...mine(), ...ext, ...theirs }
    const merged = { Mine: { items: {} }, New: { items: {} } }
    const out = withSessionPlaylists(merged, current)
    expect(Object.keys(out).sort()).toEqual(['Book', 'Mine', 'New', 'Theirs'])
    expect(out.Theirs).toBe(current.Theirs)
    expect(out.Book).toBe(current.Book)
    expect(out.Mine).toBe(merged.Mine)
  })

  test('withSessionPlaylists: an own playlist wins over a read-only one of the same name', () => {
    const out = withSessionPlaylists({ Theirs: { items: { own: {} } } }, { ...theirs })
    expect(out.Theirs.readOnly).toBeUndefined()
    expect(out.Theirs.items).toEqual({ own: {} })
  })

  test('withSessionPlaylists without other playlists equals the old Object.assign(persistable, externals)', () => {
    const current = { ...mine(), ...ext }
    const merged = { Mine: { items: {} }, Book: { items: { stale: {} } } }
    const old = Object.assign({}, merged, { Book: current.Book })
    expect(JSON.stringify(withSessionPlaylists(merged, current))).toBe(JSON.stringify(old))
  })

  test('tidyReadOnlyPlaylists: malformed entries of theirs cannot break counting; own entries untouched', () => {
    const ownItems = { s: { w: null } } // own data is never rewritten here
    const coll = Object.assign(Object.create(null), {
      Mine: { items: ownItems },
      A: { readOnly: true, src: 'other', items: { s: { w: [{ id: 1 }], bad: null, worse: 3 }, nil: null }, notifKey: 'k', extId: 9, external: true },
      B: { readOnly: true, src: 'other', items: [1, 2] },
      C: { readOnly: true, src: 'other' },
    })
    tidyReadOnlyPlaylists(coll)
    expect(coll.Mine.items).toBe(ownItems)
    expect(coll.A.items).toEqual({ s: { w: [{ id: 1 }] } })
    expect(coll.A.notifKey).toBeUndefined()
    expect(coll.A.extId).toBeUndefined()
    expect(coll.A.external).toBeUndefined()
    expect(coll.A.readOnly).toBe(true)
    expect(coll.B.items).toEqual({})
    expect(coll.C.items).toEqual({})
    expect(recordingItemCountByName(coll, 'A')).toBe(1)
  })

  test('tidyReadOnlyPlaylists: their virtual playlists keep only members that are theirs', () => {
    const coll = {
      A: { items: {} }, // own A hides their A
      T: { readOnly: true, items: {} },
      V: { readOnly: true, virtual: true, members: ['A', 'T', 'missing', 7], items: { x: {} } },
      W: { readOnly: true, virtual: true, members: 'nope' },
    }
    tidyReadOnlyPlaylists(coll)
    expect(coll.V.members).toEqual(['T'])
    expect(coll.V.items).toBeUndefined()
    expect(coll.W.members).toEqual([])
  })

  test('the session copy never feeds back: persistable(withSessionPlaylists(x)) has no read-only entry', () => {
    const out = withSessionPlaylists({ Mine: { items: {} } }, { ...theirs, ...ext })
    expect(Object.keys(persistableRecordings(out))).toEqual(['Mine'])
  })
})

describe('findStoredManualCard', () => {
  const card = (id, source) => ({ manual: true, id, source })

  test('finds the very card an edit started from when a copy shares its id', () => {
    const first = card('mc-1', 'Hej'), copy = card('mc-1', 'Hej')
    const items = { Manual: { Card: [first, copy] } }
    expect(findStoredManualCard(items, copy)).toBe(copy)
    expect(findStoredManualCard(items, first)).toBe(first)
  })

  test('falls back to the id when the stored card was replaced and one card carries it', () => {
    const replaced = card('mc-1', 'Hej')
    const items = { Manual: { Card: [card('mc-2', 'Då')] }, Other: { Card: [replaced] } }
    expect(findStoredManualCard(items, card('mc-1', 'Hej'))).toBe(replaced)
  })

  test('finds nothing when the stored card was replaced and several cards share its id', () => {
    const items = { Manual: { Card: [card('mc-1', 'Hej'), card('mc-1', 'Hej då')] } }
    expect(findStoredManualCard(items, card('mc-1', 'Hej'))).toBeNull()
  })

  test('finds nothing for a card that is no longer stored, or that is not a manual card', () => {
    const clip = { id: 'mc-1', lineIndex: 3 }
    expect(findStoredManualCard({ Manual: { Card: [card('mc-2', 'Då')] } }, card('mc-1', 'Hej'))).toBeNull()
    expect(findStoredManualCard({ hej: { hej: [clip] } }, clip)).toBeNull()
    expect(findStoredManualCard({}, null)).toBeNull()
  })
})

describe('copyForPlaylist', () => {
  const card = (id, extra = {}) => ({ manual: true, id, source: 'Hej', target: 'Hello', ...extra })
  const newId = () => 'mc-new'

  test('gives a card its own id when the playlist already has a card with that id', () => {
    const original = card('mc-1')
    const items = { Manual: { Card: [original] } }
    expect(copyForPlaylist(items, original, newId)).toEqual(card('mc-new'))
  })

  test('keeps the id when the playlist has no card with it', () => {
    const items = { Manual: { Card: [card('mc-2')] } }
    expect(copyForPlaylist(items, card('mc-1'), newId)).toEqual(card('mc-1'))
    expect(copyForPlaylist({}, card('mc-1'), newId)).toEqual(card('mc-1'))
  })

  test('shares nothing nested with the original', () => {
    const original = card('mc-1', { captionStarts: [1, 2], captionBlocks: [{ field: 'source', rows: [0] }] })
    const copy = copyForPlaylist({}, original, newId)
    copy.captionStarts.push(3)
    copy.captionBlocks[0].rows.push(1)
    expect(original.captionStarts).toEqual([1, 2])
    expect(original.captionBlocks[0].rows).toEqual([0])
  })

  test('leaves a clip as the same line of the same video', () => {
    const clip = { id: 'abcdefghijk', lineIndex: 4, timeStart: 1, timeEnd: 2 }
    const items = { hej: { hej: [clip] } }
    expect(copyForPlaylist(items, clip, newId)).toEqual(clip)
  })
})

describe('an automatically made Default playlist', () => {
  test('given a remote Default without the flag and a newer fresh local Default, then the merge has no shared:false', () => {
    const remote = { Default: { items: { a: { b: [{ id: 1 }] } }, createdAt: 1, updatedAt: 5 } }
    const local = { Default: { items: {}, createdAt: 100, updatedAt: 100 } }
    const merged = mergeRecordingCollections(local, remote)
    expect(merged.Default).not.toHaveProperty('shared')
    expect(merged.Default.items.a.b).toHaveLength(1)
  })
  test('given a remote Default marked shared, then a fresh local Default does not hide it', () => {
    const remote = { Default: { items: {}, createdAt: 1, updatedAt: 5, shared: true } }
    const local = { Default: { items: {}, createdAt: 100, updatedAt: 100 } }
    expect(mergeRecordingCollections(local, remote).Default.shared).toBe(true)
  })
})

describe('virtual playlists keep their other fields in the two-way merge', () => {
  const virtual = extra => ({ virtual: true, members: ['A'], createdAt: 1, ...extra })
  test('given two virtual copies with a folder and shared:false, then both are kept', () => {
    const local = { V: virtual({ updatedAt: 9, folder: 'F', shared: false }) }
    const remote = { V: virtual({ members: ['B'], updatedAt: 5, folder: 'F', shared: false }) }
    const merged = mergeRecordingCollections(local, remote).V
    expect(merged).toMatchObject({ virtual: true, folder: 'F', shared: false, updatedAt: 9, createdAt: 1 })
    expect(merged.members).toEqual(['A', 'B'])
  })
  test('given different flags, then the newer side wins', () => {
    const local = { V: virtual({ updatedAt: 3, shared: false }) }
    const remote = { V: virtual({ updatedAt: 8, shared: true }) }
    expect(mergeRecordingCollections(local, remote).V.shared).toBe(true)
    expect(mergeRecordingCollections(remote, local).V.shared).toBe(true)
  })
  test('given a field only on the older virtual copy, then it is kept', () => {
    const local = { V: virtual({ updatedAt: 9 }) }
    const remote = { V: virtual({ updatedAt: 5, folder: 'F', shared: false }) }
    expect(mergeRecordingCollections(local, remote).V).toMatchObject({ folder: 'F', shared: false })
    expect(mergeRecordingCollections(remote, local).V).toMatchObject({ folder: 'F', shared: false })
  })
  test('given an older non-virtual copy, then its items do not move onto the virtual playlist', () => {
    const local = { V: virtual({ updatedAt: 9 }) }
    const remote = { V: { items: { s: { w: [{ id: 'x' }] } }, createdAt: 1, updatedAt: 5 } }
    expect(mergeRecordingCollections(local, remote).V.items).toBeUndefined()
  })
})
