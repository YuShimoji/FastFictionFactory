const desk = openDesk();
const main = document.querySelector('main');
// 移動だけは仕事の保存対象に含めない。
let listing = false;

function button(action, id, label, pressed, extra = '') {
  const toggle = pressed == null ? '' : `aria-pressed="${pressed}"`;
  return `<button id="${action}-${id}" data-action="${action}" data-id="${id}" ${toggle} ${extra}>${label}</button>`;
}

function jobs() {
  return Object.entries(works).map(([id, work]) => {
    const active = !desk.state.home && id === desk.state.active;
    const job = desk.state.jobs[id];
    const label = active ? '作業中' : id === desk.state.active ? '前回の続き' : '続きへ';
    const failed = Object.entries(work.gaps).some(([gap, item]) => {
      const comparison = job.comparisons[gap];
      return !job.draft[item.scene].sound && comparison?.failures[comparison.selected];
    });
    return button('work', id, `<strong>${work.title}</strong>
      <small>${label} ・ ${work.job}${failed ? '（取得失敗）' : ''}</small>
      <small>開く画面 ・ ${modes[job.mode]}</small>`, active);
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
    ${count ? button('apply', '', '入手済みと仮定し、この動作の打点に採用（見本）') : ''}
    ${button('back', '', '← ' + work.scenes[job.scene] + ' に戻る')}`;
}

const modes = {
  draft: '作業案', mark: '試写した旧版の印', old: '旧版 ・ 試写済み',
  new: '新版 ・ 書き出し済み', alternate: '別案 ・ 旧版から'
};

function impact({ work, content, use }) {
  const changed = [], same = [];
  for (const [id, item] of Object.entries(content)) {
    if (item.photo !== use.photo) continue;
    const before = work.original[id].crop;
    const label = work.scenes[id] + '　';
    if (before === item.crop) same.push(label + item.crop);
    else changed.push(label + before + ' → ' + item.crop);
  }
  return changed.length ? `<div class="impact" role="status"><b>直接変更</b>
    <p>${changed.join('<br>')}</p><b>不変</b><p>${same.join('<br>') || 'なし'}</p></div>` : '';
}

function controls(view) {
  const { work, job, use, scene } = view;
  const { mode, output } = job;
  const mark = work.mark;
  const targetGap = Object.keys(work.gaps).find(id => work.gaps[id].scene === mark.target);
  const compare = output ? button('old', '', '旧版　未着', mode === 'old') +
    button('new', '', '新版　音あり（見本）', mode === 'new') : '';
  const alternate = button('alternate', '', '旧版から別案を開く');
  const back = button('draft', '', '元の作業案に戻る');
  if (mode === 'mark') {
    return `<h2>元の印 ・ 旧版 ${use.time || ''}</h2><p id="note">${mark.note}</p>
      ${compare || button('edit', '', !targetGap ? '作業案で初出を直す'
        : job.draft[mark.target].sound ? '作業案の打点を確認する' : '不足の候補を開く')}
      ${alternate}${back}`;
  }
  if (mode === 'old' || mode === 'new') {
    return `<h2>同じ動作を比較</h2>${compare}
      <p>音の有無だけを示します。聞き取りやすさは未判定です。</p>
      ${mode === 'old' ? alternate : !job.adopted ? button('adopt', '', '新版を採用する（見本）') : ''}
      ${back}`;
  }
  const returnLink = mode === 'alternate' ? '<p>元の作業案も保持しています。</p>' + back : '';
  if (use?.photo) {
    const next = use.crop === '全景' ? '寄り' : '全景';
    return `<h2>画角 ・ この一箇所</h2><p>${work.scenes[scene]}</p>
      ${button('crop', next, 'ここだけ「' + next + '」に変更')}
      ${impact(view)}${returnLink}`;
  }
  if (returnLink) return returnLink;
  if (use?.sound && !job.gap) {
    const current = output && JSON.stringify(output) === JSON.stringify(job.draft);
    return `<h2>${work.gaps[targetGap].title} ・ 採用後の見本</h2><p>動作の打点に合わせました。</p>
      ${output && !current ? '<p>書き出した新版の後に、作業案の音を変えています。</p>' : ''}
      ${current ? compare : button('export', '', '新版を書き出す（見本）', null, 'class="primary"')}
      ${button('gap', targetGap, '候補を選び直す')}`;
  }
  return choices(view);
}

function render(focus) {
  const view = current(desk.state);
  const { work, job, scene, use } = view;
  const single = location.hash === '#B';
  const layout = single ? 'B' : 'A';
  document.title = '制作机 ｜ 配置 ' + layout;
  main.classList.toggle('single', single);
  const list = single && listing;
  const choosing = job.mode === 'draft' && view.gap;
  const place = choosing ? view.gap.title : use?.photo ? '画角' : use?.event ? '音の位置' : '場面の見本';
  const links = button('mark', '', '← 元の印へ<small>' + work.scenes[work.mark.scene] + '</small>') +
    button('home', '', '作品と仕事の選択へ');
  const gaps = Object.entries(work.gaps).filter(([, item]) => !job.draft[item.scene].sound);
  const cue = Object.values(work.gaps).find(item => item.scene === scene);
  const header = `
    <header><b>制作机</b><nav aria-label="配置">${['A','B'].map(id =>
      `<a href="#${id}" ${id === layout ? 'aria-current="page"' : ''}>配置 ${id}</a>`).join('')}</nav>
      <span role="status">${desk.saved ? '✓ 自動保存済み' : '未保存 ・ 閉じると変更が失われます'}</span></header>
    ${desk.state.home ? '<h1>作品と仕事を選ぶ</h1>' : ''}
    <nav aria-label="作品と仕事">${jobs()}
      ${desk.state.home ? '' : button('reset', '', 'この仕事を最初に戻す')}</nav>`;
  main.innerHTML = desk.state.home ? header : `${header}
    <div class="row title"><h1>${work.title} <em>${modes[job.mode]}</em></h1>
      <span>最後に成功した版（見本）　<b>${job.output ? '新版' : '旧版'}</b>　${job.adopted ? '新版を採用済み' : '採用版なし'}</span></div>
    ${single ? `<div class="row path">
      ${list ? button('detail', '', '← ' + (choosing ? view.gap.title + 'の候補' : work.scenes[scene]) + ' に戻る')
        : button('list', '', '← 場面と不足の一覧へ')}
      <b>${work.title} › ${list ? '場面と不足' : work.scenes[scene] + ' › ' + place}</b></div>` : ''}
    <div class="columns">
      <aside ${single && !list ? 'hidden' : ''}><h2>${job.mode === 'alternate' ? '別案' : '作業案'}の場面</h2>
        ${Object.entries(work.scenes).map(([id, label], i) =>
          button('scene', id, `0${i+1}　${label}`, scene === id && ['draft','alternate'].includes(job.mode))).join('')}
        <h2>作業案の不足　${gaps.length}</h2>
        ${gaps.map(([id, item]) => button('gap', id,
          `<strong>◇　${item.title} ・ 未着</strong><small>${work.scenes[item.scene]}　→</small>`, job.mode === 'draft' && job.gap === id)).join('') || '<p>見本上の不足はありません</p>'}
        ${single ? '' : links}
      </aside>
      <section ${list || (single && choosing) ? 'hidden' : ''}><h2>場面の見本</h2>
        <div class="frame"><small>画 ・ 見本（素材不足）</small><strong>${work.scenes[scene]}</strong>
          ${use?.photo ? `<small>${use.photo} ・ ${use.crop}</small>` : ''}</div>
        ${cue ? `<h2>音の位置 ・ 見本</h2><div class="track" data-event="${use.event}">
          <b>${use.time}</b>　${cue.cue}<br>◇<br>${cue.title} ・ ${use.sound ? cue.choices[use.sound][0] : '未着'}</div>` : ''}
      </section>
      <aside ${list ? 'hidden' : ''}>${controls(view)}</aside>
    </div>${single ? `<nav class="returns">${links}</nav>` : ''}
    <small>固定の見本 ・ 実素材は不足。取得、書き出し、画・音の品質は検証外です。</small>`;
  const destination = document.getElementById(focus);
  if (destination?.offsetWidth) destination.focus();
  else if (focus) {
    const heading = main.querySelector('h1');
    heading.tabIndex = -1;
    heading.focus();
    window.scrollTo(0, 0);
  }
}

main.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target) return;
  const { action, id } = target.dataset;
  if (action === 'reset' && !confirm(current(desk.state).work.job + 'の保存内容を消して最初に戻しますか？')) return;
  listing = action === 'list';
  if (listing || action === 'detail') return render('title');
  const previous = current(desk.state).job.gap;
  desk.dispatch(action, id);
  const moved = main.classList.contains('single') && ['mark', 'home', 'work', 'reset'].includes(action);
  render(moved ? 'title' : action === 'back' ? 'gap-' + previous : target.id);
});
window.addEventListener('hashchange', () => {
  listing = false;
  render('title');
});
render();
