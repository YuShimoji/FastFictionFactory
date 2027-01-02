// Run from the repository root with node tools/fff-studio.mjs
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, createWriteStream,
} from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { CREDIT_FIELDS, importAsset, referenceState, setAssetCredit } from "./fff-assets.mjs";
import { pairNarration, prepareNarration } from "./fff-batch.mjs";
import {
  clearRecoverySnapshot, createProject, fixRevision, forkRevisionAsDraft,
  loadProject, loadProjectBackup, loadRecoverySnapshot, saveProject, saveRecoverySnapshot,
} from "./fff-project.mjs";
import { calculateTiming } from "./fff-timing.mjs";
import { publishHtml, publishSheet } from "./fff-publish.mjs";
import { REACTIONS } from "./fff-marks.mjs";
import { screening } from "./fff-screening.mjs";

const execFileAsync = promisify(execFile);
const library = resolve("projects");
mkdirSync(library, { recursive: true });
const css = readFileSync(new URL("./fff-studio.css", import.meta.url), "utf8");
const clientJs = readFileSync(new URL("./fff-studio-client.js", import.meta.url), "utf8");

const ROLES = [
  ["picture", "画"],
  ["video", "動画"],
  ["narration", "語り（人声）"],
  ["effect", "効果音"],
  ["ambient", "環境音"],
  ["bgm", "BGM"],
  ["subtitle", "字幕"],
  ["caption", "注釈"],
];
const ROLE_LABELS = Object.fromEntries(ROLES);
const VISUAL_ROLES = new Set(["picture", "video"]);
const SUBTITLE_ROLES = new Set(["subtitle", "caption"]);
const AUDIO_ROLES = new Set(["narration", "effect", "ambient", "bgm"]);
const VALID_KINDS = new Set(["text", "audio", "image", "video"]);
const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;

const MIME_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".vtt": "text/vtt; charset=utf-8",
};

const REASON_LABELS = {
  manual: "手動固定",
  export: "出力時固定",
  fork: "分岐時固定",
  recovery: "復旧時固定",
};
const VALID_SUB_POS = new Set(["bottom", "middle", "top"]);

const escape = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const safeJson = value => JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e");
const formatSec = ms => `${(ms / 1000).toFixed(1)}秒`;
const formatRange = (s, e) => `${(s / 1000).toFixed(1)}–${(e / 1000).toFixed(1)}秒`;
const formatClock = iso => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("ja-JP", { hour12: false });
};
const files = () => readdirSync(library, { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith(".json") && !entry.name.endsWith(".recovery.json"))
  .map(entry => entry.name);

function page(content, { title = "FastFictionFactory", narrow = false, focusUse = "", bodyAttrs = {} } = {}) {
  const attrs = [];
  if (focusUse) attrs.push(`data-focus-use="${escape(focusUse)}"`);
  for (const [k, v] of Object.entries(bodyAttrs)) {
    if (v !== undefined && v !== null && v !== "") attrs.push(`${k}="${escape(v)}"`);
  }
  const attrStr = attrs.length ? " " + attrs.join(" ") : "";
  return `<!doctype html><html lang="ja"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escape(title)} ｜ FastFictionFactory</title><link rel="stylesheet" href="/studio.css">
    <body${attrStr}><header><span>FastFictionFactory</span><a href="/">作品一覧</a></header>
    <main${narrow ? ' class="narrow"' : ""}>${content}</main>
    <script src="/studio.js" defer></script></body></html>`;
}

// Stable IDs, never scene positions. A missing bookmark must not select another scene.
function target(project, revisionId = null, sceneId = null) {
  const edit = revisionId === null ? project.draft :
    project.revisions.find(r => r.id === revisionId)?.edit;
  if (!edit) return null;
  const scene = sceneId === null ? null : edit.scenes.find(s => s.id === sceneId);
  if (scene === undefined) return null;
  return {
    edit, scene, revisionId, sceneId,
    version: revisionId === null ? "作業案" : "固定版 " + revisionId,
    title: scene?.title ?? "場面一覧",
  };
}

function parseBack(raw, project) {
  if (!raw) return null;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object") return null;
    const rev = parsed.revisionId === undefined ? null : parsed.revisionId;
    const sceneId = parsed.sceneId === undefined ? null : parsed.sceneId;
    const t = target(project, rev, sceneId);
    if (!t) return null;
    let useId = typeof parsed.useId === "string" && parsed.useId.trim() ? parsed.useId.trim() : "";
    if (useId && (!t.scene || !t.scene.uses.some(u => u.id === useId))) useId = "";
    return { revisionId: rev, sceneId, useId, label: t.title, version: t.version };
  } catch {
    return null;
  }
}

function serializeBack(back) {
  if (!back) return null;
  return { revisionId: back.revisionId, sceneId: back.sceneId, useId: back.useId || "" };
}

function safeResume(raw, project) {
  const rev = raw?.revisionId === undefined ? null : raw.revisionId;
  const sceneId = raw?.sceneId === undefined ? null : raw.sceneId;
  const t = target(project, rev, sceneId);
  if (!t) return null;
  let useId = typeof raw?.useId === "string" && raw.useId.trim() ? raw.useId.trim() : "";
  if (useId && (!t.scene || !t.scene.uses.some(u => u.id === useId))) useId = "";
  const back = parseBack(raw?.back, project);
  const playheadMs = Number.isFinite(Number(raw?.playheadMs)) && Number(raw?.playheadMs) >= 0
    ? Math.round(Number(raw.playheadMs)) : 0;
  const subtitlePosition = VALID_SUB_POS.has(raw?.subtitlePosition) ? raw.subtitlePosition : "bottom";
  const subtitleEventFallback = typeof raw?.subtitleEventFallback === "boolean" ? raw.subtitleEventFallback : true;
  return {
    revisionId: rev,
    sceneId,
    useId,
    back: serializeBack(back),
    playheadMs,
    subtitlePosition,
    subtitleEventFallback,
  };
}

function writeErrorInfo(error) {
  const code = error?.code || "";
  if (code === "ENOSPC") return { status: 507, code, message: "保存先の空き容量が不足しています。" };
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
    return { status: 403, code, message: "保存先へ書き込む権限がありません（読み取り専用の可能性があります）。" };
  }
  if (code === "EBUSY" || code === "ETXTBSY") {
    return { status: 409, code, message: "保存ファイルが別の処理で使用中です。" };
  }
  if (error instanceof SyntaxError || String(error?.message || "").startsWith("Invalid project")) {
    return { status: 409, code: "CORRUPT_FILE", message: "保存ファイルが破損しているため、上書きを中止しました。" };
  }
  return { status: 500, code: code || "WRITE_FAILED", message: error?.message || "保存に失敗しました。" };
}

function listBranchesFor(sourceFile, sourceProjectId) {
  const branches = [];
  for (const name of files()) {
    if (name === sourceFile) continue;
    try {
      const p = loadProject(join(library, name));
      if (p.origin?.file === sourceFile || p.origin?.projectId === sourceProjectId) {
        branches.push({
          file: name,
          title: p.title,
          revisionId: p.origin.revisionId,
          revisionLabel: p.origin.revisionLabel || "",
          createdAt: p.origin.createdAt || "",
        });
      }
    } catch { /* ignore broken sibling */ }
  }
  return branches;
}

function workUrl(file, { use = "", back = null } = {}) {
  const params = new URLSearchParams({ file });
  if (use) params.set("use", use);
  if (back) {
    params.set("back", JSON.stringify(serializeBack(back)));
  }
  return "/work?" + params.toString();
}

function openButton(file, location, label, { primary = false, cls = "", focusUse = "", back = null, clearBack = false, preserveResume = false } = {}) {
  const { revisionId, sceneId } = location;
  const backField = back ? `<input type="hidden" name="back" value="${escape(JSON.stringify(serializeBack(back)))}">` : "";
  const focusField = focusUse ? `<input type="hidden" name="focusUse" value="${escape(focusUse)}">` : "";
  const clearBackField = clearBack ? `<input type="hidden" name="clearBack" value="1">` : "";
  const preserveField = preserveResume ? `<input type="hidden" name="preserveResume" value="1">` : "";
  return `<form class="inline-form" method="post" action="/open">
    <input type="hidden" name="file" value="${escape(file)}">
    ${backField}${focusField}${clearBackField}${preserveField}
    <button class="${primary ? "primary" : cls}" name="target"
      value="${escape(JSON.stringify({ revisionId, sceneId }))}">${escape(label)}</button></form>`;
}

function forkButton(file, revisionId, label = "別案として開く", { cls = "small" } = {}) {
  return `<form class="inline-form" method="post" action="/revision">
    <input type="hidden" name="file" value="${escape(file)}">
    <input type="hidden" name="action" value="fork">
    <input type="hidden" name="revisionId" value="${escape(revisionId)}">
    <button class="${cls}" type="submit">${escape(label)}</button></form>`;
}

function heading(p) {
  return `<h2>${escape(p.title)}</h2><p>${escape(p.episode || "話数未設定")} ・ ${escape(p.presentation || "形式未設定")}</p>`;
}

function sceneButtons(file, revisionId, edit) {
  return edit.scenes.map(s => openButton(file, { revisionId, sceneId: s.id }, s.title)).join("");
}

function choices(file, p) {
  return [{ id: null, edit: p.draft }, ...p.revisions].map((rev) => {
    const { id, edit } = rev;
    const list = target(p, id);
    const metaParts = [];
    if (id !== null && rev.label) metaParts.push(rev.label);
    if (id !== null && rev.reason && REASON_LABELS[rev.reason]) metaParts.push(REASON_LABELS[rev.reason]);
    if (id !== null && p.adoptedRevisionId === id) metaParts.push("採用中");
    const extra = metaParts.length ? ` <span class="muted">（${escape(metaParts.join("・"))}）</span>` : "";
    const fork = id !== null ? forkButton(file, id, "別案として開く", { cls: "small" }) : "";
    return `<h3>${escape(list.version)}${extra}</h3><div class="row">${openButton(file, list, "場面一覧")}
      ${fork}${sceneButtons(file, id, edit)}</div>`;
  }).join("");
}

function entry(file) {
  const fullPath = join(library, file);
  let p;
  try {
    p = loadProject(fullPath);
  } catch (err) {
    let backup = null;
    try {
      backup = loadProjectBackup(fullPath);
    } catch { /* no readable backup */ }
    if (backup) {
      const bakSaved = backup.savedAt ? ` ・ 最終保存 ${escape(formatClock(backup.savedAt))}` : "";
      return `<article class="error"><h2>保存を読み込めません</h2><p>${escape(file)}（破損・上書き保護中）</p>
        <p class="muted">元のファイルは上書きしていません。${escape(err?.message || "")}</p>
        <div class="recovery-inline">
          <p><strong>最後に読める版があります:</strong> ${escape(backup.title)}（固定版 ${backup.revisions.length}件${bakSaved}）</p>
          <form class="inline-form" method="post" action="/recovery">
            <input type="hidden" name="file" value="${escape(file)}">
            <input type="hidden" name="action" value="fork-backup">
            <button class="primary small" type="submit">最後に読める版から別案を開く</button>
          </form>
        </div></article>`;
    }
    return `<article class="error"><h2>保存を読み込めません</h2><p>${escape(file)}</p>
      <p class="muted">元のファイルは上書きしていません。最後に読める控えも見つかりませんでした。</p>
      projects 内のファイルや読み取り権限を確認し、<a href="/">再読み込み</a>してください。</article>`;
  }
  const last = target(p, p.resume?.revisionId, p.resume?.sceneId);
  const output = mode => p.exports.some(item => item.mode === mode);
  const originTag = p.origin
    ? `<span class="badge badge-omitted">別案</span> <span class="muted">元: ${escape(p.origin.projectTitle || "")}${p.origin.revisionId ? ` / 固定版 ${escape(p.origin.revisionId)}` : "（控えから復旧）"}</span>`
    : "";
  const adoptedTag = p.adoptedRevisionId
    ? ` ・ 採用中: 固定版 ${escape(p.adoptedRevisionId)}`
    : "";
  const hasRecovery = (() => {
    try { loadRecoverySnapshot(fullPath); return true; } catch { return false; }
  })();
  const savedLabel = p.savedAt ? `（${formatClock(p.savedAt)}）` : "";
  return `<article tabindex="-1" id="${escape(file)}"><div class="row spread"><div>${heading(p)}
    ${originTag ? `<p>${originTag}</p>` : ""}
    <p>${output("final") ? "出力済み" : "未出力"} ・ ${output("preview") ? "試写あり" : "試写なし"}${adoptedTag}</p>
    ${hasRecovery ? `<p><span class="badge badge-placeholder">復旧候補あり</span> 未反映の入力控えが残っています</p>` : ""}</div>
    <div>${last ? `<p>${escape(last.version)} ・ 保存済み${escape(savedLabel)}</p>
      ${openButton(file, last, "続きから　" + last.title, { primary: true, preserveResume: true })}` :
      "前回の対象が見つかりません。別の仕事を選んでください。"}</div></div>
    <details><summary>別の仕事を選ぶ</summary>${choices(file, p)}</details></article>`;
}

