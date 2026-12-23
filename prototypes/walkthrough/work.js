// 票09の操作用見本。候補は探す音の違いだけを表し、素材の存在や採用を示さない。
const works = {
  gloves: {
    title: '手袋を買いに', job: '硬貨音の取得', last: '旧版 3:20（硬貨音なし）',
    scenes: {
      mother: '母から硬貨を受け取る',
      shop: '店主が硬貨を確かめる'
    },
    gaps: {
      coin: {
        title: '硬貨音', scene: 'shop', cue: '硬貨を合わせる',
        choices: {
          single: ['一度だけ鳴る', '短い打音で動作を示す'],
          pair: ['二度続けて鳴る', '二枚の硬貨が触れる音を重ねる']
        }
      }
    }
  },
  stars: {
    title: '双子の星', job: '泉の画角', last: '記録なし',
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

function current(state) {
  const work = works[state.active];
  const job = state.jobs[state.active];
  const gap = work.gaps[job.gap];
  const comparison = job.comparisons[job.gap];
  const order = gap ? Object.keys(gap.choices) : [];
  if (comparison?.reverse) order.reverse();
  return { work, job, gap, comparison, order };
}

function act(state, action, id) {
  const { work, job, gap, comparison } = current(state);
  switch (action) {
    case 'work':
      state.active = id;
      break;
    case 'scene':
      job.scene = id;
      job.gap = null;
      break;
    case 'gap':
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
