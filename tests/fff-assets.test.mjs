import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { assetState, importAsset, reconnectAsset, referenceState, reviewAsset } from "../tools/fff-assets.mjs";
import { createProject, fixRevision, loadProject, saveProject } from "../tools/fff-project.mjs";

function setup() {
  const dir = fs.mkdtempSync(join(tmpdir(), "fff-assets-"));
  return { dir, project: createProject("work", "短編"), file: join(dir, "作品.json") };
}

const info = { kind: "text", source: "自作メモ" };
const approval = { purpose: "試写", useId: "first", terms: "内部のみ", confirmed: true, decision: "accepted" };

test("4種の持込を内容で識別し、原典と出所を保存する", async () => {
  const { dir, project, file } = setup();
  // Opaque byte fixtures only. The importer does not synthesize or decode media.
  for (const kind of ["text", "audio", "image", "video"]) {
    const input = join(dir, kind);
    fs.writeFileSync(input, kind === "text" ? "abc" : Buffer.from([0, 255, kind.charCodeAt(0)]));
    const asset = await importAsset(project, input, { kind, source: "持込" });
    assert.equal(asset.kind, kind);
    assert.equal(asset.source, "持込");
    assert.equal(await assetState(asset, "試写", "first"), "terms-unconfirmed");
    if (kind === "text") {
      assert.equal(asset.id, "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
      project.draft.sourceVersionId = asset.id;
    }
  }
  assert.equal(project.assetVersions.length, 4);
  saveProject(file, project);
  assert.deepEqual(loadProject(file), project);
});

test("参照切れ・同名別内容を区別し、同じ内容だけ再接続する", async () => {
  const { dir, project, file } = setup();
  const input = join(dir, "原典.txt");
  const moved = join(dir, "移動後.txt");
  fs.writeFileSync(input, "旧版");
  const old = await importAsset(project, input, info);
  project.draft.sourceVersionId = old.id;
  reviewAsset(old, approval);
  fixRevision(project, "r1");
  saveProject(file, project);
  fs.renameSync(input, moved);
  assert.equal(await assetState(old, "試写", "first"), "missing");
  fs.writeFileSync(input, "新版");
  assert.equal(await assetState(old, "試写", "first"), "different-content");
  const next = await importAsset(project, input, info);
  assert.notEqual(next.id, old.id);
  assert.equal(await assetState(next, "試写", "first"), "terms-unconfirmed");
  assert.equal(project.draft.sourceVersionId, old.id);
  assert.equal(await reconnectAsset(old, moved), "linked");
  assert.equal(await reconnectAsset(old, input), "different-content");
  assert.equal(old.path, moved);
  assert.equal(old.original, input);
  assert.equal(await importAsset(project, moved, info), old);
  assert.equal(project.assetVersions.length, 2);
  saveProject(file, project);
  const reopened = loadProject(file);
  assert.equal(reopened.revisions[0].edit.sourceVersionId, old.id);
  assert.equal(await assetState(reopened.assetVersions[0], "試写", "first"), "accepted");
});

test("同じ人声を二箇所で使い、用途別・箇所別に不採用、保留、条件未確認を保存する", async () => {
  const { dir, project, file } = setup();
  const input = join(dir, "録音");
  fs.writeFileSync(input, "fixture");
  const voice = await importAsset(project, input, { kind: "audio", source: "本人収録" });
  project.draft.scenes.push({
    id: "a", title: "冒頭", events: [{ id: "e", text: "語り" }],
    uses: ["first", "second"].map(id => ({ id, eventId: "e", role: "narration", assetVersionId: voice.id })),
  });
  reviewAsset(voice, approval);
  reviewAsset(voice, { ...approval, purpose: "公開", decision: "rejected" });
  reviewAsset(voice, { ...approval, useId: "second", decision: "pending" });
  fixRevision(project, "r1");
  saveProject(file, project);
  const [asset] = loadProject(file).assetVersions;
  assert.equal(await assetState(asset, "試写", "first"), "accepted");
  assert.equal(await assetState(asset, "公開", "first"), "rejected");
  assert.equal(await assetState(asset, "試写", "second"), "pending");
  assert.equal(await assetState(asset, "公開", "second"), "terms-unconfirmed");
  reviewAsset(asset, { purpose: "試写", useId: "first", terms: "改訂", decision: "accepted" });
  assert.equal(await assetState(asset, "試写", "first"), "terms-unconfirmed");
  assert.throws(() => reviewAsset(asset, { ...approval, terms: " " }), /terms/);
  voice.reviews[0].confirmed = "false";
  assert.throws(() => saveProject(file, project), /review/);
});

test("保管した原本は外部の変更から独立し、破損した保管分を上書きしない", async () => {
  const { dir, project } = setup();
  const input = join(dir, "原文.txt");
  const options = { ...info, storeDir: join(dir, "保管") };
  fs.writeFileSync(input, "初版");
  const asset = await importAsset(project, input, options);
  fs.writeFileSync(input, "改訂");
  assert.equal(await referenceState(asset), "linked");
  assert.equal(fs.readFileSync(asset.path, "utf8"), "初版");
  fs.writeFileSync(asset.path, "破損");
  fs.writeFileSync(input, "初版");
  await assert.rejects(importAsset(project, input, options), /mismatch/);
  assert.equal(fs.readFileSync(asset.path, "utf8"), "破損");
  assert.equal(await referenceState(asset), "different-content");
});