function home() {
  const items = files();
  return `<div class="row spread"><h1>作品一覧</h1><a class="primary" href="/new">＋ 新規作品</a></div>
    ${items.length ? items.map(entry).join("") : "<article>最初の作品を作成してください。仮の名前でも始められます。</article>"}
    <footer>保存先　${escape(library)}</footer>`;
}

const newProject = `<a href="/">← 作品一覧</a><h1>新規作品</h1>
  <form method="post" action="/new"><article>
    <label>作品名<input name="title" required maxlength="120" pattern=".*\\S.*"></label>
    <label>話（任意）<input name="episode" maxlength="80"></label>
    <label>形式（任意）<input name="presentation" maxlength="80"></label>
    <button class="primary">作成して開く</button></article></form>`;

function optionalInt(raw, label, { min = 0 } = {}) {
  const s = String(raw ?? "").trim();
  if (!s) return undefined;
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < min) throw new RangeError(`${label} は ${min} 以上の整数にしてください。`);
  return n;
}

function optionalCrop(data) {
  const get = k => typeof data.get === "function" ? data.get(k) : data[k];
  const keys = ["cropX", "cropY", "cropWidth", "cropHeight"];
  const raw = keys.map(k => String(get(k) ?? "").trim());
  if (raw.every(v => !v)) return undefined;
  if (raw.some(v => !v)) throw new RangeError("切り抜きは x, y, 幅, 高さ の4つをすべて入力してください。");
  const [x, y, width, height] = raw.map(Number);
  if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0) {
    throw new RangeError("切り抜きの数値が不正です。");
  }
  return { x, y, width, height };
}

function useLength(use) {
  return use.outMs === undefined ? use.durationMs : use.outMs - use.inMs;
}

function inferKind(filename, fallback = "image") {
  const ext = extname(filename || "").toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext)) return "image";
  if ([".mp4", ".webm", ".mov", ".mkv"].includes(ext)) return "video";
  if ([".wav", ".mp3", ".m4a", ".ogg", ".flac"].includes(ext)) return "audio";
  if ([".txt", ".md", ".vtt"].includes(ext)) return "text";
  return fallback;
}

function displayAssetName(asset) {
  if (!asset) return "不明";
  const base = (asset.source || asset.original || asset.path || asset.id).split(/[\\/]/).pop();
  return base || asset.id;
}

async function probeDurationMs(filePath) {
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v", "error", "-show_entries", "format=duration", "-of", "json", filePath,
    ], { timeout: 10000, windowsHide: true });
    const dur = Number(JSON.parse(stdout)?.format?.duration);
    if (Number.isFinite(dur) && dur > 0) return Math.round(dur * 1000);
  } catch {
    // Graceful fallback when ffprobe is unavailable or bytes are non-media test fixtures.
  }
  return undefined;
}

async function loadRefStates(assets) {
  const states = new Map();
  for (const asset of assets) {
    states.set(asset.id, await referenceState(asset));
  }
  return states;
}

function collectIssues(edit, timing, assetsById, refStates) {
  const issues = [];
  const sceneMap = new Map(edit.scenes.map(s => [s.id, s]));
  const eventScene = new Map();
  for (const scene of edit.scenes) {
    for (const ev of scene.events) eventScene.set(ev.id, scene);
  }

  for (const c of timing.conflicts) {
    const scene = sceneMap.get(c.sceneId);
    issues.push({
      kind: "conflict", label: "衝突", sceneId: c.sceneId, sceneTitle: scene?.title ?? c.sceneId,
      eventId: "", useId: "", reason: `開始固定が ${formatSec(c.overrunMs)} 超過`,
    });
  }

  for (const scene of edit.scenes) {
    if (scene.omitted) continue;
    for (const ev of scene.events) {
      const narrUses = scene.uses.filter(u => u.eventId === ev.id && u.role === "narration");
      const hasNarrationLen = narrUses.some(u => (useLength(u) ?? 0) > 0);
      if (ev.durationMs !== undefined && !hasNarrationLen) {
        issues.push({
          kind: "placeholder", label: "仮尺", sceneId: scene.id, sceneTitle: scene.title,
          eventId: ev.id, useId: "", reason: `出来事「${ev.text.slice(0, 18)}」の仮尺 ${formatSec(ev.durationMs)}`,
        });
      }
    }
    for (const use of scene.uses) {
      const roleLabel = ROLE_LABELS[use.role] ?? use.role;
      if (use.assetVersionId === null) {
        issues.push({
          kind: "missing", label: "不足", sceneId: scene.id, sceneTitle: scene.title,
          eventId: use.eventId, useId: use.id, reason: `${roleLabel}: ${use.missing}`,
        });
        if (use.durationMs !== undefined) {
          issues.push({
            kind: "placeholder", label: "仮尺", sceneId: scene.id, sceneTitle: scene.title,
            eventId: use.eventId, useId: use.id, reason: `${roleLabel}: 仮尺 ${formatSec(use.durationMs)}（未着）`,
          });
        }
      } else {
        const asset = assetsById.get(use.assetVersionId);
        const state = refStates.get(use.assetVersionId);
        if (!asset || state === "missing" || state === "unreadable") {
          issues.push({
            kind: "missing", label: "不足", sceneId: scene.id, sceneTitle: scene.title,
            eventId: use.eventId, useId: use.id, reason: `${roleLabel}: 参照先が見つかりません`,
          });
        } else if (state === "different-content") {
          issues.push({
            kind: "missing", label: "不足", sceneId: scene.id, sceneTitle: scene.title,
            eventId: use.eventId, useId: use.id, reason: `${roleLabel}: 参照先の内容が変わっています`,
          });
        }
      }
    }
  }

  for (const m of timing.missing) {
    if (m.shortageMs === undefined) continue;
    const owner = edit.scenes.find(s => !s.omitted && s.uses.some(u => u.id === m.useId));
    const use = owner?.uses.find(u => u.id === m.useId);
    if (!owner || !use) continue;
    issues.push({
      kind: "missing", label: "不足", sceneId: owner.id, sceneTitle: owner.title,
      eventId: use.eventId, useId: use.id,
      reason: `${ROLE_LABELS[use.role] ?? use.role}: ${m.reason}（${formatSec(m.shortageMs)}不足）`,
    });
  }

  const unspecLabel = {
    cue: "合図切れ",
    durationMs: "尺が未指定",
    hitMs: "打点が尺を超過",
    interval: "区間が不正",
  };
  for (const u of timing.unspecified) {
    if (u.useId) {
      const owner = edit.scenes.find(s => !s.omitted && s.uses.some(x => x.id === u.useId));
      const use = owner?.uses.find(x => x.id === u.useId);
      if (!owner || !use) continue;
      issues.push({
        kind: "unspecified", label: "未指定", sceneId: owner.id, sceneTitle: owner.title,
        eventId: use.eventId, useId: use.id,
        reason: `${ROLE_LABELS[use.role] ?? use.role}: ${unspecLabel[u.field] ?? u.field}`,
      });
    } else if (u.eventId) {
      const owner = eventScene.get(u.eventId);
      if (!owner || owner.omitted) continue;
      issues.push({
        kind: "unspecified", label: "未指定", sceneId: owner.id, sceneTitle: owner.title,
        eventId: u.eventId, useId: "", reason: "出来事の尺が未指定（素材または仮尺を設定）",
      });
    }
  }
  return issues;
}

function readSourceText(edit, assetsById) {
  if (!edit.sourceVersionId) return null;
  const asset = assetsById.get(edit.sourceVersionId);
  if (!asset) return { error: "原典の参照が見つかりません。", name: edit.sourceVersionId, text: "" };
  try {
    return { text: readFileSync(asset.path, "utf8"), name: displayAssetName(asset), asset };
  } catch {
    return { error: "原典ファイルを開けません。", name: displayAssetName(asset), text: "" };
  }
}

function buildPreviewData(file, edit, timing, assetsById, refStates, activeSceneId, resume = null) {
  const placementMap = new Map(timing.placements.map(p => [p.useId, p]));
  const eventMap = new Map(timing.events.map(e => [e.eventId, e]));
  const sceneTimingMap = new Map(timing.scenes.map(s => [s.sceneId, s]));
  const mediaUrl = id => `/media?file=${encodeURIComponent(file)}&assetId=${encodeURIComponent(id)}`;

  const visuals = [];
  const audios = [];
  const subtitles = [];
  const eventTexts = [];

  for (const scene of edit.scenes) {
    if (scene.omitted) continue;
    const st = sceneTimingMap.get(scene.id);
    if (!st) continue;
    const evMap = new Map(scene.events.map(e => [e.id, e]));
    for (const ev of scene.events) {
      const et = eventMap.get(ev.id);
      if (et && et.endMs > et.startMs) {
        eventTexts.push({ eventId: ev.id, sceneId: scene.id, text: ev.text, startMs: et.startMs, endMs: et.endMs });
      }
    }

    const visualUses = [];
    for (const use of scene.uses) {
      const placement = placementMap.get(use.id);
      const asset = use.assetVersionId ? assetsById.get(use.assetVersionId) : null;
      const linked = asset && refStates.get(asset.id) === "linked";
      const cueEvent = eventMap.get(use.cueEventId ?? use.eventId);
      const offset = use.cueOffsetMs ?? 0;

      if (VISUAL_ROLES.has(use.role)) {
        const startMs = placement ? placement.startMs : (cueEvent ? cueEvent.startMs + offset : null);
        if (startMs !== null) visualUses.push({ use, placement, asset, linked, startMs });
      } else if (AUDIO_ROLES.has(use.role)) {
        const hitMs = use.hitMs ?? 0;
        const startMs = placement ? placement.startMs : (cueEvent ? Math.max(0, cueEvent.startMs + offset - hitMs) : st.startMs);
        const len = useLength(use) ?? 0;
        const endMs = placement ? placement.endMs : startMs + len;
        audios.push({
          useId: use.id, sceneId: scene.id, sceneTitle: scene.title, eventId: use.eventId,
          role: use.role, roleLabel: ROLE_LABELS[use.role] ?? use.role,
          name: use.assetVersionId === null ? null : displayAssetName(asset),
          src: linked ? mediaUrl(asset.id) : null,
          missing: use.assetVersionId === null ? use.missing : (!linked ? "参照先が見つかりません" : null),
          startMs, endMs, inMs: use.inMs ?? 0, outMs: use.outMs, durationMs: use.durationMs,
        });
      } else if (SUBTITLE_ROLES.has(use.role)) {
        const ev = evMap.get(use.eventId);
        let text = ev?.text ?? "";
        if (linked && asset.kind === "text") {
          try {
            const loaded = readFileSync(asset.path, "utf8").trim();
            if (loaded) text = loaded;
          } catch { /* keep event text fallback */ }
        }
        const startMs = placement ? placement.startMs : (cueEvent ? cueEvent.startMs + offset : st.startMs);
        const endMs = placement ? placement.endMs : (cueEvent ? cueEvent.endMs : st.endMs);
        subtitles.push({
          useId: use.id, sceneId: scene.id, eventId: use.eventId, role: use.role,
          text, startMs, endMs,
          missing: use.assetVersionId === null ? use.missing : (!linked ? "参照先が見つかりません" : null),
        });
      }
    }
    visualUses.sort((a, b) => a.startMs - b.startMs);
    for (let i = 0; i < visualUses.length; i++) {
      const item = visualUses[i];
      const nextStart = visualUses[i + 1]?.startMs ?? st.endMs;
      const startMs = item.placement?.startMs ?? item.startMs;
      const endMs = item.placement?.endMs ?? Math.max(startMs, nextStart);
      if (endMs <= startMs) continue;
      visuals.push({
        useId: item.use.id, sceneId: scene.id, role: item.use.role,
        roleLabel: ROLE_LABELS[item.use.role] ?? item.use.role,
        src: item.linked ? mediaUrl(item.asset.id) : null,
        missing: item.use.assetVersionId === null ? item.use.missing : (!item.linked ? "参照先が見つかりません" : null),
        startMs, endMs, inMs: item.use.inMs ?? 0, outMs: item.use.outMs,
        crop: item.use.crop ?? null,
      });
    }
  }
  visuals.sort((a, b) => a.startMs - b.startMs);
  audios.sort((a, b) => a.startMs - b.startMs);
  const initialScene = activeSceneId ? sceneTimingMap.get(activeSceneId) : null;
  const savedPlayhead = Number.isFinite(Number(resume?.playheadMs)) && Number(resume?.playheadMs) >= 0
    ? Math.min(timing.durationMs, Math.round(Number(resume.playheadMs))) : null;
  const initialPlayheadMs = savedPlayhead !== null ? savedPlayhead : (initialScene ? initialScene.startMs : 0);
  return {
    file, durationMs: timing.durationMs,
    initialPlayheadMs,
    subtitlePosition: VALID_SUB_POS.has(resume?.subtitlePosition) ? resume.subtitlePosition : "bottom",
    subtitleEventFallback: typeof resume?.subtitleEventFallback === "boolean" ? resume.subtitleEventFallback : true,
    scenes: timing.scenes.map(s => ({
      sceneId: s.sceneId,
      title: edit.scenes.find(x => x.id === s.sceneId)?.title ?? s.sceneId,
      startMs: s.startMs, endMs: s.endMs,
    })),
    visuals, audios, subtitles, eventTexts,
  };
}

