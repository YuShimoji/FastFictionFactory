import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { assetState } from "./fff-assets.mjs";
import { fixRevision, recordExport } from "./fff-project.mjs";
import { calculateTiming } from "./fff-timing.mjs";

export const DEFAULT_EXPORT_SETTINGS = Object.freeze({
  width: 1920,
  height: 1080,
  fps: 30,
  sampleRate: 48000,
  channels: 2,
  format: "mp4",
  videoCodec: "libx264",
  audioCodec: "aac",
  subtitleFormat: "webvtt",
});

const VISUAL_ROLES = new Set(["picture", "video"]);
const SUBTITLE_ROLES = new Set(["subtitle", "caption"]);
const FORMATS = new Set(["mp4", "mkv"]);
const STDERR_LIMIT = 16384;
const EPS = 1e-6;

function requiredText(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(`Invalid ${label}`);
  return value.trim();
}

function safeName(value, label) {
  const name = requiredText(value, label);
  if (/[\\/:*?"<>|]/.test(name) || name === "." || name === ".." || name.includes("..")) {
    throw new TypeError(`Invalid ${label}: ${value}`);
  }
  return name;
}

function normalizeSettings(input = {}) {
  const format = input.format ?? DEFAULT_EXPORT_SETTINGS.format;
  if (!FORMATS.has(format)) throw new TypeError(`Unsupported export format: ${format}`);
  const defaultVideo = format === "mkv" ? "ffv1" : DEFAULT_EXPORT_SETTINGS.videoCodec;
  const defaultAudio = format === "mkv" ? "pcm_s16le" : DEFAULT_EXPORT_SETTINGS.audioCodec;
  const settings = {
    width: input.width ?? DEFAULT_EXPORT_SETTINGS.width,
    height: input.height ?? DEFAULT_EXPORT_SETTINGS.height,
    fps: input.fps ?? DEFAULT_EXPORT_SETTINGS.fps,
    sampleRate: input.sampleRate ?? DEFAULT_EXPORT_SETTINGS.sampleRate,
    channels: input.channels ?? DEFAULT_EXPORT_SETTINGS.channels,
    format,
    videoCodec: input.videoCodec ?? defaultVideo,
    audioCodec: input.audioCodec ?? defaultAudio,
    subtitleFormat: input.subtitleFormat ?? DEFAULT_EXPORT_SETTINGS.subtitleFormat,
  };
  if (!Number.isSafeInteger(settings.width) || settings.width < 2 || settings.width % 2 !== 0) {
    throw new TypeError("settings.width must be an even integer >= 2");
  }
  if (!Number.isSafeInteger(settings.height) || settings.height < 2 || settings.height % 2 !== 0) {
    throw new TypeError("settings.height must be an even integer >= 2");
  }
  if (typeof settings.fps !== "number" || !Number.isFinite(settings.fps) || settings.fps <= 0) {
    throw new TypeError("settings.fps must be a positive number");
  }
  if (!Number.isSafeInteger(settings.sampleRate) || settings.sampleRate < 8000) {
    throw new TypeError("settings.sampleRate must be an integer >= 8000");
  }
  if (settings.channels !== 1 && settings.channels !== 2) {
    throw new TypeError("settings.channels must be 1 or 2");
  }
  requiredText(settings.videoCodec, "settings.videoCodec");
  requiredText(settings.audioCodec, "settings.audioCodec");
  if (settings.subtitleFormat !== "webvtt") {
    throw new TypeError(`Unsupported subtitleFormat: ${settings.subtitleFormat}`);
  }
  return settings;
}

export function formatVttTimestamp(ms) {
  if (!Number.isSafeInteger(ms) || ms < 0) throw new TypeError(`Invalid VTT timestamp: ${ms}`);
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

export function buildWebVtt(cues) {
  const ordered = [...cues].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.useId.localeCompare(b.useId));
  const lines = ["WEBVTT"];
  for (const cue of ordered) {
    if (cue.endMs <= cue.startMs) throw new RangeError(`Invalid subtitle cue interval: ${cue.useId}`);
    const body = String(cue.text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
    if (!body) throw new RangeError(`Empty subtitle cue text: ${cue.useId}`);
    lines.push("", `${formatVttTimestamp(cue.startMs)} --> ${formatVttTimestamp(cue.endMs)}`, body);
  }
  return lines.join("\n") + "\n";
}

function abortError(signal) {
  const reason = signal?.reason;
  if (reason instanceof Error) {
    if (reason.name === "AbortError") return reason;
    const error = new Error(reason.message, { cause: reason });
    error.name = "AbortError";
    return error;
  }
  const error = new Error(typeof reason === "string" && reason ? reason : "Export aborted");
  error.name = "AbortError";
  return error;
}

function runProcess(command, args, { signal } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      rejectPromise(abortError(signal));
      return;
    }
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdoutChunks = [];
    let stderr = "";
    let settled = false;

    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      if (err) rejectPromise(err);
      else resolvePromise(result);
    };

    const onAbort = () => {
      child.kill();
      // Wait for close before removing staging files still open on Windows.
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", chunk => stdoutChunks.push(chunk));
    child.stderr.on("data", chunk => {
      stderr += chunk.toString("utf8");
      if (stderr.length > STDERR_LIMIT) stderr = stderr.slice(-STDERR_LIMIT);
    });
    child.once("error", error => finish(error));
    child.once("close", code => {
      if (signal?.aborted) {
        finish(abortError(signal));
        return;
      }
      if (code === 0) finish(null, { stdout: Buffer.concat(stdoutChunks), stderr });
      else finish(new Error(`${command} exited with code ${code}: ${stderr.trim() || "(no stderr)"}`));
    });
  });
}

