// Run with Playwright on NODE_PATH and Edge installed. Optional argument: screenshot directory.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { fixRevision, loadProject, recordExport, saveProject } from "../tools/fff-project.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const studio = fileURLToPath(new URL("../tools/fff-studio.mjs", import.meta.url));

test("通常起動 → 新規・切替 → 終了 → 作品ごとに版と場面を復元", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "fff-studio-"));
  const library = join(cwd, "projects");
  const shots = process.argv[2] || cwd;
  mkdirSync(shots, { recursive: true });
  let server, browser, page;
  async function start() {
    server = spawn(process.execPath, [studio], { cwd, stdio: ["ignore", "pipe", "inherit"] });
    const [url] = await once(server.stdout, "data");
    browser = await chromium.launch({ channel: "msedge" });
    page = await browser.newPage();
    page.setDefaultTimeout(4000);
    await page.goto(url.toString().trim());
  }
  async function stop() {
    await browser?.close();
    if (server?.exitCode === null && server.signalCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
  }
  t.after(stop);
  const card = title => page.locator("article").filter({ hasText: title });
  const back = () => page.getByText("← 作品一覧に戻る").click();
  async function check(title, version, scene) {
    assert.equal(await page.locator("h1").innerText(), scene);
    assert.equal(await page.locator("h2").innerText(), title);
    await page.getByText(version + " ・ 保存済み", { exact: true }).waitFor();
  }
  await start();
  const titles = ["潮の満ちる町", "森を渡る手紙"];
  const scenes = ["船着き場", "木立の先"];
  for (const [i, title] of titles.entries()) {
    await page.getByText("＋ 新規作品").click();
    await page.getByLabel("作品名").fill(title);
    await page.getByLabel("話（任意）").fill("第" + (i + 1) + "話");
    await page.getByLabel("形式（任意）").fill(i ? "短編" : "朗読");
    await page.getByText("作成して開く").click();
    await check(title, "作業案", "場面一覧");
    await back();
  }
  await stop();

  // Scene editing is FF-015. Supply actual FF-010 files while the app is closed.
  for (const file of readdirSync(library)) {
    const path = join(library, file);
    const p = loadProject(path);
    const i = titles.indexOf(p.title);
    p.draft.scenes = ["冒頭", scenes[i]].map((title, n) =>
      ({ id: String(n), title, events: [], uses: [] }));
    if (i) {
      fixRevision(p, "1");
      p.draft.scenes[1].title = "変更後";
      recordExport(p, { id: "p", revisionId: "1", mode: "preview", placements: [] });
    }
    saveProject(path, p);
  }
  const broken = join(library, "broken.json");
  writeFileSync(broken, "{");
  await start();
  for (const [i, title] of titles.entries()) {
    await card(title).locator("summary").click();
    await card(title).getByText(scenes[i], { exact: true }).click();
    await check(title, i ? "固定版 1" : "作業案", scenes[i]);
    if (!i) await back();
  }
  await stop();
  await start();
  assert.match(await card(titles[0]).innerText(), /未出力 ・ 試写なし/);
  assert.match(await card(titles[1]).innerText(), /未出力 ・ 試写あり/);
  assert.match(await card("broken.json").innerText(), /保存を読み込めません/);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: join(shots, width + ".png"), fullPage: true });
  }
  for (const [i, title] of titles.entries()) {
    await card(title).getByText(/続きから/).click();
    await check(title, i ? "固定版 1" : "作業案", scenes[i]);
    await page.getByText("場面一覧に戻る").click();
    await check(title, i ? "固定版 1" : "作業案", "場面一覧");
    await page.getByText(scenes[i], { exact: true }).click();
    await check(title, i ? "固定版 1" : "作業案", scenes[i]);
    await back();
  }
  assert.equal(readFileSync(broken, "utf8"), "{");
});