function renderRoleOptions(selected = "picture") {
  return ROLES.map(([val, label]) =>
    `<option value="${val}"${val === selected ? " selected" : ""}>${escape(label)}</option>`).join("");
}

// The full lists go out once; a select carries only its current choice until its
// panel opens. Repeating them per use made a 48-line scene take seconds to load.
function renderLazySelect(name, list, currentOption) {
  return `<select name="${name}" data-fill="${list}">${currentOption}</select>`;
}

function renderAssetOptions(assets, selectedId = "") {
  if (!assets.length) return `<option value="">（取り込み済みの素材はありません）</option>`;
  return assets.map(a =>
    `<option value="${escape(a.id)}"${a.id === selectedId ? " selected" : ""}>[${escape(a.kind)}] ${escape(displayAssetName(a))}</option>`
  ).join("");
}

function renderCueOptions(edit) {
  const opts = [`<option value="">（同じ出来事に追従）</option>`];
  for (const s of edit.scenes) {
    for (const ev of s.events) {
      const label = `${s.omitted ? "[省略] " : ""}${s.title} / ${ev.text.slice(0, 20)}`;
      opts.push(`<option value="${escape(ev.id)}">${escape(label)}</option>`);
    }
  }
  return opts.join("");
}

function renderEditHidden(file, focusUse = "", back = null, currentSceneId = null) {
  return `<input type="hidden" name="file" value="${escape(file)}">
    ${currentSceneId ? `<input type="hidden" name="currentSceneId" value="${escape(currentSceneId)}">` : ""}
    ${focusUse ? `<input type="hidden" name="focusUse" value="${escape(focusUse)}">` : ""}
    ${back ? `<input type="hidden" name="back" value="${escape(JSON.stringify({ revisionId: back.revisionId, sceneId: back.sceneId, useId: back.useId || "" }))}">` : ""}`;
}

function renderUseEditor(file, edit, scene, use, {
  assets, assetsById, refStates, placementMap, eventTimingMap, isDraft, focusUse, back,
}) {
  const placement = placementMap.get(use.id);
  const asset = use.assetVersionId ? assetsById.get(use.assetVersionId) : null;
  const refState = asset ? refStates.get(asset.id) : null;
  const isMissing = use.assetVersionId === null || refState !== "linked";
  const isPlaceholder = use.assetVersionId === null && use.durationMs !== undefined;
  const cueEvent = eventTimingMap.get(use.cueEventId ?? use.eventId);
  const hasCueIssue = !cueEvent;
  const classes = ["use-card"];
  if (isMissing) classes.push("is-missing");
  if (isPlaceholder) classes.push("is-placeholder");
  if (focusUse === use.id) classes.push("is-focused");

  const badges = [];
  if (isMissing) badges.push(`<span class="badge badge-missing">不足</span>`);
  if (isPlaceholder) badges.push(`<span class="badge badge-placeholder">仮尺</span>`);
  if (hasCueIssue) badges.push(`<span class="badge badge-unspecified">合図切れ</span>`);

  const interval = placement ? formatRange(placement.startMs, placement.endMs)
    : (use.durationMs ? `仮尺 ${formatSec(use.durationMs)}` : "時刻未確定");
  const desc = use.assetVersionId === null
    ? `不足: ${use.missing}`
    : (refState === "linked" ? displayAssetName(asset) : `${displayAssetName(asset)}（${refState === "different-content" ? "内容不一致" : "参照切れ"}）`);

  const crop = use.crop;
  const isVisual = VISUAL_ROLES.has(use.role);
  const editorBody = isDraft ? `<details${focusUse === use.id ? " open" : ""}>
    <summary>${use.assetVersionId === null ? "素材を割り当てる・編集" : "この一箇所を編集"}</summary>
    <p class="scope-note">変更はこの一箇所（<span class="mono">${escape(use.id)}</span>）だけに適用されます。</p>
    <form method="post" action="/edit" data-autosave-action="use-update" data-scene-id="${escape(scene.id)}" data-use-id="${escape(use.id)}">
      ${renderEditHidden(file, use.id, back, scene.id)}
      <input type="hidden" name="action" value="use-update">
      <input type="hidden" name="sceneId" value="${escape(scene.id)}">
      <input type="hidden" name="useId" value="${escape(use.id)}">
      <label>役割<select name="role">${renderRoleOptions(use.role)}</select></label>
      <label>状態<select name="mode">
        <option value="asset"${use.assetVersionId !== null ? " selected" : ""}>取り込み済み素材を割り当て</option>
        <option value="missing"${use.assetVersionId === null ? " selected" : ""}>不足（未着・保留）</option>
      </select></label>
      <label>割り当てる素材（既存）${renderLazySelect("assetVersionId", "asset-options", asset ? renderAssetOptions([asset], asset.id) : "")}</label>
      <label>不足理由（不足時）<input name="missing" value="${escape(use.missing ?? "")}" placeholder="例: 人声が未着"></label>
      <div class="grid-2">
        <label>尺・仮尺 (ms)<input name="durationMs" type="number" min="1" value="${escape(use.durationMs ?? "")}"></label>
        <label>打点 hitMs (ms)<input name="hitMs" type="number" min="0" value="${escape(use.hitMs ?? "")}"></label>
      </div>
      <div class="grid-2">
        <label>使用開始 inMs<input name="inMs" type="number" min="0" value="${escape(use.inMs ?? "")}"></label>
        <label>使用終了 outMs<input name="outMs" type="number" min="1" value="${escape(use.outMs ?? "")}"></label>
      </div>
      <div class="grid-2">
        <label>合図先の出来事${renderLazySelect("cueEventId", "cue-options", `<option value="${escape(use.cueEventId ?? "")}" selected></option>`)}</label>
        <label>合図からのずれ (ms)<input name="cueOffsetMs" type="number" min="0" value="${escape(use.cueOffsetMs ?? "")}"></label>
      </div>
      ${isVisual ? `<p class="muted">切り抜き（元画の画素座標。4つすべて入力または空）</p>
      <div class="grid-4">
        <label>x<input name="cropX" type="number" min="0" value="${escape(crop?.x ?? "")}"></label>
        <label>y<input name="cropY" type="number" min="0" value="${escape(crop?.y ?? "")}"></label>
        <label>幅<input name="cropWidth" type="number" min="1" value="${escape(crop?.width ?? "")}"></label>
        <label>高さ<input name="cropHeight" type="number" min="1" value="${escape(crop?.height ?? "")}"></label>
      </div>` : ""}
      <div class="row">
        <button class="primary small" type="submit">この一箇所に適用</button>
      </div>
    </form>
    <details class="boxed">
      <summary>新しいファイルを取り込んでこの一箇所へ割り当て</summary>
      <form data-import-form data-project-file="${escape(file)}" data-scene-id="${escape(scene.id)}" data-use-id="${escape(use.id)}">
        <label>種別<select name="kind">
          <option value="audio"${AUDIO_ROLES.has(use.role) ? " selected" : ""}>音声</option>
          <option value="image"${use.role === "picture" ? " selected" : ""}>画像</option>
          <option value="video"${use.role === "video" ? " selected" : ""}>動画</option>
          <option value="text"${SUBTITLE_ROLES.has(use.role) ? " selected" : ""}>テキスト</option>
        </select></label>
        <label>ファイル<input type="file" name="upload" required></label>
        <label>出所メモ（任意）<input name="source" placeholder="例: 本人収録・手元の写真"></label>
        <button class="small" type="submit">取り込んで割り当て</button>
        <p class="upload-status" data-upload-status></p>
      </form>
    </details>
    <form method="post" action="/edit" style="margin-top:8px">
      ${renderEditHidden(file, "", back, scene.id)}
      <input type="hidden" name="action" value="use-delete">
      <input type="hidden" name="sceneId" value="${escape(scene.id)}">
      <input type="hidden" name="useId" value="${escape(use.id)}">
      <button class="danger small" type="submit">この使用箇所を削除</button>
    </form>
  </details>` : "";

  return `<div class="${classes.join(" ")}" id="use-${escape(use.id)}" data-use-id="${escape(use.id)}" tabindex="-1">
    <div class="row spread">
      <div><strong>${escape(ROLE_LABELS[use.role] ?? use.role)}</strong> ${badges.join(" ")}</div>
      <span class="scene-meta">${escape(interval)}</span>
    </div>
    <p class="muted">${escape(desc)}${crop ? ` ・ 切抜 ${crop.x},${crop.y} ${crop.width}×${crop.height}` : ""}</p>
    ${editorBody}
  </div>`;
}

function renderIssuesBar(file, revisionId, issues, currentSceneId, focusUse) {
  if (!issues.length) {
    return `<div class="row"><span class="badge badge-ok">不足・仮尺・衝突なし</span></div>`;
  }
  const count = kind => issues.filter(i => i.kind === kind).length;
  const summaryParts = [];
  if (count("missing")) summaryParts.push(`不足 ${count("missing")}`);
  if (count("placeholder")) summaryParts.push(`仮尺 ${count("placeholder")}`);
  if (count("conflict")) summaryParts.push(`衝突 ${count("conflict")}`);
  if (count("unspecified")) summaryParts.push(`未指定 ${count("unspecified")}`);

  const backObj = { revisionId, sceneId: currentSceneId, useId: focusUse || "" };
  const rows = issues.map(issue => {
    const badgeCls = issue.kind === "missing" ? "badge-missing"
      : issue.kind === "placeholder" ? "badge-placeholder"
      : "badge-conflict";
    return `<div class="issue-item">
      <div><span class="badge ${badgeCls}">${escape(issue.label)}</span>
        <strong>${escape(issue.sceneTitle)}</strong> ・ ${escape(issue.reason)}</div>
      ${openButton(file, { revisionId, sceneId: issue.sceneId }, "該当箇所へ", {
        cls: "small", focusUse: issue.useId, back: backObj,
      })}
    </div>`;
  }).join("");

  return `<div class="issues-bar">
    <div class="row spread">
      <strong>要確認: ${escape(summaryParts.join(" ・ "))}</strong>
      <span class="muted">不足があっても他の場面はそのまま編集できます</span>
    </div>
    <div class="issue-list">${rows}</div>
  </div>`;
}

