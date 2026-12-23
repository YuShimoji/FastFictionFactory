// 票09の操作用見本。候補は探す音の違いだけを表し、素材の存在や採用を示さない。
const works = {
  gloves: {
    title: '手袋を買いに', job: '硬貨音の取得', mark: { scene: 'shop', note: '音が未着。語りと動作のつながりを確認', target: 'shop' },
    original: { shop: { event: 'strike', time: '3:20', sound: null } },
    timings: { strike: '3:35' },
    scenes: {
      mother: '母から硬貨を受け取る',
      shop: '店主が硬貨を確かめる'
    },
    gaps: {
      coin: {
        title: '硬貨音', scene: 'shop', cue: '店主が硬貨を打ち合わせる',
        choices: {
          single: ['一度だけ鳴る', '短い打音で動作を示す'],
          pair: ['二度続けて鳴る', '二枚の硬貨が触れる音を重ねる']
        }
      }
    }
  },
  stars: {
    title: '双子の星', job: '泉の画角', mark: { scene: 'end', note: '初出と同じ泉だと分かるか', target: 'first' },
    original: {
      first: { photo: '泉の写真', crop: '全景' },
      end: { photo: '泉の写真', crop: '全景' }
    },
    scenes: { first: '泉で傷を洗う（初出）', end: '泉へ戻る（終盤）' },
    gaps: {}
  }
};

const storageKey = 'fff.walkthrough.v1';
function initialState() {
  const jobs = {};
  for (const [id, work] of Object.entries(works)) {
    jobs[id] = { scene: Object.keys(work.scenes)[0], gap: null, comparisons: {} };
  }
  return { active: Object.keys(works)[0], jobs };
}

function prepareJobs(state) {
  for (const [id, job] of Object.entries(state.jobs)) {
    // FF-003の保存済み候補・並び・失敗回数を維持する。
    job.draft ??= structuredClone(works[id].original);
    job.mode ??= 'draft';
  }
}

function current(state) {
  const work = works[state.active];
  const job = state.jobs[state.active];
  const gap = work.gaps[job.gap];
  const comparison = job.comparisons[job.gap];
  const order = gap ? Object.keys(gap.choices) : [];
  if (comparison?.reverse) order.reverse();
  const { mode } = job;
  const content = mode === 'old' || mode === 'mark' ? work.original
    : mode === 'new' ? job.output : mode === 'alternate' ? job.alternate : job.draft;
  let scene = mode === 'alternate' ? job.alternateScene : job.scene;
  if (mode === 'mark') scene = work.mark.scene;
  if (mode === 'old' || mode === 'new') {
    const event = work.original[work.mark.scene].event;
    scene = Object.keys(content).find(key => content[key].event === event);
  }
  return { work, job, gap, comparison, order, content, scene, use: content[scene] };
}

function act(state, action, id) {
  const { work, job, gap, comparison, scene } = current(state);
  switch (action) {
    case 'reset':
      state.jobs[state.active] = initialState().jobs[state.active];
      prepareJobs(state);
      break;
    case 'home':
      state.home = true;
      break;
    case 'mark':
    case 'old':
    case 'new':
    case 'draft':
      job.mode = action;
      break;
    case 'edit': {
      const target = Object.keys(work.gaps).find(key => work.gaps[key].scene === work.mark.target);
      return target && !job.draft[work.mark.target].sound
        ? act(state, 'gap', target) : act(state, 'scene', work.mark.target);
    }
    case 'alternate':
      job.alternate ??= structuredClone(work.original);
      job.mode = 'alternate';
      job.alternateScene ??= work.mark.target;
      break;
    case 'crop':
      (job.mode === 'alternate' ? job.alternate : job.draft)[scene].crop = id;
      break;
    case 'apply':
      if (gap.choices[comparison.selected]) {
        const use = job.draft[gap.scene];
        use.sound = comparison.selected;
        use.time = work.timings[use.event];
        job.gap = null;
      }
      break;
    case 'export':
      job.output = structuredClone(job.draft);
      delete job.adopted; // 採用は書き出した中身ごとに決める。
      break;
    case 'adopt':
      job.adopted = true;
      break;
    case 'work':
      state.home = false;
      state.active = id;
      break;
    case 'scene':
      if (job.mode === 'alternate') {
        job.alternateScene = id;
        break;
      }
      job.mode = 'draft';
      job.scene = id;
      job.gap = null;
      break;
    case 'gap':
      job.mode = 'draft';
      job.scene = work.gaps[id].scene;
      job.gap = id;
      job.comparisons[id] ??= { selected: null, reverse: false, failures: {} };
      break;
    case 'back':
      job.gap = null;
      break;
    case 'sort':
      comparison.reverse = !comparison.reverse;
      break;
    case 'select':
      if (gap.choices[id]) comparison.selected = id;
      break;
    case 'get':
      // 票09で仮定する失敗応答。順番でなく使用箇所と候補IDに紐付ける。
      if (comparison.selected) {
        const failures = comparison.failures;
        failures[comparison.selected] = (failures[comparison.selected] || 0) + 1;
      }
      break;
  }
}

function openDesk() {
  let state = initialState();
  let saved = false;
  try {
    const previous = localStorage.getItem(storageKey);
    if (previous) state = JSON.parse(previous);
    saved = !!previous;
  } catch {
    // 保存できない環境でもこの画面内での操作は続けられる。
  }
  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      saved = true;
    } catch {
      saved = false;
    }
  }
  prepareJobs(state);
  if (!saved) save();
  return {
    state,
    get saved() { return saved; },
    dispatch(action, id) {
      act(state, action, id);
      save();
    }
  };
}
