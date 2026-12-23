// 試作用の作品データ。処理側（desk.js）は作品名・尺・ファイル名で分岐しない。
const MATERIAL_BASE = 'file:///D:/AI-Runs/FastFictionFactory/materials/';

const ASSETS = {
  night: {
    id: 'night',
    file: 'Niigata-Snowy_mountain_and_spring_Milky_Way_-_Flickr_-_Japanese_beauty.jpg',
    url: MATERIAL_BASE + 'Niigata-Snowy_mountain_and_spring_Milky_Way_-_Flickr_-_Japanese_beauty.jpg',
    label: '新潟の天の川',
    author: 'Koichi Hayakawa',
    license: 'CC BY-SA 2.0',
    defaultCrop: 'wide',
    crops: {
      wide: {
        id: 'wide',
        name: '全体',
        objectPosition: '50% 50%',
        transformOrigin: '50% 50%',
        scale: 1
      }
    }
  },
  stream: {
    id: 'stream',
    file: 'Stream_with_pebbles.jpg',
    url: MATERIAL_BASE + 'Stream_with_pebbles.jpg',
    label: '小石の流れ',
    author: 'Alexthomascv',
    license: 'CC BY-SA 4.0',
    defaultCrop: 'wide',
    crops: {
      wide: {
        id: 'wide',
        name: '全体',
        actionLabel: '全体の画に替える',
        description: '渓流の全体が見えています。',
        objectPosition: '50% 60%',
        transformOrigin: '50% 60%',
        scale: 1
      },
      near: {
        id: 'near',
        name: '寄り',
        actionLabel: '寄った画に替える',
        description: '水面に寄った画が見えています。',
        objectPosition: '50% 100%',
        transformOrigin: '62% 96%',
        scale: 1.9
      }
    }
  },
  dusk: {
    id: 'dusk',
    file: 'Sunset_from_Mount_Yakushi.jpg',
    url: MATERIAL_BASE + 'Sunset_from_Mount_Yakushi.jpg',
    label: '薬師岳からの夕景',
    author: 'Alpsdake',
    license: 'CC BY-SA 4.0',
    defaultCrop: 'wide',
    crops: {
      wide: {
        id: 'wide',
        name: '全体',
        objectPosition: '50% 50%',
        transformOrigin: '50% 50%',
        scale: 1
      }
    }
  }
};

const WORK = {
  id: 'stars-b1-trial',
  title: '双子の星',
  duration: 600,
  durationLabel: '約10分',
  initialTime: 84,
  narrationStatus: '録音がまだありません',
  sampleNotice: '試作用の見本です。画は D:/AI-Runs/FastFictionFactory/materials/ の現物から読み込み、git には含めていません。',
  adoptionNote: '作品としての採用は、序盤が渓流の全体、終盤が流れる水の動画です。試作では同じ写真の別場面が変わらないことを確かめるため、終盤にも渓流の写真を使っています。',
  scenes: [
    {
      id: 'night-duo',
      start: 0,
      end: 70,
      title: '夜空の二人',
      stripLabel: '夜空の二人',
      assetId: 'night',
      initialCrop: 'wide',
      cropOptions: null,
      summary: '天の川の写真が入っています。',
      note: '横1920pxのため、これ以上寄る余地はありません。'
    },
    {
      id: 'spring-wash',
      start: 70,
      end: 240,
      title: '泉で傷を洗う',
      stripLabel: '泉で傷を洗う',
      assetId: 'stream',
      initialCrop: 'wide',
      cropOptions: ['wide', 'near'],
      summary: 'いまは渓流の全体が見えています。水面に寄った画にも替えられます。',
      note: null
    },
    {
      id: 'dusk-road',
      start: 240,
      end: 430,
      title: '日が暮れる道',
      stripLabel: '日が暮れる道',
      assetId: 'dusk',
      initialCrop: 'wide',
      cropOptions: null,
      summary: '山の夕景の写真が入っています。',
      note: null
    },
    {
      id: 'collapse-rescue',
      start: 430,
      end: 515,
      title: '倒れる・迎え',
      stripLabel: '倒れる',
      assetId: null,
      initialCrop: null,
      cropOptions: null,
      summary: 'この場面の画はまだありません。',
      note: '不足：実素材が未取得です。'
    },
    {
      id: 'spring-return',
      start: 515,
      end: 600,
      title: '泉へ戻る・帰還',
      stripLabel: '泉へ戻る',
      assetId: 'stream',
      initialCrop: 'wide',
      cropOptions: null,
      summary: '試作では、序盤と同じ渓流の写真を使っています。',
      note: '作品としての採用は「流れる水の動画」です。'
    }
  ]
};

