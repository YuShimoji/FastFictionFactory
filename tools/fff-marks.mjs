// 試写の印と感想。印は書き出した動画に結び付き、別の版の動画へは移さない。
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { calculateTiming } from "./fff-timing.mjs";

export const REACTIONS = ["良い", "気になる", "うまく言えない"];
const MAX_TEXT = 5000;
// 書き出しの記録と再生側の長さは、音声の端数などで少しずれる。
const END_TOLERANCE_MS = 100;
// 後から直せるのは範囲・反応・感想・取消だけ。ほかは付けた時のまま残す。
const EDITABLE = ["startMs", "endMs", "reaction", "text", "updatedAt", "removedAt"];

const fixedPart = mark => Object.fromEntries(Object.entries(mark).filter(([key]) => !EDITABLE.includes(key)));
const check = (ok, message) => { if (!ok) throw Error(message); };
const inside = (n, output) => Number.isSafeInteger(n) && n >= 0 && n <= output.durationMs + 1000;

export function watchedAll(output, ranges = []) {
  return ranges.length === 1 && ranges[0][0] === 0 && ranges[0][1] >= output.durationMs - END_TOLERANCE_MS;
}

export function validateMarks(project) {
  if (!("marks" in project)) return;
  check(Array.isArray(project.marks), "印の記録が不正です。");
  const outputs = new Map(project.exports.map(e => [e.id, e]));
  const ids = new Set();
  for (const mark of project.marks) {
    check(typeof mark?.id === "string" && mark.id && !ids.has(mark.id), "印の番号が不正です。");
    ids.add(mark.id);
    const output = outputs.get(mark.exportId);
    check(output && output.revisionId === mark.revisionId, "印の付いた動画が見つかりません。");
    check(mark.scope === "moment" ? inside(mark.atMs, output) : mark.scope === "whole" && !("atMs" in mark),
      "印の時刻が不正です。");
    if ("startMs" in mark || "endMs" in mark) {
      check(mark.scope === "moment" && inside(mark.startMs, output) && inside(mark.endMs, output) &&
        mark.startMs < mark.endMs, "印の範囲は、始まりを終わりより前にしてください。");
    }
    check(typeof mark.text === "string" && mark.text.length <= MAX_TEXT, `感想は${MAX_TEXT}文字までです。`);
    check(mark.reaction === "" || REACTIONS.includes(mark.reaction), "反応の種類が不正です。");
  }
}

// 保存の前後で、印が消えたり、付けた時の記録が変わったりしていないこと。
export function marksPreserved(previous, next) {
  const after = new Map((next.marks ?? []).map(mark => [mark.id, mark]));
  return (previous.marks ?? []).every(mark =>
    after.has(mark.id) && isDeepStrictEqual(fixedPart(mark), fixedPart(after.get(mark.id))));
}

const nameOf = asset => String(asset?.source || asset?.original || asset?.path || asset?.id || "").split(/[\\/]/).pop();

// その時刻に、動画へ実際に入っていた素材と、欠けていた素材。
export function momentContext(project, output, atMs) {
  const { edit } = project.revisions.find(r => r.id === output.revisionId);
  const timing = calculateTiming(edit);
  const at = list => list.findLast(item => item.startMs <= atMs);
  const event = at(timing.events);
  const scene = edit.scenes.find(s => s.id === event?.sceneId);
  const assets = new Map(project.assetVersions.map(a => [a.id, a]));
  const covers = p => p.startMs <= atMs && atMs < p.endMs;

  const excluded = new Map((output.excluded ?? []).map(item => [item.useId, item]));
  // 欠けた箇所は動画の記録に時刻が無い。仮に素材があった時の配置で、どこが欠けたかを出す。
  const filled = structuredClone(edit);
  for (const use of filled.scenes.flatMap(s => s.uses)) {
    if (excluded.has(use.id)) use.assetVersionId ??= "missing";
  }
  const placed = new Map(calculateTiming(filled).placements.map(p => [p.useId, p]));
  const eventOf = new Map(edit.scenes.flatMap(s => s.uses.map(u => [u.id, u.eventId])));
  const missing = [...excluded.values()].filter(({ useId }) =>
    placed.has(useId) ? covers(placed.get(useId)) : eventOf.get(useId) === event?.eventId);

  return {
    sceneId: scene?.id ?? null, sceneTitle: scene?.title ?? "",
    eventId: event?.eventId ?? null, eventText: scene?.events.find(e => e.id === event.eventId)?.text ?? "",
    uses: (output.usedAssets ?? []).filter(covers).map(({ useId, role, assetVersionId }) =>
      ({ useId, role, assetVersionId, name: nameOf(assets.get(assetVersionId)) })),
    missing: missing.map(({ useId, role, reason }) => ({ useId, role, reason })),
  };
}

// 再生側が知らせた視聴条件のうち、決まった項目だけを残す。
function conditions(raw) {
  const input = JSON.parse(raw || "{}");
  const result = {};
  for (const key of ["subtitles", "muted"]) if (typeof input?.[key] === "boolean") result[key] = input[key];
  for (const key of ["volume", "rate", "width"]) if (Number.isFinite(input?.[key])) result[key] = input[key];
  return result;
}

export function editMarks(project, data, { now = new Date().toISOString(), id = randomUUID() } = {}) {
  const action = data.get("action");
  if (action === "mark") {
    const output = project.exports.find(e => e.id === data.get("id"));
    check(output, "試写対象が見つかりません。");
    const scope = data.get("scope") === "whole" ? "whole" : "moment";
    const atMs = Number(data.get("position"));
    check(scope === "whole" || inside(atMs, output), "印の時刻が不正です。");
    const revision = project.revisions.find(r => r.id === output.revisionId);
    const ranges = structuredClone(project.screenings?.find(w => w.id === output.id)?.ranges ?? []);
    const mark = {
      id, exportId: output.id, revisionId: output.revisionId, scope, createdAt: now,
      ...(scope === "moment" ? { atMs } : {}),
      watch: { complete: watchedAll(output, ranges), ranges },
      conditions: conditions(data.get("conditions")),
      // 制作意図の専用欄はまだ無い。作品の見せ方と版の名前・メモを、当時の手掛かりとして残す。
      intent: { presentation: project.presentation ?? "", revisionLabel: revision.label ?? "", revisionNote: revision.note ?? "" },
      context: scope === "moment" ? momentContext(project, output, atMs)
        : { missing: (output.excluded ?? []).map(({ useId, role, reason }) => ({ useId, role, reason })) },
      reaction: data.get("reaction") ?? "", text: data.get("text") ?? "",
    };
    if (scope === "whole") check(mark.text.trim() || mark.reaction, "感想か反応を入れてください。");
    project.marks = [...(project.marks ?? []), mark];
  } else {
    const mark = project.marks?.find(m => m.id === data.get("mark"));
    check(mark, "印が見つかりません。");
    if (action === "mark-remove") mark.removedAt = now;
    else if (action === "mark-restore") delete mark.removedAt;
    else if (action === "mark-edit") {
      for (const key of ["text", "reaction"]) if (data.has(key)) mark[key] = data.get(key);
      if (data.has("startMs")) {
        delete mark.startMs;
        delete mark.endMs;
        if (data.get("startMs") !== "") {
          mark.startMs = Number(data.get("startMs"));
          mark.endMs = Number(data.get("endMs"));
        }
      }
      mark.updatedAt = now;
    } else throw Error("印の操作が不正です。");
  }
  validateMarks(project);
}
