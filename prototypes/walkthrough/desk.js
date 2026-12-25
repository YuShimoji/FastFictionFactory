const store = openWalkthroughStore();
const app = document.getElementById('app');

let playing = false;
let rafId = null;
let lastFrameAt = 0;
let revertedNotice = '';

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getActiveCropId(scene) {
  if (!scene?.assetId) return null;
  const asset = ASSETS[scene.assetId];
  const saved = store.state.crops[scene.id];
  return saved && asset.crops[saved] ? saved : scene.initialCrop || asset.defaultCrop;
}

function cropImgStyle(crop) {
  return `object-position:${crop.objectPosition};transform-origin:${crop.transformOrigin};transform:scale(${crop.scale})`;
}

function renderMediaBox(scene, cropId, options = {}) {
  const { mini = false, tag = '' } = options;
  if (!scene.assetId) {
    if (mini) return '<div class="missing-mini">画なし</div>';
    return `<div class="missing-frame" role="img" aria-label="${escapeHtml(scene.title)}：画がまだありません">
      <strong>画がまだありません</strong>
      <span>不足：実素材が未取得です</span>
    </div>`;
  }
  const asset = ASSETS[scene.assetId];
  const crop = asset.crops[cropId] || asset.crops[asset.defaultCrop];
  const tagHtml = tag ? `<span class="stage-tag">${escapeHtml(tag)}</span>` : '';
  return `<div class="crop-box" data-asset-id="${escapeHtml(asset.id)}" data-crop-id="${escapeHtml(crop.id)}">
    <img src="${escapeHtml(asset.url)}" alt="${escapeHtml(scene.title)}（${escapeHtml(crop.name)}）" style="${escapeHtml(cropImgStyle(crop))}" data-fallback-file="${escapeHtml(asset.file)}" data-mini="${mini ? '1' : '0'}">
    ${tagHtml}
  </div>`;
}

function attachImageFallbacks(root) {
  for (const img of root.querySelectorAll('img[data-fallback-file]')) {
    img.addEventListener('error', () => {
      const box = img.parentElement;
      if (!box) return;
      const mini = img.dataset.mini === '1';
      const file = img.dataset.fallbackFile;
      if (mini) {
        box.className = 'missing-mini';
        box.textContent = '不足';
      } else {
        box.className = 'missing-frame';
        box.innerHTML = `<strong>素材が見つかりません</strong><span>不足：${escapeHtml(file)}</span>`;
      }
    }, { once: true });
  }
}

function renderStage(scene) {
  const cropId = getActiveCropId(scene);
  const change = store.state.lastChange;
  const canCompare = Boolean(
    store.state.comparing &&
    change &&
    change.sceneId === scene.id &&
    scene.assetId
  );

  if (canCompare) {
    const asset = ASSETS[scene.assetId];
    const fromCrop = asset.crops[change.from];
    const toCrop = asset.crops[change.to];
    return `<div class="stage-media compare-mode" data-scene-id="${escapeHtml(scene.id)}" data-crop-id="compare:${escapeHtml(change.from)}:${escapeHtml(change.to)}">
      <div class="compare-card">
        <span class="compare-label">前の画（${escapeHtml(fromCrop.name)}）</span>
        ${renderMediaBox(scene, change.from)}
      </div>
      <div class="compare-card">
        <span class="compare-label current">今の画（${escapeHtml(toCrop.name)}）</span>
        ${renderMediaBox(scene, change.to)}
      </div>
    </div>`;
  }

  const tag = change && change.sceneId === scene.id && scene.assetId
    ? `今の画：${ASSETS[scene.assetId].crops[cropId].name}`
    : '';
  return `<div class="stage-media" data-scene-id="${escapeHtml(scene.id)}" data-crop-id="${escapeHtml(cropId || 'none')}">
    ${renderMediaBox(scene, cropId, { tag })}
  </div>`;
}

function renderStrip(activeSceneId) {
  const columns = WORK.scenes
    .map(sc => `${Math.max(1, sc.end - sc.start)}fr`)
    .join(' ');
  const items = WORK.scenes.map(sc => {
    const cropId = getActiveCropId(sc);
    const isSelected = sc.id === activeSceneId;
    const classes = ['strip-item'];
    if (isSelected) classes.push('selected');
    if (!sc.assetId) classes.push('missing');
    const cropName = sc.assetId ? ` ・ ${ASSETS[sc.assetId].crops[cropId].name}` : '';
    const aria = `${formatTime(sc.start)} ${sc.title}${cropName}`;
    return `<button type="button" class="${classes.join(' ')}" data-action="select-scene" data-scene-id="${escapeHtml(sc.id)}" data-crop-id="${escapeHtml(cropId || 'none')}" aria-pressed="${isSelected}" aria-label="${escapeHtml(aria)}">
      ${renderMediaBox(sc, cropId, { mini: true })}
      <span class="strip-caption"><small>${formatTime(sc.start)}</small>${escapeHtml(sc.stripLabel)}</span>
    </button>`;
  }).join('');
  return `<div class="strip" style="grid-template-columns:${columns}" role="group" aria-label="場面の帯">${items}</div>`;
}

