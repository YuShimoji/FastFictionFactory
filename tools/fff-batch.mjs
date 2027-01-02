import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { importAsset, reviewAsset } from "./fff-assets.mjs";

const MAX_ITEMS = 500;
const stem = name => name.slice(0, name.length - extname(name).length).normalize("NFC").toLowerCase();
const byName = new Intl.Collator("ja", { numeric: true });
const clean = text => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();

// Pair recordings with their words before anything is saved. Either one line per
// recording in file-name order (2 before 10), or one same-named .txt per recording.
// Never guess: any leftover on either side is an error, not a partial import.
export function pairNarration({ audioNames, lines = "", texts = [] }) {
  const audio = [...audioNames].sort(byName.compare);
  const spoken = clean(lines).split("\n").map(line => line.trim()).filter(Boolean);
  const errors = [];
  if (!audio.length) errors.push("音声ファイルを選んでください。");
  if (audio.length > MAX_ITEMS) errors.push(`一度に取り込めるのは${MAX_ITEMS}件までです。`);
  const stems = new Map();
  for (const name of audio) {
    if (stems.has(stem(name))) errors.push(`同じ名前の音声が重なっています: ${stems.get(stem(name))} と ${name}`);
    stems.set(stem(name), name);
  }
  if (texts.length && spoken.length) {
    errors.push("本文は、貼り付けか txt ファイルのどちらか一方にしてください。");
  } else if (texts.length) {
    const words = new Map();
    for (const { name, text } of texts) {
      if (words.has(stem(name))) errors.push(`同じ名前の txt が重なっています: ${name}`);
      words.set(stem(name), clean(text));
      if (!stems.has(stem(name))) errors.push(`音声が無い txt: ${name}`);
      else if (!clean(text)) errors.push(`本文が空の txt: ${name}`);
    }
    for (const name of audio) if (!words.has(stem(name))) errors.push(`同じ名前の txt が無い音声: ${name}`);
    return { rows: audio.map(name => ({ name, text: words.get(stem(name)) ?? "" })), errors };
  } else if (spoken.length !== audio.length) {
    errors.push(`音声は${audio.length}件、本文は${spoken.length}行です。件数を合わせてください。`);
  }
  const rows = Array.from({ length: Math.max(audio.length, spoken.length) }, (_, i) =>
    ({ name: audio[i] ?? "", text: spoken[i] ?? "" }));
  return { rows, errors };
}

// files: Map of name -> bytes. The project passed in is only read; the returned
// function applies the finished batch to the newest save in one synchronous step.
export async function prepareNarration(project, {
  sceneId, rows, files, source, terms = "", pauseMs, storeDir, tmpDir, measure,
}) {
  if (!source.trim()) throw new RangeError("音声の出所（声の名前・録音した人など）を入力してください。");
  // Import into a scratch list so a failure halfway leaves the project untouched.
  const scratch = { assetVersions: structuredClone(project.assetVersions) };
  const work = join(tmpDir, randomUUID());
  await mkdir(work, { recursive: true });
  const items = [];
  try {
    for (const [i, { name, text }] of rows.entries()) {
      const wav = join(work, i + extname(name).replace(/[^a-zA-Z0-9.]/g, "").slice(0, 12));
      const txt = join(work, i + ".txt");
      await writeFile(wav, files.get(name));
      await writeFile(txt, text, "utf8");
      const durationMs = await measure(wav);
      if (!durationMs) throw new RangeError(`音声として読めません: ${name}`);
      let voice, caption;
      try {
        voice = await importAsset(scratch, wav, { kind: "audio", source, storeDir });
        caption = await importAsset(scratch, txt, { kind: "text", source, storeDir });
      } catch (error) {
        if (/Conflicting kind or source/.test(error.message)) {
          throw new RangeError(`同じ内容が別の出所で取り込み済みです: ${name}`);
        }
        if (/non-empty file/.test(error.message)) throw new RangeError(`空のファイルです: ${name}`);
        throw error;
      }
      items.push({ text, durationMs, voice, caption });
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }

  return latest => {
    const scene = latest.draft.scenes.find(s => s.id === sceneId);
    if (!scene) throw new RangeError("場面が見つかりません。");
    const merge = asset => {
      const existing = latest.assetVersions.find(a => a.id === asset.id);
      if (!existing) latest.assetVersions.push(asset);
      return existing ?? asset;
    };
    for (const item of items) {
      const event = { id: "e-" + randomUUID().slice(0, 8), text: item.text };
      if (pauseMs) event.fixedPauseMs = pauseMs;
      scene.events.push(event);
      for (const [role, asset] of [["narration", merge(item.voice)], ["subtitle", merge(item.caption)]]) {
        const use = { id: "u-" + randomUUID().slice(0, 8), eventId: event.id, role, assetVersionId: asset.id };
        if (role === "narration") use.durationMs = item.durationMs;
        scene.uses.push(use);
        if (terms.trim()) {
          reviewAsset(asset, { useId: use.id, purpose: "試写", confirmed: true, terms: terms.trim(), decision: "accepted" });
        }
      }
    }
    return items.length;
  };
}