function parseNumber(value) {
  if (value === undefined || value === null || value === "N/A") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function parseFrameRate(value) {
  if (typeof value !== "string" || !value.includes("/")) return parseNumber(value);
  const [num, den] = value.split("/").map(Number);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
  return num / den;
}

export async function probeMedia(filePath, { countFrames = false, signal } = {}) {
  const args = ["-v", "error"];
  if (countFrames) args.push("-count_frames");
  args.push(
    "-show_entries",
    "stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames,start_time,duration,sample_rate,channels:format=duration",
    "-of",
    "json",
    filePath,
  );
  const { stdout } = await runProcess("ffprobe", args, { signal });
  const raw = JSON.parse(stdout.toString("utf8"));
  const streams = Array.isArray(raw.streams) ? raw.streams : [];
  const video = streams.find(s => s.codec_type === "video") ?? null;
  const audio = streams.find(s => s.codec_type === "audio") ?? null;
  const formatDurationSec = parseNumber(raw.format?.duration);
  const videoFps = video ? parseFrameRate(video.r_frame_rate) : null;
  const videoFrames = video ? parseNumber(video.nb_read_frames) : null;
  const videoDurationSec = video
    ? (parseNumber(video.duration) ?? (videoFrames !== null && videoFps ? videoFrames / videoFps : formatDurationSec))
    : null;
  const audioDurationSec = audio ? (parseNumber(audio.duration) ?? formatDurationSec) : null;
  return {
    streams,
    video: video ? {
      codecName: video.codec_name ?? null,
      width: parseNumber(video.width),
      height: parseNumber(video.height),
      fps: videoFps,
      frameRate: video.r_frame_rate ?? null,
      startTimeSec: parseNumber(video.start_time),
      durationSec: videoDurationSec,
      nbReadFrames: videoFrames,
    } : null,
    audio: audio ? {
      codecName: audio.codec_name ?? null,
      sampleRate: parseNumber(audio.sample_rate),
      channels: parseNumber(audio.channels),
      startTimeSec: parseNumber(audio.start_time),
      durationSec: audioDurationSec,
    } : null,
    formatDurationSec,
  };
}

async function probeSubtitles(vttPath, { signal } = {}) {
  const { stdout } = await runProcess(
    "ffprobe",
    ["-v", "error", "-show_packets", "-of", "json", vttPath],
    { signal },
  );
  const raw = JSON.parse(stdout.toString("utf8"));
  const packets = Array.isArray(raw.packets) ? raw.packets : [];
  return packets.map(p => ({
    ptsTimeSec: parseNumber(p.pts_time),
    durationTimeSec: parseNumber(p.duration_time),
  }));
}

function classifyRole(role) {
  if (VISUAL_ROLES.has(role)) return "visual";
  if (SUBTITLE_ROLES.has(role)) return "subtitle";
  return "audio";
}

function expectedKind(use) {
  if (use.role === "picture") return "image";
  if (use.role === "video") return "video";
  if (SUBTITLE_ROLES.has(use.role)) return "text";
  return "audio";
}

function excludeReason(state) {
  switch (state) {
    case "missing": return "参照切れ・未着";
    case "unreadable": return "読取不可";
    case "different-content": return "同名別内容";
    case "terms-unconfirmed": return "利用条件未確認";
    case "pending": return "採否保留";
    case "rejected": return "不採用";
    default: return state;
  }
}

async function resolveAssetState(asset, purpose, useId) {
  if (asset.id.startsWith("sha256:") || "reviews" in asset) {
    return assetState(asset, purpose, useId);
  }
  return "terms-unconfirmed";
}

function formatSec(ms) {
  return (ms / 1000).toFixed(6);
}

function buildFilterGraph({ segments, audioClips, settings, totalFrames, totalSamples }) {
  const inputs = [];
  const inputIndexByKey = new Map();
  const lines = [];
  const { width, height, fps, sampleRate, channels } = settings;
  const layout = channels === 1 ? "mono" : "stereo";

  const registerInput = (filePath, opts = []) => {
    const key = opts.length ? `${filePath}\0${opts.join("\0")}` : filePath;
    if (!opts.length && inputIndexByKey.has(key)) return inputIndexByKey.get(key);
    const idx = inputs.length;
    inputs.push({ filePath, opts });
    if (!opts.length) inputIndexByKey.set(key, idx);
    return idx;
  };

  const visualLabels = [];
  for (const [i, seg] of segments.entries()) {
    const label = `[vseg${i}]`;
    visualLabels.push(label);
    const segFrames = seg.endFrame - seg.startFrame;
    if (seg.kind === "gap") {
      const dur = ((segFrames + 1) / fps).toFixed(6);
      lines.push(
        `color=c=black:s=${width}x${height}:r=${fps}:d=${dur},setsar=1,format=yuv420p,trim=end_frame=${segFrames},setpts=PTS-STARTPTS${label}`,
      );
      continue;
    }
    const chain = [];
    if (seg.crop) {
      const { x, y, width: cw, height: ch } = seg.crop;
      chain.push(`crop=${Math.round(cw)}:${Math.round(ch)}:${Math.round(x)}:${Math.round(y)}`);
    }
    chain.push(
      `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`,
      "setsar=1",
      "format=yuv420p",
    );
    if (seg.use.role === "picture") {
      const idx = registerInput(seg.asset.path);
      // A still keeps the image demuxer's 1/25 timebase; counting frames in it drifts over a long cut.
      chain.push("loop=loop=-1:size=1", `settb=1/${fps}`, "setpts=N", `trim=end_frame=${segFrames}`);
      lines.push(`[${idx}:v]${chain.join(",")}${label}`);
    } else {
      const inMs = seg.use.inMs ?? 0;
      const segDurMs = seg.endMs - seg.startMs;
      const readDurSec = ((segDurMs + 500) / 1000).toFixed(6);
      const opts = inMs > 0 ? ["-ss", formatSec(inMs), "-t", readDurSec] : ["-t", readDurSec];
      const idx = registerInput(seg.asset.path, opts);
      chain.push(`fps=${fps}`, `settb=1/${fps}`, "setpts=N", `trim=end_frame=${segFrames}`);
      lines.push(`[${idx}:v]${chain.join(",")}${label}`);
    }
  }

  if (visualLabels.length === 1) {
    lines.push(`${visualLabels[0]}trim=end_frame=${totalFrames},setpts=PTS-STARTPTS[vout]`);
  } else {
    lines.push(`${visualLabels.join("")}concat=n=${visualLabels.length}:v=1:a=0,trim=end_frame=${totalFrames},setpts=PTS-STARTPTS[vout]`);
  }

  lines.push(
    `anullsrc=channel_layout=${layout}:sample_rate=${sampleRate},atrim=end_sample=${totalSamples},asetpts=PTS-STARTPTS[abase]`,
  );

  if (audioClips.length === 0) {
    lines.push("[abase]anull[aout]");
  } else {
    const workFmt = settings.audioCodec === "pcm_s16le" ? "s16" : "fltp";
    const audioLabels = ["[abase]"];
    for (const [k, clip] of audioClips.entries()) {
      const idx = registerInput(clip.asset.path);
      const inSec = (clip.use.inMs ?? 0) / 1000;
      const requestedOutSec = clip.use.outMs !== undefined
        ? clip.use.outMs / 1000
        : inSec + (clip.endMs - clip.startMs) / 1000;
      const maxDur = clip.media.audio.durationSec;
      const outSec = maxDur !== null ? Math.min(requestedOutSec, maxDur) : requestedOutSec;
      const parts = [
        `aformat=sample_fmts=${workFmt}:sample_rates=${sampleRate}:channel_layouts=${layout}`,
        `atrim=start=${inSec.toFixed(6)}:end=${outSec.toFixed(6)}`,
        "asetpts=PTS-STARTPTS",
      ];
      if (clip.startMs > 0) parts.push(`adelay=${clip.startMs}:all=1`);
      const label = `[aclip${k}]`;
      audioLabels.push(label);
      lines.push(`[${idx}:a:0]${parts.join(",")}${label}`);
    }
    lines.push(
      `${audioLabels.join("")}amix=inputs=${audioLabels.length}:duration=first:dropout_transition=0:normalize=0,atrim=end_sample=${totalSamples},asetpts=PTS-STARTPTS[aout]`,
    );
  }

  return { inputs, filterScript: lines.join(";\n") + "\n" };
}

function buildVisualSegments(usableVisuals, { fps, totalFrames, allowOverlap }) {
  const ordered = [...usableVisuals].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.use.id.localeCompare(b.use.id));
  const segments = [];
  let cursorFrame = 0;

  for (const item of ordered) {
    let startFrame = Math.round((item.startMs * fps) / 1000);
    const endFrame = Math.round((item.endMs * fps) / 1000);
    if (startFrame < cursorFrame) {
      if (!allowOverlap) {
        throw new Error(`Visual placements overlap at use ${item.use.id}`);
      }
      startFrame = cursorFrame;
    }
    if (endFrame <= startFrame || startFrame >= totalFrames) continue;
    const clampedEnd = Math.min(endFrame, totalFrames);
    if (startFrame > cursorFrame) {
      segments.push({ kind: "gap", startFrame: cursorFrame, endFrame: startFrame });
    }
    segments.push({
      kind: "visual",
      startFrame,
      endFrame: clampedEnd,
      startMs: item.startMs,
      endMs: item.endMs,
      use: item.use,
      asset: item.asset,
      crop: item.use.crop ?? null,
    });
    cursorFrame = clampedEnd;
  }

  if (cursorFrame < totalFrames) {
    segments.push({ kind: "gap", startFrame: cursorFrame, endFrame: totalFrames });
  }
  return segments;
}

