import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pairNarration, prepareNarration } from "../tools/fff-batch.mjs";
import { createProject, saveProject } from "../tools/fff-project.mjs";

const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), "fff-batch-"));
  const project = createProject("p1", "一括");
  project.draft.scenes.push({ id: "s1", title: "場面", events: [], uses: [] });
  return { dir, project, options: {
    sceneId: "s1", source: "試験の声", storeDir: join(dir, "store"), tmpDir: join(dir, "tmp"), measure: async () => 1200,
  } };
};

test("名前順に対応させ、合わない組は理由を返す", () => {
  const ok = pairNarration({ audioNames: ["10.wav", "2.wav", "1.wav"], lines: "一\r\n\r\n二\n十\n" });
  assert.deepEqual(ok, { rows: [{ name: "1.wav", text: "一" }, { name: "2.wav", text: "二" }, { name: "10.wav", text: "十" }], errors: [] });
  assert.match(pairNarration({ audioNames: ["1.wav", "2.wav"], lines: "一" }).errors[0], /音声は2件、本文は1行/);
  const byName = pairNarration({ audioNames: ["a.wav", "b.wav"], texts: [{ name: "a.txt", text: "あ" }, { name: "c.txt", text: "う" }] });
  assert.deepEqual(byName.errors, ["音声が無い txt: c.txt", "同じ名前の txt が無い音声: b.wav"]);
  assert.match(pairNarration({ audioNames: ["a.wav", "a.mp3"], lines: "一\n二" }).errors[0], /重なって/);
  assert.match(pairNarration({ audioNames: ["a.wav"], lines: "一", texts: [{ name: "a.txt", text: "一" }] }).errors[0], /どちらか一方/);
});

test("同じ文や同じ音の繰り返しも別の使用箇所になり、保存できる", async () => {
  const { dir, project, options } = setup();
  const apply = await prepareNarration(project, { ...options, terms: "試験用", pauseMs: 300,
    rows: [{ name: "1.wav", text: "はい。" }, { name: "2.wav", text: "はい。" }],
    files: new Map([["1.wav", Buffer.from("same")], ["2.wav", Buffer.from("same")]]) });
  assert.equal(apply(project), 2);
  const [scene] = project.draft.scenes;
  assert.deepEqual(scene.events.map(e => [e.text, e.fixedPauseMs]), [["はい。", 300], ["はい。", 300]]);
  assert.deepEqual(scene.uses.map(u => u.role), ["narration", "subtitle", "narration", "subtitle"]);
  assert.equal(project.assetVersions.length, 2);
  assert.equal(project.assetVersions.flatMap(a => a.reviews).length, 4);
  saveProject(join(dir, "p1.json"), project);
});

test("途中の1件が読めなければ作品は変わらず、一時ファイルも残らない", async () => {
  const { dir, project, options } = setup();
  const before = structuredClone(project);
  let calls = 0;
  await assert.rejects(prepareNarration(project, { ...options, measure: async () => ++calls === 2 ? undefined : 1000,
    rows: [{ name: "1.wav", text: "一" }, { name: "2.wav", text: "二" }],
    files: new Map([["1.wav", Buffer.from("x")], ["2.wav", Buffer.from("y")]]) }), /音声として読めません: 2\.wav/);
  assert.deepEqual(project, before);
  assert.ok(!existsSync(join(dir, "tmp")) || readdirSync(join(dir, "tmp")).length === 0);
});