function renderInspector(scene) {
  const range = `${formatTime(scene.start)} 〜 ${formatTime(scene.end)}`;
  const asset = scene.assetId ? ASSETS[scene.assetId] : null;
  const activeCropId = getActiveCropId(scene);
  const sharedOthers = getOtherScenesSharingAsset(scene);
  const change = store.state.lastChange;
  const isChangedHere = Boolean(change && change.sceneId === scene.id && asset);
  const parts = [];

  parts.push(`<h2>選んでいる場面</h2>`);
  parts.push(`<div><div class="scene-heading">${escapeHtml(scene.title)}</div><div class="scene-range">${range}</div></div>`);

  if (!asset) {
    parts.push(`<p class="desc">${escapeHtml(scene.summary)}</p>`);
    if (scene.note) parts.push(`<p class="note">${escapeHtml(scene.note)}</p>`);
  } else if (isChangedHere) {
    const fromCrop = asset.crops[change.from];
    const toCrop = asset.crops[change.to];
    const unchangedLines = sharedOthers.map(other => {
      const otherCropName = asset.crops[getActiveCropId(other)].name;
      return `${formatTime(other.start)} ${other.stripLabel}（${otherCropName}のまま）`;
    });
    parts.push(`<div class="status-box" role="status">
      <strong>この場面を「${escapeHtml(toCrop.name)}」に替えました</strong>
      <span>変更：${formatTime(scene.start)} ${escapeHtml(scene.stripLabel)}</span>
      <span>画角：${escapeHtml(fromCrop.name)} → ${escapeHtml(toCrop.name)}</span>
      ${unchangedLines.length ? `<span>不変：${escapeHtml(unchangedLines.join('、'))}</span>` : ''}
    </div>`);
    if (!store.state.comparing) {
      parts.push(`<div class="preview-block">
      <span class="preview-label">前の画（${escapeHtml(fromCrop.name)}）</span>
      ${renderMediaBox(scene, change.from)}
    </div>`);
    }
    const compareLabel = store.state.comparing ? '見比べを閉じる' : '前の画と見比べる';
    parts.push(`<button type="button" class="go" data-action="toggle-compare">${compareLabel}</button>`);
    parts.push(`<button type="button" class="alt" data-action="revert-crop">元の画に戻す</button>`);
  } else if (Array.isArray(scene.cropOptions) && scene.cropOptions.length > 1) {
    const nextCropId = scene.cropOptions.find(id => id !== activeCropId) || scene.cropOptions[0];
    const nextCrop = asset.crops[nextCropId];
    if (revertedNotice) {
      parts.push(`<div class="status-box reverted" role="status"><strong>${escapeHtml(revertedNotice)}</strong></div>`);
    }
    parts.push(`<p class="desc">${escapeHtml(scene.summary)}</p>`);
    parts.push(`<div class="preview-block">
      <span class="preview-label">替える画の見本（${escapeHtml(nextCrop.name)}）</span>
      ${renderMediaBox(scene, nextCropId)}
    </div>`);
    parts.push(`<button type="button" class="go" data-action="swap-crop" data-crop-id="${escapeHtml(nextCropId)}">${escapeHtml(nextCrop.actionLabel || `${nextCrop.name}の画に替える`)}</button>`);
    if (sharedOthers.length) {
      const othersText = sharedOthers
        .map(sc => `${formatTime(sc.start)} ${sc.stripLabel}`)
        .join('・');
      parts.push(`<p class="note">替わるのはこの場面だけ。${escapeHtml(othersText)} はそのままです。</p>`);
    }
  } else {
    parts.push(`<p class="desc">${escapeHtml(scene.summary)}</p>`);
    if (change && sharedOthers.some(sc => sc.id === change.sceneId)) {
      const changedScene = getSceneById(change.sceneId);
      const changedCropName = asset.crops[getActiveCropId(changedScene)].name;
      const myCropName = asset.crops[activeCropId].name;
      parts.push(`<div class="status-box reverted" role="status">
        <strong>この場面は「${escapeHtml(myCropName)}」のままです</strong>
        <span>${formatTime(changedScene.start)} ${escapeHtml(changedScene.stripLabel)} は「${escapeHtml(changedCropName)}」に替わりました。</span>
      </div>`);
    }
    if (scene.note) parts.push(`<p class="note">${escapeHtml(scene.note)}</p>`);
  }

  if (asset) {
    parts.push(`<p class="scene-credit">素材：「${escapeHtml(asset.label)}」 ${escapeHtml(asset.author)}（${escapeHtml(asset.license)}）</p>`);
  }

  return parts.join('');
}

