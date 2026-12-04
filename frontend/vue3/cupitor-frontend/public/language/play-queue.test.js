import {
  buildPlayQueue,
  shuffleQueue,
  migrateLegacyLastPlayedMap,
  setLastPlayedEntry,
  getNewestEntry,
  buildQueueKeys,
  saveQueueOrderInto,
  reconstituteQueue,
  storedIndexOf,
  shiftQueueAfterRemoval,
  resumePromptMessage,
  computeResumePoint,
  recPlayExternalPauseAction,
} from "./play-queue";

const it = (id, lineIndex, extra = {}) => ({ id, lineIndex, ...extra });

describe("buildPlayQueue", () => {
  test("uses currentItems when loop is not 'all'", () => {
    const q = buildPlayQueue({
      loop: 'one',
      recordings: {},
      currentName: "P",
      currentItems: { s: { w: [it("X", 1)] } }
    });
    expect(q.length).toBe(1);
    expect(q[0]._recName).toBe("P");
    expect(q[0]._st).toBe("s");
    expect(q[0]._w).toBe("w");
    expect(q[0]._idx).toBe(0);
    expect(q[0].id).toBe("X");
  });
  test("loop 'all' unions every real playlist alphabetically", () => {
    const recordings = {
      Z: { items: { s: { w: [it("Z1", 1)] } } },
      A: { items: { s: { w: [it("A1", 1)] } } },
      M: { items: { s: { w: [it("M1", 1)] } } },
    };
    const q = buildPlayQueue({ loop: 'all', recordings, currentName: null, currentItems: null });
    expect(q.map(i => i.id)).toEqual(["A1", "M1", "Z1"]);
  });
  test("loop 'all' skips virtual playlists", () => {
    const recordings = {
      A: { items: { s: { w: [it("A1", 1)] } } },
      V: { virtual: true, members: ["A"] },
    };
    const q = buildPlayQueue({ loop: 'all', recordings });
    expect(q.map(i => i.id)).toEqual(["A1"]);
  });
  test("disabled items are skipped", () => {
    const q = buildPlayQueue({
      loop: 'one', currentName: "P",
      currentItems: { s: { w: [it("X", 1), it("Y", 2, { enabled: false })] } }
    });
    expect(q.map(i => i.id)).toEqual(["X"]);
  });
  test("empty input → empty queue", () => {
    expect(buildPlayQueue({ loop: 'one', currentItems: {} })).toEqual([]);
    expect(buildPlayQueue({ loop: 'all', recordings: {} })).toEqual([]);
  });
});

describe("shuffleQueue", () => {
  test("returns the same array (mutated)", () => {
    const q = [1, 2, 3];
    const out = shuffleQueue(q, () => 0.5);
    expect(out).toBe(q);
  });
  test("with rand=0 it stays stable (Fisher-Yates picks j=i)", () => {
    // For i=2 → j=Math.floor(0*3)=0 → swap q[2] and q[0]
    // For i=1 → j=Math.floor(0*2)=0 → swap q[1] and q[0]
    // Hand-trace expected = [2, 3, 1] from [1,2,3].
    const q = [1, 2, 3];
    shuffleQueue(q, () => 0);
    expect(q).toEqual([2, 3, 1]);
  });
  test("deterministic with a fixed sequence", () => {
    // Provide deterministic rand returning predictable picks.
    const sequence = [0.99, 0.5];
    let idx = 0;
    const q = [1, 2, 3];
    shuffleQueue(q, () => sequence[idx++ % sequence.length]);
    expect(q.length).toBe(3);
    expect(new Set(q)).toEqual(new Set([1, 2, 3]));
  });
});

