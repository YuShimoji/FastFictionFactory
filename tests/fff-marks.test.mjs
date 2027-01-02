import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { editMarks } from "../tools/fff-marks.mjs";
import { createProject, fixRevision, loadProject, recordExport, saveProject } from "../tools/fff-project.mjs";
import { screening } from "../tools/fff-screening.mjs";

const form = values => new URLSearchParams(values);

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "fff-marks-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const project = createProject("p", "作品");
  project.presentation = "朗読";
  project.assetVersions.push({ id: "voice", kind: "audio", path: "voice.wav" }, { id: "photo", kind: "image", path: "photo.png" });
  project.draft.scenes.push(
    { id: "s1", title: "泉", events: [{ id: "e1", text: "泉に着く", fixedPauseMs: 500 }, { id: "e2", text: "水を飲む" }], uses: [
      { id: "p1", eventId: "e1", role: "picture", assetVersionId: "photo" },
      { id: "n1", eventId: "e1", role: "narration", assetVersionId: "voice", durationMs: 2000 },
      { id: "n2", eventId: "e2", role: "narration", assetVersionId: "voice", durationMs: 2000 },
    ] },
    { id: "s2", title: "帰り道", events: [{ id: "e3", text: "倒れる", durationMs: 2000 }, { id: "e4", text: "迎えが来る", durationMs: 2000 }], uses: [
      { id: "p2", eventId: "e3", role: "picture", assetVersionId: null, missing: "迎えの画がない" },
      { id: "fx", eventId: "e4", role: "effect", assetVersionId: null, missing: "足音がない" },
    ] });
  const put = id => {
    const revision = fixRevision(project, "r-" + id, { label: "版 " + id });
    const placements = [{ useId: "p1", startMs: 0, endMs: 4500 }, { useId: "n1", startMs: 0, endMs: 2000 }, { useId: "n2", startMs: 2500, endMs: 4500 }];
    return recordExport(project, {
      id, revisionId: revision.id, mode: "preview", durationMs: 8500, placements, files: {},
      usedAssets: placements.map(p => ({ ...p, role: p.useId === "p1" ? "picture" : "narration", assetVersionId: p.useId === "p1" ? "photo" : "voice" })),
      excluded: [{ useId: "p2", role: "picture", reason: "迎えの画がない" }, { useId: "fx", role: "effect", reason: "足音がない" }],
    });
  };
  put("v1");
  const path = join(dir, "p.json");
  saveProject(path, project);
  const send = values => screening(path, loadProject(path), form(values));
  const mark = (position, ranges, more = {}) =>
    send({ action: "mark", id: "v1", position, ranges: JSON.stringify(ranges), ...more }).outputs.at(-1).marks.at(-1);
  return { path, project, put, send, mark };
}

test("印は動画の版・時刻・出来事と、その時の素材・不足・視聴条件に結び付く", t => {
  const { mark } = fixture(t);
  const first = mark(2200, [[0, 2200]], { conditions: JSON.stringify({ subtitles: true, volume: 0.5, junk: "x" }) });
  assert.deepEqual([first.exportId, first.revisionId, first.atMs], ["v1", "r-v1", 2200]);
  // 出来事の後の間は、直前の出来事に含める。語りは終わっているので、素材は画だけ。
  assert.deepEqual([first.context.sceneTitle, first.context.eventText], ["泉", "泉に着く"]);
  assert.deepEqual(first.context.uses.map(u => [u.useId, u.name]), [["p1", "photo.png"]]);
  assert.deepEqual(first.context.missing, []);
  assert.deepEqual(first.conditions, { subtitles: true, volume: 0.5 });
  assert.deepEqual(first.intent, { presentation: "朗読", revisionLabel: "版 v1", revisionNote: "" });
  // 欠けた画は場面の終わりまで続き、長さの分からない音は自分の出来事でだけ不足になる。
  assert.deepEqual(mark(5000, [[0, 5000]]).context.missing.map(m => m.useId), ["p2"]);
  assert.deepEqual(mark(7000, [[0, 7000]]).context.missing.map(m => m.useId), ["p2", "fx"]);
});

test("全編と途中までの試写を分け、後で見終えても付けた時の記録は変わらない", t => {
  const { send, mark } = fixture(t);
  const partial = mark(3000, [[0, 3000]], { scope: "whole", text: "途中の感想" });
  assert.equal(partial.watch.complete, false);
  assert.deepEqual(partial.watch.ranges, [[0, 3000]]);
  assert.equal("atMs" in partial, false);
  const full = mark(8490, [[3000, 8490]], { scope: "whole", reaction: "うまく言えない" });
  assert.equal(full.watch.complete, true);
  const marks = send({ action: "status" }).outputs.at(-1).marks;
  assert.deepEqual(marks[0], partial);
  assert.throws(() => mark(0, [], { scope: "whole" }), /感想か反応/);
});

test("再起動と新しい版の書き出しの後も、印は元の動画に残り時刻は変わらない", t => {
  const { path, send, mark, put, project } = fixture(t);
  const before = mark(3000, [[0, 3000]]);
  const later = loadProject(path);
  later.draft.scenes[0].events.unshift({ id: "e0", text: "前に足した出来事", durationMs: 15000 });
  Object.assign(project, later);
  put("v2");
  saveProject(path, project);
  const { outputs } = send({ action: "status" });
  assert.deepEqual(outputs.map(o => [o.id, o.marks.length]), [["v2", 0], ["v1", 1]]);
  assert.deepEqual(outputs[1].marks[0], before);

  const edited = send({ action: "mark-edit", mark: before.id, text: "同じ場所と分からない", reaction: "気になる", startMs: 2500, endMs: 4000, atMs: 9 })
    .outputs[1].marks[0];
  assert.deepEqual([edited.atMs, edited.startMs, edited.endMs, edited.text], [3000, 2500, 4000, "同じ場所と分からない"]);
  assert.deepEqual(edited.context, before.context);
  const moved = loadProject(path);
  moved.marks[0].atMs = 3500;
  assert.throws(() => saveProject(path, moved), /marks/);
  const lost = loadProject(path);
  lost.marks = [];
  assert.throws(() => saveProject(path, lost), /marks/);
});

test("取消は戻せ、不正な範囲・動画・反応は保存しない", t => {
  const { path, send, mark } = fixture(t);
  const { id } = mark(1000, [[0, 1000]]);
  assert.ok(send({ action: "mark-remove", mark: id }).outputs[0].marks[0].removedAt);
  assert.equal("removedAt" in send({ action: "mark-restore", mark: id }).outputs[0].marks[0], false);
  const edit = values => () => send({ action: "mark-edit", mark: id, ...values });
  assert.throws(edit({ startMs: 3000, endMs: 2000 }), /始まりを終わりより前/);
  assert.throws(edit({ startMs: 0, endMs: 99999 }), /範囲/);
  assert.throws(edit({ reaction: "最高" }), /反応/);
  assert.throws(() => send({ action: "mark-edit", mark: "無い" }), /印が見つかりません/);
  assert.throws(() => editMarks(loadProject(path), form({ action: "mark", id: "無い", position: 0 })), /試写対象/);
  const saved = loadProject(path).marks[0];
  assert.deepEqual(["startMs" in saved, saved.reaction], [false, ""]);
  edit({ startMs: 500, endMs: 1500 })();
  assert.equal("startMs" in edit({ startMs: "" })().outputs[0].marks[0], false);
});
