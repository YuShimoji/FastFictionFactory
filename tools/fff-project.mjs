import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { validateImportedAsset } from "./fff-assets.mjs";

// One local writer per file. Array order controls playback, IDs survive reordering.
// assetVersions use content identifiers. A relocated file keeps the same ID.
export function createProject(id, title) {
  const project = {
    format: "fff.project.v1", id, title, assetVersions: [],
    draft: { scenes: [] }, revisions: [], exports: [], adoptedRevisionId: null,
  };
  validate(project);
  return project;
}

function check(ok, field) {
  if (!ok) throw new TypeError(`Invalid project: ${field}`);
}

function text(value, field) {
  check(typeof value === "string" && value.trim(), field);
}

function fields(value, allowed, label) {
  check(value && typeof value === "object" && !Array.isArray(value), label);
  for (const key of Object.keys(value)) check(allowed.includes(key), `${label}.${key}`);
}

function index(items, label, byId = new Map()) {
  check(Array.isArray(items), label);
  for (const item of items) {
    text(item?.id, `${label}.id`);
    check(!byId.has(item.id), `duplicate ${label} id`);
    byId.set(item.id, item);
  }
  return byId;
}

function milliseconds(item, key, minimum = 0) {
  if (key in item) check(Number.isSafeInteger(item[key]) && item[key] >= minimum, key);
}

function validateEdit(edit, assets) {
  fields(edit, ["sourceVersionId", "scenes"], "edit");
  if ("sourceVersionId" in edit) check(assets.has(edit.sourceVersionId), "sourceVersionId");
  const events = new Map();
  const uses = new Map();
  index(edit.scenes, "scenes");
  for (const scene of edit.scenes) {
    fields(scene, ["id", "title", "events", "uses", "fixedStartMs", "omitted"], "scene");
    milliseconds(scene, "fixedStartMs");
    if ("omitted" in scene) check(typeof scene.omitted === "boolean", "scene.omitted");
    text(scene.title, "scene.title");
    index(scene.events, "events", events);
    for (const event of scene.events) {
      fields(event, ["id", "text", "durationMs", "fixedPauseMs", "sourceRange"], "event");
      milliseconds(event, "durationMs", 1);
      milliseconds(event, "fixedPauseMs");
      if ("sourceRange" in event) {
        const range = event.sourceRange;
        fields(range, ["start", "end"], "event.sourceRange");
        check(Number.isSafeInteger(range.start) && Number.isSafeInteger(range.end) &&
          range.start >= 0 && range.end > range.start, "event.sourceRange");
      }
      text(event.text, "event.text");
    }
    index(scene.uses, "uses", uses);
    for (const use of scene.uses) {
      fields(use, ["id", "eventId", "role", "assetVersionId", "missing", "durationMs", "crop",
        "cueEventId", "cueOffsetMs", "hitMs", "inMs", "outMs"], "use");
      check(scene.events.some(event => event.id === use.eventId), "use.eventId");
      text(use.role, "use.role");
      if (use.assetVersionId === null) {
        text(use.missing, "不足理由");
      } else {
        check(assets.has(use.assetVersionId) && !("missing" in use), "use.assetVersionId");
      }
      milliseconds(use, "durationMs", 1);
      milliseconds(use, "cueOffsetMs");
      milliseconds(use, "hitMs");
      if ("cueEventId" in use) text(use.cueEventId, "cueEventId");
      if ("inMs" in use || "outMs" in use) {
        milliseconds(use, "inMs");
        milliseconds(use, "outMs");
        check(use.outMs > use.inMs && (use.durationMs === undefined || use.outMs <= use.durationMs), "use range");
      }
      if ("crop" in use) {
        const c = use.crop;
        fields(c, ["x", "y", "width", "height"], "crop");
        check([c.x, c.y, c.width, c.height].every(Number.isFinite) &&
          c.x >= 0 && c.y >= 0 && c.width > 0 && c.height > 0, "crop rectangle");
      }
    }
  }
  return uses;
}

function validate(project) {
  check(project?.format === "fff.project.v1", "format");
  text(project.id, "id");
  text(project.title, "title");
  const assets = index(project.assetVersions, "assetVersions");
  for (const asset of assets.values()) {
    text(asset.kind, "asset.kind");
    text(asset.path, "asset.path");
    if (asset.id.startsWith("sha256:") || "reviews" in asset) validateImportedAsset(asset);
  }
  validateEdit(project.draft, assets);
  const revisions = index(project.revisions, "revisions");
  const usesByRevision = new Map();
  for (const revision of revisions.values()) {
    usesByRevision.set(revision.id, validateEdit(revision.edit, assets));
  }
  check(project.adoptedRevisionId === null || revisions.has(project.adoptedRevisionId), "adoptedRevisionId");
  for (const output of index(project.exports, "exports").values()) {
    const uses = usesByRevision.get(output.revisionId);
    check(uses && Array.isArray(output.placements), "export revision or placements");
    for (const { useId, startMs, endMs } of output.placements) {
      check(uses.has(useId) && uses.get(useId).assetVersionId !== null, "placement.useId");
      check(Number.isSafeInteger(startMs) && Number.isSafeInteger(endMs) &&
        startMs >= 0 && endMs > startMs, "placement interval");
    }
  }
}

function freeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

// Keep history append-only, including on reload. The draft remains mutable.
function append(project, key, item) {
  const items = [...project[key], structuredClone(item)];
  validate({ ...project, [key]: items });
  project[key] = freeze(items);
  return items.at(-1);
}

export function fixRevision(project, id) {
  return append(project, "revisions", { id, edit: project.draft });
}

export function recordExport(project, output) {
  return append(project, "exports", output);
}

export function loadProject(path) {
  const project = JSON.parse(fs.readFileSync(path, "utf8"));
  validate(project);
  freeze(project.revisions);
  freeze(project.exports);
  return project;
}

function protectHistory(previous, project) {
  check(previous.id === project.id, "different project");
  for (const key of ["revisions", "exports"]) {
    check(isDeepStrictEqual(previous[key], project[key].slice(0, previous[key].length)), key);
  }
  const assets = index(project.assetVersions, "assetVersions");
  for (const { id, kind } of previous.assetVersions) {
    check(assets.get(id)?.kind === kind, "asset version identity");
  }
}

export function saveProject(path, project) {
  validate(project);
  const json = JSON.stringify(project, null, 2);
  check(isDeepStrictEqual(JSON.parse(json), project), "lossy JSON");
  let previous;
  try {
    previous = loadProject(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (previous) protectHistory(previous, project);

  // Flush and close a sibling before the only operation that touches the target.
  const temp = `${path}.${randomUUID()}.tmp`;
  const fd = fs.openSync(temp, "wx");
  try {
    try {
      fs.writeFileSync(fd, json);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, path);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}