describe("migrateLegacyLastPlayedMap", () => {
  test("wraps a legacy single-cursor entry into the map shape", () => {
    const legacy = { recName: "P", mode: "play", st: "s", w: "w", id: "X", lineIndex: 1 };
    const m = migrateLegacyLastPlayedMap(legacy);
    expect(m.P.play).toBe(legacy);
  });
  test("defaults legacy mode to 'play' when missing", () => {
    const legacy = { recName: "P" };
    const m = migrateLegacyLastPlayedMap(legacy);
    expect(m.P.play).toBe(legacy);
  });
  test("'practice' legacy mode is preserved", () => {
    const legacy = { recName: "P", mode: "practice" };
    const m = migrateLegacyLastPlayedMap(legacy);
    expect(m.P.practice).toBe(legacy);
  });
  test("returns null for non-object", () => {
    expect(migrateLegacyLastPlayedMap(null)).toBeNull();
    expect(migrateLegacyLastPlayedMap(undefined)).toBeNull();
    expect(migrateLegacyLastPlayedMap("string")).toBeNull();
  });
  test("passes through already-new-shape maps", () => {
    const m = { P: { play: { recName: "P" } } };
    expect(migrateLegacyLastPlayedMap(m)).toBe(m);
  });
});

describe("setLastPlayedEntry", () => {
  test("creates a new entry under recName + mode", () => {
    const item = { id: "X", lineIndex: 1, _recName: "P", _st: "s", _w: "w", _idx: 0 };
    const out = setLastPlayedEntry({}, item, "play", 5);
    expect(out.P.play).toMatchObject({
      recName: "P", st: "s", w: "w", idx: 0, id: "X", lineIndex: 1, mode: "play", queuePos: 5
    });
  });
  test("preserves prior queueKeys / ts when updating cursor only", () => {
    const map = { P: { play: { queueKeys: [{ id: "X" }], ts: 99 } } };
    const item = { id: "Y", lineIndex: 2, _recName: "P", _st: "s", _w: "w", _idx: 1 };
    const out = setLastPlayedEntry(map, item, "play", 3);
    expect(out.P.play.queueKeys).toEqual([{ id: "X" }]);
    expect(out.P.play.ts).toBe(99);
  });
  test("does NOT mutate the input map", () => {
    const map = {};
    const out = setLastPlayedEntry(map, { id: "X", lineIndex: 1, _recName: "P" }, "play", 0);
    expect(map).toEqual({});
    expect(out).not.toBe(map);
  });
  test("returns the input map when item has no _recName", () => {
    const map = {};
    const out = setLastPlayedEntry(map, { id: "X", lineIndex: 1 }, "play", 0);
    expect(out).toBe(map);
  });
});

describe("getNewestEntry", () => {
  test("picks the higher-ts entry across modes", () => {
    const map = { P: { play: { ts: 10, mode: "play" }, practice: { ts: 20, mode: "practice" } } };
    expect(getNewestEntry(map, "P").mode).toBe("practice");
  });
  test("returns the only existing side when one is missing", () => {
    const map = { P: { play: { ts: 5 } } };
    expect(getNewestEntry(map, "P")).toEqual({ ts: 5 });
  });
  test("null for unknown recName", () => {
    expect(getNewestEntry({ P: {} }, "Q")).toBeNull();
  });
});

describe("buildQueueKeys", () => {
  test("emits identity tuples for items with origin", () => {
    const queue = [
      { id: "X", lineIndex: 1, _recName: "P", _st: "s", _w: "w" },
      { id: "Y", lineIndex: 2, _recName: "P", _st: "s", _w: "w" },
    ];
    expect(buildQueueKeys(queue)).toEqual([
      { recName: "P", st: "s", w: "w", id: "X", lineIndex: 1 },
      { recName: "P", st: "s", w: "w", id: "Y", lineIndex: 2 },
    ]);
  });
  test("skips items without _recName", () => {
    expect(buildQueueKeys([{ id: "X" }])).toEqual([]);
  });
  test("returns [] for non-array input", () => {
    expect(buildQueueKeys(null)).toEqual([]);
  });
});

