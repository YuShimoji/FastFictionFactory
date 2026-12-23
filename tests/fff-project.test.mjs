import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  backupPathFor, clearRecoverySnapshot, createProject, fixRevision, forkRevisionAsDraft,
  loadProject, loadProjectBackup, loadRecoverySnapshot, recordExport, saveProject, saveRecoverySnapshot,
} from "../tools/fff-project.mjs";

function file() {
  return join(fs.mkdtempSync(join(tmpdir(), "fff-")), "作品.json");
}

// Synthetic metadata only. No media files are required by the storage layer.
function example(source, narration) {
  const p = createProject("work", "短編");
  p.assetVersions.push({ id: "image-a", kind: "image", path: "画.png" });
  if (source) {
    p.assetVersions.push({ id: "text-a", kind: "text", path: "原典.txt" });
    p.draft.sourceVersionId = "text-a";
  }
  const uses = [
    { id: "first", eventId: "open", role: "picture", assetVersionId: "image-a" },
    { id: "second", eventId: "close", role: "picture", assetVersionId: "image-a" },
    { id: "sound", eventId: "open", role: "effect", assetVersionId: null, missing: "不足・未着", durationMs: 320 },
  ];
  if (narration) {
    p.assetVersions.push({ id: "voice-a", kind: "audio", path: "語り.wav" });
    uses.push({ id: "line", eventId: "open", role: "narration", assetVersionId: "voice-a" });
  }
  p.draft.scenes.push({
    id: "door", title: "入口",
    events: [{ id: "open", text: "扉を開く" }, { id: "close", text: "扉を閉じる" }],
    uses,
  });
  return p;
}

for (const [name, source, narration] of [
  ["原典なし", false, true], ["語りなし", true, false], ["両方あり", true, true],
]) {
  test(name + " の保存と読込が一致する", () => {
    const path = file();
    const p = example(source, narration);
    fixRevision(p, "r1");
    saveProject(path, p);
    assert.deepEqual(loadProject(path), p);
  });
}

test("一箇所だけ変更しても固定版・採用・同じ版の別出力を保つ", () => {
  const path = file();
  const p = example(true, true);
  const before = structuredClone(p.draft);
  const revision = fixRevision(p, "r1");
  assert.equal(p.adoptedRevisionId, null);
  p.adoptedRevisionId = revision.id;
  const placements = [{ useId: "first", startMs: 0, endMs: 1250 }];
  recordExport(p, { id: "a", revisionId: "r1", placements });
  placements[0].endMs = 1200;
  recordExport(p, { id: "b", revisionId: "r1", placements });
  p.draft.scenes[0].uses[0].crop = { x: 1, y: 0, width: 50, height: 60 };
  assert.deepEqual(revision.edit, before);
  assert.throws(() => { revision.edit.scenes[0].events[0].text = "変更"; }, TypeError);
  saveProject(path, p);
  const reopened = loadProject(path);
  reopened.assetVersions.push({ id: "image-b", kind: "image", path: "別.png" });
  reopened.draft.scenes[0].uses[0].assetVersionId = "image-b";
  fixRevision(reopened, "r2");
  saveProject(path, reopened);
  const after = loadProject(path);
  assert.equal(after.adoptedRevisionId, "r1");
  assert.deepEqual(after.revisions[0].edit, before);
  assert.deepEqual(after.revisions[1].edit, after.draft);
  assert.equal(after.draft.scenes[0].uses[1].assetVersionId, "image-a");
  assert.deepEqual(after.exports.map(o => o.placements[0].endMs), [1250, 1200]);
  assert.throws(() => { after.exports[0].placements[0].startMs = 1; }, TypeError);
  assert.throws(() => { after.revisions[0].edit.scenes.pop(); }, TypeError);
  assert.throws(() => fixRevision(after, "r1"), /duplicate/);
  const copy = structuredClone(after);
  copy.revisions[0].edit.scenes[0].title = "変更";
  assert.throws(() => saveProject(path, copy), /revisions/);
  assert.throws(() => saveProject(path, p), /revisions/);
  assert.deepEqual(loadProject(path), after);
});

test("破損・形式違い・参照切れ・重複・計算済み時刻を拒否し、破損ファイルを上書きしない", () => {
  const path = file();
  const p = example(false, true);
  for (const change of [
    q => { q.format = "unknown"; },
    q => { q.draft.scenes[0].uses[0].eventId = "absent"; },
    q => { q.draft.scenes[0].uses[0].assetVersionId = "absent"; },
    q => { q.draft.scenes[0].uses[0].id = "second"; },
    q => { q.draft.scenes[0].uses[0].startMs = 12; },
    q => { q.adoptedRevisionId = "absent"; },
    q => { q.exports.push({ id: "a", revisionId: "absent", placements: [] }); },
  ]) {
    const q = structuredClone(p);
    change(q);
    fs.writeFileSync(path, JSON.stringify(q));
    assert.throws(() => loadProject(path), /Invalid project/);
    assert.throws(() => saveProject(path, p), /Invalid project/);
  }
  fs.writeFileSync(path, '{"format":');
  assert.throws(() => loadProject(path), SyntaxError);
  assert.throws(() => saveProject(path, p), SyntaxError);
  assert.equal(fs.readFileSync(path, "utf8"), '{"format":');
});

