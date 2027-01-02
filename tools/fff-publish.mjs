// 公開前の確認・クレジット文・素材の出所表。作品と書き出しの記録だけから作る純粋な関数。
// 利用条件の中身は解釈しない。記入の有無と、書き出しの記録にある事実だけを並べる。
import { CREDIT_FIELDS } from "./fff-assets.mjs";
import { DEFAULT_EXPORT_SETTINGS } from "./fff-export.mjs";

const LABELS = { title: "題名", author: "作者", url: "出所の URL", license: "利用条件", changes: "変更の有無", voice: "合成音声の表記" };
// 合成音声の表記は、該当する素材だけが持つ任意の項目。
const REQUIRED = CREDIT_FIELDS.filter(key => key !== "voice");
const NOT_AUDIO = new Set(["picture", "video", "subtitle", "caption"]);

const clock = ms => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const baseName = asset => String(asset?.source || asset?.original || asset?.path || "").split(/[\\/]/).pop();

// 分割した語りのように同じ文が並ぶ時は、1件にまとめて件数を添える。
const tally = items => [...new Set(items)].map(item => {
  const count = items.filter(other => other === item).length;
  return count > 1 ? `${item} ${count} 件` : item;
}).join("、");

export function publishSheet(project, record, { videoAvailable = true, subtitlesAvailable = true, roleLabels = {} } = {}) {
  const assets = new Map(project.assetVersions.map(a => [a.id, a]));
  const byAsset = new Map();
  for (const use of record.usedAssets ?? []) {
    let row = byAsset.get(use.assetVersionId);
    if (!row) {
      const asset = assets.get(use.assetVersionId);
      const credit = asset?.credit ?? {};
      row = {
        assetVersionId: use.assetVersionId,
        name: baseName(asset) || use.assetVersionId,
        credit,
        missing: REQUIRED.filter(key => !credit[key]?.trim()).map(key => LABELS[key]),
        uses: [],
      };
      byAsset.set(use.assetVersionId, row);
    }
    row.uses.push({ useId: use.useId, role: use.role, startMs: use.startMs, endMs: use.endMs });
  }
  const rows = [...byAsset.values()];

  const probe = record.probe ?? {};
  const { width, height } = DEFAULT_EXPORT_SETTINGS;
  const cues = record.files?.subtitles ? probe.subtitleCueCount ?? 0 : 0;
  const sounds = (record.usedAssets ?? []).filter(use => !NOT_AUDIO.has(use.role)).length;
  const excludedUses = new Set((record.excluded ?? []).map(item => item.useId));
  const shortages = [
    ...(record.excluded ?? []).map(item => `${roleLabels[item.role] || item.role}: ${item.reason}`),
    // 除外にも載っている箇所は二重に数えない。
    ...(record.unspecified ?? []).filter(item => !item.useId || !excludedUses.has(item.useId))
      .map(item => `時刻が未確定: ${item.reason ?? item.useId}`),
    ...(record.conflicts ?? []).map(item => `配置の重なり: ${item.reason ?? item.type ?? item.useId}`),
  ];
  const unrecorded = rows.filter(row => row.missing.length);
  const checks = [
    { label: "動画ファイル", ok: videoAvailable, detail: videoAvailable ? "あり" : "出力ファイルがありません" },
    { label: "解像度", ok: probe.width >= width && probe.height >= height,
      detail: probe.width ? `${probe.width}×${probe.height}（書き出しの基準 ${width}×${height}）` : "記録がありません" },
    { label: "音声", ok: !!probe.audioCodec && sounds > 0,
      detail: sounds ? `音の素材 ${sounds} 箇所` : "音の素材がありません（無音）" },
    { label: "字幕", ok: cues > 0 && subtitlesAvailable,
      detail: !cues ? "字幕なし" : subtitlesAvailable ? `${cues} 件` : "字幕ファイルがありません" },
    { label: "不足", ok: !shortages.length, detail: shortages.length ? shortages.join("、") : "なし" },
    { label: "出所の記入", ok: !unrecorded.length,
      detail: unrecorded.length
        ? tally(unrecorded.map(row => `${row.name}（${row.missing.join("・")}）`))
        : rows.length ? `使った素材 ${rows.length} 件すべて記入あり` : "使った素材の記録がありません" },
  ];
  if (!rows.length) checks.at(-1).ok = false;
  return { complete: checks.every(check => check.ok), checks, rows, creditText: creditText(rows) };
}

