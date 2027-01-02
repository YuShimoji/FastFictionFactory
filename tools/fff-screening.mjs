import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { reviewAsset } from "./fff-assets.mjs";
import { exportRevision } from "./fff-export.mjs";
import { editMarks, watchedAll } from "./fff-marks.mjs";
import { fixRevision, loadProject, recordExport, saveProject } from "./fff-project.mjs";

const active = new Map();

function start(path, project, data) {
  if (active.has(path)) return [];
  const confirmed = [];
  const requested = data.get("revision");
  let revision = project.revisions.find(r => r.id === requested);
  if (requested && !revision) throw Error("固定版が見つかりません。");
  const edit = revision?.edit ?? project.draft;
  for (const raw of data.getAll("confirm")) {
    const [useId, assetId, terms] = JSON.parse(raw);
    const asset = project.assetVersions.find(a => a.id === assetId);
    if (!asset || !edit.scenes.some(s => s.uses.some(u => u.id === useId && u.assetVersionId === assetId))) {
      throw Error("素材の割り当てが変わりました。再読み込みしてください。");
    }
    if (!terms.trim()) throw Error("確認した利用条件を入力してください。");
    reviewAsset(asset, { useId, purpose: "試写", confirmed: true, terms, decision: "accepted" });
    confirmed.push(useId);
  }
  if (!revision) {
    const last = project.revisions.at(-1);
    revision = last && isDeepStrictEqual(last.edit, edit) ? last :
      fixRevision(project, "r" + (project.revisions.length + 1) + "-" + randomUUID().slice(0, 6),
        { reason: "export", label: "試写出力時", createdAt: new Date().toISOString() });
  }
  const id = randomUUID();
  project.screeningJob = { id, revisionId: revision.id, state: "running" };
  saveProject(path, project);
  const job = { controller: new AbortController(), stage: "素材を確認中" };
  active.set(path, job);
  // The exporter owns the start snapshot. Merge only its result into the newest save.
  const finish = (state, message, output) => {
    const latest = loadProject(path);
    if (latest.screeningJob?.id !== id) return;
    if (output) recordExport(latest, output);
    latest.screeningJob = { id, revisionId: revision.id, state, message };
    saveProject(path, latest);
  };
  exportRevision(project, revision.id, {
    outputDir: join(dirname(path), "_exports"), exportId: id, name: id,
    signal: job.controller.signal, onStage: stage => { job.stage = stage; },
  }).then(output => finish("success", "書き出し成功", output))
    .catch(error => job.controller.signal.aborted
      ? finish("cancelled", "書き出し中断")
      : finish("failed", "書き出し失敗 ・ " + error.message.slice(0, 400)))
    .catch(error => console.error("試写結果の保存失敗", error))
    .finally(() => active.delete(path));
  return confirmed;
}

function remember(project, data) {
  const output = project.exports.find(e => e.id === data.get("id"));
  if (!output) throw Error("試写対象が見つかりません。");
  const position = Number(data.get("position"));
  const valid = n => Number.isSafeInteger(n) && n >= 0 && n <= output.durationMs + 1000;
  const ranges = JSON.parse(data.get("ranges"));
  if (!valid(position) || !Array.isArray(ranges) ||
      !ranges.every(([a,b]) => valid(a) && valid(b) && a <= b)) throw Error("試写位置が不正です。");
  project.screenings ??= [];
  let saved = project.screenings.find(e => e.id === output.id);
  if (!saved) {
    saved = { id: output.id, ranges: [] };
    project.screenings.push(saved);
  }
  saved.position = position;
  const merged = [];
  for (const [a,b] of [...saved.ranges, ...ranges].sort((x,y) => x[0] - y[0])) {
    const last = merged.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a,b]);
  }
  saved.ranges = merged;
  project.lastScreening = output.id;
}

export function screening(path, project, data) {
  const action = data.get("action");
  const confirmed = action === "start" ? start(path, project, data) : [];
  if (action === "cancel" && project.screeningJob?.id === data.get("id")) active.get(path)?.controller.abort();
  // 印には、付けた時点までの視聴範囲を添えるので、先に視聴の記録を進める。
  if (action === "watch" || action === "mark") remember(project, data);
  if (action?.startsWith("mark")) editMarks(project, data);
  if (action === "watch" || action?.startsWith("mark")) saveProject(path, project);
  const job = project.screeningJob;
  const running = active.get(path);
  const changed = id => !isDeepStrictEqual(project.revisions.find(r => r.id === id)?.edit, project.draft);
  return {
    job: job && { ...job, changed: changed(job.revisionId),
      ...(job.state !== "running" ? {} : running ? { message: running.stage }
        : { state: "cancelled", message: "書き出し中断 ・ 成功記録なし" }) },
    last: project.lastScreening, confirmed,
    outputs: project.exports.filter(e => e.mode === "preview").reverse().map(e => {
      const watch = project.screenings?.find(w => w.id === e.id);
      return {
      id: e.id, revisionId: e.revisionId, createdAt: e.createdAt, changed: changed(e.revisionId),
      available: !!e.files?.video && existsSync(e.files.video), subtitles: !!e.files?.subtitles,
      excluded: (e.excluded ?? []).map(item => item.role + " ・ " + item.reason),
      watch: watch && { ...watch, complete: watchedAll(e, watch.ranges) },
      marks: (project.marks ?? []).filter(m => m.exportId === e.id),
      };
    }),
  };
}
