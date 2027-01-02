(() => {
  const dataEl = document.getElementById("preview-data");
  const focusTargetId = document.body.dataset.focusUse;
  const projectFile = document.body.dataset.projectFile || "";
  const bodyRevId = document.body.dataset.revisionId || "";
  const bodySceneId = document.body.dataset.sceneId || "";
  const isDraft = document.body.dataset.isDraft === "1";
  const bodyBackRaw = document.body.dataset.backJson || "";
  const pageSavedAt = document.body.dataset.savedAt || "";

  function fillSelects(panel) {
    for (const select of panel.querySelectorAll("select[data-fill]")) {
      if (select.closest("details") !== panel) continue;
      const options = document.getElementById(select.dataset.fill).content.cloneNode(true);
      const current = select.value;
      const chosen = [...options.querySelectorAll("option")].find(o => o.value === current);
      if (chosen) chosen.setAttribute("selected", "");
      // A choice that no longer exists must stay visible instead of turning into another one.
      if (current && !chosen) options.prepend(select.selectedOptions[0]);
      select.replaceChildren(options);
      delete select.dataset.fill;
    }
  }
  for (const panel of document.querySelectorAll("details[open]")) fillSelects(panel);
  document.addEventListener("toggle", event => { if (event.target.open) fillSelects(event.target); }, true);

  // Autosave status controller
  const saveStatusEl = document.getElementById("save-status");
  const saveTimeEl = document.getElementById("save-time");
  const saveDetailEl = document.getElementById("save-detail");
  const saveRetryBtn = document.getElementById("save-retry");
  const localRecBanner = document.getElementById("local-recovery-banner");
  const localRecDetail = document.getElementById("local-recovery-detail");
  const localRecApply = document.getElementById("local-recovery-apply");
  const localRecDiscard = document.getElementById("local-recovery-discard");

  const pendingKey = projectFile ? `fff.pending.${projectFile}` : "";
  const versionLabel = saveStatusEl?.dataset.versionLabel || (isDraft ? "作業案" : "固定版");
  let saveState = "saved";
  let currentFocusUse = focusTargetId || "";
  let currentPlayheadMs = 0;
  let saveTimer = null;
  let saveInFlight = false;
  let queuedPayload = null;
  let lastFailedPayload = null;
  let localCounter = 0;

  const formatClock = iso => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("ja-JP", { hour12: false });
  };

  function setSaveUI(state, { detail = "", savedAt = "" } = {}) {
    saveState = state;
    if (!saveStatusEl) return;
    saveStatusEl.dataset.saveState = state;
    if (state === "saved") {
      saveStatusEl.textContent = `${versionLabel} ・ 保存済み`;
      if (savedAt && saveTimeEl) saveTimeEl.textContent = formatClock(savedAt);
      if (saveDetailEl) { saveDetailEl.hidden = true; saveDetailEl.textContent = ""; }
      if (saveRetryBtn) saveRetryBtn.hidden = true;
    } else if (state === "dirty") {
      saveStatusEl.textContent = `${versionLabel} ・ 未保存`;
      if (saveDetailEl) {
        saveDetailEl.hidden = !detail;
        saveDetailEl.textContent = detail || "";
      }
      if (saveRetryBtn) saveRetryBtn.hidden = true;
    } else if (state === "saving") {
      saveStatusEl.textContent = `${versionLabel} ・ 保存中…`;
      if (saveRetryBtn) saveRetryBtn.hidden = true;
    } else if (state === "error") {
      saveStatusEl.textContent = `${versionLabel} ・ 保存失敗`;
      if (saveDetailEl) {
        saveDetailEl.hidden = false;
        saveDetailEl.textContent = `${detail || "保存できませんでした。"}（このまま閉じると未保存分が失われる可能性があります）`;
      }
      if (saveRetryBtn) saveRetryBtn.hidden = false;
    }
  }

  function writeLocalPending(patch) {
    if (!pendingKey) return;
    try {
      localStorage.setItem(pendingKey, JSON.stringify({
        baseSavedAt: document.body.dataset.savedAt || pageSavedAt,
        savedAt: new Date().toISOString(),
        patch,
      }));
    } catch { /* ignore quota errors */ }
  }

  function readLocalPending() {
    if (!pendingKey) return null;
    try {
      const raw = localStorage.getItem(pendingKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function clearLocalPending() {
    if (!pendingKey) return;
    try { localStorage.removeItem(pendingKey); } catch { /* ignore */ }
  }

  function buildResumePayload(extra = {}) {
    let back = undefined;
    if (bodyBackRaw) {
      try { back = JSON.parse(bodyBackRaw); } catch { back = undefined; }
    }
    const subPosEl = document.getElementById("subtitle-position");
    const subFallbackEl = document.getElementById("subtitle-event-fallback");
    return {
      file: projectFile,
      revisionId: bodyRevId || null,
      sceneId: bodySceneId || null,
      useId: currentFocusUse,
      back,
      playheadMs: Math.round(currentPlayheadMs),
      subtitlePosition: subPosEl?.value || "bottom",
      subtitleEventFallback: subFallbackEl ? Boolean(subFallbackEl.checked) : true,
      ...extra,
    };
  }

  async function flushAutosave(payload) {
    if (!projectFile) return;
    if (saveInFlight) {
      queuedPayload = payload;
      return;
    }
    saveInFlight = true;
    const reqCounter = localCounter;
    setSaveUI("saving");
    try {
      const res = await fetch("/autosave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 202 && json.pending) {
        lastFailedPayload = payload;
        setSaveUI("dirty", { detail: json.error || "未確定の入力のため、まだ作業案には反映されていません。" });
      } else if (!res.ok || !json.ok) {
        lastFailedPayload = payload;
        setSaveUI("error", { detail: json.error || "保存に失敗しました。" });
      } else {
        if (json.savedAt) document.body.dataset.savedAt = json.savedAt;
        lastFailedPayload = null;
        screening?.dispatchEvent(new Event("saved"));
        if (reqCounter === localCounter && !queuedPayload) {
          clearLocalPending();
          setSaveUI("saved", { savedAt: json.savedAt || "" });
        }
      }
    } catch {
      lastFailedPayload = payload;
      setSaveUI("error", { detail: "サーバーに接続できないため保存できませんでした。" });
    } finally {
      saveInFlight = false;
      if (queuedPayload) {
        const next = queuedPayload;
        queuedPayload = null;
        flushAutosave(next);
      }
    }
  }

  function scheduleAutosave({ draftPatch = null, delay = 350 } = {}) {
    if (!projectFile) return;
    localCounter += 1;
    const payload = buildResumePayload(draftPatch ? { draftPatch } : {});
    if (draftPatch) {
      writeLocalPending(draftPatch);
      setSaveUI("dirty", { detail: "自動保存待機中…" });
    } else if (saveState === "saved") {
      setSaveUI("dirty");
    }
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flushAutosave(payload);
    }, delay);
  }

  saveRetryBtn?.addEventListener("click", () => {
    const payload = lastFailedPayload || buildResumePayload();
    flushAutosave(payload);
  });

  window.addEventListener("beforeunload", event => {
    if (saveState === "dirty" || saveState === "saving" || saveState === "error") {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  // Restore / discard browser-local unsaved draft diffs if present
  function findFormForPatch(patch) {
    if (!patch?.action) return null;
    for (const form of document.querySelectorAll("form[data-autosave-action]")) {
      if (form.dataset.autosaveAction !== patch.action) continue;
      if ((form.dataset.sceneId || "") !== (patch.sceneId || "")) continue;
      if (patch.action === "event-update" && (form.dataset.eventId || "") !== (patch.eventId || "")) continue;
      if (patch.action === "use-update" && (form.dataset.useId || "") !== (patch.useId || "")) continue;
      return form;
    }
    return null;
  }

  function readFormPatch(form) {
    const fd = new FormData(form);
    const patch = {};
    for (const [k, v] of fd.entries()) {
      if (["file", "back", "focusUse", "currentSceneId"].includes(k)) continue;
      patch[k] = String(v);
    }
    return patch;
  }

  const pendingLocal = readLocalPending();
  if (isDraft && pendingLocal?.patch && localRecBanner) {
    const form = findFormForPatch(pendingLocal.patch);
    const current = form ? readFormPatch(form) : null;
    const differs = form && Object.keys(pendingLocal.patch).some(k => {
      if (["action", "sceneId", "eventId", "useId"].includes(k)) return false;
      return String(current[k] ?? "") !== String(pendingLocal.patch[k] ?? "");
    });
    if (differs) {
      localRecBanner.hidden = false;
      if (localRecDetail) {
        localRecDetail.textContent = `控え時刻: ${formatClock(pendingLocal.savedAt)}（現在の保存内容と差分があります）`;
      }
      localRecApply?.addEventListener("click", () => {
        for (const [k, v] of Object.entries(pendingLocal.patch)) {
          const el = form.elements.namedItem(k);
          if (el && "value" in el) el.value = String(v);
        }
        const details = form.closest("details");
        if (details) details.open = true;
        localRecBanner.hidden = true;
        scheduleAutosave({ draftPatch: pendingLocal.patch, delay: 50 });
      });
      localRecDiscard?.addEventListener("click", () => {
        clearLocalPending();
        localRecBanner.hidden = true;
      });
    } else if (!pendingLocal.baseSavedAt || pendingLocal.baseSavedAt === pageSavedAt) {
      clearLocalPending();
    }
  }

  // Bind autosave to draft edit forms
  if (isDraft) {
    for (const form of document.querySelectorAll("form[data-autosave-action]")) {
      const onChange = () => {
        scheduleAutosave({ draftPatch: readFormPatch(form), delay: 350 });
      };
      form.addEventListener("input", onChange);
      form.addEventListener("change", onChange);
      form.addEventListener("submit", () => {
        if (saveTimer) {
          clearTimeout(saveTimer);
          saveTimer = null;
        }
        // Let native submit proceed; prevent false beforeunload prompt during intentional save.
        saveState = "saving";
      });
    }
  }

  // Track focused use card selection for resume
  for (const card of document.querySelectorAll(".use-card[data-use-id]")) {
    const selectUse = () => {
      const nextId = card.dataset.useId || "";
      if (!nextId || nextId === currentFocusUse) return;
      currentFocusUse = nextId;
      for (const other of document.querySelectorAll(".use-card.is-focused")) other.classList.remove("is-focused");
      card.classList.add("is-focused");
      scheduleAutosave({ delay: 250 });
    };
    card.addEventListener("click", selectUse);
    card.addEventListener("focusin", selectUse);
  }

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

  // Pair first on the server by name only; the recordings are sent once, on submit.
  const batch = document.getElementById("batch-form");
  if (batch) {
    const check = document.getElementById("batch-check");
    const submit = batch.querySelector('button[type="submit"]');
    let turn = 0;
    const show = (errors, rows = []) => {
      check.replaceChildren();
      for (const message of errors) {
        const p = document.createElement("p");
        p.className = "batch-error";
        p.textContent = message;
        check.append(p);
      }
      if (rows.length) {
        const list = document.createElement("ol");
        for (const row of rows) {
          const li = document.createElement("li");
          const name = document.createElement("strong");
          name.textContent = row.name || "（音声なし）";
          li.append(name, " " + (row.text || "（本文なし）"));
          list.append(li);
        }
        check.append(list);
      }
    };
    const base = () => {
      const body = new FormData();
      body.set("file", batch.dataset.projectFile);
      body.set("lines", batch.elements.lines.value);
      for (const text of batch.elements.texts.files) body.append("texts", text, text.name);
      return body;
    };
    const send = async body => {
      const res = await fetch("/batch", { method: "POST", body });
      const result = await res.json();
      if (!res.ok) throw Object.assign(Error("batch"), { errors: result.errors });
      return result;
    };
    const preview = async () => {
      const mine = ++turn;
      submit.disabled = true;
      if (!batch.elements.audio.files.length) return show([]);
      const body = base();
      for (const audio of batch.elements.audio.files) body.append("audioName", audio.name);
      try {
        const result = await send(body);
        if (mine !== turn) return;
        show(result.errors, result.rows);
        submit.disabled = result.errors.length > 0;
      } catch (err) {
        if (mine === turn) show(err.errors || ["対応を確かめられません。画面を読み込み直してください。"]);
      }
    };
    for (const field of ["audio", "texts", "lines"]) batch.elements[field].addEventListener("input", preview);
    batch.addEventListener("submit", async event => {
      event.preventDefault();
      ++turn;
      submit.disabled = true;
      const body = base();
      body.set("commit", "1");
      for (const field of ["source", "pauseMs", "terms"]) body.set(field, batch.elements[field].value);
      body.set("sceneId", batch.dataset.sceneId);
      for (const audio of batch.elements.audio.files) body.append("audio", audio, audio.name);
      check.textContent = "取り込み中…";
      try {
        await send(body);
        location.reload();
      } catch (err) {
        show(err.errors || ["取り込めませんでした。作品は変わっていません。"]);
        submit.disabled = false;
      }
    });
  }

  const screening = document.getElementById("screening");
  if (screening) {
    const video = screening.querySelector("video");
    const start = document.getElementById("export-start");
    const cancel = document.getElementById("export-cancel");
    const status = document.getElementById("export-status");
    const error = document.getElementById("export-error");
    const list = document.getElementById("screening-list");
    const watch = document.getElementById("screening-watch");
    const version = document.getElementById("screening-version");
    let state, selected, poll, sequence = 0, lastWrite = 0;
    const difference = item => item.changed ? "今の作業案と差あり" : "保存済みの作業案と同じ編集内容";
    const showError = message => {
      error.hidden = !message;
      error.textContent = message;
    };
    async function request(body) {
      body.set("file", projectFile);
      const response = await fetch("/screening", { method: "POST", body, keepalive: true });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      return result;
    }
    function showWatch(saved) {
      const ranges = saved?.ranges || [];
      const sec = ms => (ms / 1000).toFixed(2) + "秒";
      watch.textContent = !ranges.length ? "未視聴" :
        (saved.complete ? "全編視聴済み" : "途中") + " ・ 位置 " + sec(saved.position) +
        " ・ 見た範囲 " + ranges.map(([a,b]) => sec(a) + "〜" + sec(b)).join("、");
    }
    const canWatch = () => selected && video.readyState && Number.isFinite(video.duration);
    function watchFields() {
      const played = video.played;
      const ranges = Array.from({ length: played.length }, (_,i) =>
        [Math.round(played.start(i)*1000), Math.round(played.end(i)*1000)]);
      return { id: selected, position: Math.round(video.currentTime*1000), ranges: JSON.stringify(ranges) };
    }
    function saveWatch() {
      if (!canWatch()) return;
      lastWrite = Date.now();
      const id = selected;
      request(new URLSearchParams({ action: "watch", ...watchFields() }))
        .then(result => {
          const saved = result.outputs.find(o => o.id === id)?.watch;
          const item = state.outputs.find(o => o.id === id);
          const finished = saved?.complete && !item?.watch?.complete;
          if (item) item.watch = saved;
          if (id === selected) showWatch(saved);
          if (finished) showMarks();
        }).catch(err => showError("試写位置を保存できません ・ " + err.message));
    }
    const markList = document.getElementById("mark-list");
    const markStatus = document.getElementById("mark-status");
    const wholeForm = document.getElementById("whole-form");
    const reactions = [...wholeForm.elements.reaction.options].map(o => [o.value, o.text]);
    const clock = ms => Math.floor(ms / 60000) + ":" + (ms % 60000 / 1000).toFixed(1).padStart(4, "0");
    const unsaved = new Set();
    const el = (tag, props = {}, ...children) => {
      const node = Object.assign(document.createElement(tag), props);
      node.append(...children);
      return node;
    };
    function keepMarks(result) {
      for (const next of result.outputs) {
        const item = state.outputs.find(o => o.id === next.id);
        if (item) Object.assign(item, { marks: next.marks, watch: next.watch });
      }
      showMarks();
    }
    const conditionText = mark => {
      const c = mark.conditions;
      return [
        mark.watch.complete ? "全編を見た後" : "途中までの試写",
        "subtitles" in c ? "字幕" + (c.subtitles ? "あり" : "なし") : "",
        c.muted ? "消音" : "volume" in c ? "音量 " + Math.round(c.volume * 100) + "%" : "",
        c.rate && c.rate !== 1 ? c.rate + "倍速" : "",
      ].filter(Boolean).join(" ・ ");
    };
    // 欄は一度だけ作る。定期の更新で作り直すと、書きかけの感想が消える。
    function markItem(mark) {
      const moment = mark.scope === "moment";
      const saved = el("span", { className: "muted", role: "status" });
      const range = { startMs: mark.startMs, endMs: mark.endMs };
      const reaction = el("select", {}, ...reactions.map(([value, label]) => new Option(label, value)));
      reaction.value = mark.reaction;
      const text = el("textarea", { rows: 2, maxLength: 5000, value: mark.text });
      let timer, version = 0;
      async function save(values) {
        const mine = ++version;
        saved.textContent = "保存中";
        try {
          const result = await request(new URLSearchParams({ action: "mark-edit", mark: mark.id, ...values }));
          keepMarks(result);
          if (mine === version && !timer) { unsaved.delete(flush); saved.textContent = "保存済み"; }
          return true;
        } catch (err) {
          saved.textContent = "未保存 ・ " + err.message;
          return false;
        }
      }
      function flush() {
        clearTimeout(timer);
        timer = null;
        return save({ text: text.value, reaction: reaction.value });
      }
      text.oninput = () => {
        unsaved.add(flush);
        saved.textContent = "未保存";
        clearTimeout(timer);
        timer = setTimeout(flush, 700);
      };
      text.onblur = () => { if (timer) flush(); };
      reaction.onchange = () => { unsaved.add(flush); flush(); };
      const remove = el("button", { className: "small", textContent: "取り消す" });
      remove.onclick = async () => {
        if (unsaved.has(flush) && !await flush()) return;
        try {
          keepMarks(await request(new URLSearchParams({ action: "mark-remove", mark: mark.id })));
          const undo = el("button", { className: "small", textContent: "元に戻す" });
          undo.onclick = async () => {
            try {
              keepMarks(await request(new URLSearchParams({ action: "mark-restore", mark: mark.id })));
              markStatus.textContent = "印を戻しました";
            } catch (err) { markStatus.textContent = "戻せません ・ " + err.message; }
          };
          markStatus.replaceChildren("印を取り消しました ", undo);
          undo.focus();
        } catch (err) { saved.textContent = "取り消せません ・ " + err.message; }
      };
      const node = el("li");
      node.dataset.mark = mark.id;
      const head = el("div", { className: "row" });
      if (moment) {
        const open = el("button", { className: "small", textContent: clock(mark.atMs) + " を開く" });
        open.onclick = () => { video.pause(); video.currentTime = (range.startMs ?? mark.atMs) / 1000; };
        head.append(open, el("strong", { textContent: [mark.context.sceneTitle, mark.context.eventText].filter(Boolean).join(" ・ ") }));
      } else head.append(el("strong", { textContent: "全体の感想" }));
      head.append(remove);
      node.append(head);
      if (mark.context.missing.length) node.append(el("p", { className: "mark-missing",
        textContent: "この時の不足 ・ " + mark.context.missing.map(m => m.reason).join("、") }));
      node.append(el("div", { className: "row mark-fields" }, el("label", {}, "反応（任意）", reaction), el("label", { className: "mark-text" }, "感想", text)));
      if (moment) {
        const label = el("span");
        const show = () => { clear.hidden = range.startMs === undefined; label.textContent = range.startMs === undefined ? "範囲なし（印の時刻だけ）" : "範囲 " + clock(range.startMs) + "〜" + clock(range.endMs); };
        const setRange = async next => {
          const before = { ...range };
          Object.assign(range, next);
          if (!await save({ startMs: range.startMs ?? "", endMs: range.endMs ?? "" })) Object.assign(range, before);
          show();
        };
        const here = () => Math.round(video.currentTime * 1000);
        const from = el("button", { className: "small", textContent: "今の位置から" });
        from.onclick = () => setRange({ startMs: here(), endMs: range.endMs ?? mark.atMs });
        const to = el("button", { className: "small", textContent: "今の位置まで" });
        to.onclick = () => setRange({ startMs: range.startMs ?? mark.atMs, endMs: here() });
        const clear = el("button", { className: "small", textContent: "範囲を外す" });
        clear.onclick = () => setRange({ startMs: undefined, endMs: undefined });
        show();
        node.append(el("div", { className: "row" }, label, from, to, clear));
      }
      const details = el("details", {}, el("summary", { textContent: "印を付けた時の記録" }), el("p", { textContent: conditionText(mark) }));
      if (moment) details.append(el("p", { textContent: "素材 ・ " + (mark.context.uses.map(u => u.name).join("、") || "なし") }));
      const intent = [mark.intent.presentation, mark.intent.revisionLabel, mark.intent.revisionNote].filter(Boolean).join(" ・ ");
      if (intent) details.append(el("p", { textContent: "作品の見せ方・版のメモ ・ " + intent }));
      node.append(details, saved);
      return node;
    }
    function showMarks() {
      const item = state.outputs.find(o => o.id === selected);
      const marks = (item?.marks ?? []).filter(m => !m.removedAt)
        .sort((a,b) => (a.atMs ?? Infinity) - (b.atMs ?? Infinity) || a.createdAt.localeCompare(b.createdAt));
      const others = state.outputs.filter(o => o.id !== selected)
        .reduce((n,o) => n + o.marks.filter(m => !m.removedAt).length, 0);
      document.getElementById("marks-title").textContent = "この動画の印と感想 " + marks.length + "件" +
        (others ? "（ほかの動画に " + others + "件）" : "");
      document.getElementById("whole-scope").textContent = item?.watch?.complete
        ? "全編を見た後の感想として残ります。" : "まだ途中までの試写なので、途中までの感想として残ります。";
      const existing = new Map([...markList.children].map(node => [node.dataset.mark, node]));
      const wanted = marks.map(m => existing.get(m.id) ?? markItem(m));
      for (const node of existing.values()) if (!wanted.includes(node)) node.remove();
      // 位置が合っている欄は動かさない。動かすと入力中のフォーカスが外れる。
      wanted.forEach((node, i) => { if (markList.children[i] !== node) markList.insertBefore(node, markList.children[i] ?? null); });
    }
    async function addMark(values) {
      if (!canWatch()) throw Error("動画を再生できる状態になってから付けてください。");
      const conditions = JSON.stringify({
        subtitles: [...video.textTracks].some(t => t.mode === "showing"),
        muted: video.muted, volume: video.volume, rate: video.playbackRate, width: innerWidth,
      });
      keepMarks(await request(new URLSearchParams({ action: "mark", ...watchFields(), conditions, ...values })));
    }
    const markNow = async () => {
      const at = Math.round(video.currentTime * 1000);
      try {
        await addMark({ scope: "moment" });
        markStatus.textContent = clock(at) + " に印を付けました";
      } catch (err) { markStatus.textContent = "印を保存できません ・ " + err.message; }
    };
    document.getElementById("mark-add").onclick = markNow;
    document.addEventListener("keydown", event => {
      if (event.key.toLowerCase() !== "m" || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      if (event.target.closest?.("input, textarea, select, [contenteditable]") || !canWatch()) return;
      event.preventDefault();
      markNow();
    });
    wholeForm.onsubmit = async event => {
      event.preventDefault();
      const button = wholeForm.querySelector("button");
      button.disabled = true;
      try {
        await addMark({ scope: "whole", reaction: wholeForm.elements.reaction.value, text: wholeForm.elements.text.value });
        wholeForm.reset();
        markStatus.textContent = "全体の感想を保存しました";
      } catch (err) { markStatus.textContent = "感想を保存できません ・ " + err.message; }
      button.disabled = false;
    };
    window.addEventListener("pagehide", () => { for (const flush of unsaved) flush(); });
    video.ontimeupdate = () => {
      if (!video.paused && Date.now() - lastWrite > 1500) saveWatch();
    };
    video.onpause = saveWatch;
    video.onseeked = saveWatch;
    window.addEventListener("pagehide", saveWatch);
    video.onerror = () => showError("この動画を再生できません。出力ファイルと再生環境を確認してください。");
    function selectOutput() {
      const item = state.outputs.find(o => o.id === list.value);
      if (!item) return;
      version.textContent = "試写対象 ・ 固定版 " + item.revisionId + " ・ 動画 " + item.id.slice(0,8) + " ・ " + difference(item);
      document.getElementById("screening-excluded").textContent = item.excluded.length
        ? "不足・除外 " + item.excluded.join("、") : "";
      document.getElementById("screening-publish").href = "/publish?" + new URLSearchParams({ file: projectFile, id: item.id });
      if (selected === item.id && video.hidden === !item.available) return showMarks();
      saveWatch();
      video.pause();
      selected = item.id;
      markStatus.textContent = "";
      showMarks();
      document.getElementById("mark-add").disabled = !item.available;
      video.replaceChildren();
      video.removeAttribute("src");
      video.hidden = !item.available;
      watch.textContent = item.available ? "" : "出力ファイルがありません。";
      if (!item.available) { video.load(); return; }
      const src = "/screening?" + new URLSearchParams({ file: projectFile, id: selected });
      video.onloadedmetadata = () => {
        showWatch(item.watch);
        const pos = (item.watch?.position || 0) / 1000;
        if (pos) video.currentTime = Math.min(pos, video.duration);
      };
      video.src = src;
      if (item.subtitles) {
        const track = document.createElement("track");
        Object.assign(track, { kind: "subtitles", srclang: "ja", label: "日本語", default: true, src: src + "&subtitles" });
        video.append(track);
      }
    }
    list.onchange = selectOutput;
    async function refresh(action = "status") {
      clearTimeout(poll);
      const seq = ++sequence;
      const body = new URLSearchParams({ action, revision: bodyRevId, id: state?.job?.id || "" });
      if (action === "start") {
        if (saveState !== "saved") return showError("作業案の保存完了後に書き出してください。");
        start.disabled = true;
        for (const row of screening.querySelectorAll(".approval")) {
          if (row.querySelector("input").checked) body.append("confirm", JSON.stringify([
            row.dataset.use, row.dataset.asset, row.querySelector("input:not([type])").value,
          ]));
        }
      }
      try {
        const next = await request(body);
        if (seq !== sequence) return;
        if (action === "start") {
          for (const row of screening.querySelectorAll(".approval")) {
            const box = row.querySelector("input");
            if (box.checked && next.confirmed.includes(row.dataset.use)) {
              row.classList.remove("approval");
              row.textContent = box.parentElement.textContent.trim() + "済み";
            }
          }
        }
        const { job, outputs } = next;
        const running = job?.state === "running";
        const finished = state?.job?.state === "running" && job?.state === "success";
        state = next;
        start.disabled = !!running;
        cancel.hidden = !running;
        status.textContent = job ? job.message + " ・ 固定版 " + job.revisionId + " ・ " + difference(job) : "未出力";
        if (running) poll = setTimeout(() => refresh(), 400);
        document.getElementById("screening-player").hidden = !outputs.length;
        if (outputs.length) {
          list.replaceChildren(...outputs.map((o,i) => new Option(
            (i ? "以前の成功版" : "最後の成功版") + " ・ 固定版 " + o.revisionId + " ・ " +
            (o.createdAt ? new Date(o.createdAt).toLocaleString("ja-JP") : "") + " ・ " + o.id.slice(0,8), o.id)));
          const wanted = finished && video.paused ? job.id : selected || state.last;
          if (outputs.some(o => o.id === wanted)) list.value = wanted;
          selectOutput();
        }
      } catch (err) {
        if (seq !== sequence) return;
        start.disabled = false;
        showError(err.message);
        if (state?.job?.state === "running") poll = setTimeout(() => refresh(), 1500);
      }
    }
    start.onclick = () => { showError(""); refresh("start"); };
    cancel.onclick = () => refresh("cancel");
    screening.addEventListener("saved", () => refresh());
    refresh();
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
  currentPlayheadMs = playheadMs;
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
  subPos?.addEventListener("change", () => {
    updateSubtitlePosition();
    scheduleAutosave({ delay: 250 });
  });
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
    currentPlayheadMs = playheadMs;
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

  screening?.querySelector("video").addEventListener("play", () => { pauseMix(); stopSolo(); });
  playBtn.addEventListener("click", () => {
    screening?.querySelector("video").pause();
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
    scheduleAutosave({ delay: 350 });
  });

  subFallback?.addEventListener("change", () => {
    renderAt(playheadMs);
    scheduleAutosave({ delay: 250 });
  });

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