function renderCredits() {
  const uniqueAssets = Object.values(ASSETS);
  const creditList = uniqueAssets
    .map(a => `${a.label}: ${a.author}（${a.license}）`)
    .join(' ／ ');
  return `<footer class="credit">
    <p>${escapeHtml(WORK.sampleNotice)}</p>
    <p>素材：${escapeHtml(creditList)}</p>
    <p>${escapeHtml(WORK.adoptionNote)}</p>
  </footer>`;
}

function updatePlayheadUI() {
  const timeEl = document.getElementById('current-time');
  const scrubber = document.getElementById('scrubber');
  const playBtn = document.getElementById('play-btn');
  const ratio = (store.state.time / WORK.duration) * 100;
  if (timeEl) timeEl.textContent = formatTime(store.state.time);
  if (scrubber) {
    scrubber.value = String(store.state.time);
    scrubber.style.background = `linear-gradient(90deg, #14614f ${ratio}%, #d5dad6 ${ratio}%)`;
  }
  if (playBtn) {
    playBtn.textContent = playing ? '❚❚' : '▶';
    playBtn.setAttribute('aria-label', playing ? '一時停止' : '再生');
  }
}

function render(focusSelector = null) {
  const filledCount = WORK.scenes.filter(sc => Boolean(sc.assetId)).length;
  const activeScene = getSceneById(store.state.sceneId);
  const ratio = (store.state.time / WORK.duration) * 100;

  document.title = `${WORK.title} ｜ 制作画面（試作）`;
  app.innerHTML = `
    <header class="top">
      <div>
        <p class="kicker">作っている動画</p>
        <div class="title-row">
          <h1>${escapeHtml(WORK.title)}</h1>
          <span class="summary">${escapeHtml(WORK.durationLabel)} ・ ${WORK.scenes.length}場面のうち${filledCount}場面に画が入りました</span>
        </div>
      </div>
      <span class="save-badge ${store.saved ? '' : 'unsaved'}" role="status">${store.saved ? '自動保存済み' : '未保存'}</span>
    </header>
    <div class="cols">
      <section class="panel stage-panel" aria-label="動画の画面">
        ${renderStage(activeScene)}
        <div class="play-row">
          <button type="button" id="play-btn" class="play-btn" data-action="toggle-play" aria-label="${playing ? '一時停止' : '再生'}">${playing ? '❚❚' : '▶'}</button>
          <span id="current-time" class="time-text">${formatTime(store.state.time)}</span>
          <input id="scrubber" class="scrubber" type="range" min="0" max="${WORK.duration}" step="0.5" value="${store.state.time}" aria-label="再生位置" style="background:linear-gradient(90deg, #14614f ${ratio}%, #d5dad6 ${ratio}%)">
          <span class="time-text">${formatTime(WORK.duration)}</span>
        </div>
        <div class="meta-line">
          <span>声：${escapeHtml(WORK.narrationStatus)}</span>
          <span>いまの場面：${formatTime(activeScene.start)} ${escapeHtml(activeScene.title)}</span>
        </div>
        ${renderStrip(activeScene.id)}
      </section>
      <aside class="panel inspector" aria-label="選んでいる場面の操作">
        ${renderInspector(activeScene)}
      </aside>
    </div>
    ${renderCredits()}
  `;

  attachImageFallbacks(app);

  const scrubber = document.getElementById('scrubber');
  if (scrubber) {
    scrubber.addEventListener('input', () => {
      const value = Number(scrubber.value);
      seekTo(value, false);
    });
    scrubber.addEventListener('change', () => {
      const value = Number(scrubber.value);
      seekTo(value, true);
    });
  }

  if (focusSelector) {
    const target = app.querySelector(focusSelector);
    if (target) target.focus();
  }
}

function stopPlayback(persist = true) {
  playing = false;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (persist) store.save();
  updatePlayheadUI();
}