function renderSceneStrip(file, edit, revisionId, activeSceneId, timing, issues, isDraft, back) {
  const sceneTime = new Map(timing.scenes.map(s => [s.sceneId, s]));
  const cards = edit.scenes.map((scene, idx) => {
    const st = sceneTime.get(scene.id);
    const sceneIssues = issues.filter(i => i.sceneId === scene.id);
    const hasMissing = sceneIssues.some(i => i.kind === "missing");
    const hasPlaceholder = sceneIssues.some(i => i.kind === "placeholder");
    const hasConflict = sceneIssues.some(i => i.kind === "conflict");
    const cls = ["scene-card"];
    if (scene.id === activeSceneId) cls.push("is-active");
    if (scene.omitted) cls.push("is-omitted");
    if (hasConflict) cls.push("has-conflict");
    else if (hasMissing) cls.push("has-missing");
    const badges = [];
    if (scene.omitted) badges.push(`<span class="badge badge-omitted">省略</span>`);
    if (hasConflict) badges.push(`<span class="badge badge-conflict">衝突</span>`);
    if (hasMissing) badges.push(`<span class="badge badge-missing">不足</span>`);
    if (hasPlaceholder) badges.push(`<span class="badge badge-placeholder">仮尺</span>`);

    const controls = isDraft ? `<div class="row">
      <form class="inline-form" method="post" action="/edit">${renderEditHidden(file, "", back, activeSceneId)}
        <input type="hidden" name="action" value="scene-move">
        <input type="hidden" name="sceneId" value="${escape(scene.id)}">
        <input type="hidden" name="dir" value="up">
        <button class="small" type="submit" aria-label="${escape(scene.title)} を前へ"${idx === 0 ? " disabled" : ""}>←</button>
      </form>
      <form class="inline-form" method="post" action="/edit">${renderEditHidden(file, "", back, activeSceneId)}
        <input type="hidden" name="action" value="scene-move">
        <input type="hidden" name="sceneId" value="${escape(scene.id)}">
        <input type="hidden" name="dir" value="down">
        <button class="small" type="submit" aria-label="${escape(scene.title)} を後へ"${idx === edit.scenes.length - 1 ? " disabled" : ""}>→</button>
      </form>
      <form class="inline-form" method="post" action="/edit">${renderEditHidden(file, "", back, activeSceneId)}
        <input type="hidden" name="action" value="scene-toggle-omit">
        <input type="hidden" name="sceneId" value="${escape(scene.id)}">
        <button class="small" type="submit">${scene.omitted ? "戻す" : "省略"}</button>
      </form>
    </div>` : "";

    return `<div class="${cls.join(" ")}" data-scene-card="${escape(scene.id)}">
      <div class="row spread"><span class="scene-meta">#${idx + 1} ${st ? formatRange(st.startMs, st.endMs) : "省略中"}</span>
        <div>${badges.join(" ")}</div></div>
      <div>${openButton(file, { revisionId, sceneId: scene.id }, scene.title, {
        cls: scene.id === activeSceneId ? "primary small" : "small",
      })}</div>
      ${controls}
    </div>`;
  }).join("");

  return `<section class="strip">
    <div class="row spread">
      <h3>場面の並び（${edit.scenes.length}件・合計 ${formatSec(timing.durationMs)}）</h3>
    </div>
    <div class="strip-list">${cards || '<p class="muted">場面はまだありません。下のボタンか原典から追加できます。</p>'}</div>
  </section>`;
}

function renderAddAndSourcePanels(file, edit, assetsById, isDraft, activeSceneId, back) {
  if (!isDraft) return "";
  const source = readSourceText(edit, assetsById);
  const sourceLen = source?.text?.length ?? 0;
  return `<section class="panel">
    <div class="row">
      <details class="boxed" style="flex:1 1 280px; margin-top:0">
        <summary>＋ 場面を追加（原典なしでも可）</summary>
        <form method="post" action="/edit">
          ${renderEditHidden(file, "", back, activeSceneId)}
          <input type="hidden" name="action" value="scene-add">
          <label>場面名<input name="title" required maxlength="120" placeholder="例: 冒頭・泉の前"></label>
          <label>最初の出来事の文（任意）<textarea name="eventText" placeholder="語りや状況のメモ"></textarea></label>
          <label>仮尺 (ms、任意)<input name="durationMs" type="number" min="1" placeholder="例: 3000"></label>
          <button class="primary small" type="submit">場面を追加</button>
        </form>
      </details>
      <details class="boxed" style="flex:1 1 320px; margin-top:0"${source?.text ? "" : ""}>
        <summary>原典（範囲を選んで場面にする・任意）</summary>
        ${source?.error ? `<p class="badge badge-missing">${escape(source.error)}</p>` : ""}
        ${source?.text ? `<p class="muted">原典: ${escape(source.name)}（${sourceLen}文字）</p>
          <textarea id="source-text-box" class="source-box" readonly>${escape(source.text)}</textarea>
          <button class="small" type="button" id="use-source-selection">本文の選択範囲を使う</button>
          <form method="post" action="/edit" style="margin-top:6px">
            ${renderEditHidden(file, "", back, activeSceneId)}
            <input type="hidden" name="action" value="scene-add-from-source">
            <div class="grid-2">
              <label>開始文字位置<input id="source-range-start" name="sourceStart" type="number" min="0" max="${sourceLen}" value="0" required></label>
              <label>終了文字位置<input id="source-range-end" name="sourceEnd" type="number" min="1" max="${sourceLen}" value="${Math.min(sourceLen, 20)}" required></label>
            </div>
            <p class="muted" id="source-range-preview"></p>
            <label>場面名（空なら抜粋から自動）<input name="title" maxlength="120"></label>
            <button class="primary small" type="submit">選んだ範囲を場面にする</button>
          </form>` : `<p class="muted">原典は未設定です。そのまま場面を作れますが、テキストを貼り付けるか取り込むこともできます。</p>`}
        <details>
          <summary>原典を設定・変更する</summary>
          <form method="post" action="/edit">
            ${renderEditHidden(file, "", back, activeSceneId)}
            <input type="hidden" name="action" value="source-set">
            <label>原典の名前（任意）<input name="sourceName" maxlength="80" placeholder="例: 自作メモ・原文"></label>
            <label>本文を貼り付け<textarea name="sourceText" required placeholder="ここに原典やメモの本文を入力"></textarea></label>
            <button class="small" type="submit">原典として設定</button>
          </form>
          <form data-import-form data-project-file="${escape(file)}" data-kind="text" data-set-source="1" style="margin-top:8px">
            <input type="hidden" name="kind" value="text">
            <label>テキストファイルを取り込む<input type="file" name="upload" accept=".txt,.md,text/plain" required></label>
            <button class="small" type="submit">ファイルから原典設定</button>
            <p class="upload-status" data-upload-status></p>
          </form>
        </details>
      </details>
    </div>
  </section>`;
}

function renderStage(previewData) {
  const audioRows = previewData.audios.map(a => {
    const isMissing = !a.src;
    return `<div class="audio-row${isMissing ? " is-missing" : ""}" data-audio-row="${escape(a.useId)}">
      <div>
        <strong>${escape(a.roleLabel)}</strong>
        <span class="scene-meta">${escape(a.sceneTitle)} ・ ${formatRange(a.startMs, a.endMs)}</span>
        <div class="muted">${isMissing ? `<span class="badge badge-missing">不足</span> ${escape(a.missing)}` : escape(a.name)}</div>
      </div>
      <div class="row">
        ${isMissing ? `<span class="muted">未着（他は再生可）</span>` : `
          <button class="small" type="button" data-solo-use="${escape(a.useId)}">個別で聞く</button>
          <label class="inline-check"><input type="checkbox" data-mute-use="${escape(a.useId)}">ミュート</label>
          <audio data-audio-use="${escape(a.useId)}" src="${escape(a.src)}" preload="metadata"></audio>
        `}
      </div>
    </div>`;
  }).join("");

  const subPos = previewData.subtitlePosition || "bottom";
  const subFallbackChecked = previewData.subtitleEventFallback !== false ? " checked" : "";
  return `<section class="panel">
    <div class="row spread">
      <h3>プレビュー</h3>
      <span class="muted" id="preview-scene-indicator"></span>
    </div>
    <div class="preview-frame">
      <div id="preview-visual" class="preview-visual"></div>
      <div id="preview-subtitle" class="preview-subtitle sub-${escape(subPos)}"><span id="preview-subtitle-text"></span></div>
    </div>
    <div class="transport">
      <div class="row">
        <button class="primary" type="button" id="preview-play">▶ 一緒に再生</button>
        <button class="small" type="button" id="preview-stop">先頭へ</button>
        <span class="timecode" id="preview-timecode">00:00.0 / 00:00.0</span>
        <label class="inline-check">字幕位置
          <select id="subtitle-position" style="width:auto; display:inline-block; margin:0 0 0 4px;">
            <option value="bottom"${subPos === "bottom" ? " selected" : ""}>下部</option>
            <option value="middle"${subPos === "middle" ? " selected" : ""}>中央</option>
            <option value="top"${subPos === "top" ? " selected" : ""}>上部</option>
          </select>
        </label>
        <label class="inline-check"><input type="checkbox" id="subtitle-event-fallback"${subFallbackChecked}>出来事の文を字幕確認</label>
      </div>
      <input type="range" id="preview-scrubber" min="0" max="${previewData.durationMs}" value="${previewData.initialPlayheadMs}" step="50" aria-label="再生位置">
    </div>
    <div class="audio-panel">
      <h4>音（個別・一緒）</h4>
      ${audioRows || '<p class="muted">割り当てられた音はありません。</p>'}
    </div>
    <script type="application/json" id="preview-data">${safeJson(previewData)}</script>
  </section>`;
}