describe("saveQueueOrderInto", () => {
  test("snapshots queueKeys and resets queuePos to 0", () => {
    const queue = [{ id: "X", lineIndex: 1, _recName: "P", _st: "s", _w: "w" }];
    const out = saveQueueOrderInto({}, queue, "play", "P");
    expect(out.P.play.queueKeys.length).toBe(1);
    expect(out.P.play.queuePos).toBe(0);
    expect(out.P.play.mode).toBe("play");
  });
  test("bumps ts above the max in the entire map", () => {
    const map = {
      P: { play: { ts: 5 }, practice: { ts: 7 } },
      Q: { play: { ts: 10 } },
    };
    const queue = [{ id: "X", lineIndex: 1, _recName: "P", _st: "s", _w: "w" }];
    const out = saveQueueOrderInto(map, queue, "play", "P");
    expect(out.P.play.ts).toBe(11);
  });
  test("no-op (returns map) when queue has no origin items", () => {
    const map = { P: { play: { ts: 1 } } };
    const out = saveQueueOrderInto(map, [{ id: "X" }], "play", "P");
    expect(out).toBe(map);
  });
  test("does NOT mutate input", () => {
    const map = {};
    const out = saveQueueOrderInto(map, [{ id: "X", lineIndex: 1, _recName: "P", _st: "s", _w: "w" }], "play", "P");
    expect(map).toEqual({});
    expect(out).not.toBe(map);
  });
});

describe("reconstituteQueue", () => {
  const coll = {
    P: { items: { s: { w: [it("X", 1), it("Y", 2), it("Z", 3, { enabled: false })] } } },
    V: { virtual: true, members: ["P"] },
  };
  test("rebuilds a queue from saved keys (real playlist)", () => {
    const keys = [
      { recName: "P", st: "s", w: "w", id: "X", lineIndex: 1 },
      { recName: "P", st: "s", w: "w", id: "Y", lineIndex: 2 },
    ];
    const out = reconstituteQueue(coll, keys);
    expect(out.length).toBe(2);
    expect(out[0]._idx).toBe(0);
    expect(out[1]._idx).toBe(1);
  });
  test("skips disabled items", () => {
    const keys = [
      { recName: "P", st: "s", w: "w", id: "X", lineIndex: 1 },
      { recName: "P", st: "s", w: "w", id: "Z", lineIndex: 3 },   // disabled
    ];
    const out = reconstituteQueue(coll, keys);
    expect(out.map(i => i.id)).toEqual(["X"]);
  });
  test("an item repeated in its playlist comes back as each copy, not the first twice", () => {
    const c = { P: { items: { s: { w: [it("X", 1), it("X", 1, { target: "again" })] } } } };
    const key = { recName: "P", st: "s", w: "w", id: "X", lineIndex: 1 };
    const out = reconstituteQueue(c, [key, key]);
    expect(out.map(i => [i._idx, i.target])).toEqual([[0, undefined], [1, "again"]]);
    expect(reconstituteQueue(c, [key, key, key]).length).toBe(2);
  });
  test("skips keys whose item no longer exists", () => {
    const keys = [{ recName: "P", st: "s", w: "w", id: "GHOST", lineIndex: 99 }];
    expect(reconstituteQueue(coll, keys)).toEqual([]);
  });
  test("resolves a virtual playlist's items via members", () => {
    const keys = [{ recName: "V", st: "s", w: "w", id: "X", lineIndex: 1 }];
    const out = reconstituteQueue(coll, keys);
    expect(out.length).toBe(1);
    expect(out[0]._recName).toBe("V");
  });
  test("[] for non-array keys", () => {
    expect(reconstituteQueue(coll, null)).toEqual([]);
  });
});

describe("resumePromptMessage", () => {
  test("includes recName, mode, remaining/total", () => {
    const msg = resumePromptMessage("MyList", "play", 3, 10);
    expect(msg).toContain("MyList");
    expect(msg).toContain("play");
    expect(msg).toContain("3 of 10");
  });
});

