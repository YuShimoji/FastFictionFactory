import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { importAsset, setAssetCredit } from "../tools/fff-assets.mjs";
import { createProject, loadProject, saveProject } from "../tools/fff-project.mjs";
import { publishHtml, publishSheet } from "../tools/fff-publish.mjs";

const full = name => ({ title: name, author: "書いた人", url: "https://example.test/" + name, license: "条件A", changes: "なし" });

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "fff-publish-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const project = createProject("p", "作品");
  const add = async (name, kind) => {
    writeFileSync(join(dir, name), name);
    return importAsset(project, join(dir, name), { kind, source: name });
  };
  const picture = await add("picture.png", "image");
  const voice = await add("voice.wav", "audio");
  const dropped = await add("dropped.wav", "audio");
  const use = (useId, role, asset) => ({ useId, role, assetVersionId: asset.id, startMs: 0, endMs: 2000 });
  const record = {
    id: "export-1", revisionId: "r1",
    usedAssets: [use("u1", "picture", picture), use("u2", "narration", voice), use("u3", "picture", picture)],
    excluded: [], unspecified: [], conflicts: [],
    files: { video: "v.mp4", subtitles: "v.vtt" },
    probe: { width: 1920, height: 1080, audioCodec: "aac", subtitleCueCount: 2 },
  };
  return { dir, project, picture, voice, dropped, record };
}
const failed = sheet => sheet.checks.filter(c => !c.ok).map(c => c.label);

test("使った素材だけのクレジット文と出所表ができ、除外した素材は載らない", async t => {
  const { project, picture, voice, dropped, record } = await fixture(t);
  setAssetCredit(picture, full("写真"));
  setAssetCredit(voice, { ...full("語り"), voice: "VOICEVOX:ずんだもん" });
  setAssetCredit(dropped, full("使わない音"));
  record.excluded = [{ useId: "x", role: "effect", assetVersionId: dropped.id, state: "rejected", reason: "不採用" }];
  const sheet = publishSheet(project, record);
  assert.deepEqual(sheet.rows.map(r => r.assetVersionId), [picture.id, voice.id]);
  assert.equal(sheet.rows[0].uses.length, 2);
  assert.match(sheet.creditText, /写真 ／ 作者: 書いた人 ／ 出所: https:\/\/example\.test\/写真 ／ 利用条件: 条件A ／ 変更: なし/);
  assert.match(sheet.creditText, /合成音声\nVOICEVOX:ずんだもん/);
  assert.doesNotMatch(sheet.creditText, /使わない音/);
  assert.deepEqual(failed(sheet), ["不足"]);
  assert.equal(sheet.complete, false);
  record.excluded = [];
  assert.equal(publishSheet(project, record).complete, true);
});

test("出所の未記入・字幕なし・不足があると公開用は未完になる", async t => {
  const { project, picture, voice, record } = await fixture(t);
  setAssetCredit(picture, { title: "題名だけ" });
  setAssetCredit(voice, full("語り"));
  const page = () => publishHtml(publishSheet(project, record), { file: "a.json", record, backHref: "/" });
  let sheet = publishSheet(project, record);
  assert.deepEqual(failed(sheet), ["出所の記入"]);
  assert.match(sheet.checks.at(-1).detail, /picture\.png（作者・出所の URL・利用条件・変更の有無）/);
  assert.match(sheet.creditText, /作者: 未記入/);
  assert.match(page(), /公開用は未完/);

  setAssetCredit(picture, full("写真"));
  record.files.subtitles = null;
  assert.deepEqual(failed(publishSheet(project, record)), ["字幕"]);
  record.files.subtitles = "v.vtt";
  record.excluded = [{ useId: "m", role: "picture", assetVersionId: null, reason: "迎えの画がない" }];
  assert.deepEqual(failed(publishSheet(project, record)), ["不足"]);
  record.unspecified = [{ useId: "m", reason: "同じ箇所" }];
  assert.equal(publishSheet(project, record, { roleLabels: { picture: "画" } }).checks[4].detail, "画: 迎えの画がない");
  record.excluded = [];
  record.unspecified = [];
  assert.deepEqual(failed(publishSheet(project, record, { videoAvailable: false })), ["動画ファイル"]);
  const lost = publishSheet(project, record, { subtitlesAvailable: false });
  assert.deepEqual(failed(lost), ["字幕"]);
  assert.equal(lost.complete, false);
  assert.match(lost.checks[3].detail, /字幕ファイルがありません/);
  record.probe = { ...record.probe, width: 1280, height: 720 };
  record.usedAssets = record.usedAssets.filter(u => u.role === "picture");
  assert.deepEqual(failed(publishSheet(project, record)), ["解像度", "音声"]);
});

test("分割した語りの未記入は、同じ文を並べず件数でまとめる", async t => {
  const { dir, project, picture, record } = await fixture(t);
  setAssetCredit(picture, full("写真"));
  for (const n of [1, 2]) {
    writeFileSync(join(dir, n + ".wav"), "line" + n);
    const asset = await importAsset(project, join(dir, n + ".wav"), { kind: "audio", source: "voice.wav" });
    record.usedAssets.push({ useId: "n" + n, role: "narration", assetVersionId: asset.id, startMs: 0, endMs: 2000 });
  }
  const { detail } = publishSheet(project, record).checks.at(-1);
  assert.equal(detail, "voice.wav（題名・作者・出所の URL・利用条件・変更の有無） 3 件");
});

test("出所の無い古い保存は開け、取込の後から記入して保存できる", async t => {
  const { dir, project, picture } = await fixture(t);
  const path = join(dir, "project.json");
  saveProject(path, project);
  const old = loadProject(path);
  assert.equal("credit" in old.assetVersions[0], false);
  setAssetCredit(old.assetVersions[0], { ...full("後から"), author: "  ", unknown: "x" });
  saveProject(path, old);
  assert.deepEqual(loadProject(path).assetVersions[0].credit,
    { title: "後から", url: "https://example.test/後から", license: "条件A", changes: "なし" });
  setAssetCredit(picture, {});
  assert.equal("credit" in picture, false);
  picture.credit = { title: 1 };
  assert.throws(() => saveProject(path, project), /Invalid asset credit/);
});

test("記入内容は HTML として解釈されない", async t => {
  const { project, picture, record } = await fixture(t);
  setAssetCredit(picture, full('<script>"x"</script>'));
  const html = publishHtml(publishSheet(project, record), { file: "a.json", record, backHref: "/" });
  assert.doesNotMatch(html, /<script>/);
});