function renderInspector(file, edit, scene, {
  assets, assetsById, refStates, timing, isDraft, focusUse, back,
}) {
  const placementMap = new Map(timing.placements.map(p => [p.useId, p]));
  const eventTimingMap = new Map(timing.events.map(e => [e.eventId, e]));
  const sceneTime = timing.scenes.find(s => s.sceneId === scene.id);
  const sceneConflict = timing.conflicts.find(c => c.sceneId === scene.id);

  const sceneHeaderControls = isDraft ? `<details class="boxed">
    <summary>場面名・開始固定・省略を編集</summary>
    <form method="post" action="/edit" data-autosave-action="scene-rename" data-scene-id="${escape(scene.id)}">
      ${renderEditHidden(file, "", back, scene.id)}
      <input type="hidden" name="action" value="scene-rename">
      <input type="hidden" name="sceneId" value="${escape(scene.id)}">
      <label>場面名<input name="title" required value="${escape(scene.title)}"></label>
      <label>開始時刻を固定 fixedStartMs (ms、空で自動追従)<input name="fixedStartMs" type="number" min="0" value="${escape(scene.fixedStartMs ?? "")}"></label>
      <button class="primary small" type="submit">場面を更新</button>
    </form>
    <div class="row" style="margin-top:8px">
      <form class="inline-form" method="post" action="/edit">
        ${renderEditHidden(file, "", back, scene.id)}
        <input type="hidden" name="action" value="scene-toggle-omit">
        <input type="hidden" name="sceneId" value="${escape(scene.id)}">
        <button class="small" type="submit">${scene.omitted ? "省略を戻す" : "この場面を省略"}</button>
      </form>
    </div>
  </details>` : "";

  const eventCards = scene.events.map((ev, idx) => {
    const et = eventTimingMap.get(ev.id);
    const uses = scene.uses.filter(u => u.eventId === ev.id);
    const hasNarrationLen = uses.some(u => u.role === "narration" && (useLength(u) ?? 0) > 0);
    const isPlaceholder = !scene.omitted && ev.durationMs !== undefined && !hasNarrationLen;
    const evTime = et ? formatRange(et.startMs, et.endMs) : (ev.durationMs ? `仮尺 ${formatSec(ev.durationMs)}` : "尺未確定");

    const usesHtml = uses.map(u => renderUseEditor(file, edit, scene, u, {
      assets, assetsById, refStates, placementMap, eventTimingMap, isDraft, focusUse, back,
    })).join("");

    const addUseHtml = isDraft ? `<details class="boxed">
      <summary>＋ 使用箇所を追加（不足・素材割当）</summary>
      <form method="post" action="/edit">
        ${renderEditHidden(file, "", back, scene.id)}
        <input type="hidden" name="action" value="use-add">
        <input type="hidden" name="sceneId" value="${escape(scene.id)}">
        <input type="hidden" name="eventId" value="${escape(ev.id)}">
        <label>役割<select name="role">${renderRoleOptions("narration")}</select></label>
        <label>状態<select name="mode">
          <option value="missing" selected>不足（未着のまま枠だけ作る）</option>
          <option value="asset">取り込み済み素材を割り当て</option>
        </select></label>
        <label>素材（既存）${renderLazySelect("assetVersionId", "asset-options", "")}</label>
        <label>不足理由<input name="missing" value="未着" placeholder="例: 人声が未着"></label>
        <label>仮尺・尺 (ms、任意)<input name="durationMs" type="number" min="1" placeholder="例: 3000"></label>
        <button class="primary small" type="submit">使用箇所を追加</button>
      </form>
    </details>` : "";

    const editEventHtml = isDraft ? `<details>
      <summary>出来事の文・仮尺・間を編集</summary>
      <form method="post" action="/edit" data-autosave-action="event-update" data-scene-id="${escape(scene.id)}" data-event-id="${escape(ev.id)}">
        ${renderEditHidden(file, "", back, scene.id)}
        <input type="hidden" name="action" value="event-update">
        <input type="hidden" name="sceneId" value="${escape(scene.id)}">
        <input type="hidden" name="eventId" value="${escape(ev.id)}">
        <label>本文<textarea name="text" required>${escape(ev.text)}</textarea></label>
        <div class="grid-2">
          <label>仮尺 durationMs (ms)<input name="durationMs" type="number" min="1" value="${escape(ev.durationMs ?? "")}"></label>
          <label>固定の間 fixedPauseMs (ms)<input name="fixedPauseMs" type="number" min="0" value="${escape(ev.fixedPauseMs ?? "")}"></label>
        </div>
        <div class="row">
          <button class="primary small" type="submit">出来事を更新</button>
        </div>
      </form>
      <form method="post" action="/edit" style="margin-top:6px">
        ${renderEditHidden(file, "", back, scene.id)}
        <input type="hidden" name="action" value="event-delete">
        <input type="hidden" name="sceneId" value="${escape(scene.id)}">
        <input type="hidden" name="eventId" value="${escape(ev.id)}">
        <button class="danger small" type="submit">出来事を削除</button>
      </form>
    </details>` : "";

    return `<div class="event-card${isPlaceholder ? " has-placeholder" : ""}">
      <div class="row spread">
        <strong>出来事 #${idx + 1}</strong>
        <span class="scene-meta">${evTime}
          ${isPlaceholder ? ' <span class="badge badge-placeholder">仮尺</span>' : ""}
          ${ev.fixedPauseMs ? ` ・ 間固定 ${formatSec(ev.fixedPauseMs)}` : ""}
        </span>
      </div>
      <p>${escape(ev.text)}</p>
      ${ev.sourceRange ? `<p class="muted mono">原典 [${ev.sourceRange.start}..${ev.sourceRange.end}]</p>` : ""}
      ${editEventHtml}
      <h4>使用箇所</h4>
      ${usesHtml || '<p class="muted">まだ使用箇所はありません。</p>'}
      ${addUseHtml}
    </div>`;
  }).join("");

  const addEventHtml = isDraft ? `<details class="boxed">
    <summary>＋ 出来事を追加</summary>
    <form method="post" action="/edit">
      ${renderEditHidden(file, "", back, scene.id)}
      <input type="hidden" name="action" value="event-add">
      <input type="hidden" name="sceneId" value="${escape(scene.id)}">
      <label>本文<textarea name="text" required placeholder="この出来事で伝えること・語り"></textarea></label>
      <div class="grid-2">
        <label>仮尺 (ms、任意)<input name="durationMs" type="number" min="1"></label>
        <label>固定の間 (ms、任意)<input name="fixedPauseMs" type="number" min="0"></label>
      </div>
      <button class="primary small" type="submit">出来事を追加</button>
    </form>
  </details>
  <details class="boxed" id="batch-panel">
    <summary>＋ 語りと字幕をまとめて取り込む</summary>
    <form id="batch-form" data-project-file="${escape(file)}" data-scene-id="${escape(scene.id)}">
      <label>語りの音声（複数選択。名前の順に並びます）<input type="file" name="audio" accept="audio/*" multiple required></label>
      <label>本文（1行が音声1件）<textarea name="lines" rows="6"></textarea></label>
      <label>または、音声と同じ名前の txt<input type="file" name="texts" accept=".txt,text/plain" multiple></label>
      <label>音声の出所<input name="source" required maxlength="200" placeholder="例: 声の名前・録音した人"></label>
      <label>文と文の間 (ms、任意)<input name="pauseMs" type="number" min="0"></label>
      <label>利用条件（確認して書くと、今回の全件を試写に採用）<input name="terms" maxlength="500"></label>
      <div class="batch-check" id="batch-check" role="status"></div>
      <button class="primary small" type="submit" disabled>まとめて取り込む</button>
    </form>
  </details>` : "";

  return `<aside class="inspector">
    <template id="asset-options">${renderAssetOptions(assets)}</template>
    <template id="cue-options">${renderCueOptions(edit)}</template>
    <div class="row spread">
      <h1>${escape(scene.title)}</h1>
      <div class="row">
        ${scene.omitted ? '<span class="badge badge-omitted">省略中</span>' : ""}
        ${sceneConflict ? `<span class="badge badge-conflict">衝突 ${formatSec(sceneConflict.overrunMs)}超過</span>` : ""}
        ${sceneTime ? `<span class="scene-meta">${formatRange(sceneTime.startMs, sceneTime.endMs)}</span>` : ""}
      </div>
    </div>
    ${sceneHeaderControls}
    <h3>出来事と素材</h3>
    ${eventCards || '<p class="muted">出来事はまだありません。</p>'}
    ${addEventHtml}
  </aside>`;
}

function renderRevisionsPanel(file, project, isDraft, currentSceneId, back, focusUse) {
  const branches = listBranchesFor(file, project.id);
  const adoptedLabel = project.adoptedRevisionId
    ? `固定版 ${escape(project.adoptedRevisionId)}`
    : "なし（明示採用のみ）";
  const fixForm = isDraft ? `<form method="post" action="/revision" class="fix-revision-form">
    ${renderEditHidden(file, focusUse, back, currentSceneId)}
    <input type="hidden" name="action" value="fix">
    <div class="grid-2">
      <label>版のラベル（任意）<input name="label" maxlength="80" placeholder="例: 初稿・泉の画角修正前"></label>
      <label>メモ（任意）<input name="note" maxlength="200" placeholder="残す理由"></label>
    </div>
    <button class="primary small" type="submit">今の作業案を版として固定</button>
  </form>` : "";

  const revRows = [...project.revisions].reverse().map(rev => {
    const isAdopted = project.adoptedRevisionId === rev.id;
    const reasonBadge = rev.reason && REASON_LABELS[rev.reason]
      ? `<span class="badge badge-omitted">${escape(REASON_LABELS[rev.reason])}</span>` : "";
    const adoptBadge = isAdopted ? `<span class="badge badge-ok">採用中</span>` : "";
    const ts = rev.createdAt ? `<span class="scene-meta">${escape(formatClock(rev.createdAt))}</span>` : "";
    const adoptBtn = isAdopted ? "" : `<form class="inline-form" method="post" action="/revision">
      ${renderEditHidden(file, focusUse, back, currentSceneId)}
      <input type="hidden" name="action" value="adopt">
      <input type="hidden" name="revisionId" value="${escape(rev.id)}">
      <button class="small" type="submit">この版を採用</button></form>`;
    return `<div class="revision-row" data-revision-row="${escape(rev.id)}">
      <div>
        <strong>固定版 ${escape(rev.id)}</strong>${rev.label ? ` ・ ${escape(rev.label)}` : ""}
        ${reasonBadge} ${adoptBadge} ${ts}
        <div class="muted">場面 ${rev.edit.scenes.length}件${rev.note ? ` ・ ${escape(rev.note)}` : ""}</div>
      </div>
      <div class="row">
        ${openButton(file, { revisionId: rev.id, sceneId: currentSceneId && rev.edit.scenes.some(s => s.id === currentSceneId) ? currentSceneId : null }, "読取専用で開く", { cls: "small" })}
        ${forkButton(file, rev.id, "別案として開く", { cls: "small" })}
        ${adoptBtn}
      </div>
    </div>`;
  }).join("");

  const branchRows = branches.length ? `<div class="branch-list">
    <h4>この作品から開いた別案（${branches.length}件）</h4>
    ${branches.map(b => `<div class="row spread revision-row">
      <div><strong>${escape(b.title)}</strong> <span class="muted">（元: 固定版 ${escape(b.revisionId || "-")}）</span></div>
      <a class="button-link small" href="${escape(workUrl(b.file))}">別案を開く</a>
    </div>`).join("")}
  </div>` : "";

  return `<section class="panel" id="revisions-panel">
    <div class="row spread">
      <h3>版と採用（固定版 ${project.revisions.length}件）</h3>
      <span class="muted">採用中: <strong>${adoptedLabel}</strong></span>
    </div>
    ${fixForm}
    <div class="revision-list">${revRows || '<p class="muted">まだ固定版はありません。残したい時点や出力前に版を固定できます。</p>'}</div>
    ${branchRows}
  </section>`;
}

