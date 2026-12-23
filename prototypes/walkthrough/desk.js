const desk = openDesk();
const main = document.querySelector('main');

function button(action, id, label, pressed, extra = '') {
  const toggle = pressed == null ? '' : `aria-pressed="${pressed}"`;
  return `<button id="${action}-${id}" data-action="${action}" data-id="${id}" ${toggle} ${extra}>${label}</button>`;
}

function jobs() {
  return Object.entries(works).map(([id, work]) => {
    const active = id === desk.state.active;
    const job = desk.state.jobs[id];
    const comparison = job.comparisons[job.gap];
    const failed = comparison?.failures[comparison.selected];
    return button('work', id, `<strong>${work.title}</strong>
      <small>${active ? '作業中' : '続きへ'} ・ ${work.job}${failed ? '（取得失敗）' : ''}</small>`, active);
  }).join('');
}

function choices({ work, job, gap, comparison, order }) {
  if (!gap) return `<h2>使用箇所</h2><strong>${work.scenes[job.scene]}</strong>
    <p>${Object.keys(work.gaps).length ? '不足一覧から、比較する素材を選べます。' : '泉の画角を確認する場面を選べます。'}</p>`;
  const { selected, failures, reverse } = comparison;
  const count = failures[selected];
  return `<div class="row"><h2>${gap.title}の候補</h2>
    ${button('sort', '', reverse ? '↑ 元の順に戻す' : '↓ 逆順にする')}</div>
    <p>見本 ・ すべて未着</p>
    ${order.map(id => button('select', id,
      `<strong>${selected === id ? '◉' : '○'}　${gap.choices[id][0]}</strong>
       <small>${gap.choices[id][1]}</small>`, selected === id)).join('')}
    ${button('get', '', count ? '再取得を試す' : '取得を試す', null,
      selected ? 'class="primary"' : 'class="primary" disabled')}
    <div role="status">${count ? `<p class="error"><b>取得失敗（${count}回）</b><br>見本のため取得できません。別の候補も選べます。</p>` : ''}</div>
    ${button('back', '', '← ' + work.scenes[job.scene] + ' に戻る')}`;
}

function render(focus) {
  const view = current(desk.state);
  const { work, job, gap } = view;
  const gaps = Object.entries(work.gaps);
  const cue = Object.values(work.gaps).find(item => item.scene === job.scene);
  main.innerHTML = `
    <header><b>制作机　/　配置 A</b><span role="status">${desk.saved ? '✓ 自動保存済み' : '未保存 ・ 閉じると変更が失われます'}</span></header>
    <nav aria-label="作品と仕事">${jobs()}</nav>
    <div class="row title"><h1>${work.title} <em>作業案</em></h1><span>最後に成功した版　<b>${work.last}</b></span></div>
    <div class="columns">
      <aside><h2>場面</h2>
        ${Object.entries(work.scenes).map(([id, scene], i) =>
          button('scene', id, `0${i+1}　${scene}`, job.scene === id)).join('')}
        <h2>不足一覧　${gaps.length}</h2>
        ${gaps.map(([id, item]) => button('gap', id,
          `<strong>◇　${item.title} ・ 未着</strong><small>${work.scenes[item.scene]}　→</small>`, job.gap === id)).join('') || '<p>登録された不足はありません</p>'}
      </aside>
      <section><h2>場面の見本</h2>
        <div class="frame"><small>画 ・ 見本（素材不足）</small><strong>${work.scenes[job.scene]}</strong></div>
        ${cue ? `<h2>音の位置 ・ 見本</h2><div class="track">${cue.cue}<br>◇<br>${cue.title} ・ 未着</div>` : ''}
      </section>
      <aside>${choices(view)}</aside>
    </div>`;
  document.getElementById(focus)?.focus();
}

main.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target) return;
  const { action, id } = target.dataset;
  const previous = current(desk.state).job.gap;
  desk.dispatch(action, id);
  render(action === 'back' ? 'gap-' + previous : target.id);
});
render();