describe("computeResumePoint", () => {
  const coll = { P: { items: { s: { w: [it("X", 1), it("Y", 2)] } } } };
  test("returns null when no entry exists", () => {
    expect(computeResumePoint({}, coll, "P", "play")).toBeNull();
  });
  test("returns null when recording doesn't exist", () => {
    expect(computeResumePoint({}, coll, "GHOST", "play")).toBeNull();
  });
  test("returns {queue, pos, message} when resumable", () => {
    const map = {
      P: { play: {
        queueKeys: [
          { recName: "P", st: "s", w: "w", id: "X", lineIndex: 1 },
          { recName: "P", st: "s", w: "w", id: "Y", lineIndex: 2 },
        ],
        queuePos: 1
      } }
    };
    const out = computeResumePoint(map, coll, "P", "play");
    expect(out.queue.length).toBe(2);
    expect(out.pos).toBe(1);
    expect(out.message).toContain("1 of 2");
  });
  test("a completed saved session resumes newly appended items", () => {
    const map = { P: { play: {
      queueKeys: [{ recName: "P", st: "s", w: "w", id: "X", lineIndex: 1 }],
      queuePos: 1
    } } };
    const out = computeResumePoint(map, coll, "P", "play");
    expect(out.queue.map(x => x.id)).toEqual(["X", "Y"]);
    expect(out.pos).toBe(1);
    expect(out.addedCount).toBe(1);
    expect(out.message).toContain("1 new playlist item");
  });
  test("new cards join the tail without disturbing saved order or cursor", () => {
    const map = { P: { practice: {
      queueKeys: [
        { recName: "P", st: "s", w: "w", id: "Y", lineIndex: 2 },
        { recName: "P", st: "s", w: "w", id: "X", lineIndex: 1 },
      ],
      queuePos: 1
    } } };
    const extended = { P: { items: { s: { w: [it("X", 1), it("Y", 2), it("Z", 3)] } } } };
    const out = computeResumePoint(map, extended, "P", "practice");
    expect(out.queue.map(x => x.id)).toEqual(["Y", "X", "Z"]);
    expect(out.pos).toBe(1);
    expect(out.addedCount).toBe(1);
    expect(out.message).toContain("2 of 3");
  });
  test("null when queuePos is past the end and no new items exist", () => {
    const map = {
      P: { play: {
        queueKeys: [{ recName: "P", st: "s", w: "w", id: "X", lineIndex: 1 }],
        queuePos: 1
      } }
    };
    const unchanged = { P: { items: { s: { w: [it("X", 1)] } } } };
    expect(computeResumePoint(map, unchanged, "P", "play")).toBeNull();
  });
  test("null when reconstituted queue is empty", () => {
    const map = {
      P: { play: {
        queueKeys: [{ recName: "P", st: "s", w: "w", id: "GHOST", lineIndex: 99 }],
        queuePos: 0
      } }
    };
    expect(computeResumePoint(map, coll, "P", "play")).toBeNull();
  });
  test("saved cursor skips deleted keys and can land on newly appended cards", () => {
    const map = {
      P: { play: {
        queueKeys: [
          { recName: "P", st: "s", w: "w", id: "X", lineIndex: 1 },
          { recName: "P", st: "s", w: "w", id: "GHOST", lineIndex: 99 },
        ],
        queuePos: 1
      } }
    };
    // The removed GHOST is skipped, while a newly added Y joins the queue.
    // Position 1 now correctly addresses that new item.
    const out = computeResumePoint(map, coll, "P", "play");
    expect(out.pos).toBe(1);
    expect(out.queue.map(item => item.id)).toEqual(["X", "Y"]);
    expect(out.addedCount).toBe(1);
  });
});