async function workspace(file, p, { focusUse = "", back = null } = {}) {
  const resume = safeResume(p.resume, p);
  const last = target(p, resume?.revisionId, resume?.sceneId);
  if (!last) throw Error("Missing target");
  const { edit, scene, version, revisionId } = last;
  const isDraft = revisionId === null;
  const assets = p.assetVersions;
  const assetsById = new Map(assets.map(a => [a.id, a]));
  const refStates = await loadRefStates(assets);
  const timing = calculateTiming(edit);
  const issues = collectIssues(edit, timing, assetsById, refStates);
  const previewData = buildPreviewData(file, edit, timing, assetsById, refStates, scene?.id ?? null, resume);

  let recovery = null;
  try {
    recovery = loadRecoverySnapshot(join(library, file));
  } catch { /* none */ }
  const recoveryBanner = recovery ? `<div class="recovery-banner" id="server-recovery-banner">
    <div>
      <strong>異常終了または未確定の入力候補があります</strong>
      <p class="muted">控え時刻: ${escape(formatClock(recovery.savedAt))} ・ 項目 ${Object.keys(recovery.fields || {}).length}件（${escape(recovery.reason || "未反映の入力")}）</p>
    </div>
    <div class="row">
      <form class="inline-form" method="post" action="/recovery">
        <input type="hidden" name="file" value="${escape(file)}">
        <input type="hidden" name="action" value="fork-recovery">
        <button class="primary small" type="submit">復旧候補から別案を開く</button>
      </form>
      <form class="inline-form" method="post" action="/recovery">
        <input type="hidden" name="file" value="${escape(file)}">
        <input type="hidden" name="action" value="discard-recovery">
        <button class="small" type="submit">復旧候補を破棄</button>
      </form>
    </div>
  </div>` : "";

  const originBanner = p.origin ? `<div class="origin-banner">
    <span>別案として作業中（元: <strong>${escape(p.origin.projectTitle || "")}</strong>${p.origin.revisionId ? ` / 固定版 ${escape(p.origin.revisionId)}` : " / 最後の控え"}）</span>
    ${p.origin.file && files().includes(p.origin.file) ? `<a href="${escape(workUrl(p.origin.file))}">元の作品を開く</a>` : ""}
  </div>` : "";

  const returnBar = back ? `<div class="return-bar">
    <span>移動元: <strong>${escape(back.label)}</strong>（${escape(back.version)}）</span>
    ${openButton(file, { revisionId: back.revisionId, sceneId: back.sceneId }, "← 元の場所へ戻る", {
      primary: true, focusUse: back.useId, clearBack: true,
    })}
  </div>` : "";

  const savedClock = formatClock(p.savedAt);
  const top = `<div class="work-top">
    <div>
      <a href="/#${encodeURIComponent(file)}">← 作品一覧に戻る</a>
      ${heading(p)}
    </div>
    <div class="stack" style="align-items:flex-end">
      <div class="row">
        <span id="save-status" class="save-status" data-save-state="saved" data-version-label="${escape(version)}" role="status" aria-live="polite">${escape(version)} ・ 保存済み</span>
        <span id="save-time" class="scene-meta">${savedClock ? escape(savedClock) : ""}</span>
        <button type="button" id="save-retry" class="small" hidden>再試行</button>
      </div>
      <p id="save-detail" class="save-detail" hidden></p>
      ${scene ? openButton(file, { revisionId, sceneId: null }, "場面一覧に戻る", { cls: "small" }) : ""}
    </div>
  </div>
  ${originBanner}
  ${recoveryBanner}
  <div id="local-recovery-banner" class="recovery-banner" hidden>
    <div>
      <strong>未保存の入力がブラウザ内に残っています</strong>
      <p class="muted" id="local-recovery-detail"></p>
    </div>
    <div class="row">
      <button type="button" class="primary small" id="local-recovery-apply">入力欄へ戻して保存</button>
      <button type="button" class="small" id="local-recovery-discard">破棄</button>
    </div>
  </div>
  ${!isDraft ? `<div class="notice row spread">
    <span>固定版を表示中（読み取り専用）。今の作業案を変えずに別案で編集できます。</span>
    ${forkButton(file, revisionId, "この固定版から別案を開く", { cls: "primary small" })}
  </div>` : ""}
  ${returnBar}
  ${renderIssuesBar(file, revisionId, issues, scene?.id ?? null, focusUse)}
  <section class="panel" id="screening">
    <div class="row">
      <button class="primary" id="export-start">試写用に書き出す</button>
      <span role="status" id="export-status"></span>
      <button id="export-cancel" hidden>中断</button>
    </div>
    <details id="export-assets"><summary>試写に使う素材と不足</summary>
      <p>利用条件を確認して試写に採用した箇所だけを書き出します。未確認の素材は省きます。</p>
      ${edit.scenes.filter(s => !s.omitted).flatMap(s => s.uses.map(u => {
        const asset = assetsById.get(u.assetVersionId);
        const label = escape(s.title + " ・ " + (ROLE_LABELS[u.role] || u.role));
        if (!asset || refStates.get(asset.id) !== "linked") return `<p>${label} ・ 不足</p>`;
        const review = asset.reviews?.find(r => r.useId === u.id && r.purpose === "試写");
        const name = label + " ・ " + escape(displayAssetName(asset));
        if (review?.confirmed && review.decision === "accepted") return `<p>${name} ・ 試写に採用済み</p>`;
        if (review?.decision === "rejected") return `<p>${name} ・ 不採用</p>`;
        return `<div class="row approval" data-use="${escape(u.id)}" data-asset="${escape(asset.id)}">
          <label><input type="checkbox"> ${name} を試写に採用</label>
          <label>確認した利用条件<input value="${escape(review?.terms)}"></label></div>`;
      })).join("")}
    </details>
    <p id="export-error" role="alert" hidden></p>
    <div id="screening-player" hidden>
      <label>全編の試写<select id="screening-list"></select></label>
      <strong id="screening-version"></strong>
      <div id="screening-excluded"></div>
      <a id="screening-publish">公開の準備（不足の確認・クレジット・出所表）</a>
      <video controls playsinline preload="metadata" aria-label="全編の試写" style="width:100%;max-height:52vh;background:#111"></video>
      <div class="row mark-bar">
        <button class="primary" id="mark-add">印を付ける（M）</button>
        <span role="status" id="mark-status"></span>
      </div>
      <div id="screening-watch"></div>
      <section id="marks" aria-label="印と感想">
        <h3 id="marks-title"></h3>
        <p class="muted" id="marks-hint">再生しながら M キーかボタンで印だけを残し、範囲と感想は後で足せます。</p>
        <ol id="mark-list"></ol>
        <details id="whole-mark"><summary>全体の感想を残す</summary>
          <form id="whole-form">
            <p class="muted" id="whole-scope"></p>
            <label>反応（任意）<select name="reaction"><option value="">選ばない</option>${REACTIONS.map(r => `<option>${r}</option>`).join("")}</select></label>
            <label>感想<textarea name="text" rows="3" maxlength="5000"></textarea></label>
            <button type="submit">全体の感想を保存</button>
          </form>
        </details>
      </section>
    </div>
  </section>`;

  const bodyAttrs = {
    "data-project-file": file,
    "data-saved-at": p.savedAt || "",
    "data-revision-id": revisionId === null ? "" : revisionId,
    "data-scene-id": scene?.id ?? "",
    "data-is-draft": isDraft ? "1" : "0",
    "data-back-json": back ? JSON.stringify(serializeBack(back)) : "",
  };

  if (!scene) {
    return {
      title: p.title,
      focusUse,
      bodyAttrs,
      html: `${top}
        <h1>場面一覧</h1>
        ${renderSceneStrip(file, edit, revisionId, null, timing, issues, isDraft, back)}
        ${renderStage(previewData)}
        ${renderRevisionsPanel(file, p, isDraft, null, back, focusUse)}
        ${renderAddAndSourcePanels(file, edit, assetsById, isDraft, null, back)}`,
    };
  }

  return {
    title: `${scene.title} - ${p.title}`,
    focusUse,
    bodyAttrs,
    html: `${top}
      <div class="workspace-grid">
        <div class="stage-col">${renderStage(previewData)}</div>
        <div class="inspector-col">${renderInspector(file, edit, scene, {
          assets, assetsById, refStates, timing, isDraft, focusUse, back,
        })}</div>
      </div>
      ${renderSceneStrip(file, edit, revisionId, scene.id, timing, issues, isDraft, back)}
      ${renderRevisionsPanel(file, p, isDraft, scene.id, back, focusUse)}
      ${renderAddAndSourcePanels(file, edit, assetsById, isDraft, scene.id, back)}`,
  };
}

function applyEditAction(project, data) {
  const get = key => typeof data.get === "function" ? data.get(key) : data[key];
  const edit = project.draft;
  const action = get("action");
  const sceneId = get("sceneId");
  const scene = sceneId ? edit.scenes.find(s => s.id === sceneId) : null;
  const findEvent = id => scene?.events.find(e => e.id === id);
  const findUse = id => scene?.uses.find(u => u.id === id);
  let nextSceneId = get("currentSceneId") || sceneId || null;
  let nextFocusUse = "";

  if (action === "scene-add") {
    const title = String(get("title") ?? "").trim();
    if (!title) throw new RangeError("場面名を入力してください。");
    const newScene = { id: "s-" + randomUUID().slice(0, 8), title, events: [], uses: [] };
    const eventText = String(get("eventText") ?? "").trim();
    const durationMs = optionalInt(get("durationMs"), "仮尺", { min: 1 });
    if (eventText) {
      const ev = { id: "e-" + randomUUID().slice(0, 8), text: eventText };
      if (durationMs !== undefined) ev.durationMs = durationMs;
      newScene.events.push(ev);
    }
    edit.scenes.push(newScene);
    nextSceneId = newScene.id;
  } else if (action === "scene-add-from-source") {
    if (!edit.sourceVersionId) throw new RangeError("原典が設定されていません。");
    const asset = project.assetVersions.find(a => a.id === edit.sourceVersionId);
    if (!asset) throw new RangeError("原典の参照が見つかりません。");
    const fullText = readFileSync(asset.path, "utf8");
    const start = optionalInt(get("sourceStart"), "開始位置", { min: 0 });
    const end = optionalInt(get("sourceEnd"), "終了位置", { min: 1 });
    if (start === undefined || end === undefined || end <= start || end > fullText.length) {
      throw new RangeError("原典の範囲が不正です。");
    }
    const excerpt = fullText.slice(start, end).trim();
    if (!excerpt) throw new RangeError("選んだ範囲が空です。");
    const title = String(get("title") ?? "").trim() || excerpt.replace(/\s+/g, " ").slice(0, 20);
    const newScene = {
      id: "s-" + randomUUID().slice(0, 8),
      title,
      events: [{ id: "e-" + randomUUID().slice(0, 8), text: excerpt, sourceRange: { start, end } }],
      uses: [],
    };
    edit.scenes.push(newScene);
    nextSceneId = newScene.id;
  } else if (action === "scene-rename") {
    if (!scene) throw new RangeError("場面が見つかりません。");
    const title = String(get("title") ?? "").trim();
    if (!title) throw new RangeError("場面名を入力してください。");
    scene.title = title;
    const fixedStartMs = optionalInt(get("fixedStartMs"), "開始固定", { min: 0 });
    if (fixedStartMs === undefined) delete scene.fixedStartMs;
    else scene.fixedStartMs = fixedStartMs;
  } else if (action === "scene-move") {
    const idx = edit.scenes.findIndex(s => s.id === sceneId);
    if (idx < 0) throw new RangeError("場面が見つかりません。");
    const swap = get("dir") === "up" ? idx - 1 : idx + 1;
    if (swap >= 0 && swap < edit.scenes.length) {
      [edit.scenes[idx], edit.scenes[swap]] = [edit.scenes[swap], edit.scenes[idx]];
    }
  } else if (action === "scene-toggle-omit") {
    if (!scene) throw new RangeError("場面が見つかりません。");
    if (scene.omitted) delete scene.omitted;
    else scene.omitted = true;
  } else if (action === "event-add") {
    if (!scene) throw new RangeError("場面が見つかりません。");
    const text = String(get("text") ?? "").trim();
    if (!text) throw new RangeError("本文を入力してください。");
    const ev = { id: "e-" + randomUUID().slice(0, 8), text };
    const durationMs = optionalInt(get("durationMs"), "仮尺", { min: 1 });
    const fixedPauseMs = optionalInt(get("fixedPauseMs"), "固定の間", { min: 0 });
    if (durationMs !== undefined) ev.durationMs = durationMs;
    if (fixedPauseMs !== undefined) ev.fixedPauseMs = fixedPauseMs;
    scene.events.push(ev);
  } else if (action === "event-update") {
    const ev = findEvent(get("eventId"));
    if (!ev) throw new RangeError("出来事が見つかりません。");
    const text = String(get("text") ?? "").trim();
    if (!text) throw new RangeError("本文を入力してください。");
    ev.text = text;
    const durationMs = optionalInt(get("durationMs"), "仮尺", { min: 1 });
    const fixedPauseMs = optionalInt(get("fixedPauseMs"), "固定の間", { min: 0 });
    if (durationMs === undefined) delete ev.durationMs; else ev.durationMs = durationMs;
    if (fixedPauseMs === undefined) delete ev.fixedPauseMs; else ev.fixedPauseMs = fixedPauseMs;
  } else if (action === "event-delete") {
    if (!scene) throw new RangeError("場面が見つかりません。");
    const eventId = get("eventId");
    scene.events = scene.events.filter(e => e.id !== eventId);
    scene.uses = scene.uses.filter(u => u.eventId !== eventId);
  } else if (action === "use-add") {
    if (!scene || !findEvent(get("eventId"))) throw new RangeError("出来事が見つかりません。");
    const role = String(get("role") ?? "").trim();
    if (!ROLE_LABELS[role]) throw new RangeError("役割が不正です。");
    const mode = get("mode") || "missing";
    const use = { id: "u-" + randomUUID().slice(0, 8), eventId: get("eventId"), role };
    if (mode === "asset") {
      const assetVersionId = String(get("assetVersionId") ?? "").trim();
      if (!project.assetVersions.some(a => a.id === assetVersionId)) {
        throw new RangeError("割り当てる素材が見つかりません。先にファイルを取り込んでください。");
      }
      use.assetVersionId = assetVersionId;
    } else {
      use.assetVersionId = null;
      use.missing = String(get("missing") ?? "").trim() || "未着";
    }
    const durationMs = optionalInt(get("durationMs"), "尺", { min: 1 });
    if (durationMs !== undefined) use.durationMs = durationMs;
    scene.uses.push(use);
    nextFocusUse = use.id;
  } else if (action === "use-update") {
    // Strictly mutate this single use object only; other uses referencing the same asset stay intact.
    const use = findUse(get("useId"));
    if (!use) throw new RangeError("使用箇所が見つかりません。");
    const role = String(get("role") ?? "").trim();
    if (!ROLE_LABELS[role]) throw new RangeError("役割が不正です。");
    use.role = role;
    const mode = get("mode") || "missing";
    if (mode === "asset") {
      const assetVersionId = String(get("assetVersionId") ?? "").trim();
      if (!project.assetVersions.some(a => a.id === assetVersionId)) {
        throw new RangeError("割り当てる素材が見つかりません。");
      }
      use.assetVersionId = assetVersionId;
      delete use.missing;
    } else {
      use.assetVersionId = null;
      use.missing = String(get("missing") ?? "").trim() || "未着";
    }
    for (const [field, label, min] of [
      ["durationMs", "尺", 1], ["hitMs", "打点", 0], ["cueOffsetMs", "合図のずれ", 0],
    ]) {
      const val = optionalInt(get(field), label, { min });
      if (val === undefined) delete use[field]; else use[field] = val;
    }
    const inMs = optionalInt(get("inMs"), "inMs", { min: 0 });
    const outMs = optionalInt(get("outMs"), "outMs", { min: 1 });
    if (inMs === undefined && outMs === undefined) {
      delete use.inMs; delete use.outMs;
    } else if (inMs === undefined || outMs === undefined || outMs <= inMs) {
      throw new RangeError("使用範囲は inMs と outMs（outMs > inMs）を両方指定してください。");
    } else {
      use.inMs = inMs; use.outMs = outMs;
    }
    const cueEventId = String(get("cueEventId") ?? "").trim();
    if (!cueEventId) delete use.cueEventId; else use.cueEventId = cueEventId;
    if (VISUAL_ROLES.has(role)) {
      const crop = optionalCrop(data);
      if (crop === undefined) delete use.crop; else use.crop = crop;
    } else {
      delete use.crop;
    }
    nextFocusUse = use.id;
  } else if (action === "use-delete") {
    if (!scene) throw new RangeError("場面が見つかりません。");
    scene.uses = scene.uses.filter(u => u.id !== get("useId"));
  } else {
    throw new RangeError("不明な操作です。");
  }
  return { nextSceneId, nextFocusUse };
}

