import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { importAsset, reviewAsset } from "../tools/fff-assets.mjs";
import {
  buildWebVtt,
  exportDraft,
  exportRevision,
  formatVttTimestamp,
  probeMedia,
} from "../tools/fff-export.mjs";
import { createProject, fixRevision, loadProject, saveProject } from "../tools/fff-project.mjs";

const MATERIALS_DIR = process.env.FFF_MATERIALS_DIR ?? "D:\\AI-Runs\\FastFictionFactory\\materials";
const VOICE_SAMPLE = process.env.FFF_VOICE_SAMPLE ?? "D:\\AI-Runs\\FastFictionFactory\\voice-review\\audio\\aivis-aida-1-ji.wav";

const PEBBLES = join(MATERIALS_DIR, "Stream_with_pebbles.jpg");
const SUNSET = join(MATERIALS_DIR, "Sunset_from_Mount_Yakushi.jpg");
const MILKY_WAY = join(MATERIALS_DIR, "Niigata-Snowy_mountain_and_spring_Milky_Way_-_Flickr_-_Japanese_beauty.jpg");
const WATER_VIDEO = join(MATERIALS_DIR, "Stream_of_water_by_Barnes_Creek.webm");
const GRAVEL = join(MATERIALS_DIR, "Walkingongravel.ogg");
const BROOK = join(MATERIALS_DIR, "Brook_sound.ogg");
const FLUTE = join(MATERIALS_DIR, "Flute.ogg");

const HAVE_MATERIALS = [PEBBLES, SUNSET, MILKY_WAY, WATER_VIDEO, GRAVEL, BROOK, FLUTE, VOICE_SAMPLE]
  .every(p => fs.existsSync(p));

const MEDIA_SKIP = HAVE_MATERIALS ? false : `Real media fixtures not found under ${MATERIALS_DIR}`;

function makeTempDir(prefix = "fff-export-") {
  return fs.mkdtempSync(join(tmpdir(), prefix));
}

function writeTextFixture(dir, name, text) {
  const filePath = join(dir, name);
  fs.writeFileSync(filePath, text, "utf8");
  return filePath;
}

async function addAndAccept(project, filePath, { kind, source, purpose, useId, terms = "技術検証のみ・採否未決定" }) {
  const asset = await importAsset(project, filePath, { kind, source });
  reviewAsset(asset, { purpose, useId, terms, confirmed: true, decision: "accepted" });
  return asset;
}