function syncSceneUI() {
  const activeScene = getSceneById(store.state.sceneId);
  const stagePanel = app.querySelector('.stage-panel');
  const currentStage = stagePanel?.querySelector('.stage-media');
  const currentMeta = stagePanel?.querySelector('.meta-line');
  const currentStrip = stagePanel?.querySelector('.strip');
  const currentInspector = app.querySelector('.inspector');
  if (!currentStage || !currentMeta || !currentStrip || !currentInspector) {
    render();
    return;
  }

  currentStage.outerHTML = renderStage(activeScene);
  currentMeta.innerHTML = `
    <span>声：${escapeHtml(WORK.narrationStatus)}</span>
    <span>いまの場面：${formatTime(activeScene.start)} ${escapeHtml(activeScene.title)}</span>
  `;
  currentStrip.outerHTML = renderStrip(activeScene.id);
  currentInspector.innerHTML = renderInspector(activeScene);

  const newStage = stagePanel.querySelector('.stage-media');
  const newStrip = stagePanel.querySelector('.strip');
  if (newStage) attachImageFallbacks(newStage);
  if (newStrip) attachImageFallbacks(newStrip);
  attachImageFallbacks(currentInspector);
  updatePlayheadUI();
}

function tick(now) {
  if (!playing) return;
  const elapsed = (now - lastFrameAt) / 1000;
  lastFrameAt = now;
  const nextTime = store.state.time + elapsed;
  if (nextTime >= WORK.duration) {
    store.state.time = WORK.duration;
    const endScene = findSceneAtTime(store.state.time);
    const sceneChanged = endScene.id !== store.state.sceneId;
    store.state.sceneId = endScene.id;
    stopPlayback(true);
    if (sceneChanged) syncSceneUI();
    return;
  }
  store.state.time = nextTime;
  const scene = findSceneAtTime(nextTime);
  if (scene.id !== store.state.sceneId) {
    store.state.sceneId = scene.id;
    store.state.comparing = false;
    revertedNotice = '';
    store.save();
    syncSceneUI();
  } else {
    updatePlayheadUI();
  }
  rafId = requestAnimationFrame(tick);
}

function startPlayback() {
  if (store.state.time >= WORK.duration) {
    store.state.time = 0;
    store.state.sceneId = findSceneAtTime(0).id;
  }
  if (store.state.comparing) {
    store.state.comparing = false;
    syncSceneUI();
  }
  playing = true;
  lastFrameAt = performance.now();
  updatePlayheadUI();
  rafId = requestAnimationFrame(tick);
}

function seekTo(seconds, persist = true) {
  const clamped = Math.max(0, Math.min(WORK.duration, seconds));
  const scene = findSceneAtTime(clamped);
  const sceneChanged = scene.id !== store.state.sceneId;
  store.state.time = clamped;
  store.state.sceneId = scene.id;
  if (sceneChanged) {
    store.state.comparing = false;
    revertedNotice = '';
  }
  if (persist) store.save();
  if (sceneChanged) {
    syncSceneUI();
  } else {
    updatePlayheadUI();
  }
}

app.addEventListener('click', event => {
  const btn = event.target.closest('button[data-action]');
  if (!btn) return;
  const { action } = btn.dataset;

  if (action === 'toggle-play') {
    if (playing) stopPlayback(true);
    else startPlayback();
    return;
  }

  if (action === 'select-scene') {
    const targetScene = getSceneById(btn.dataset.sceneId);
    store.state.time = targetScene.start;
    store.state.sceneId = targetScene.id;
    store.state.comparing = false;
    revertedNotice = '';
    store.save();
    render(`[data-action="select-scene"][data-scene-id="${targetScene.id}"]`);
    return;
  }

  if (action === 'swap-crop') {
    const scene = getSceneById(store.state.sceneId);
    const fromCrop = getActiveCropId(scene);
    const toCrop = btn.dataset.cropId;
    if (!scene.assetId || !toCrop || !ASSETS[scene.assetId].crops[toCrop]) return;
    store.state.crops[scene.id] = toCrop;
    store.state.lastChange = { sceneId: scene.id, from: fromCrop, to: toCrop };
    store.state.comparing = false;
    revertedNotice = '';
    store.save();
    render('[data-action="toggle-compare"]');
    return;
  }

  if (action === 'toggle-compare') {
    if (!store.state.lastChange) return;
    store.state.comparing = !store.state.comparing;
    store.save();
    render('[data-action="toggle-compare"]');
    return;
  }

  if (action === 'revert-crop') {
    const change = store.state.lastChange;
    if (!change) return;
    const scene = getSceneById(change.sceneId);
    const fromName = ASSETS[scene.assetId].crops[change.from].name;
    store.state.crops[change.sceneId] = change.from;
    store.state.lastChange = null;
    store.state.comparing = false;
    revertedNotice = `元の画（${fromName}）に戻しました`;
    store.save();
    render('[data-action="swap-crop"]');
  }
});

window.addEventListener('beforeunload', () => {
  store.save();
});

render();