// 同じ出所の素材（分割した語りなど）は1行にまとめる。欠けた項目は黙って省かず「未記入」と書く。
function creditText(rows) {
  const lines = rows.map(({ credit, name }) => {
    const value = key => credit[key]?.trim() || "未記入";
    const title = credit.title?.trim() || `${name}（題名未記入）`;
    return `・${title} ／ 作者: ${value("author")} ／ 出所: ${value("url")} ／ 利用条件: ${value("license")} ／ 変更: ${value("changes")}`;
  });
  const voices = rows.map(row => row.credit.voice?.trim()).filter(Boolean);
  return [
    ...(lines.length ? ["使用素材", ...new Set(lines)] : []),
    ...(voices.length ? ["", "合成音声", ...new Set(voices)] : []),
  ].join("\n");
}

const escape = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export function publishHtml(sheet, { file, record, roleLabels = {}, backHref }) {
  const role = key => roleLabels[key] || key;
  const uses = row => row.uses.map(u => `${role(u.role)} ${clock(u.startMs)}–${clock(u.endMs)}`).join("、");
  const cell = (row, key) => row.credit[key]?.trim() ? escape(row.credit[key]) : key === "voice" ? "—" : "<strong>未記入</strong>";
  return `<a href="${escape(backHref)}">← 編集へ戻る</a>
  <h1>公開の準備</h1>
  <p class="muted">固定版 ${escape(record.revisionId)} ・ 動画 ${escape(record.id.slice(0, 8))}</p>
  <section class="panel">
    <h2 id="publish-verdict">${sheet.complete ? "確認した項目に欠けはありません" : "公開用は未完"}</h2>
    <ul>${sheet.checks.map(c => `<li>${c.ok ? "✓" : "✗ 欠け"} ${escape(c.label)}: ${escape(c.detail)}</li>`).join("")}</ul>
    <p class="muted">記録の有無だけを確かめています。利用条件を満たすかは判断していません。投稿は本人が行います。</p>
  </section>
  <section class="panel">
    <h2>説明欄に貼るクレジット文</h2>
    <textarea id="publish-credit" rows="10" style="width:100%" readonly>${escape(sheet.creditText)}</textarea>
  </section>
  <section class="panel">
    <h2>素材の出所表</h2>
    <div style="overflow-x:auto"><table id="publish-table">
      <thead><tr><th>素材</th><th>使った箇所</th>${CREDIT_FIELDS.map(k => `<th>${LABELS[k]}</th>`).join("")}</tr></thead>
      <tbody>${sheet.rows.map(row => `<tr><td>${escape(row.name)}</td><td>${escape(uses(row))}</td>${
        CREDIT_FIELDS.map(k => `<td style="overflow-wrap:anywhere">${cell(row, k)}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div>
  </section>
  <section class="panel">
    <h2>出所を記入する</h2>
    ${sheet.rows.map(row => `<details>
      <summary>${escape(row.name)} ・ ${row.missing.length ? "未記入あり" : "記入済み"}</summary>
      <form method="post" action="/publish">
        <input type="hidden" name="file" value="${escape(file)}">
        <input type="hidden" name="id" value="${escape(record.id)}">
        <input type="hidden" name="asset" value="${escape(row.assetVersionId)}">
        ${CREDIT_FIELDS.map(k => `<label>${LABELS[k]}<input name="${k}" value="${escape(row.credit[k])}"></label>`).join("")}
        <label><input type="checkbox" name="fill" value="1"> 同じ役割で、出所が何も記入されていない素材にも同じ内容を入れる</label>
        <button class="small" type="submit">保存</button>
      </form>
    </details>`).join("")}
  </section>`;
}