describe("recPlayExternalPauseAction", () => {
  const A = (o) => recPlayExternalPauseAction({ everPlayed: true, sinceCmdMs: 2000, ...o });

  test("player paused behind our back → 'pause'", () => {
    expect(A({ appPaused: false, playerState: 2 })).toBe("pause");
  });
  test("player resumed behind our back → 'resume'", () => {
    expect(A({ appPaused: true, playerState: 1 })).toBe("resume");
  });
  test("in sync (both playing / both paused) → null", () => {
    expect(A({ appPaused: false, playerState: 1 })).toBeNull();
    expect(A({ appPaused: true, playerState: 2 })).toBeNull();
  });
  test("clip not started yet (everPlayed false) → null, so a slow load isn't a pause", () => {
    expect(recPlayExternalPauseAction({ appPaused: false, playerState: 2, everPlayed: false, sinceCmdMs: 2000 }))
      .toBeNull();
  });
  test("within the command grace window → null (player still settling, don't undo our own command)", () => {
    // App just pressed pause (appPaused=true) but the player hasn't reached
    // state 2 yet — without the grace, state 1 would be read as 'resume' and
    // instantly undo the pause.
    expect(recPlayExternalPauseAction({ appPaused: true, playerState: 1, everPlayed: true, sinceCmdMs: 100 }))
      .toBeNull();
    expect(recPlayExternalPauseAction({ appPaused: false, playerState: 2, everPlayed: true, sinceCmdMs: 100 }))
      .toBeNull();
  });
  test("just past the grace window → acts again", () => {
    expect(recPlayExternalPauseAction({ appPaused: true, playerState: 1, everPlayed: true, sinceCmdMs: 801 }))
      .toBe("resume");
  });
  test("other player states (buffering/cued/unstarted) → null", () => {
    [-1, 0, 3, 5].forEach((s) => {
      expect(A({ appPaused: false, playerState: s })).toBeNull();
      expect(A({ appPaused: true, playerState: s })).toBeNull();
    });
  });
});

describe("storedIndexOf", () => {
  const twins = [it("X", 1), it("X", 1, { target: "again" }), it("Y", 2)];
  test("a clip repeated in its list is the twin at the position it was queued from", () => {
    expect(storedIndexOf(twins, { ...twins[1], _idx: 1 })).toBe(1);
    expect(storedIndexOf(twins, { ...twins[0], _idx: 0 })).toBe(0);
  });
  test("when that position now holds another line, the first item with its id and line", () => {
    expect(storedIndexOf(twins, { ...it("Y", 2), _idx: 0 })).toBe(2);
    expect(storedIndexOf(twins, { ...it("X", 1), _idx: 7 })).toBe(0);
    expect(storedIndexOf(twins, it("X", 1))).toBe(0);
  });
  test("-1 when the list no longer has it", () => {
    expect(storedIndexOf(twins, { ...it("Z", 9), _idx: 0 })).toBe(-1);
    expect(storedIndexOf(null, it("X", 1))).toBe(-1);
    expect(storedIndexOf(twins, null)).toBe(-1);
  });
});

describe("shiftQueueAfterRemoval", () => {
  const q = (recName, st, w, idx) => ({ _recName: recName, _st: st, _w: w, _idx: idx });
  test("cards queued from later in the same list move up one, the rest stay", () => {
    const removed = q("P", "s", "w", 1);
    const queue = [q("P", "s", "w", 0), removed, q("P", "s", "w", 2), q("P", "s", "v", 2), q("Q", "s", "w", 3)];
    shiftQueueAfterRemoval(queue, removed, 1);
    expect(queue.map(c => c._idx)).toEqual([0, 1, 1, 2, 3]);
  });
  test("ignores cards without a position, and a missing queue", () => {
    const queue = [{ _recName: "P", _st: "s", _w: "w" }, null];
    expect(() => shiftQueueAfterRemoval(queue, q("P", "s", "w", 0), 0)).not.toThrow();
    expect(queue[0]._idx).toBeUndefined();
    expect(() => shiftQueueAfterRemoval(undefined, q("P", "s", "w", 0), 0)).not.toThrow();
  });
});