function decodeMonoPcm(filePath) {
  const res = spawnSync(
    "ffmpeg",
    ["-v", "error", "-i", filePath, "-vn", "-ar", "48000", "-ac", "1", "-f", "s16le", "-"],
    { windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
  );
  assert.equal(res.status, 0, res.stderr?.toString("utf8"));
  return res.stdout;
}

function findVisualCutFrame(filePath, { width = 64, height = 36, minMeanDiff = 10 } = {}) {
  const res = spawnSync(
    "ffmpeg",
    ["-v", "error", "-i", filePath, "-an", "-vf", `scale=${width}:${height},format=gray`, "-f", "rawvideo", "-"],
    { windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
  );
  assert.equal(res.status, 0, res.stderr?.toString("utf8"));
  const frameSize = width * height;
  const frameCount = Math.floor(res.stdout.length / frameSize);
  const first = res.stdout.subarray(0, frameSize);
  for (let i = 1; i < frameCount; i++) {
    const cur = res.stdout.subarray(i * frameSize, (i + 1) * frameSize);
    let diff = 0;
    for (let j = 0; j < frameSize; j++) diff += Math.abs(cur[j] - first[j]);
    if (diff / frameSize >= minMeanDiff) return { cutFrame: i, frameCount, meanDiff: diff / frameSize };
  }
  return { cutFrame: -1, frameCount, meanDiff: 0 };
}

function findAudioOnsetMs(filePath, { sampleRate = 48000, threshold = 200 } = {}) {
  const pcm = decodeMonoPcm(filePath);
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    if (Math.abs(pcm.readInt16LE(i)) >= threshold) {
      return (i / 2 / sampleRate) * 1000;
    }
  }
  return -1;
}

function snapshotFiles(paths) {
  return Object.fromEntries(paths.map(p => [p, fs.existsSync(p) ? fs.readFileSync(p) : null]));
}

function assertSnapshotEqual(actual, expected) {
  assert.deepEqual(Object.keys(actual), Object.keys(expected));
  for (const key of Object.keys(expected)) {
    if (expected[key] === null) assert.equal(actual[key], null, key);
    else assert.deepEqual(actual[key], expected[key], key);
  }
}

function listTempEntries(dir) {
  return fs.readdirSync(dir).filter(name => name.startsWith(".tmp-"));
}

test("formatVttTimestamp and buildWebVtt format ordered UTF-8 cues", () => {
  assert.equal(formatVttTimestamp(0), "00:00:00.000");
  assert.equal(formatVttTimestamp(3_723_456), "01:02:03.456");
  const vtt = buildWebVtt([
    { useId: "s2", startMs: 2000, endMs: 4125, text: "\uFEFF二つ目\r\n改行あり" },
    { useId: "s1", startMs: 0, endMs: 2000, text: "一つ目" },
  ]);
  assert.equal(
    vtt,
    "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n一つ目\n\n00:00:02.000 --> 00:00:04.125\n二つ目\n改行あり\n",
  );
  assert.throws(() => buildWebVtt([{ useId: "bad", startMs: 1000, endMs: 1000, text: "x" }]), /interval/);
});

test("short MP4 preview: narration + pictures + effect + subtitle + missing exclusion", { skip: MEDIA_SKIP }, async () => {
  const dir = makeTempDir();
  const outDir = join(dir, "out");
  const project = createProject("p-short", "短尺検証");
  const purpose = "試写";

  const sub1File = writeTextFixture(dir, "sub1.txt", "帰り道、二人は泉を見つけた。");
  const sub2File = writeTextFixture(dir, "sub2.txt", "夕暮れの坂を歩き続けた。");

  // Voice sample is an un-adopted candidate used solely for technical sync/duration verification.
  const voice = await addAndAccept(project, VOICE_SAMPLE, { kind: "audio", source: "voice-review candidate (un-adopted tech test)", purpose, useId: "narr1" });
  const gravel = await addAndAccept(project, GRAVEL, { kind: "audio", source: "Commons Walkingongravel.ogg", purpose, useId: "fx1" });
  const pic1 = await addAndAccept(project, PEBBLES, { kind: "image", source: "Commons Stream_with_pebbles.jpg", purpose, useId: "pic1" });
  const pic2 = await addAndAccept(project, SUNSET, { kind: "image", source: "Commons Sunset_from_Mount_Yakushi.jpg", purpose, useId: "pic2" });
  const sub1 = await addAndAccept(project, sub1File, { kind: "text", source: "tech test cue", purpose, useId: "sub1" });
  const sub2 = await addAndAccept(project, sub2File, { kind: "text", source: "tech test cue", purpose, useId: "sub2" });

  project.draft.scenes.push(
    {
      id: "s1",
      title: "泉",
      events: [{ id: "e1", text: "泉の発見" }],
      uses: [
        { id: "narr1", eventId: "e1", role: "narration", assetVersionId: voice.id, inMs: 0, outMs: 2000 },
        { id: "pic1", eventId: "e1", role: "picture", assetVersionId: pic1.id },
        { id: "sub1", eventId: "e1", role: "subtitle", assetVersionId: sub1.id },
        { id: "missing-fx", eventId: "e1", role: "effect", assetVersionId: null, missing: "水音未着", durationMs: 500 },
      ],
    },
    {
      id: "s2",
      title: "夕景",
      events: [{ id: "e2", text: "坂道", durationMs: 2000 }],
      uses: [
        { id: "pic2", eventId: "e2", role: "picture", assetVersionId: pic2.id, crop: { x: 400, y: 200, width: 3200, height: 1800 } },
        { id: "fx1", eventId: "e2", role: "effect", assetVersionId: gravel.id, inMs: 0, outMs: 1800 },
        { id: "sub2", eventId: "e2", role: "subtitle", assetVersionId: sub2.id },
      ],
    },
  );

  fixRevision(project, "r1");
  const result = await exportRevision(project, "r1", {
    outputDir: outDir,
    mode: "preview",
    name: "short-preview",
    settings: { width: 640, height: 360, fps: 25, sampleRate: 48000, channels: 2 },
    record: true,
  });

  assert.equal(result.probe.hasVideo, true);
  assert.equal(result.probe.hasAudio, true);
  assert.equal(result.probe.hasUsableAudio, true);
  assert.equal(result.durationMs, 4000);
  assert.ok(result.probe.videoAudioDeltaMs <= result.probe.frameDurationMs);
  assert.ok(result.probe.videoTargetDeltaMs <= result.probe.frameDurationMs);
  assert.ok(result.probe.audioTargetDeltaMs <= result.probe.frameDurationMs);
  assert.equal(result.probe.nbReadFrames, 100);
  assert.equal(result.probe.subtitleCueCount, 2);
  assert.equal(result.excluded.length, 1);
  assert.deepEqual(result.excluded[0], {
    useId: "missing-fx",
    role: "effect",
    assetVersionId: null,
    state: "missing",
    reason: "水音未着",
  });
  assert.equal(listTempEntries(outDir).length, 0);

  const vtt = fs.readFileSync(result.files.subtitles, "utf8");
  assert.match(vtt, /00:00:00\.000 --> 00:00:02\.000\n帰り道、二人は泉を見つけた。/);
  assert.match(vtt, /00:00:02\.000 --> 00:00:04\.000\n夕暮れの坂を歩き続けた。/);

  // Visual cut must land right at frame 50 (2.000s at 25fps).
  const cut = findVisualCutFrame(result.files.video);
  assert.equal(cut.frameCount, 100);
  assert.equal(cut.cutFrame, 50);

  // Saved project JSON round-trip preserves export metadata.
  const projectFile = join(dir, "work.json");
  saveProject(projectFile, project);
  const loaded = loadProject(projectFile);
  assert.equal(loaded.exports.length, 1);
  assert.equal(loaded.exports[0].revisionId, "r1");
  assert.equal(loaded.exports[0].excluded[0].useId, "missing-fx");
  assert.deepEqual(JSON.parse(fs.readFileSync(result.files.manifest, "utf8")), result);

  // Final export must be blocked while missing-fx remains.
  const before = snapshotFiles([result.files.video, result.files.subtitles, result.files.manifest]);
  await assert.rejects(
    exportRevision(project, "r1", {
      outputDir: outDir,
      mode: "final",
      name: "short-preview",
      settings: { width: 640, height: 360, fps: 25 },
    }),
    err => err.code === "FFF_EXPORT_BLOCKED" && err.details.excluded.some(e => e.useId === "missing-fx"),
  );
  assertSnapshotEqual(snapshotFiles([result.files.video, result.files.subtitles, result.files.manifest]), before);
});

test("long MP4 final: picture + trimmed video + narration + brook + flute (data stream ignored) + pause + subtitles", { skip: MEDIA_SKIP }, async () => {
  const dir = makeTempDir();
  const outDir = join(dir, "out");
  const project = createProject("p-long", "長尺検証");
  const purpose = "完成";

  const sub1File = writeTextFixture(dir, "l1.txt", "夜空の向こうに笛の音が響いた。");
  const sub2File = writeTextFixture(dir, "l2.txt", "冷たい流れが小石を洗っている。");

  const voice = await addAndAccept(project, VOICE_SAMPLE, { kind: "audio", source: "voice-review candidate (un-adopted tech test)", purpose, useId: "narr-long" });
  const brook = await addAndAccept(project, BROOK, { kind: "audio", source: "Commons Brook_sound.ogg", purpose, useId: "fx-brook" });
  const flute = await addAndAccept(project, FLUTE, { kind: "audio", source: "Commons Flute.ogg", purpose, useId: "fx-flute" });
  const milky = await addAndAccept(project, MILKY_WAY, { kind: "image", source: "Commons Niigata Milky Way", purpose, useId: "pic-sky" });
  const water = await addAndAccept(project, WATER_VIDEO, { kind: "video", source: "Commons Barnes Creek webm", purpose, useId: "vid-water" });
  const pebbles = await addAndAccept(project, PEBBLES, { kind: "image", source: "Commons Stream_with_pebbles.jpg", purpose, useId: "pic-end" });
  const sub1 = await addAndAccept(project, sub1File, { kind: "text", source: "tech test cue", purpose, useId: "sub-l1" });
  const sub2 = await addAndAccept(project, sub2File, { kind: "text", source: "tech test cue", purpose, useId: "sub-l2" });

  project.draft.scenes.push(
    {
      id: "l1",
      title: "夜空",
      events: [{ id: "le1", text: "冒頭" }],
      uses: [
        { id: "narr-long", eventId: "le1", role: "narration", assetVersionId: voice.id, inMs: 0, outMs: 3000 },
        { id: "pic-sky", eventId: "le1", role: "picture", assetVersionId: milky.id },
        { id: "sub-l1", eventId: "le1", role: "subtitle", assetVersionId: sub1.id },
      ],
    },
    {
      id: "l2",
      title: "流水",
      events: [{ id: "le2", text: "流れ", durationMs: 3200 }],
      uses: [
        { id: "vid-water", eventId: "le2", role: "video", assetVersionId: water.id, inMs: 2000, outMs: 5200 },
        { id: "fx-brook", eventId: "le2", role: "effect", assetVersionId: brook.id, inMs: 0, outMs: 3200 },
        { id: "sub-l2", eventId: "le2", role: "subtitle", assetVersionId: sub2.id },
      ],
    },
    {
      id: "l3",
      title: "余韻",
      events: [{ id: "le3", text: "笛", durationMs: 1500, fixedPauseMs: 500 }],
      uses: [
        { id: "pic-end", eventId: "le3", role: "picture", assetVersionId: pebbles.id },
        { id: "fx-flute", eventId: "le3", role: "effect", assetVersionId: flute.id, inMs: 0, outMs: 1500 },
      ],
    },
  );

  fixRevision(project, "r-final");
  const result = await exportRevision(project, "r-final", {
    outputDir: outDir,
    mode: "final",
    name: "long-final",
    settings: { width: 640, height: 360, fps: 30, sampleRate: 48000, channels: 2 },
    record: true,
  });

  assert.equal(result.mode, "final");
  assert.equal(result.durationMs, 8200);
  assert.equal(result.excluded.length, 0);
  assert.equal(result.probe.hasVideo, true);
  assert.equal(result.probe.hasAudio, true);
  assert.equal(result.probe.nbReadFrames, 246);
  assert.equal(result.probe.subtitleCueCount, 2);
  assert.ok(result.probe.videoAudioDeltaMs <= result.probe.frameDurationMs);
  assert.ok(result.probe.videoTargetDeltaMs <= result.probe.frameDurationMs);
  assert.ok(result.probe.audioTargetDeltaMs <= result.probe.frameDurationMs);
  assert.equal(result.usedAssets.length, 8);
  assert.equal(listTempEntries(outDir).length, 0);

  // Confirm live ffprobe on the promoted file agrees with the manifest.
  const live = await probeMedia(result.files.video, { countFrames: true });
  assert.equal(live.video.nbReadFrames, 246);
  assert.equal(live.audio.sampleRate, 48000);
  assert.equal(live.audio.channels, 2);

  // Cut from milky way to Barnes Creek video happens at 3.000s (frame 90 at 30fps).
  const cut = findVisualCutFrame(result.files.video);
  assert.equal(cut.frameCount, 246);
  assert.equal(cut.cutFrame, 90);
  // Confirm audio is present right near 0ms (narration starts at 0).
  const onsetMs = findAudioOnsetMs(result.files.video);
  assert.ok(onsetMs >= 0 && onsetMs < 500, `Expected narration onset near 0ms, got ${onsetMs}ms`);
});

test("MKV lossless exact audio-video sync at two durations", { skip: MEDIA_SKIP }, async () => {
  const dir = makeTempDir();
  const outDir = join(dir, "out");
  const refPcm = decodeMonoPcm(GRAVEL).subarray(0, 48000 * 2 * 1); // first 1.0s

  for (const [label, holdMs, expectedCutFrame, expectedFrames] of [
    ["sync-short", 1600, 40, 100],
    ["sync-long", 3080, 77, 137],
  ]) {
    const project = createProject(`p-${label}`, label);
    const purpose = "試写";
    const pic1 = await addAndAccept(project, PEBBLES, { kind: "image", source: "Commons", purpose, useId: "p1" });
    const pic2 = await addAndAccept(project, SUNSET, { kind: "image", source: "Commons", purpose, useId: "p2" });
    const fx = await addAndAccept(project, GRAVEL, { kind: "audio", source: "Commons", purpose, useId: "fx" });

    project.draft.scenes.push(
      {
        id: "a",
        title: "前",
        events: [{ id: "ea", text: "前", durationMs: holdMs }],
        uses: [{ id: "p1", eventId: "ea", role: "picture", assetVersionId: pic1.id }],
      },
      {
        id: "b",
        title: "後",
        events: [{ id: "eb", text: "後", durationMs: 2400 }],
        uses: [
          { id: "p2", eventId: "eb", role: "picture", assetVersionId: pic2.id },
          { id: "fx", eventId: "eb", role: "effect", assetVersionId: fx.id, inMs: 0, outMs: 1800 },
        ],
      },
    );

    fixRevision(project, "r1");
    const result = await exportRevision(project, "r1", {
      outputDir: outDir,
      mode: "preview",
      name: label,
      settings: { width: 640, height: 360, fps: 25, sampleRate: 48000, channels: 1, format: "mkv" },
    });

    assert.equal(result.probe.nbReadFrames, expectedFrames);
    assert.ok(result.probe.videoAudioDeltaMs <= result.probe.frameDurationMs);

    const cut = findVisualCutFrame(result.files.video);
    assert.equal(cut.frameCount, expectedFrames);
    assert.equal(cut.cutFrame, expectedCutFrame);

    const outPcm = decodeMonoPcm(result.files.video);
    const onsetByte = outPcm.indexOf(refPcm);
    assert.equal(onsetByte, holdMs * 48 * 2);
    assert.equal(outPcm.subarray(0, onsetByte).some(b => b !== 0), false);
  }
});

test("excluded asset states (missing, unconfirmed, rejected, different-content, shortage) block final mode", { skip: MEDIA_SKIP }, async () => {
  const dir = makeTempDir();
  const outDir = join(dir, "out");
  const project = createProject("p-states", "状態検証");
  const purpose = "試写";

  const subOkFile = writeTextFixture(dir, "ok.txt", "使える字幕");
  const changedFile = writeTextFixture(dir, "changed.txt", "元の内容");
  const pic = await addAndAccept(project, PEBBLES, { kind: "image", source: "Commons", purpose, useId: "pic-ok" });
  const unconfirmed = await importAsset(project, BROOK, { kind: "audio", source: "Commons" });
  const rejected = await importAsset(project, FLUTE, { kind: "audio", source: "Commons" });
  reviewAsset(rejected, { purpose, useId: "fx-rej", terms: "内部のみ", confirmed: true, decision: "rejected" });
  const changed = await addAndAccept(project, changedFile, { kind: "text", source: "local", purpose, useId: "sub-chg" });
  fs.writeFileSync(changedFile, "差し替え後の別内容", "utf8");
  const subOk = await addAndAccept(project, subOkFile, { kind: "text", source: "local", purpose, useId: "sub-ok" });
  const shortVid = await addAndAccept(project, WATER_VIDEO, { kind: "video", source: "Commons", purpose, useId: "vid-short" });

  project.draft.scenes.push(
    {
      id: "s1",
      title: "混在",
      events: [{ id: "e1", text: "混在", durationMs: 2500 }],
      uses: [
        { id: "pic-ok", eventId: "e1", role: "picture", assetVersionId: pic.id },
        { id: "sub-ok", eventId: "e1", role: "subtitle", assetVersionId: subOk.id },
        { id: "fx-miss", eventId: "e1", role: "effect", assetVersionId: null, missing: "未着音", durationMs: 500 },
        { id: "fx-unc", eventId: "e1", role: "effect", assetVersionId: unconfirmed.id, durationMs: 500 },
        { id: "fx-rej", eventId: "e1", role: "effect", assetVersionId: rejected.id, durationMs: 500 },
        { id: "sub-chg", eventId: "e1", role: "subtitle", assetVersionId: changed.id },
      ],
    },
    {
      id: "s2",
      title: "尺不足動画",
      events: [{ id: "e2", text: "短動画", durationMs: 2500 }],
      uses: [
        { id: "vid-short", eventId: "e2", role: "video", assetVersionId: shortVid.id, inMs: 0, outMs: 1200 },
      ],
    },
  );

  fixRevision(project, "r1");
  const preview = await exportRevision(project, "r1", {
    outputDir: outDir,
    mode: "preview",
    name: "states-preview",
    settings: { width: 640, height: 360, fps: 25 },
  });

  const byUse = new Map(preview.excluded.map(item => [item.useId, item]));
  assert.equal(byUse.get("fx-miss")?.state, "missing");
  assert.equal(byUse.get("fx-unc")?.state, "terms-unconfirmed");
  assert.equal(byUse.get("fx-rej")?.state, "rejected");
  assert.equal(byUse.get("sub-chg")?.state, "different-content");
  assert.equal(byUse.get("vid-short")?.state, "shortage");
  assert.equal(byUse.get("vid-short")?.shortageMs, 1300);
  assert.equal(preview.probe.subtitleCueCount, 1);

  await assert.rejects(
    exportRevision(project, "r1", {
      outputDir: outDir,
      mode: "final",
      purpose: "試写",
      name: "states-final",
      settings: { width: 640, height: 360, fps: 25 },
    }),
    err => err.code === "FFF_EXPORT_BLOCKED" && err.details.excluded.length === 5,
  );
  assert.equal(fs.existsSync(join(outDir, "states-final.mp4")), false);
});

test("abort and promotion failure preserve the previous successful export and clean up staging", { skip: MEDIA_SKIP }, async t => {
  const dir = makeTempDir();
  const outDir = join(dir, "out");
  const project = createProject("p-recover", "復旧検証");
  const purpose = "試写";

  const subFile = writeTextFixture(dir, "sub.txt", "成功版の字幕");
  const pic1 = await addAndAccept(project, PEBBLES, { kind: "image", source: "Commons", purpose, useId: "p1" });
  const pic2 = await addAndAccept(project, SUNSET, { kind: "image", source: "Commons", purpose, useId: "p2" });
  const fx = await addAndAccept(project, GRAVEL, { kind: "audio", source: "Commons", purpose, useId: "fx" });
  const sub = await addAndAccept(project, subFile, { kind: "text", source: "local", purpose, useId: "s1" });

  project.draft.scenes.push({
    id: "scene",
    title: "成功",
    events: [{ id: "ev", text: "成功", durationMs: 2000 }],
    uses: [
      { id: "p1", eventId: "ev", role: "picture", assetVersionId: pic1.id },
      { id: "fx", eventId: "ev", role: "effect", assetVersionId: fx.id, inMs: 0, outMs: 1500 },
      { id: "s1", eventId: "ev", role: "subtitle", assetVersionId: sub.id },
    ],
  });
  fixRevision(project, "r1");

  const good = await exportRevision(project, "r1", {
    outputDir: outDir,
    mode: "preview",
    name: "stable",
    settings: { width: 640, height: 360, fps: 25 },
    record: true,
  });
  const tracked = [good.files.video, good.files.subtitles, good.files.manifest];
  const before = snapshotFiles(tracked);

  // Build a second revision without subtitles to also verify rollback when removing stale VTT.
  project.draft.scenes[0].uses = [
    { id: "p2", eventId: "ev", role: "picture", assetVersionId: pic2.id },
  ];
  reviewAsset(pic2, { purpose, useId: "p2", terms: "技術検証のみ", confirmed: true, decision: "accepted" });
  fixRevision(project, "r2");

  // 1) Mid-export cancellation via AbortController.
  const controller = new AbortController();
  const exportPromise = exportRevision(project, "r2", {
    outputDir: outDir,
    mode: "preview",
    name: "stable",
    settings: { width: 640, height: 360, fps: 25 },
    signal: controller.signal,
    record: true,
  });
  setTimeout(() => controller.abort(new Error("manual cancel")), 20);
  await assert.rejects(exportPromise, err => err.name === "AbortError");
  assertSnapshotEqual(snapshotFiles(tracked), before);
  assert.equal(listTempEntries(outDir).length, 0);
  assert.equal(project.exports.length, 1);

  // 2) Simulated rename failure mid-promotion rolls back all replaced files and stale VTT removal.
  const realRename = fs.renameSync;
  let promoteCalls = 0;
  t.mock.method(fs, "renameSync", (src, dest) => {
    if (!String(dest).includes("backup")) {
      promoteCalls += 1;
      if (promoteCalls === 2) throw new Error("Simulated promotion failure");
    }
    return realRename(src, dest);
  });

  await assert.rejects(
    exportRevision(project, "r2", {
      outputDir: outDir,
      mode: "preview",
      name: "stable",
      settings: { width: 640, height: 360, fps: 25 },
      record: true,
    }),
    /Simulated promotion failure/,
  );
  assertSnapshotEqual(snapshotFiles(tracked), before);
  assert.equal(listTempEntries(outDir).length, 0);
  assert.equal(project.exports.length, 1);

  // 3) After restoring renameSync, r2 succeeds and removes stale .vtt cleanly.
  t.mock.restoreAll();
  const updated = await exportRevision(project, "r2", {
    outputDir: outDir,
    mode: "preview",
    name: "stable",
    settings: { width: 640, height: 360, fps: 25 },
    record: true,
  });
  assert.equal(updated.files.subtitles, null);
  assert.equal(fs.existsSync(good.files.subtitles), false);
  assert.equal(project.exports.length, 2);
});

test("preview refuses to synthesize a fake empty video when nothing is usable", () => {
  const dir = makeTempDir();
  const outDir = join(dir, "out");
  const project = createProject("p-empty", "空検証");
  project.draft.scenes.push({
    id: "s",
    title: "空",
    events: [{ id: "e", text: "空", durationMs: 1000 }],
    uses: [{ id: "missing", eventId: "e", role: "picture", assetVersionId: null, missing: "未着" }],
  });
  fixRevision(project, "r1");
  return assert.rejects(
    exportRevision(project, "r1", { outputDir: outDir, mode: "preview", name: "empty" }),
    /出力できる素材がありません/,
  );
});

test("exportDraft は書き出し時に作業案を固定版として保存し、同一内容は再利用する", async () => {
  const dir = makeTempDir();
  const outDir = join(dir, "out");
  const imgPath = join(dir, "frame.png");
  const gen = spawnSync(
    "ffmpeg",
    ["-y", "-f", "lavfi", "-i", "color=c=#335577:s=320x180:d=1", "-frames:v", "1", imgPath],
    { windowsHide: true },
  );
  assert.equal(gen.status, 0);

  const project = createProject("p-export-draft", "自動固定検証");
  const img = await importAsset(project, imgPath, { kind: "image", source: "test-frame" });
  reviewAsset(img, { purpose: "試写", useId: "pic1", terms: "ローカル検証用", confirmed: true, decision: "accepted" });
  project.draft.scenes.push({
    id: "s1",
    title: "一場面",
    events: [{ id: "e1", text: "導入", durationMs: 1000 }],
    uses: [{ id: "pic1", eventId: "e1", role: "picture", assetVersionId: img.id }],
  });

  const first = await exportDraft(project, {
    outputDir: outDir,
    mode: "preview",
    name: "draft-out-1",
    settings: { width: 320, height: 180, fps: 10 },
    record: true,
  });
  assert.equal(first.revisionCreated, true);
  assert.equal(project.revisions.length, 1);
  assert.equal(project.revisions[0].reason, "export");
  assert.equal(first.exportRecord.revisionId, first.revisionId);
  assert.equal(project.exports.length, 1);

  // Exporting again without draft edits reuses the fixed revision.
  const second = await exportDraft(project, {
    outputDir: outDir,
    mode: "preview",
    name: "draft-out-2",
    settings: { width: 320, height: 180, fps: 10 },
    record: true,
  });
  assert.equal(second.revisionCreated, false);
  assert.equal(second.revisionId, first.revisionId);
  assert.equal(project.revisions.length, 1);
  assert.equal(project.exports.length, 2);

  // Changing the draft creates a new fixed revision without modifying the first.
  project.draft.scenes[0].events[0].text = "改訂後";
  const third = await exportDraft(project, {
    outputDir: outDir,
    mode: "preview",
    name: "draft-out-3",
    settings: { width: 320, height: 180, fps: 10 },
    record: true,
  });
  assert.equal(third.revisionCreated, true);
  assert.notEqual(third.revisionId, first.revisionId);
  assert.equal(project.revisions.length, 2);
  assert.equal(project.revisions[0].edit.scenes[0].events[0].text, "導入");
  assert.equal(project.revisions[1].edit.scenes[0].events[0].text, "改訂後");
});

test("長い静止画をつないでも、狙いのコマ数から1コマもずれない", async () => {
  const dir = makeTempDir();
  const project = createProject("stills", "静止画の連結");
  const lengths = [109483, 299410, 90714, 90052, 39306, 39479];
  for (const [i, durationMs] of lengths.entries()) {
    const png = join(dir, `${i}.png`);
    const res = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=c=0x${i}0${i}0${i}0:s=32x18`, "-frames:v", "1", png]);
    assert.equal(res.status, 0, res.stderr?.toString("utf8"));
    const useId = `u${i}`;
    const asset = await addAndAccept(project, png, { kind: "image", source: "試験用の色", purpose: "試写", useId });
    project.draft.scenes.push({ id: `s${i}`, title: `${i}`, events: [{ id: `e${i}`, text: "静止画", durationMs }],
      uses: [{ id: useId, eventId: `e${i}`, role: "picture", assetVersionId: asset.id }] });
  }
  fixRevision(project, "r1");
  const { probe } = await exportRevision(project, "r1", { outputDir: dir, settings: { width: 32, height: 18 } });
  assert.equal(probe.nbReadFrames, Math.round(lengths.reduce((a, b) => a + b) * 30 / 1000));
});