const STORAGE_KEY = 'fff.walkthrough.v2';

function formatTime(seconds) {
  const clamped = Math.max(0, Math.min(WORK.duration, Math.floor(seconds)));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function findSceneAtTime(time) {
  const clamped = Math.max(0, Math.min(WORK.duration, time));
  for (let i = WORK.scenes.length - 1; i >= 0; i--) {
    const sc = WORK.scenes[i];
    if (clamped >= sc.start) return sc;
  }
  return WORK.scenes[0];
}

function getSceneById(sceneId) {
  return WORK.scenes.find(sc => sc.id === sceneId) || WORK.scenes[0];
}

function getOtherScenesSharingAsset(scene) {
  if (!scene.assetId) return [];
  return WORK.scenes.filter(sc => sc.id !== scene.id && sc.assetId === scene.assetId);
}

function initialState() {
  const crops = {};
  for (const sc of WORK.scenes) {
    if (sc.assetId && sc.initialCrop) crops[sc.id] = sc.initialCrop;
  }
  const startScene = findSceneAtTime(WORK.initialTime);
  return {
    workId: WORK.id,
    time: WORK.initialTime,
    sceneId: startScene.id,
    crops,
    lastChange: null,
    comparing: false
  };
}

function normalizeState(raw) {
  const base = initialState();
  if (!raw || typeof raw !== 'object' || raw.workId !== WORK.id) return base;
  const next = { ...base };
  if (typeof raw.time === 'number' && Number.isFinite(raw.time)) {
    next.time = Math.max(0, Math.min(WORK.duration, raw.time));
  }
  const validScene = WORK.scenes.find(sc => sc.id === raw.sceneId);
  next.sceneId = validScene ? validScene.id : findSceneAtTime(next.time).id;
  if (raw.crops && typeof raw.crops === 'object') {
    for (const sc of WORK.scenes) {
      if (!sc.assetId) continue;
      const asset = ASSETS[sc.assetId];
      const candidate = raw.crops[sc.id];
      if (candidate && asset?.crops[candidate]) {
        next.crops[sc.id] = candidate;
      }
    }
  }
  if (
    raw.lastChange &&
    typeof raw.lastChange === 'object' &&
    typeof raw.lastChange.sceneId === 'string'
  ) {
    const chScene = WORK.scenes.find(sc => sc.id === raw.lastChange.sceneId);
    const chAsset = chScene?.assetId ? ASSETS[chScene.assetId] : null;
    if (
      chScene &&
      chAsset &&
      chAsset.crops[raw.lastChange.from] &&
      chAsset.crops[raw.lastChange.to] &&
      next.crops[chScene.id] === raw.lastChange.to &&
      raw.lastChange.from !== raw.lastChange.to
    ) {
      next.lastChange = {
        sceneId: chScene.id,
        from: raw.lastChange.from,
        to: raw.lastChange.to
      };
      next.comparing = Boolean(raw.comparing);
    }
  }
  return next;
}

function openWalkthroughStore() {
  let state = initialState();
  let saved = false;
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (text) {
      state = normalizeState(JSON.parse(text));
      saved = true;
    }
  } catch {
    state = initialState();
    saved = false;
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      saved = true;
    } catch {
      saved = false;
    }
  }

  if (!saved) save();

  return {
    state,
    get saved() { return saved; },
    save
  };
}