function verifyProbe({ probe, subtitlePackets, expectedSubtitleCount, durationMs, fps, hasUsableAudio }) {
  if (!probe.video) throw new Error("Verification failed: exported file has no video stream");
  if (!probe.audio) throw new Error("Verification failed: exported file has no audio stream");
  if (probe.video.durationSec === null || probe.audio.durationSec === null) {
    throw new Error("Verification failed: missing stream duration in ffprobe output");
  }
  const frameDurationSec = 1 / fps;
  const targetDurationSec = durationMs / 1000;
  const videoAudioDeltaSec = Math.abs(probe.video.durationSec - probe.audio.durationSec);
  const videoTargetDeltaSec = Math.abs(probe.video.durationSec - targetDurationSec);
  const audioTargetDeltaSec = Math.abs(probe.audio.durationSec - targetDurationSec);

  if (videoAudioDeltaSec > frameDurationSec + EPS) {
    throw new Error(
      `Verification failed: video/audio delta ${videoAudioDeltaSec.toFixed(4)}s exceeds 1 frame (${frameDurationSec.toFixed(4)}s)`,
    );
  }
  if (videoTargetDeltaSec > frameDurationSec + EPS) {
    throw new Error(
      `Verification failed: video/target delta ${videoTargetDeltaSec.toFixed(4)}s exceeds 1 frame (${frameDurationSec.toFixed(4)}s)`,
    );
  }
  if (audioTargetDeltaSec > frameDurationSec + EPS) {
    throw new Error(
      `Verification failed: audio/target delta ${audioTargetDeltaSec.toFixed(4)}s exceeds 1 frame (${frameDurationSec.toFixed(4)}s)`,
    );
  }
  if (expectedSubtitleCount > 0 && subtitlePackets.length !== expectedSubtitleCount) {
    throw new Error(
      `Verification failed: expected ${expectedSubtitleCount} subtitle cues, probed ${subtitlePackets.length}`,
    );
  }

  return {
    hasVideo: true,
    hasAudio: true,
    hasUsableAudio,
    videoCodec: probe.video.codecName,
    audioCodec: probe.audio.codecName,
    width: probe.video.width,
    height: probe.video.height,
    frameRate: probe.video.frameRate,
    nbReadFrames: probe.video.nbReadFrames,
    sampleRate: probe.audio.sampleRate,
    channels: probe.audio.channels,
    videoStartTimeSec: probe.video.startTimeSec,
    audioStartTimeSec: probe.audio.startTimeSec,
    videoDurationSec: probe.video.durationSec,
    audioDurationSec: probe.audio.durationSec,
    formatDurationSec: probe.formatDurationSec,
    targetDurationSec,
    frameDurationMs: frameDurationSec * 1000,
    videoAudioDeltaMs: Math.round(videoAudioDeltaSec * 1000 * 1000) / 1000,
    videoTargetDeltaMs: Math.round(videoTargetDeltaSec * 1000 * 1000) / 1000,
    audioTargetDeltaMs: Math.round(audioTargetDeltaSec * 1000 * 1000) / 1000,
    subtitleCueCount: subtitlePackets.length,
    passed: true,
  };
}

