(() => {
  const dataEl = document.getElementById("preview-data");
  const focusTargetId = document.body.dataset.focusUse;
  if (focusTargetId) {
    const el = document.getElementById("use-" + focusTargetId);
    if (el) {
      el.classList.add("is-focused");
      const details = el.querySelector("details");
      if (details) details.open = true;
      el.scrollIntoView({ behavior: "instant", block: "center" });
      el.focus({ preventScroll: true });
    }
  }

  // Source text range helper
  const sourceBox = document.getElementById("source-text-box");
  const sourceStart = document.getElementById("source-range-start");
  const sourceEnd = document.getElementById("source-range-end");
  const sourcePreview = document.getElementById("source-range-preview");
  const useSelectionBtn = document.getElementById("use-source-selection");
  function updateRangePreview() {
    if (!sourceBox || !sourceStart || !sourceEnd || !sourcePreview) return;
    const text = sourceBox.value;
    const s = Number.parseInt(sourceStart.value, 10);
    const e = Number.parseInt(sourceEnd.value, 10);
    if (Number.isInteger(s) && Number.isInteger(e) && s >= 0 && e > s && e <= text.length) {
      sourcePreview.textContent = text.slice(s, e).slice(0, 140) + (e - s > 140 ? "…" : "");
    } else {
      sourcePreview.textContent = "開始と終了を入力するか、本文を選んでください。";
    }
  }
  if (sourceBox && sourceStart && sourceEnd) {
    const syncFromSelection = () => {
      if (sourceBox.selectionEnd > sourceBox.selectionStart) {
        sourceStart.value = String(sourceBox.selectionStart);
        sourceEnd.value = String(sourceBox.selectionEnd);
        updateRangePreview();
      }
    };
    sourceBox.addEventListener("mouseup", syncFromSelection);
    sourceBox.addEventListener("keyup", syncFromSelection);
    sourceStart.addEventListener("input", updateRangePreview);
    sourceEnd.addEventListener("input", updateRangePreview);
    if (useSelectionBtn) {
      useSelectionBtn.addEventListener("click", () => {
        sourceStart.value = String(sourceBox.selectionStart || 0);
        sourceEnd.value = String(sourceBox.selectionEnd || 0);
        updateRangePreview();
      });
    }
    updateRangePreview();
  }

  // Raw file import forms
  for (const form of document.querySelectorAll("[data-import-form]")) {
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const status = form.querySelector("[data-upload-status]");
      const fileInput = form.querySelector('input[type="file"]');
      const file = fileInput?.files?.[0];
      if (!file) {
        if (status) {
          status.textContent = "ファイルを選んでください。";
          status.classList.add("is-error");
        }
        return;
      }
      const btn = form.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      if (status) {
        status.textContent = "読み込み中…";
        status.classList.remove("is-error");
      }
      try {
        const headers = {
          "Content-Type": "application/octet-stream",
          "X-Project-File": encodeURIComponent(form.dataset.projectFile || ""),
          "X-File-Name": encodeURIComponent(file.name),
          "X-Kind": encodeURIComponent(form.querySelector('[name="kind"]')?.value || form.dataset.kind || ""),
          "X-Source": encodeURIComponent(form.querySelector('[name="source"]')?.value?.trim() || file.name),
        };
        for (const [attr, header] of [
          ["sceneId", "X-Assign-Scene-Id"],
          ["useId", "X-Assign-Use-Id"],
          ["eventId", "X-Assign-Event-Id"],
          ["setSource", "X-Set-Source-Text"],
        ]) {
          if (form.dataset[attr]) headers[header] = encodeURIComponent(form.dataset[attr]);
        }
        const roleSel = form.querySelector('[name="role"]');
        if (roleSel?.value) headers["X-Assign-Role"] = encodeURIComponent(roleSel.value);
        const res = await fetch("/import", { method: "POST", headers, body: file });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload.error || "取り込みに失敗しました。");
        const nextUrl = new URL(location.href);
        if (form.dataset.useId) nextUrl.searchParams.set("use", form.dataset.useId);
        location.assign(nextUrl.toString());
      } catch (err) {
        if (status) {
          status.textContent = err.message || "取り込みに失敗しました。";
          status.classList.add("is-error");
        }
        if (btn) btn.disabled = false;
      }
    });
  }

  if (!dataEl) return;
  const data = JSON.parse(dataEl.textContent);
  const stage = document.getElementById("preview-visual");
  const subtitleWrap = document.getElementById("preview-subtitle");
  const subtitleText = document.getElementById("preview-subtitle-text");
  const playBtn = document.getElementById("preview-play");
  const stopBtn = document.getElementById("preview-stop");
  const scrubber = document.getElementById("preview-scrubber");
  const timecode = document.getElementById("preview-timecode");
  const subPos = document.getElementById("subtitle-position");
  const subFallback = document.getElementById("subtitle-event-fallback");
  const sceneIndicator = document.getElementById("preview-scene-indicator");
  if (!stage || !playBtn || !scrubber || !timecode) return;

  const totalMs = Math.max(0, Number(data.durationMs) || 0);
  const visuals = data.visuals || [];
  const audios = data.audios || [];
  const subtitles = data.subtitles || [];
  const eventTexts = data.eventTexts || [];
  const scenes = data.scenes || [];

  const audioElements = new Map();
  for (const el of document.querySelectorAll("audio[data-audio-use]")) {
    audioElements.set(el.dataset.audioUse, el);
  }
  const muteBoxes = new Map();
  for (const el of document.querySelectorAll("input[data-mute-use]")) {
    muteBoxes.set(el.dataset.muteUse, el);
  }
  const soloButtons = new Map();
  for (const el of document.querySelectorAll("button[data-solo-use]")) {
    soloButtons.set(el.dataset.soloUse, el);
  }

  let playheadMs = Number(data.initialPlayheadMs) || 0;
  let playing = false;
  let soloUseId = null;
  let rafId = null;
  let lastTick = 0;
  let currentVisualKey = "";
  let activeMediaEl = null;

  const formatTime = ms => {
    const s = Math.max(0, ms) / 1000;
    const min = Math.floor(s / 60);
    const sec = (s % 60).toFixed(1).padStart(4, "0");
    return `${String(min).padStart(2, "0")}:${sec}`;
  };

  function updateSubtitlePosition() {
    if (!subtitleWrap || !subPos) return;
    subtitleWrap.classList.remove("sub-bottom", "sub-middle", "sub-top");
    subtitleWrap.classList.add("sub-" + (subPos.value || "bottom"));
  }
  subPos?.addEventListener("change", updateSubtitlePosition);
  updateSubtitlePosition();

  function renderCroppedMedia(container, mediaEl, crop) {
    const apply = () => {
      const natW = mediaEl.naturalWidth || mediaEl.videoWidth || 0;
      const natH = mediaEl.naturalHeight || mediaEl.videoHeight || 0;
      const stageW = stage.clientWidth || 640;
      const stageH = stage.clientHeight || 360;
      if (!crop || !natW || !natH) {
        container.className = "preview-visual";
        mediaEl.style.width = "";
        mediaEl.style.height = "";
        mediaEl.style.left = "";
        mediaEl.style.top = "";
        return;
      }
      const scale = Math.min(stageW / crop.width, stageH / crop.height);
      container.className = "preview-crop-box";
      container.style.width = `${crop.width * scale}px`;
      container.style.height = `${crop.height * scale}px`;
      mediaEl.style.width = `${natW * scale}px`;
      mediaEl.style.height = `${natH * scale}px`;
      mediaEl.style.left = `${-crop.x * scale}px`;
      mediaEl.style.top = `${-crop.y * scale}px`;
    };
    if ((mediaEl.naturalWidth || mediaEl.videoWidth) > 0) apply();
    mediaEl.addEventListener("load", apply, { once: true });
    mediaEl.addEventListener("loadedmetadata", apply, { once: true });
  }

  function activeVisualAt(ms) {
    let found = null;
    for (const v of visuals) {
      if (ms >= v.startMs && ms < v.endMs) found = v;
    }
    return found;
  }

  function activeSubtitleAt(ms) {
    const active = subtitles.filter(s => ms >= s.startMs && ms < s.endMs);
    if (active.length) return active.map(s => s.missing ? `［不足: ${s.missing}］` : s.text).join("\n");
    if (subFallback?.checked) {
      const ev = eventTexts.find(e => ms >= e.startMs && ms < e.endMs);
      if (ev) return ev.text;
    }
    return "";
  }

  function syncAudioMix(nowPlaying) {
    if (soloUseId) return;
    for (const a of audios) {
      const el = audioElements.get(a.useId);
      const row = document.querySelector(`[data-audio-row="${a.useId}"]`);
      if (!el) continue;
      const muted = Boolean(muteBoxes.get(a.useId)?.checked);
      const inside = nowPlaying && !muted && playheadMs >= a.startMs && playheadMs < a.endMs;
      if (row) row.classList.toggle("is-playing", inside);
      if (!inside) {
        if (!el.paused) el.pause();
        continue;
      }
      const targetSec = ((a.inMs || 0) + (playheadMs - a.startMs)) / 1000;
      if (Math.abs((el.currentTime || 0) - targetSec) > 0.25) {
        try { el.currentTime = targetSec; } catch { /* wait until ready */ }
      }
      if (el.paused) el.play().catch(() => {});
    }
  }

  function renderAt(ms) {
    playheadMs = Math.max(0, Math.min(totalMs, ms));
    scrubber.value = String(Math.round(playheadMs));
    timecode.textContent = `${formatTime(playheadMs)} / ${formatTime(totalMs)}`;

    const scene = scenes.find(s => playheadMs >= s.startMs && playheadMs < s.endMs)
      || (playheadMs === totalMs && scenes.length ? scenes[scenes.length - 1] : null);
    if (sceneIndicator) {
      sceneIndicator.textContent = scene ? `${scene.title}（${formatTime(scene.startMs)}–${formatTime(scene.endMs)}）` : "対象場面なし";
    }

    const v = activeVisualAt(playheadMs);
    const key = v ? `${v.useId}:${v.src || ""}:${v.missing || ""}:${JSON.stringify(v.crop || null)}` : "none";
    if (key !== currentVisualKey) {
      currentVisualKey = key;
      activeMediaEl = null;
      stage.innerHTML = "";
      if (!v) {
        const empty = document.createElement("div");
        empty.className = "preview-empty";
        empty.textContent = totalMs ? "この時刻に画がありません" : "場面または尺を追加してください";
        stage.append(empty);
      } else if (!v.src) {
        const empty = document.createElement("div");
        empty.className = "preview-empty is-missing";
        empty.textContent = `不足: ${v.missing || "画が未着です"}`;
        stage.append(empty);
      } else {
        const box = document.createElement("div");
        box.className = v.crop ? "preview-crop-box" : "preview-visual";
        const mediaEl = document.createElement(v.role === "video" ? "video" : "img");
        mediaEl.src = v.src;
        if (v.role === "video") {
          mediaEl.muted = true;
          mediaEl.playsInline = true;
          mediaEl.preload = "metadata";
        } else {
          mediaEl.alt = v.roleLabel || "場面の画";
        }
        box.append(mediaEl);
        stage.append(box);
        if (v.crop) renderCroppedMedia(box, mediaEl, v.crop);
        activeMediaEl = mediaEl;
      }
    }
    if (v?.role === "video" && activeMediaEl && activeMediaEl.tagName === "VIDEO") {
      const targetSec = ((v.inMs || 0) + (playheadMs - v.startMs)) / 1000;
      if (Math.abs((activeMediaEl.currentTime || 0) - targetSec) > 0.25) {
        try { activeMediaEl.currentTime = targetSec; } catch { /* ignore until loaded */ }
      }
      if (playing && activeMediaEl.paused) activeMediaEl.play().catch(() => {});
      if (!playing && !activeMediaEl.paused) activeMediaEl.pause();
    }

    const text = activeSubtitleAt(playheadMs);
    if (subtitleWrap && subtitleText) {
      subtitleText.textContent = text;
      subtitleWrap.classList.toggle("is-visible", Boolean(text));
    }
    syncAudioMix(playing);
  }

  function stopSolo() {
    if (!soloUseId) return;
    const prevEl = audioElements.get(soloUseId);
    const prevBtn = soloButtons.get(soloUseId);
    const prevRow = document.querySelector(`[data-audio-row="${soloUseId}"]`);
    if (prevEl) prevEl.pause();
    if (prevBtn) prevBtn.textContent = "個別で聞く";
    if (prevRow) prevRow.classList.remove("is-playing");
    soloUseId = null;
  }

  function pauseMix() {
    playing = false;
    playBtn.textContent = "▶ 一緒に再生";
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (activeMediaEl?.tagName === "VIDEO") activeMediaEl.pause();
    syncAudioMix(false);
  }

  function tick(now) {
    if (!playing) return;
    const dt = now - lastTick;
    lastTick = now;
    const next = playheadMs + dt;
    if (next >= totalMs) {
      renderAt(totalMs);
      pauseMix();
      return;
    }
    renderAt(next);
    rafId = requestAnimationFrame(tick);
  }

  playBtn.addEventListener("click", () => {
    stopSolo();
    if (playing) {
      pauseMix();
      return;
    }
    if (totalMs <= 0) return;
    if (playheadMs >= totalMs) playheadMs = 0;
    playing = true;
    playBtn.textContent = "❚❚ 一時停止";
    lastTick = performance.now();
    renderAt(playheadMs);
    rafId = requestAnimationFrame(tick);
  });

  stopBtn?.addEventListener("click", () => {
    stopSolo();
    pauseMix();
    renderAt(Number(data.initialPlayheadMs) || 0);
  });

  scrubber.addEventListener("input", () => {
    stopSolo();
    renderAt(Number(scrubber.value) || 0);
  });

  subFallback?.addEventListener("change", () => renderAt(playheadMs));

  for (const [useId, btn] of soloButtons.entries()) {
    const audioData = audios.find(a => a.useId === useId);
    const el = audioElements.get(useId);
    if (!audioData || !el) continue;
    btn.addEventListener("click", () => {
      pauseMix();
      if (soloUseId === useId) {
        stopSolo();
        return;
      }
      stopSolo();
      soloUseId = useId;
      btn.textContent = "■ 停止";
      const row = document.querySelector(`[data-audio-row="${useId}"]`);
      if (row) row.classList.add("is-playing");
      try { el.currentTime = (audioData.inMs || 0) / 1000; } catch { /* ignore */ }
      el.play().catch(() => {});
    });
    el.addEventListener("timeupdate", () => {
      if (soloUseId !== useId) return;
      if (audioData.outMs !== undefined && el.currentTime * 1000 >= audioData.outMs) {
        stopSolo();
      }
    });
    el.addEventListener("ended", () => {
      if (soloUseId === useId) stopSolo();
    });
  }

  for (const box of muteBoxes.values()) {
    box.addEventListener("change", () => syncAudioMix(playing));
  }

  renderAt(playheadMs);
})();
