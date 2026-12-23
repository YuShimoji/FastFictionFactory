// Run from the repository root with node tools/fff-studio.mjs
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { createProject, loadProject, saveProject } from "./fff-project.mjs";

const library = resolve("projects");
mkdirSync(library, { recursive: true });
const css = readFileSync(new URL("./fff-studio.css", import.meta.url), "utf8");
const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const files = () => readdirSync(library, { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith(".json")).map(entry => entry.name);

function page(content) {
  return `<!doctype html><html lang="ja"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>作品一覧 ｜ FastFictionFactory</title><style>${css}</style>
    <header>FastFictionFactory</header><main>${content}</main></html>`;
}

// Stable IDs, never scene positions. A missing bookmark must not select another scene.
function target(project, revisionId = null, sceneId = null) {
  const edit = revisionId === null ? project.draft :
    project.revisions.find(r => r.id === revisionId)?.edit;
  if (!edit) return null;
  const scene = sceneId === null ? null : edit.scenes.find(s => s.id === sceneId);
  if (scene === undefined) return null;
  return { scene, revisionId, sceneId, version: revisionId === null ? "作業案" : "固定版 " + revisionId,
    title: scene?.title ?? "場面一覧" };
}

function openButton(file, location, label, primary = false) {
  const { revisionId, sceneId } = location;
  return `<form method="post" action="/open">
    <input type="hidden" name="file" value="${escape(file)}">
    <button class="${primary ? "primary" : ""}" name="target"
      value="${escape(JSON.stringify({ revisionId, sceneId }))}">${escape(label)}</button></form>`;
}

function heading(p) {
  return `<h2>${escape(p.title)}</h2><p>${escape(p.episode || "話数未設定")} ・ ${escape(p.presentation || "形式未設定")}</p>`;
}

function sceneButtons(file, revisionId, edit) {
  return edit.scenes.map(s => openButton(file, { revisionId, sceneId: s.id }, s.title)).join("");
}

function choices(file, p) {
  return [{ id: null, edit: p.draft }, ...p.revisions].map(({ id, edit }) => {
    const list = target(p, id);
    return `<h3>${escape(list.version)}</h3><div class="row">${openButton(file, list, "場面一覧")}
      ${sceneButtons(file, id, edit)}</div>`;
  }).join("");
}

function entry(file) {
  let p;
  try {
    p = loadProject(join(library, file));
  } catch {
    return `<article class="error"><h2>保存を読み込めません</h2><p>${escape(file)}</p>
      projects 内のファイルや読み取り権限を確認し、<a href="/">再読み込み</a>してください。</article>`;
  }
  const last = target(p, p.resume?.revisionId, p.resume?.sceneId);
  const output = mode => p.exports.some(item => item.mode === mode);
  return `<article tabindex="-1" id="${escape(file)}"><div class="row spread"><div>${heading(p)}
    <p>${output("final") ? "出力済み" : "未出力"} ・ ${output("preview") ? "試写あり" : "試写なし"}</p></div>
    <div>${last ? `<p>${escape(last.version)} ・ 保存済み</p>
      ${openButton(file, last, "続きから　" + last.title, true)}` :
      "前回の対象が見つかりません。別の仕事を選んでください。"}</div></div>
    <details><summary>別の仕事を選ぶ</summary>${choices(file, p)}</details></article>`;
}

function home() {
  const items = files();
  return `<div class="row spread"><h1>作品一覧</h1><a class="primary" href="/new">＋ 新規作品</a></div>
    ${items.length ? items.map(entry).join("") : "<article>最初の作品を作成してください。仮の名前でも始められます。</article>"}
    <footer>保存先　${escape(library)}</footer>`;
}

const newProject = `<a href="/">← 作品一覧</a><h1>新規作品</h1>
  <form method="post" action="/new"><article>
    <label>作品名<input name="title" required maxlength="120" pattern=".*\\S.*"></label>
    <label>話（任意）<input name="episode" maxlength="80"></label>
    <label>形式（任意）<input name="presentation" maxlength="80"></label>
    <button class="primary">作成して開く</button></article></form>`;

function workspace(file, p) {
  const last = target(p, p.resume?.revisionId, p.resume?.sceneId);
  if (!last) throw Error("Missing target");
  const { scene, version, revisionId } = last;
  const edit = revisionId === null ? p.draft : p.revisions.find(r => r.id === revisionId).edit;
  return `<a href="/#${encodeURIComponent(file)}">← 作品一覧に戻る</a>
    <article>${heading(p)}<p>${escape(version)} ・ 保存済み</p></article>
    <h1>${escape(last.title)}</h1>
    ${scene ? `<article>${scene.events.map(e => `<p>${escape(e.text)}</p>`).join("") || "出来事はまだありません。"}
      ${openButton(file, target(p, revisionId), "場面一覧に戻る")}</article>` :
      `<article class="row">${sceneButtons(file, revisionId, edit) || "場面はまだありません。"}</article>`}`;
}

const server = createServer(async (req, res) => {
  const host = "127.0.0.1:" + server.address().port;
  const origin = "http://" + host;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (req.headers.host !== host || (req.method === "POST" && req.headers.origin !== origin)) {
    return res.writeHead(403).end();
  }
  try {
    const url = new URL(req.url, origin);
    const route = req.method + " " + url.pathname;
    if (route === "GET /") return res.end(page(home()));
    if (route === "GET /new") return res.end(page(newProject));
    if (!["POST /new", "POST /open", "GET /work"].includes(route)) return res.writeHead(404).end();
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 65536) return res.writeHead(413).end();
    }
    const data = new URLSearchParams(body);
    let file, project;
    if (route === "POST /new") {
      project = createProject(randomUUID(), data.get("title").trim());
      project.episode = data.get("episode").trim();
      project.presentation = data.get("presentation").trim();
      file = project.id + ".json";
    } else {
      file = (req.method === "GET" ? url.searchParams : data).get("file");
      if (!files().includes(file)) throw Error("Unknown file");
      project = loadProject(join(library, file));
      if (route === "GET /work") return res.end(page(workspace(file, project)));
      const { revisionId, sceneId } = JSON.parse(data.get("target"));
      if (!target(project, revisionId, sceneId)) throw Error("Unknown target");
      project.resume = { revisionId, sceneId };
    }
    saveProject(join(library, file), project);
    res.writeHead(303, { Location: "/work?file=" + encodeURIComponent(file) }).end();
  } catch (error) {
    console.error(error.message);
    res.writeHead(400).end(page(`<h1>作品を開けません</h1>
      <p>保存先の空き容量・権限と、作品や場面が残っているか確認してください。変更は保存されていません。</p>
      <a href="/">作品一覧に戻る</a>`));
  }
});
server.listen(0, "127.0.0.1", () => console.log("http://127.0.0.1:" + server.address().port));
