const visual = use => ["picture", "video"].includes(use.role);
const lengthMs = use => use.outMs === undefined ? use.durationMs : use.outMs - use.inMs;

// Accept a project draft or revision.edit. All intervals are half-open, in
// integer milliseconds. durationMs is the measured source length (or an
// explicit placeholder for a missing asset). in/out select a source range.
export function calculateTiming(edit) {
  const scenes = [], placements = [], conflicts = [], unspecified = [], missing = [];
  const events = new Map();
  const activeScenes = edit.scenes.filter(scene => !scene.omitted);
  let cursor = 0, durationMs = 0;
  for (const scene of activeScenes) {
    const startMs = scene.fixedStartMs ?? cursor;
    if (startMs < cursor) {
      conflicts.push({ sceneId: scene.id, startMs, endMs: cursor, overrunMs: cursor - startMs });
    }
    // A fixed start anchors the next block even in a conflicted preview.
    cursor = startMs;
    for (const event of scene.events) {
      const uses = scene.uses.filter(use => use.eventId === event.id);
      const longest = role => Math.max(0, ...uses.filter(use => use.role === role)
        .map(use => lengthMs(use) ?? 0));
      const span = longest("narration") || event.durationMs || longest("video") || longest("picture");
      if (!span) unspecified.push({ eventId: event.id, field: "durationMs" });
      const endMs = cursor + span;
      events.set(event.id, { eventId: event.id, sceneId: scene.id, startMs: cursor, endMs });
      cursor = endMs + (event.fixedPauseMs ?? 0);
    }
    scenes.push({ sceneId: scene.id, startMs, endMs: cursor });
    durationMs = Math.max(durationMs, cursor);
  }

  // Resolve after all events so references also survive moves across scenes.
  for (const [i, scene] of activeScenes.entries()) {
    const cuts = [];
    for (const use of scene.uses) {
      const useId = use.id;
      if (use.assetVersionId === null) missing.push({ useId, reason: use.missing });
      const cueEventId = use.cueEventId ?? use.eventId;
      const cue = events.get(cueEventId);
      const offset = use.cueOffsetMs ?? 0;
      if (!cue || offset >= cue.endMs - cue.startMs ||
          (visual(use) && cue.sceneId !== scene.id)) {
        unspecified.push({ useId, field: "cue", cueEventId });
        continue;
      }
      const hitMs = use.hitMs ?? 0;
      const startMs = cue.startMs + offset - hitMs;
      const length = lengthMs(use);
      if (startMs < 0 || (hitMs && hitMs >= length)) {
        unspecified.push({ useId, field: "hitMs" });
        continue;
      }
      if (visual(use)) {
        cuts.push({ use, startMs });
        continue;
      }
      const endMs = ["subtitle", "caption"].includes(use.role) ? cue.endMs : startMs + length;
      if (!Number.isSafeInteger(endMs) || endMs <= startMs) {
        unspecified.push({ useId, field: "durationMs" });
      } else if (use.assetVersionId !== null) {
        placements.push({ useId, startMs, endMs });
      }
    }
    cuts.sort((a, b) => a.startMs - b.startMs);
    for (const [j, { use, startMs }] of cuts.entries()) {
      const useId = use.id;
      const until = cuts[j + 1]?.startMs ?? scenes[i].endMs;
      const endMs = use.role === "video" ? Math.min(until, startMs + (lengthMs(use) ?? 0)) : until;
      if (endMs < until) missing.push({ useId, reason: "動画の尺不足", shortageMs: until - endMs });
      if (endMs <= startMs) unspecified.push({ useId, field: "interval" });
      else if (use.assetVersionId !== null) placements.push({ useId, startMs, endMs });
    }
  }
  placements.sort((a, b) => a.startMs - b.startMs);
  return { durationMs, scenes, events: [...events.values()], placements, conflicts, unspecified, missing };
}