function promoteStagedFiles({ moves, removeIfAbsent, backupDir }) {
  fs.mkdirSync(backupDir, { recursive: true });
  const backups = [];
  const placed = [];

  try {
    const pathsToBackup = new Set([...moves.map(m => m.dest), ...removeIfAbsent]);
    for (const dest of pathsToBackup) {
      if (fs.existsSync(dest)) {
        const backupPath = join(backupDir, `${backups.length}-${randomUUID()}`);
        fs.renameSync(dest, backupPath);
        backups.push({ dest, backupPath });
      }
    }
    for (const { staged, dest } of moves) {
      fs.renameSync(staged, dest);
      placed.push(dest);
    }
  } catch (error) {
    for (const dest of placed.reverse()) {
      fs.rmSync(dest, { force: true });
    }
    for (const { dest, backupPath } of backups.reverse()) {
      if (fs.existsSync(backupPath)) {
        fs.renameSync(backupPath, dest);
      }
    }
    throw error;
  }
}

export async function exportRevision(project, revisionId, options = {}) {
  const revision = project?.revisions?.find(r => r.id === revisionId);
  if (!revision) throw new Error(`Revision not found: ${revisionId}`);

  const outputDir = resolve(requiredText(options.outputDir, "options.outputDir"));
  const mode = options.mode ?? "preview";
  if (mode !== "preview" && mode !== "final") {
    throw new TypeError(`Unsupported export mode: ${mode}`);
  }
  const purpose = requiredText(options.purpose ?? (mode === "final" ? "完成" : "試写"), "options.purpose");
  const exportId = requiredText(options.exportId ?? `export-${randomUUID()}`, "options.exportId");
  const name = safeName(options.name ?? `${revisionId}-${mode}`, "options.name");
  const settings = normalizeSettings(options.settings);
  const optionalSet = new Set(options.optionalUseIds ?? []);
  const signal = options.signal;
  const shouldRecord = Boolean(options.record);

  if (signal?.aborted) throw abortError(signal);

  const timing = calculateTiming(revision.edit);
  const assetsById = new Map(project.assetVersions.map(a => [a.id, a]));
  const placementByUseId = new Map(timing.placements.map(p => [p.useId, p]));
  const shortageByUseId = new Map(
    timing.missing.filter(m => m.shortageMs !== undefined).map(m => [m.useId, m]),
  );

  const usableVisuals = [];
  const usableAudio = [];
  const usableSubtitles = [];
  const excluded = [];
  const usedAssets = [];
  const placements = [];

  for (const scene of revision.edit.scenes) {
    if (scene.omitted) continue;
    for (const use of scene.uses) {
      if (use.assetVersionId === null) {
        excluded.push({
          useId: use.id,
          role: use.role,
          assetVersionId: null,
          state: "missing",
          reason: use.missing,
        });
        continue;
      }
      const asset = assetsById.get(use.assetVersionId);
      if (!asset) {
        excluded.push({
          useId: use.id,
          role: use.role,
          assetVersionId: use.assetVersionId,
          state: "missing",
          reason: "素材版が見つかりません",
        });
        continue;
      }
      const state = await resolveAssetState(asset, purpose, use.id);
      if (state !== "accepted") {
        excluded.push({
          useId: use.id,
          role: use.role,
          assetVersionId: asset.id,
          state,
          reason: excludeReason(state),
        });
        continue;
      }
      const placement = placementByUseId.get(use.id);
      if (!placement) {
        excluded.push({
          useId: use.id,
          role: use.role,
          assetVersionId: asset.id,
          state: "unspecified",
          reason: "配置時刻が未確定",
        });
        continue;
      }
      const wantKind = expectedKind(use);
      if (asset.kind !== wantKind) {
        excluded.push({
          useId: use.id,
          role: use.role,
          assetVersionId: asset.id,
          state: "invalid-kind",
          reason: `種別不一致 (${asset.kind} != ${wantKind})`,
        });
        continue;
      }

      const category = classifyRole(use.role);
      if (category === "subtitle") {
        const text = fs.readFileSync(asset.path, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
        if (!text) {
          excluded.push({
            useId: use.id,
            role: use.role,
            assetVersionId: asset.id,
            state: "empty-text",
            reason: "字幕テキストが空",
          });
          continue;
        }
        usableSubtitles.push({ useId: use.id, use, asset, startMs: placement.startMs, endMs: placement.endMs, text });
      } else if (category === "visual") {
        const media = await probeMedia(asset.path, { signal });
        if (!media.video || !media.video.width || !media.video.height) {
          excluded.push({
            useId: use.id,
            role: use.role,
            assetVersionId: asset.id,
            state: "unreadable",
            reason: "映像ストリームなし",
          });
          continue;
        }
        if (use.crop) {
          const { x, y, width: cw, height: ch } = use.crop;
          if (x + cw > media.video.width || y + ch > media.video.height) {
            throw new RangeError(`Crop out of bounds for use ${use.id} (${media.video.width}x${media.video.height})`);
          }
        }
        const shortage = shortageByUseId.get(use.id);
        if (shortage) {
          excluded.push({
            useId: use.id,
            role: use.role,
            assetVersionId: asset.id,
            state: "shortage",
            reason: shortage.reason,
            shortageMs: shortage.shortageMs,
          });
        }
        usableVisuals.push({ use, asset, startMs: placement.startMs, endMs: placement.endMs, media });
      } else {
        const media = await probeMedia(asset.path, { signal });
        if (!media.audio || !media.audio.sampleRate) {
          excluded.push({
            useId: use.id,
            role: use.role,
            assetVersionId: asset.id,
            state: "unreadable",
            reason: "音声ストリームなし",
          });
          continue;
        }
        const inSec = (use.inMs ?? 0) / 1000;
        if (media.audio.durationSec !== null && inSec >= media.audio.durationSec) {
          throw new RangeError(`Audio inMs out of bounds for use ${use.id}`);
        }
        usableAudio.push({ use, asset, startMs: placement.startMs, endMs: placement.endMs, media });
      }

      usedAssets.push({
        useId: use.id,
        role: use.role,
        assetVersionId: asset.id,
        path: asset.path,
        state: "accepted",
        startMs: placement.startMs,
        endMs: placement.endMs,
      });
      placements.push({ useId: use.id, startMs: placement.startMs, endMs: placement.endMs });
    }
  }

  if (mode === "final") {
    const blockingExcluded = excluded.filter(item => !optionalSet.has(item.useId));
    const blockingUnspecified = timing.unspecified.filter(item => !item.useId || !optionalSet.has(item.useId));
    if (blockingExcluded.length > 0 || timing.conflicts.length > 0 || blockingUnspecified.length > 0) {
      const error = new Error(
        `Final export blocked: excluded=${blockingExcluded.length}, conflicts=${timing.conflicts.length}, unspecified=${blockingUnspecified.length}`,
      );
      error.code = "FFF_EXPORT_BLOCKED";
      error.details = {
        mode,
        excluded: blockingExcluded,
        conflicts: timing.conflicts,
        unspecified: blockingUnspecified,
      };
      throw error;
    }
  }

  if (timing.durationMs <= 0) {
    throw new Error("Export duration must be > 0ms");
  }
  if (usableVisuals.length === 0 && usableAudio.length === 0 && usableSubtitles.length === 0) {
    throw new Error("出力できる素材がありません");
  }

  const totalFrames = Math.max(1, Math.round((timing.durationMs * settings.fps) / 1000));
  const totalSamples = Math.max(1, Math.round((totalFrames * settings.sampleRate) / settings.fps));
  const segments = buildVisualSegments(usableVisuals, {
    fps: settings.fps,
    totalFrames,
    allowOverlap: mode === "preview",
  });
  const { inputs, filterScript } = buildFilterGraph({
    segments,
    audioClips: usableAudio,
    settings,
    totalFrames,
    totalSamples,
  });

  const destVideo = join(outputDir, `${name}.${settings.format}`);
  const destSubtitles = usableSubtitles.length > 0 ? join(outputDir, `${name}.vtt`) : null;
  const staleSubtitlesPath = join(outputDir, `${name}.vtt`);
  const destManifest = join(outputDir, `${name}.manifest.json`);

  fs.mkdirSync(outputDir, { recursive: true });
  const stagingDir = join(outputDir, `.tmp-${exportId}-${randomUUID()}`);
  fs.mkdirSync(stagingDir, { recursive: true });

  const stagedFilter = join(stagingDir, "filter.txt");
  const stagedVideo = join(stagingDir, `out.${settings.format}`);
  const stagedSubtitles = destSubtitles ? join(stagingDir, "out.vtt") : null;
  const stagedManifest = join(stagingDir, "manifest.json");

  try {
    fs.writeFileSync(stagedFilter, filterScript, "utf8");
    if (stagedSubtitles) {
      fs.writeFileSync(stagedSubtitles, buildWebVtt(usableSubtitles), "utf8");
    }

    const ffmpegArgs = ["-v", "error", "-y"];
    for (const input of inputs) {
      ffmpegArgs.push(...input.opts, "-i", input.filePath);
    }
    ffmpegArgs.push(
      "-/filter_complex", stagedFilter,
      "-map", "[vout]",
      "-map", "[aout]",
      "-r", String(settings.fps),
      "-fps_mode", "cfr",
      "-frames:v", String(totalFrames),
      "-c:v", settings.videoCodec,
    );
    if (settings.videoCodec === "libx264") {
      ffmpegArgs.push("-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p");
    } else if (settings.format === "mp4") {
      ffmpegArgs.push("-pix_fmt", "yuv420p");
    }
    ffmpegArgs.push(
      "-ar", String(settings.sampleRate),
      "-ac", String(settings.channels),
      "-c:a", settings.audioCodec,
    );
    if (settings.audioCodec === "aac") {
      ffmpegArgs.push("-b:a", "192k");
    }
    if (settings.format === "mp4") {
      ffmpegArgs.push("-movflags", "+faststart");
    }
    ffmpegArgs.push(stagedVideo);

    options.onStage?.("映像と音声を書き出し中");
    await runProcess("ffmpeg", ffmpegArgs, { signal });

    options.onStage?.("尺と再生データを検査中");
    const probe = await probeMedia(stagedVideo, { countFrames: true, signal });
    const subtitlePackets = stagedSubtitles ? await probeSubtitles(stagedSubtitles, { signal }) : [];
    const verifiedProbe = verifyProbe({
      probe,
      subtitlePackets,
      expectedSubtitleCount: usableSubtitles.length,
      durationMs: timing.durationMs,
      fps: settings.fps,
      hasUsableAudio: usableAudio.length > 0,
    });

    if (signal?.aborted) throw abortError(signal);

    const exportRecord = {
      id: exportId,
      revisionId,
      mode,
      purpose,
      createdAt: new Date().toISOString(),
      durationMs: timing.durationMs,
      settings,
      usedAssets,
      placements,
      excluded,
      conflicts: timing.conflicts,
      unspecified: timing.unspecified,
      files: {
        video: destVideo,
        subtitles: destSubtitles,
        manifest: destManifest,
      },
      probe: verifiedProbe,
    };

    const manifestJson = JSON.stringify(exportRecord, null, 2) + "\n";
    const fd = fs.openSync(stagedManifest, "wx");
    try {
      fs.writeFileSync(fd, manifestJson, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }

    const moves = [
      { staged: stagedVideo, dest: destVideo },
      ...(stagedSubtitles ? [{ staged: stagedSubtitles, dest: destSubtitles }] : []),
      { staged: stagedManifest, dest: destManifest },
    ];
    const removeIfAbsent = stagedSubtitles ? [] : [staleSubtitlesPath];

    promoteStagedFiles({
      moves,
      removeIfAbsent,
      backupDir: join(stagingDir, "backup"),
    });

    if (shouldRecord) {
      recordExport(project, exportRecord);
    }
    return exportRecord;
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

/**
 * Fix the current working draft as an immutable revision (unless it already
 * matches the latest fixed revision) and export that exact fixed revision.
 */
export async function exportDraft(project, options = {}) {
  const revisions = project?.revisions ?? [];
  const last = revisions.at(-1);
  let revisionId;
  let revisionCreated = false;
  if (!options.alwaysFixRevision && last && isDeepStrictEqual(last.edit, project.draft)) {
    revisionId = last.id;
  } else {
    revisionId = options.revisionId || `rev-${revisions.length + 1}-${randomUUID().slice(0, 6)}`;
    fixRevision(project, revisionId, {
      reason: "export",
      label: options.revisionLabel || (options.mode === "final" ? "完成出力時" : "試写出力時"),
      createdAt: new Date().toISOString(),
    });
    revisionCreated = true;
  }
  const exportRecord = await exportRevision(project, revisionId, options);
  return { revisionId, revisionCreated, exportRecord };
}