for (const method of ["writeFileSync", "fsyncSync", "renameSync"]) {
  test(method + " の中断でも直前の保存が残る", t => {
    const path = file();
    const p = example(true, false);
    saveProject(path, p);
    const before = fs.readFileSync(path);
    const write = fs.writeFileSync;
    t.mock.method(fs, method, fd => {
      if (method === "writeFileSync") write(fd, '{"partial":');
      throw new Error("中断");
    });
    assert.throws(() => saveProject(path, { ...p, title: "変更" }), /中断/);
    assert.deepEqual(fs.readFileSync(path), before);
    assert.deepEqual(loadProject(path), p);
  });
}

test("scene.omitted と event.sourceRange を検証して保存・読込できる", () => {
  const path = file();
  const p = example(true, true);
  p.draft.scenes[0].omitted = true;
  p.draft.scenes[0].events[0].sourceRange = { start: 0, end: 4 };
  saveProject(path, p);
  assert.deepEqual(loadProject(path), p);

  const badOmit = structuredClone(p);
  badOmit.draft.scenes[0].omitted = "yes";
  fs.writeFileSync(path, JSON.stringify(badOmit));
  assert.throws(() => loadProject(path), /scene\.omitted/);

  const badRange = structuredClone(p);
  badRange.draft.scenes[0].events[0].sourceRange = { start: 5, end: 2 };
  fs.writeFileSync(path, JSON.stringify(badRange));
  assert.throws(() => loadProject(path), /sourceRange/);
});

test("破損・容量不足・権限不足で最後に読める控えと元ファイルを上書きしない", t => {
  const path = file();
  const p = example(true, true);
  saveProject(path, p);
  const v1Raw = fs.readFileSync(path);
  assert.deepEqual(loadProjectBackup(path), p);

  const p2 = structuredClone(p);
  p2.title = "短編 v2";
  saveProject(path, p2);
  const v2Raw = fs.readFileSync(path);
  assert.deepEqual(loadProjectBackup(path), p);
  assert.deepEqual(fs.readFileSync(backupPathFor(path)), v1Raw);

  // Simulated ENOSPC / EACCES must leave both main file and backup intact.
  for (const code of ["ENOSPC", "EACCES"]) {
    const mock = t.mock.method(fs, "writeFileSync", () => {
      const err = new Error(code);
      err.code = code;
      throw err;
    });
    assert.throws(() => saveProject(path, { ...p2, title: "失敗変更" }), err => err.code === code);
    mock.mock.restore();
    assert.deepEqual(fs.readFileSync(path), v2Raw);
    assert.deepEqual(fs.readFileSync(backupPathFor(path)), v1Raw);
  }

  // Corrupted primary must never be overwritten and backup stays readable.
  fs.writeFileSync(path, '{"format":');
  assert.throws(() => saveProject(path, { ...p2, title: "上書き試行" }), SyntaxError);
  assert.equal(fs.readFileSync(path, "utf8"), '{"format":');
  assert.deepEqual(loadProjectBackup(path), p);
});

test("固定した旧版から別案を開いても元の作業案・固定版・採用は残る", () => {
  const path = file();
  const p = example(true, true);
  fixRevision(p, "r1", { label: "初稿", note: "比較基準", reason: "manual", createdAt: "2026-12-23T12:00:00Z" });
  p.adoptedRevisionId = "r1";
  p.draft.scenes[0].events[0].text = "今の作業案の本文";
  saveProject(path, p);
  const originalSnapshot = structuredClone(p);

  const branch = forkRevisionAsDraft(p, "r1", { id: "branch-1", originFile: "作品.json" });
  assert.equal(branch.id, "branch-1");
  assert.equal(branch.adoptedRevisionId, null);
  assert.equal(branch.origin.projectId, p.id);
  assert.equal(branch.origin.revisionId, "r1");
  assert.equal(branch.draft.scenes[0].events[0].text, "扉を開く");

  // Mutate branch draft and verify original project is untouched.
  branch.draft.scenes[0].events[0].text = "別案で変更した本文";
  assert.deepEqual(p, originalSnapshot);
  assert.deepEqual(loadProject(path), originalSnapshot);

  // Recovery snapshot roundtrip & cleanup.
  saveRecoverySnapshot(path, {
    format: "fff.recovery.v1",
    projectId: p.id,
    savedAt: "2026-12-23T12:05:00Z",
    baseSavedAt: "2026-12-23T12:00:00Z",
    reason: "未確定",
    fields: { action: "event-update", text: "途中" },
  });
  assert.equal(loadRecoverySnapshot(path).fields.text, "途中");
  clearRecoverySnapshot(path);
  assert.throws(() => loadRecoverySnapshot(path));
});

test("fixRevision の reason 不正値を拒否する", () => {
  const p = example(false, false);
  assert.throws(() => fixRevision(p, "bad", { reason: "unknown" }), /revision\.reason/);
});
