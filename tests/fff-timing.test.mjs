import assert from "node:assert/strict";
import test from "node:test";
import { calculateTiming } from "../tools/fff-timing.mjs";
import { createProject, fixRevision, recordExport } from "../tools/fff-project.mjs";

function use(id, eventId, role, options = {}) {
  return { id, eventId, role, assetVersionId: id, ...options };
}

function scene(id, durationMs) {
  return { id, title: id, events: [{ id, text: id, durationMs }], uses: [] };
}

function interval(result, id) {
  const item = result.placements.find(p => p.useId === id);
  return [item.startMs, item.endMs];
}

test("泉: recording changes move the cut, captions and intact pause up to a fixed boundary", () => {
  const first = use("a", "return", "narration", { durationMs: 6000 });
  const next = scene("next", 1000);
  const edit = { scenes: [{
    id: "spring", title: "泉",
    events: [{ id: "return", text: "帰還" }, { id: "recover", text: "回復", fixedPauseMs: 2000 }],
    uses: [first, use("b", "recover", "narration", { durationMs: 4000 }),
      use("close", "return", "picture"), use("wide", "recover", "picture"),
      use("one", "return", "subtitle"), use("two", "recover", "subtitle")],
  }, next, scene("last", 3000)] };
  const before = calculateTiming(edit);
  assert.deepEqual(interval(before, "wide"), [6000, 12000]);
  assert.deepEqual(interval(before, "two"), [6000, 10000]);
  first.durationMs = 9000;
  const after = calculateTiming(edit);
  assert.deepEqual(interval(after, "close"), [0, 9000]);
  assert.deepEqual(interval(after, "wide"), [9000, 15000]);
  assert.deepEqual(interval(after, "two"), [9000, 13000]);
  assert.equal(after.scenes[1].startMs, 15000);
  assert.deepEqual(after.conflicts, []);
  next.fixedStartMs = 12000;
  const fixed = calculateTiming(edit);
  assert.deepEqual(fixed.conflicts, [{ sceneId: "next", startMs: 12000, endMs: 15000, overrunMs: 3000 }]);
  assert.deepEqual(fixed.placements, after.placements);
  assert.equal(fixed.scenes[2].startMs, 13000);
  next.fixedStartMs = 15000;
  assert.deepEqual(calculateTiming(edit), after);
});

test("硬貨: align the source hit to a moving cue without extending narration", () => {
  const sound = use("coin", "hand", "effect", { durationMs: 600, hitMs: 100, cueOffsetMs: 800 });
  const edit = { scenes: [{
    id: "shop", title: "店", events: [{ id: "door", text: "戸" }, { id: "hand", text: "手" }],
    uses: [use("take", "door", "narration", { durationMs: 4000 }),
      use("check", "hand", "narration", { durationMs: 3000 }),
      use("clip", "hand", "video", { durationMs: 3500 }), sound],
  }] };
  for (const [offset, start, hit] of [[800, 4700, 4800], [1200, 5100, 5200]]) {
    sound.cueOffsetMs = offset;
    const result = calculateTiming(edit);
    assert.equal(result.durationMs, 7000);
    assert.deepEqual(interval(result, "clip"), [4000, 7000]);
    assert.equal(interval(result, "coin")[0], start);
    assert.equal(start + sound.hitMs, hit);
  }
});

test("source-free video range survives revision storage and supplies export placements", () => {
  const p = createProject("p", "無言");
  p.assetVersions.push({ id: "film", kind: "video", path: "film.mp4" });
  p.draft.scenes.push({ id: "s", title: "手", events: [{ id: "move", text: "動き" }],
    uses: [use("film", "move", "video", { inMs: 700, outMs: 3150 })] });
  const result = calculateTiming(fixRevision(p, "r").edit);
  assert.deepEqual(interval(result, "film"), [0, 2450]);
  assert.equal(result.durationMs, 2450);
  assert.deepEqual(result.unspecified, []);
  recordExport(p, { id: "output", revisionId: "r", placements: result.placements });
  p.draft.scenes[0].uses[0].outMs = 500;
  assert.throws(() => fixRevision(p, "invalid"), /range/);
});

test("unlocked scenes follow IDs across insertion and reorder, deleted cue remains unspecified", () => {
  const a = scene("a", 2000), b = scene("b", 3000), c = scene("c", 900);
  b.uses.push(use("bell", "b", "effect", { cueEventId: "a", cueOffsetMs: 500, durationMs: 100 }));
  for (const [scenes, start] of [[[a, b], 500], [[c, a, b], 1400], [[b, c, a], 4400]]) {
    const result = calculateTiming({ scenes });
    assert.deepEqual(interval(result, "bell"), [start, start + 100]);
    assert.deepEqual(result.conflicts, []);
  }
  const lost = calculateTiming({ scenes: [b, c] });
  assert.deepEqual(lost.unspecified, [{ useId: "bell", field: "cue", cueEventId: "a" }]);
  assert.deepEqual(lost.placements, []);
});

test("short video and absent audio are reported without looping or fabricating media", () => {
  const s = scene("s", 2300);
  s.uses.push(use("v", "s", "video", { durationMs: 1400 }),
    use("fx", "s", "effect", { assetVersionId: null, missing: "不足", durationMs: 300 }));
  const result = calculateTiming({ scenes: [s] });
  assert.deepEqual(result.placements, [{ useId: "v", startMs: 0, endMs: 1400 }]);
  assert.equal(result.missing.length, 2);
  assert.equal(result.missing.find(m => m.useId === "v").shortageMs, 900);
});

test("fixed revision retains both kinds of lock and a dangling cue for repair", () => {
  const p = createProject("p", "間");
  const s = scene("s", 1600);
  s.fixedStartMs = 300;
  s.events[0].fixedPauseMs = 400;
  s.uses.push(use("sound", "s", "effect", {
    cueEventId: "removed", cueOffsetMs: 200, hitMs: 100, durationMs: 500,
  }));
  p.assetVersions.push({ id: "sound", kind: "audio", path: "sound.wav" });
  p.draft.scenes.push(s);
  const revision = fixRevision(p, "original");
  delete s.fixedStartMs;
  delete s.events[0].fixedPauseMs;
  s.uses[0].cueEventId = "s";
  const original = calculateTiming(revision.edit);
  assert.deepEqual(original.scenes, [{ sceneId: "s", startMs: 300, endMs: 2300 }]);
  assert.equal(original.unspecified[0].cueEventId, "removed");
  const repaired = calculateTiming(p.draft);
  assert.equal(repaired.durationMs, 1600);
  assert.deepEqual(interval(repaired, "sound"), [100, 600]);
});

test("omitted scene is skipped from timing, missing and conflicts", () => {
  const a = scene("a", 2000);
  const b = scene("b", 1500);
  b.omitted = true;
  b.fixedStartMs = 100;
  b.uses.push(use("missing-in-b", "b", "narration", { assetVersionId: null, missing: "未着" }));
  const c = scene("c", 1000);
  const result = calculateTiming({ scenes: [a, b, c] });
  assert.deepEqual(result.scenes.map(s => [s.sceneId, s.startMs, s.endMs]), [
    ["a", 0, 2000],
    ["c", 2000, 3000],
  ]);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.missing, []);
});