// An export or viewing position can be saved while a file is copied or probed.
function latestWithImport(path, asset) {
  const latest = loadProject(path);
  const existing = latest.assetVersions.find(a => a.id === asset.id);
  if (!existing) latest.assetVersions.push(asset);
  else if (existing.kind === asset.kind && existing.source === asset.source) existing.path = asset.path;
  else throw Error("取り込み中に素材情報が変わりました。再読み込みしてください。");
  return latest;
}

async function handleSourceTextPaste(project, data) {
  const text = String(data.get("sourceText") ?? "");
  if (!text.trim()) throw new RangeError("原典の本文を入力してください。");
  const name = String(data.get("sourceName") ?? "").trim() || "直接入力の原典";
  const tmpDir = join(library, "_tmp");
  mkdirSync(tmpDir, { recursive: true });
  const tmpFile = join(tmpDir, randomUUID() + ".txt");
  writeFileSync(tmpFile, text, "utf8");
  try {
    const asset = await importAsset(project, tmpFile, {
      kind: "text", source: name, storeDir: join(library, "_assets", project.id),
    });
    return asset;
  } finally {
    rmSync(tmpFile, { force: true });
  }
}

function serveMedia(req, res, filePath) {
  let info;
  try {
    info = statSync(filePath);
    if (!info.isFile()) return res.writeHead(404).end();
  } catch {
    return res.writeHead(404).end();
  }
  const type = MIME_TYPES[extname(filePath).toLowerCase()] || "application/octet-stream";
  const range = req.headers.range;
  res.setHeader("Content-Type", type);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) return res.writeHead(416, { "Content-Range": `bytes */${info.size}` }).end();
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end || start >= info.size) {
      return res.writeHead(416, { "Content-Range": `bytes */${info.size}` }).end();
    }
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${info.size}`,
      "Content-Length": end - start + 1,
    });
    createReadStream(filePath, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { "Content-Length": info.size });
  createReadStream(filePath).pipe(res);
}

const server = createServer(async (req, res) => {
  const host = "127.0.0.1:" + server.address().port;
  const origin = "http://" + host;
  let activeFile = "";
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Security-Policy",
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; media-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'");
  if (req.headers.host !== host || (req.method === "POST" && req.headers.origin !== origin)) {
    return res.writeHead(403).end();
  }
  try {
    const url = new URL(req.url, origin);
    const route = req.method + " " + url.pathname;
    if (route === "GET /favicon.ico") return res.writeHead(204).end();
    if (route === "GET /studio.css") {
      res.setHeader("Content-Type", "text/css; charset=utf-8");
      return res.end(css);
    }
    if (route === "GET /studio.js") {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      return res.end(clientJs);
    }
    if (route === "GET /media") {
      const file = url.searchParams.get("file");
      const assetId = url.searchParams.get("assetId");
      if (!files().includes(file) || !assetId) return res.writeHead(404).end();
      const project = loadProject(join(library, file));
      const asset = project.assetVersions.find(a => a.id === assetId);
      if (!asset) return res.writeHead(404).end();
      return serveMedia(req, res, asset.path);
    }
    if (route === "POST /import") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      const decode = name => decodeURIComponent(String(req.headers[name] || ""));
      const file = decode("x-project-file");
      const fileName = decode("x-file-name") || "imported";
      const requestedKind = decode("x-kind");
      const kind = VALID_KINDS.has(requestedKind) ? requestedKind : inferKind(fileName);
      const source = decode("x-source").trim() || fileName;
      if (!files().includes(file)) return res.writeHead(400).end(JSON.stringify({ error: "作品が見つかりません。" }));
      let project = loadProject(join(library, file));
      if (project.resume?.revisionId !== undefined && project.resume?.revisionId !== null) {
        return res.writeHead(400).end(JSON.stringify({ error: "固定版は編集できません。作業案を開いてください。" }));
      }
      const len = Number(req.headers["content-length"] || 0);
      if (len > MAX_UPLOAD_BYTES) return res.writeHead(413).end(JSON.stringify({ error: "ファイルが大きすぎます。" }));

      const tmpDir = join(library, "_tmp");
      mkdirSync(tmpDir, { recursive: true });
      const safeExt = extname(fileName).replace(/[^a-zA-Z0-9.]/g, "").slice(0, 12);
      const tmpFile = join(tmpDir, randomUUID() + safeExt);
      try {
        await pipeline(req, createWriteStream(tmpFile));
        const asset = await importAsset(project, tmpFile, {
          kind, source, storeDir: join(library, "_assets", project.id),
        });
        const durationMs = ["audio", "video"].includes(kind) ? await probeDurationMs(asset.path) : undefined;
        project = latestWithImport(join(library, file), asset);
        const assignSceneId = decode("x-assign-scene-id");
        const assignUseId = decode("x-assign-use-id");
        if (assignSceneId && assignUseId) {
          const s = project.draft.scenes.find(x => x.id === assignSceneId);
          const u = s?.uses.find(x => x.id === assignUseId);
          if (!u) throw new RangeError("割り当て先の使用箇所が見つかりません。");
          u.assetVersionId = asset.id;
          delete u.missing;
          if (durationMs !== undefined) {
            u.durationMs = durationMs;
            if (u.outMs !== undefined && u.outMs > durationMs) {
              delete u.inMs;
              delete u.outMs;
            }
          }
        }
        if (decode("x-set-source-text") === "1" && kind === "text") {
          project.draft.sourceVersionId = asset.id;
        }
        project.savedAt = new Date().toISOString();
        saveProject(join(library, file), project);
        return res.end(JSON.stringify({ ok: true, assetId: asset.id, durationMs: durationMs ?? null, savedAt: project.savedAt }));
      } catch (err) {
        return res.writeHead(400).end(JSON.stringify({ error: err.message || "取り込みに失敗しました。" }));
      } finally {
        rmSync(tmpFile, { force: true });
      }
    }

    if (route === "POST /batch") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      const fail = (code, errors) => res.writeHead(code).end(JSON.stringify({ errors }));
      if (!(Number(req.headers["content-length"]) <= MAX_UPLOAD_BYTES)) {
        return fail(413, ["ファイルの合計が大きすぎます。場面を分けて取り込んでください。"]);
      }
      try {
        const form = await new Response(req, { headers: { "content-type": req.headers["content-type"] } }).formData();
        const file = form.get("file");
        if (!files().includes(file)) return fail(404, ["作品が見つかりません。"]);
        const commit = form.get("commit") === "1";
        const audio = form.getAll("audio");
        const pair = pairNarration({
          audioNames: commit ? audio.map(f => f.name) : form.getAll("audioName"),
          lines: String(form.get("lines") ?? ""),
          texts: await Promise.all(form.getAll("texts").map(async f => ({ name: f.name, text: await f.text() }))),
        });
        if (!commit) return res.end(JSON.stringify(pair));
        if (pair.errors.length) return fail(400, pair.errors);
        const path = join(library, file);
        const draftOnly = project => {
          if (project.resume?.revisionId != null) {
            throw new RangeError("固定版は編集できません。作業案を開いてください。");
          }
          return project;
        };
        const project = draftOnly(loadProject(path));
        const apply = await prepareNarration(project, {
          sceneId: form.get("sceneId"),
          rows: pair.rows,
          files: new Map(await Promise.all(audio.map(async f => [f.name, Buffer.from(await f.arrayBuffer())]))),
          source: String(form.get("source") ?? ""),
          terms: String(form.get("terms") ?? ""),
          pauseMs: optionalInt(form.get("pauseMs"), "文と文の間", { min: 0 }),
          storeDir: join(library, "_assets", project.id),
          tmpDir: join(library, "_tmp"),
          measure: probeDurationMs,
        });
        const latest = draftOnly(loadProject(path));
        const count = apply(latest);
        latest.savedAt = new Date().toISOString();
        saveProject(path, latest);
        return res.end(JSON.stringify({ count }));
      } catch (error) {
        return fail(400, [error.message || "取り込みに失敗しました。"]);
      }
    }

    if (route === "POST /autosave") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      let rawBody = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        rawBody += chunk;
        if (rawBody.length > 1024 * 1024) {
          return res.writeHead(413).end(JSON.stringify({ ok: false, error: "データが大きすぎます。" }));
        }
      }
      let payload;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return res.writeHead(400).end(JSON.stringify({ ok: false, error: "JSON形式が不正です。" }));
      }
      const file = payload?.file;
      if (!files().includes(file)) {
        return res.writeHead(404).end(JSON.stringify({ ok: false, error: "作品が見つかりません。" }));
      }
      const fullPath = join(library, file);
      let project;
      try {
        project = loadProject(fullPath);
      } catch (err) {
        const info = writeErrorInfo(err);
        return res.writeHead(info.status).end(JSON.stringify({ ok: false, code: info.code, error: info.message }));
      }
      const isDraftView = payload.revisionId === undefined || payload.revisionId === null || payload.revisionId === "";
      const targetRev = isDraftView ? null : String(payload.revisionId);
      const targetScene = payload.sceneId === undefined || payload.sceneId === null || payload.sceneId === ""
        ? null : String(payload.sceneId);
      if (target(project, targetRev, targetScene)) {
        const nextResume = safeResume({
          revisionId: targetRev,
          sceneId: targetScene,
          useId: payload.useId !== undefined ? payload.useId : project.resume?.useId,
          back: payload.back !== undefined ? payload.back : project.resume?.back,
          playheadMs: payload.playheadMs !== undefined ? payload.playheadMs : project.resume?.playheadMs,
          subtitlePosition: payload.subtitlePosition !== undefined ? payload.subtitlePosition : project.resume?.subtitlePosition,
          subtitleEventFallback: payload.subtitleEventFallback !== undefined
            ? payload.subtitleEventFallback : project.resume?.subtitleEventFallback,
        }, project);
        if (nextResume) project.resume = nextResume;
      }

      if (payload.draftPatch && typeof payload.draftPatch === "object") {
        if (!isDraftView) {
          return res.writeHead(400).end(JSON.stringify({
            ok: false, error: "固定版は編集できません。別案を開いて編集してください。",
          }));
        }
        const patchAction = payload.draftPatch.action;
        if (!["scene-rename", "event-update", "use-update"].includes(patchAction)) {
          return res.writeHead(400).end(JSON.stringify({ ok: false, error: "自動保存できない操作です。" }));
        }
        try {
          applyEditAction(project, payload.draftPatch);
        } catch (err) {
          const snapshot = {
            format: "fff.recovery.v1",
            projectId: project.id,
            savedAt: new Date().toISOString(),
            baseSavedAt: project.savedAt || "",
            reason: err.message || "未確定の入力",
            fields: payload.draftPatch,
          };
          let recoverySaved = false;
          try {
            saveRecoverySnapshot(fullPath, snapshot);
            recoverySaved = true;
          } catch { /* ignore if disk unwritable */ }
          return res.writeHead(202).end(JSON.stringify({
            ok: false,
            pending: true,
            recoverySaved,
            error: err.message || "入力が未確定のため控えに保存しました。",
          }));
        }
      }

      try {
        project.savedAt = new Date().toISOString();
        saveProject(fullPath, project);
        if (payload.draftPatch && payload.clearRecovery !== false) {
          clearRecoverySnapshot(fullPath);
        }
        return res.end(JSON.stringify({ ok: true, savedAt: project.savedAt, resume: project.resume }));
      } catch (err) {
        const info = writeErrorInfo(err);
        return res.writeHead(info.status).end(JSON.stringify({ ok: false, code: info.code, error: info.message }));
      }
    }

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    if (route === "GET /") return res.end(page(home(), { title: "作品一覧", narrow: true }));
    if (route === "GET /new") return res.end(page(newProject, { title: "新規作品", narrow: true }));
    if (!["POST /new", "POST /open", "POST /edit", "POST /revision", "POST /recovery", "GET /work", "POST /screening", "GET /screening", "GET /publish", "POST /publish"].includes(route)) {
      return res.writeHead(404).end();
    }

    let body = "";
    if (req.method === "POST") {
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024 * 1024) return res.writeHead(413).end();
      }
    }
    const data = new URLSearchParams(body);
    let file, project;
    if (route === "POST /new") {
      project = createProject(randomUUID(), data.get("title").trim());
      project.episode = data.get("episode").trim();
      project.presentation = data.get("presentation").trim();
      project.savedAt = new Date().toISOString();
      file = project.id + ".json";
      saveProject(join(library, file), project);
      return res.writeHead(303, { Location: workUrl(file) }).end();
    }
    file = (req.method === "GET" ? url.searchParams : data).get("file");
    if (!files().includes(file)) throw Error("Unknown file");
    activeFile = file;
    const fullPath = join(library, file);

    if (route === "GET /screening") {
      const output = loadProject(fullPath).exports.find(e => e.id === url.searchParams.get("id") && e.mode === "preview");
      const path = url.searchParams.has("subtitles") ? output?.files?.subtitles : output?.files?.video;
      if (!path) return res.writeHead(404).end();
      return serveMedia(req, res, path);
    }
    if (url.pathname === "/publish") {
      const project = loadProject(fullPath);
      const params = req.method === "GET" ? url.searchParams : data;
      const record = project.exports.find(e => e.id === params.get("id"));
      if (!record) return res.writeHead(404).end();
      const sheet = publishSheet(project, record, {
        videoAvailable: !!record.files?.video && existsSync(record.files.video),
        subtitlesAvailable: !!record.files?.subtitles && existsSync(record.files.subtitles), roleLabels: ROLE_LABELS,
      });
      if (req.method === "POST") {
        const row = sheet.rows.find(r => r.assetVersionId === data.get("asset"));
        if (!row) throw Error("この書き出しで使った素材ではありません。");
        const input = Object.fromEntries(CREDIT_FIELDS.map(key => [key, data.get(key)]));
        const roles = new Set(row.uses.map(u => u.role));
        const targets = data.has("fill")
          ? sheet.rows.filter(r => !Object.keys(r.credit).length && r.uses.some(u => roles.has(u.role))) : [];
        for (const { assetVersionId } of [row, ...targets]) {
          const asset = project.assetVersions.find(a => a.id === assetVersionId);
          if (asset) setAssetCredit(asset, input);
        }
        project.savedAt = new Date().toISOString();
        saveProject(fullPath, project);
        return res.writeHead(303, { Location: "/publish?" + new URLSearchParams({ file, id: record.id }) }).end();
      }
      return res.end(page(publishHtml(sheet, { file, record, roleLabels: ROLE_LABELS, backHref: workUrl(file) }),
        { title: "公開の準備", narrow: true }));
    }

    if (route === "POST /screening") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      try {
        return res.end(JSON.stringify(screening(fullPath, loadProject(fullPath), data)));
      } catch (error) {
        return res.writeHead(400).end(JSON.stringify({ error: error.message }));
      }
    }

    if (route === "POST /recovery") {
      const action = data.get("action");
      if (action === "fork-backup") {
        const backup = loadProjectBackup(fullPath);
        const now = new Date().toISOString();
        const next = createProject(randomUUID(), `${backup.title}（復旧版）`);
        next.episode = backup.episode || "";
        next.presentation = backup.presentation || "";
        next.assetVersions = structuredClone(backup.assetVersions);
        next.draft = structuredClone(backup.draft);
        next.origin = {
          file,
          projectId: backup.id,
          projectTitle: backup.title,
          revisionId: null,
          revisionLabel: "最後の読める版",
          createdAt: now,
        };
        const restoredResume = safeResume({
          ...(backup.resume || {}),
          revisionId: null,
        }, next);
        next.resume = restoredResume || {
          revisionId: null,
          sceneId: next.draft.scenes[0]?.id ?? null,
          useId: "",
          back: null,
          playheadMs: 0,
          subtitlePosition: "bottom",
          subtitleEventFallback: true,
        };
        next.savedAt = now;
        const nextFile = next.id + ".json";
        saveProject(join(library, nextFile), next);
        return res.writeHead(303, { Location: workUrl(nextFile) }).end();
      }
      if (action === "discard-recovery") {
        clearRecoverySnapshot(fullPath);
        return res.writeHead(303, { Location: workUrl(file) }).end();
      }
      if (action === "fork-recovery") {
        project = loadProject(fullPath);
        const snap = loadRecoverySnapshot(fullPath);
        const now = new Date().toISOString();
        const next = createProject(randomUUID(), `${project.title}（復旧案）`);
        next.episode = project.episode || "";
        next.presentation = project.presentation || "";
        next.assetVersions = structuredClone(project.assetVersions);
        next.draft = structuredClone(project.draft);
        next.origin = {
          file,
          projectId: project.id,
          projectTitle: project.title,
          revisionId: null,
          revisionLabel: "復旧候補",
          createdAt: now,
        };
        try {
          applyEditAction(next, snap.fields);
        } catch {
          // Keep whatever valid fields exist without throwing away the recovery copy.
        }
        next.resume = {
          revisionId: null,
          sceneId: snap.fields?.sceneId && next.draft.scenes.some(s => s.id === snap.fields.sceneId)
            ? snap.fields.sceneId : (next.draft.scenes[0]?.id ?? null),
          useId: snap.fields?.useId || "",
          back: null,
          playheadMs: 0,
          subtitlePosition: "bottom",
          subtitleEventFallback: true,
        };
        next.savedAt = now;
        const nextFile = next.id + ".json";
        saveProject(join(library, nextFile), next);
        return res.writeHead(303, { Location: workUrl(nextFile) }).end();
      }
      throw new RangeError("不明な復旧操作です。");
    }

    project = loadProject(fullPath);
    if (route === "GET /work") {
      const resume = safeResume(pResumeOrDefault(project), project);
      const focusUse = url.searchParams.has("use")
        ? (url.searchParams.get("use") || "")
        : (resume?.useId || "");
      const back = url.searchParams.has("back")
        ? parseBack(url.searchParams.get("back"), project)
        : parseBack(resume?.back, project);
      const rendered = await workspace(file, project, { focusUse, back });
      return res.end(page(rendered.html, {
        title: rendered.title, focusUse: rendered.focusUse, bodyAttrs: rendered.bodyAttrs,
      }));
    }
    if (route === "POST /open") {
      const { revisionId, sceneId } = JSON.parse(data.get("target"));
      if (!target(project, revisionId, sceneId)) throw Error("Unknown target");
      const clearBack = data.get("clearBack") === "1";
      const preserveResume = data.get("preserveResume") === "1";
      const sameLocation = project.resume?.revisionId === revisionId && project.resume?.sceneId === sceneId;
      const focusUse = preserveResume && sameLocation
        ? (project.resume?.useId || "")
        : (data.get("focusUse") || "");
      const back = clearBack
        ? null
        : (preserveResume && sameLocation
          ? parseBack(project.resume?.back, project)
          : parseBack(data.get("back"), project));
      project.resume = safeResume({
        revisionId,
        sceneId,
        useId: focusUse,
        back: serializeBack(back),
        playheadMs: sameLocation ? (project.resume?.playheadMs ?? 0) : 0,
        subtitlePosition: project.resume?.subtitlePosition ?? "bottom",
        subtitleEventFallback: project.resume?.subtitleEventFallback ?? true,
      }, project);
      project.savedAt = new Date().toISOString();
      saveProject(fullPath, project);
      return res.writeHead(303, { Location: workUrl(file, { use: focusUse, back }) }).end();
    }
    if (route === "POST /revision") {
      const action = data.get("action");
      const back = parseBack(data.get("back"), project);
      if (action === "fix") {
        if (project.resume?.revisionId !== undefined && project.resume?.revisionId !== null) {
          throw new RangeError("固定版からは固定できません。作業案を開いてください。");
        }
        const revId = `r${project.revisions.length + 1}-${randomUUID().slice(0, 6)}`;
        fixRevision(project, revId, {
          label: String(data.get("label") ?? "").trim(),
          note: String(data.get("note") ?? "").trim(),
          reason: "manual",
          createdAt: new Date().toISOString(),
        });
        project.savedAt = new Date().toISOString();
        saveProject(fullPath, project);
        return res.writeHead(303, { Location: workUrl(file, { use: data.get("focusUse") || "", back }) }).end();
      }
      if (action === "fork") {
        const revisionId = String(data.get("revisionId") ?? "").trim();
        const next = forkRevisionAsDraft(project, revisionId, {
          originFile: file,
          title: String(data.get("title") ?? "").trim() || undefined,
          createdAt: new Date().toISOString(),
        });
        const nextFile = next.id + ".json";
        // Never mutate or overwrite the original project file when opening a branch.
        saveProject(join(library, nextFile), next);
        return res.writeHead(303, { Location: workUrl(nextFile) }).end();
      }
      if (action === "adopt") {
        const revisionId = String(data.get("revisionId") ?? "").trim();
        if (!project.revisions.some(r => r.id === revisionId)) {
          throw new RangeError("指定された固定版が見つかりません。");
        }
        project.adoptedRevisionId = revisionId;
        project.savedAt = new Date().toISOString();
        saveProject(fullPath, project);
        return res.writeHead(303, { Location: workUrl(file, { use: data.get("focusUse") || "", back }) }).end();
      }
      throw new RangeError("不明な版の操作です。");
    }
    if (route === "POST /edit") {
      if (project.resume?.revisionId !== undefined && project.resume?.revisionId !== null) {
        throw new RangeError("固定版は編集できません。作業案を開いてください。");
      }
      const back = parseBack(data.get("back"), project);
      if (data.get("action") === "source-set") {
        const asset = await handleSourceTextPaste(project, data);
        project = latestWithImport(fullPath, asset);
        project.draft.sourceVersionId = asset.id;
        project.savedAt = new Date().toISOString();
        saveProject(fullPath, project);
        return res.writeHead(303, { Location: workUrl(file, { back }) }).end();
      }
      const { nextSceneId, nextFocusUse } = applyEditAction(project, data);
      if (nextSceneId && target(project, null, nextSceneId)) {
        project.resume = safeResume({
          ...(project.resume || {}),
          revisionId: null,
          sceneId: nextSceneId,
          useId: nextFocusUse,
          back: serializeBack(back),
        }, project);
      }
      project.savedAt = new Date().toISOString();
      saveProject(fullPath, project);
      clearRecoverySnapshot(fullPath);
      return res.writeHead(303, { Location: workUrl(file, { use: nextFocusUse, back }) }).end();
    }
  } catch (error) {
    console.error(error.message);
    const info = writeErrorInfo(error);
    const fallbackFile = activeFile || (() => {
      try {
        const u = new URL(req.url, origin);
        return u.searchParams.get("file") || "";
      } catch { return ""; }
    })();
    const backHref = files().includes(fallbackFile) ? workUrl(fallbackFile) : "/";
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.writeHead(info.status === 500 ? 400 : info.status).end(page(`<h1>保存・操作を完了できませんでした</h1>
      <p><strong>${escape(info.message)}</strong>${info.code ? ` <span class="mono">(${escape(info.code)})</span>` : ""}</p>
      <p>保存先の空き容量・権限や入力内容を確認してください。最後に読める保存は上書きされていません。</p>
      <div class="row"><a href="${escape(backHref)}">作業画面に戻る</a><a href="/">作品一覧に戻る</a></div>`, { title: "エラー", narrow: true }));
  }
});

function pResumeOrDefault(project) {
  return project.resume || { revisionId: null, sceneId: null };
}
server.listen(0, "127.0.0.1", () => console.log("http://127.0.0.1:" + server.address().port));
