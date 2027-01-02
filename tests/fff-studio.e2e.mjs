// Run with Playwright on NODE_PATH and Edge installed. Optional argument: screenshot directory.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { importAsset, reviewAsset } from "../tools/fff-assets.mjs";
import { exportDraft } from "../tools/fff-export.mjs";
import { createProject, fixRevision, loadProject, recordExport, saveProject } from "../tools/fff-project.mjs";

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

test("FF-015: 人声未着のまま編集・原典範囲・並替・省略・単一箇所割当・不足往復・プレビュー", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "fff-studio-ff015-"));
  const library = join(cwd, "projects");
  const fixtures = mkdtempSync(join(tmpdir(), "fff-fixtures-"));
  const shots = process.argv[2] || cwd;
  mkdirSync(shots, { recursive: true });

  // Generate minimal real raster & audio fixtures into OS temp (never committed).
  const bluePng = join(fixtures, "blue.png");
  const redPng = join(fixtures, "red.png");
  const fxWav = join(fixtures, "fx.wav");
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=c=#2a6f97:s=320x180:d=1", "-frames:v", "1", bluePng], { stdio: "ignore" });
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=c=#b53d2e:s=320x180:d=1", "-frames:v", "1", redPng], { stdio: "ignore" });
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-ar", "48000", "-ac", "1", fxWav], { stdio: "ignore" });

  let server, browser, page;
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  async function start() {
    server = spawn(process.execPath, [studio], { cwd, stdio: ["ignore", "pipe", "inherit"] });
    const [url] = await once(server.stdout, "data");
    browser = await chromium.launch({ channel: "msedge" });
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(6000);
    page.on("pageerror", err => pageErrors.push(err.message));
    page.on("response", res => {
      if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
    });
    page.on("console", msg => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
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

  const readOnlyProject = () => {
    const [file] = readdirSync(library).filter(f => f.endsWith(".json"));
    return loadProject(join(library, file));
  };

  await start();
  // 1. Create project without source text (原典なし)
  await page.getByText("＋ 新規作品").click();
  await page.getByLabel("作品名").fill("泉の試作検証");
  await page.getByText("作成して開く").click();
  assert.equal(await page.locator("h1").innerText(), "場面一覧");

  // 2. Add Scene A without source text
  await page.getByText("＋ 場面を追加（原典なしでも可）").click();
  await page.getByLabel("場面名").fill("冒頭");
  await page.getByLabel("最初の出来事の文（任意）").fill("夜明け前の静かな水辺");
  await page.getByLabel("仮尺 (ms、任意)").fill("2000");
  await page.getByRole("button", { name: "場面を追加" }).click();
  assert.equal(await page.locator("h1").innerText(), "冒頭");

  // Add missing narration slot (人声が未着)
  await page.getByText("＋ 使用箇所を追加（不足・素材割当）").click();
  await page.locator('.event-card form select[name="role"]').last().selectOption("narration");
  await page.locator('.event-card form select[name="mode"]').last().selectOption("missing");
  await page.locator('.event-card form input[name="missing"]').last().fill("人声が未着");
  await page.locator('.event-card form input[name="durationMs"]').last().fill("2000");
  await page.getByRole("button", { name: "使用箇所を追加" }).click();
  await page.locator(".issues-bar").getByText("人声が未着").waitFor();

  // Add two picture slots in Scene A (initially missing), then assign blue.png to both and red.png+crop to ONLY use 1
  for (const label of ["画枠1", "画枠2"]) {
    await page.getByText("＋ 使用箇所を追加（不足・素材割当）").click();
    const form = page.locator('.event-card form').filter({ has: page.getByRole("button", { name: "使用箇所を追加" }) });
    await form.locator('select[name="role"]').selectOption("picture");
    await form.locator('select[name="mode"]').selectOption("missing");
    await form.locator('input[name="missing"]').fill(label);
    await form.getByRole("button", { name: "使用箇所を追加" }).click();
  }
  let p = readOnlyProject();
  const [pic1Id, pic2Id] = p.draft.scenes[0].uses.filter(u => u.role === "picture").map(u => u.id);
  const missingNarrId = p.draft.scenes[0].uses.find(u => u.role === "narration").id;

  // Import blue.png into pic1
  const pic1Card = page.locator(`#use-${pic1Id}`);
  if (!(await pic1Card.locator("details").first().evaluate(d => d.open))) {
    await pic1Card.locator("details > summary").first().click();
  }
  await pic1Card.locator("details.boxed > summary").click();
  await pic1Card.locator('input[type="file"]').setInputFiles(bluePng);
  await pic1Card.locator('[data-import-form] input[name="source"]').fill("青い画");
  await Promise.all([
    page.waitForResponse(r => r.url().endsWith("/import") && r.ok()),
    pic1Card.getByRole("button", { name: "取り込んで割り当て" }).click(),
  ]);
  await page.waitForLoadState("networkidle");
  await page.locator(`#use-${pic1Id}`).getByText("青い画", { exact: true }).waitFor();

  // Assign the same blue.png asset to pic2 (existing dropdown)
  p = readOnlyProject();
  const blueAssetId = p.draft.scenes[0].uses.find(u => u.id === pic1Id).assetVersionId;
  const pic2Card = page.locator(`#use-${pic2Id}`);
  await pic2Card.locator("details > summary").first().click();
  await pic2Card.locator('select[name="mode"]').selectOption("asset");
  await pic2Card.locator('select[name="assetVersionId"]').selectOption(blueAssetId);
  await pic2Card.getByRole("button", { name: "この一箇所に適用" }).click();
  await page.locator(`#use-${pic2Id}`).getByText("青い画", { exact: true }).waitFor();

  // Replace ONLY pic1 with red.png + crop
  const pic1Card2 = page.locator(`#use-${pic1Id}`);
  if (!(await pic1Card2.locator("details").first().evaluate(d => d.open))) {
    await pic1Card2.locator("details > summary").first().click();
  }
  await pic1Card2.locator("details.boxed > summary").click();
  await pic1Card2.locator('input[type="file"]').setInputFiles(redPng);
  await pic1Card2.locator('[data-import-form] input[name="source"]').fill("赤い画");
  await Promise.all([
    page.waitForResponse(r => r.url().endsWith("/import") && r.ok()),
    pic1Card2.getByRole("button", { name: "取り込んで割り当て" }).click(),
  ]);
  await page.waitForLoadState("networkidle");
  await page.locator(`#use-${pic1Id}`).getByText("赤い画", { exact: true }).waitFor();
  const pic1Card3 = page.locator(`#use-${pic1Id}`);
  if (!(await pic1Card3.locator("details").first().evaluate(d => d.open))) {
    await pic1Card3.locator("details > summary").first().click();
  }
  await pic1Card3.locator('input[name="cropX"]').fill("20");
  await pic1Card3.locator('input[name="cropY"]').fill("10");
  await pic1Card3.locator('input[name="cropWidth"]').fill("160");
  await pic1Card3.locator('input[name="cropHeight"]').fill("90");
  await pic1Card3.getByRole("button", { name: "この一箇所に適用" }).click();

  // Verify single-use isolation: pic1 changed to red+crop, pic2 stayed blue without crop!
  p = readOnlyProject();
  const u1 = p.draft.scenes[0].uses.find(u => u.id === pic1Id);
  const u2 = p.draft.scenes[0].uses.find(u => u.id === pic2Id);
  assert.notEqual(u1.assetVersionId, blueAssetId);
  assert.deepEqual(u1.crop, { x: 20, y: 10, width: 160, height: 90 });
  assert.equal(u2.assetVersionId, blueAssetId);
  assert.equal(u2.crop, undefined);

  // 3. Add source text & create Scene B from selected range
  await page.getByText("原典（範囲を選んで場面にする・任意）").click();
  await page.getByText("原典を設定・変更する").click();
  await page.getByLabel("原典の名前（任意）").fill("泉のメモ");
  await page.getByLabel("本文を貼り付け").fill("山道を進むと、光る泉があった。二人はしばらく水面を見た。");
  await page.getByRole("button", { name: "原典として設定" }).click();

  await page.getByText("原典（範囲を選んで場面にする・任意）").click();
  await page.getByLabel("開始文字位置").fill("7");
  await page.getByLabel("終了文字位置").fill("16");
  await page.locator('form:has(button:has-text("選んだ範囲を場面にする")) input[name="title"]').fill("泉の発見");
  await page.getByRole("button", { name: "選んだ範囲を場面にする" }).click();
  assert.equal(await page.locator("h1").innerText(), "泉の発見");

  p = readOnlyProject();
  const sceneB = p.draft.scenes.find(s => s.title === "泉の発見");
  assert.equal(sceneB.events[0].text, "光る泉があった。二");
  assert.deepEqual(sceneB.events[0].sourceRange, { start: 7, end: 16 });

  // Edit Scene B event text & set placeholder duration while narration in Scene A is STILL missing
  await page.getByText("出来事の文・仮尺・間を編集").click();
  const evForm = page.locator('.event-card form:has(button:has-text("出来事を更新"))');
  await evForm.locator('textarea[name="text"]').fill("光る泉があった。");
  await evForm.locator('input[name="durationMs"]').fill("2500");
  await evForm.getByRole("button", { name: "出来事を更新" }).click();
  await page.locator(".event-card p").filter({ hasText: "光る泉があった。" }).waitFor();

  // Add effect audio (fx.wav) to Scene B so we can test Solo & Mix playback
  await page.getByText("＋ 使用箇所を追加（不足・素材割当）").click();
  const addUseB = page.locator('.event-card form:has(button:has-text("使用箇所を追加"))');
  await addUseB.locator('select[name="role"]').selectOption("effect");
  await addUseB.locator('select[name="mode"]').selectOption("missing");
  await addUseB.locator('input[name="missing"]').fill("水音未着");
  await addUseB.getByRole("button", { name: "使用箇所を追加" }).click();
  p = readOnlyProject();
  const fxUseId = p.draft.scenes.find(s => s.title === "泉の発見").uses[0].id;
  const fxCard = page.locator(`#use-${fxUseId}`);
  if (!(await fxCard.locator("details").first().evaluate(d => d.open))) {
    await fxCard.locator("details > summary").first().click();
  }
  await fxCard.locator("details.boxed > summary").click();
  await fxCard.locator('input[type="file"]').setInputFiles(fxWav);
  await fxCard.locator('[data-import-form] input[name="source"]').fill("効果音サンプル");
  await Promise.all([
    page.waitForResponse(r => r.url().endsWith("/import") && r.ok()),
    fxCard.getByRole("button", { name: "取り込んで割り当て" }).click(),
  ]);
  await page.waitForLoadState("networkidle");
  await page.locator(".audio-panel").getByText("効果音サンプル", { exact: true }).waitFor();

  // 4. Reorder Scene B before Scene A, add Scene C and omit it
  await page.getByRole("button", { name: "泉の発見 を前へ" }).click();
  p = readOnlyProject();
  assert.deepEqual(p.draft.scenes.map(s => s.title), ["泉の発見", "冒頭"]);
  assert.equal(p.draft.scenes[0].id, sceneB.id);

  await page.getByText("＋ 場面を追加（原典なしでも可）").click();
  await page.locator('form:has(button:has-text("場面を追加")) input[name="title"]').fill("省く場面");
  await page.getByRole("button", { name: "場面を追加" }).click();
  assert.equal(await page.locator("h1").innerText(), "省く場面");
  await page.locator('[data-scene-card]').filter({ hasText: "省く場面" }).getByRole("button", { name: "省略" }).click();
  await page.locator('[data-scene-card]').filter({ hasText: "省く場面" }).getByText("省略", { exact: true }).waitFor();

  // Navigate to Scene B
  await page.locator('[data-scene-card]').filter({ hasText: "泉の発見" }).getByRole("button", { name: "泉の発見", exact: true }).click();
  assert.equal(await page.locator("h1").innerText(), "泉の発見");

  // 5. Add a fixed start conflict on Scene A so 要確認 shows 不足・仮尺・衝突 together
  await page.locator('[data-scene-card]').filter({ hasText: "冒頭" }).getByRole("button", { name: "冒頭", exact: true }).click();
  await page.getByText("場面名・開始固定・省略を編集").click();
  await page.locator('form:has(button:has-text("場面を更新")) input[name="fixedStartMs"]').fill("100");
  await page.getByRole("button", { name: "場面を更新" }).click();
  await page.locator(".issues-bar .badge-conflict").first().waitFor();
  await page.locator(".issues-bar .badge-missing").first().waitFor();
  await page.locator(".issues-bar .badge-placeholder").first().waitFor();

  // 6. Jump from Scene B -> missing narration in Scene A -> click ← 元の場所へ戻る -> back to Scene B!
  await page.locator('[data-scene-card]').filter({ hasText: "泉の発見" }).getByRole("button", { name: "泉の発見", exact: true }).click();
  assert.equal(await page.locator("h1").innerText(), "泉の発見");
  await page.locator(".issue-item").filter({ hasText: "人声が未着" }).getByRole("button", { name: "該当箇所へ" }).click();
  assert.equal(await page.locator("h1").innerText(), "冒頭");
  await page.locator(`#use-${missingNarrId}.is-focused`).waitFor();
  await page.locator(".return-bar").getByRole("button", { name: "← 元の場所へ戻る" }).click();
  assert.equal(await page.locator("h1").innerText(), "泉の発見");

  // 7. Audio solo/mix & subtitle position preview (with missing narration still present!)
  const soloBtn = page.locator(`[data-solo-use="${fxUseId}"]`);
  await soloBtn.click();
  await page.locator(`[data-audio-row="${fxUseId}"].is-playing`).waitFor();
  assert.equal(await soloBtn.innerText(), "■ 停止");
  await soloBtn.click();

  await page.locator("#subtitle-position").selectOption("top");
  assert.ok(await page.locator("#preview-subtitle").evaluate(el => el.classList.contains("sub-top")));
  assert.equal(await page.locator("#preview-subtitle-text").innerText(), "光る泉があった。");

  await page.locator("#preview-play").click();
  await page.waitForTimeout(350);
  await page.locator("#preview-play").click();
  assert.ok(Number(await page.locator("#preview-scrubber").inputValue()) > 0);

  // Move scrubber to Scene A's interval to confirm cropped image renders
  await page.locator("#preview-scrubber").fill("250");
  await page.locator("#preview-scrubber").dispatchEvent("input");
  assert.ok(await page.locator("#preview-visual img").count() === 1);

  // 8. Responsive overflow & screenshots at 1280 and 375
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(100);
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth, `overflow at ${width}: ${JSON.stringify(overflow)}`);
    await page.screenshot({ path: join(shots, `ff015-${width}.png`), fullPage: true });
  }

  assert.deepEqual(httpErrors, []);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});

test("FF-016: 強制終了・書込不可・壊れた保存・旧版からの別案再開", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "fff-studio-ff016-"));
  const library = join(cwd, "projects");
  const shots = process.argv[2] || cwd;
  mkdirSync(shots, { recursive: true });

  let server, browser, page;
  let allowHttpError = false;
  const unexpectedHttpErrors = [];
  const pageErrors = [];
  const consoleErrors = [];

  async function start() {
    server = spawn(process.execPath, [studio], { cwd, stdio: ["ignore", "pipe", "inherit"] });
    const [url] = await once(server.stdout, "data");
    browser = await chromium.launch({ channel: "msedge" });
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(6000);
    page.on("pageerror", err => pageErrors.push(err.message));
    page.on("response", res => {
      if (!allowHttpError && res.status() >= 400) {
        unexpectedHttpErrors.push(`${res.status()} ${res.url()}`);
      }
    });
    page.on("console", msg => {
      if (!allowHttpError && msg.type() === "error") consoleErrors.push(msg.text());
    });
    await page.goto(url.toString().trim());
  }

  async function stop({ force = false } = {}) {
    await browser?.close().catch(() => {});
    if (server?.exitCode === null && server.signalCode === null) {
      const exited = once(server, "exit");
      server.kill(force ? "SIGKILL" : undefined);
      await exited;
    }
  }

  let readOnlyFile = "";
  t.after(async () => {
    if (readOnlyFile) {
      try { chmodSync(readOnlyFile, 0o644); } catch { /* ignore */ }
    }
    await stop();
  });

  const projectFiles = () => readdirSync(library).filter(f => f.endsWith(".json") && !f.endsWith(".recovery.json"));
  const findByTitle = title => {
    for (const f of projectFiles()) {
      try {
        const p = loadProject(join(library, f));
        if (p.title === title) return { file: f, path: join(library, f), project: p };
      } catch { /* skip broken */ }
    }
    return null;
  };

  await start();
  // Setup: project with 2 scenes and 1 missing use in Scene A so jump + return bar works.
  await page.getByText("＋ 新規作品").click();
  await page.getByLabel("作品名").fill("自動保存検証");
  await page.getByText("作成して開く").click();
  await page.getByText("＋ 場面を追加（原典なしでも可）").click();
  await page.locator('form:has(button:has-text("場面を追加")) input[name="title"]').fill("場面A");
  await page.locator('form:has(button:has-text("場面を追加")) textarea[name="eventText"]').fill("最初の出来事");
  await page.locator('form:has(button:has-text("場面を追加")) input[name="durationMs"]').fill("3000");
  await page.getByRole("button", { name: "場面を追加" }).click();

  await page.getByText("＋ 使用箇所を追加（不足・素材割当）").click();
  await page.locator('.event-card form:has(button:has-text("使用箇所を追加")) input[name="missing"]').fill("声未着");
  await page.getByRole("button", { name: "使用箇所を追加" }).click();

  await page.getByText("＋ 場面を追加（原典なしでも可）").click();
  await page.locator('form:has(button:has-text("場面を追加")) input[name="title"]').fill("場面B");
  await page.locator('form:has(button:has-text("場面を追加")) textarea[name="eventText"]').fill("次の場面");
  await page.locator('form:has(button:has-text("場面を追加")) input[name="durationMs"]').fill("2000");
  await page.getByRole("button", { name: "場面を追加" }).click();

  const origInfo = findByTitle("自動保存検証");
  const missingUseId = origInfo.project.draft.scenes[0].uses[0].id;

  // --- Case 4a: Fix a revision manually BEFORE further draft edits ---
  await page.locator('#revisions-panel input[name="label"]').fill("初期固定");
  await page.getByRole("button", { name: "今の作業案を版として固定" }).click();
  await page.locator(".revision-row").getByText("初期固定").waitFor();
  const revId = findByTitle("自動保存検証").project.revisions[0].id;

  // Adopt it explicitly to ensure adoption stays intact when branching.
  await page.locator(`[data-revision-row="${revId}"]`).getByRole("button", { name: "この版を採用" }).click();
  await page.locator(`[data-revision-row="${revId}"]`).getByText("採用中", { exact: true }).waitFor();

  // --- Case 1: Autosave + Force Kill (text edit, selection, return bar, playhead, subtitle position) ---
  // Jump from Scene B -> missing use in Scene A (creates return bar).
  await page.locator(".issue-item").filter({ hasText: "声未着" }).getByRole("button", { name: "該当箇所へ" }).click();
  assert.equal(await page.locator("h1").innerText(), "場面A");
  await page.locator(`#use-${missingUseId}.is-focused`).waitFor();
  await page.locator(".return-bar").waitFor();

  // Edit event text WITHOUT clicking submit; verify dirty -> saved transition.
  await page.getByText("出来事の文・仮尺・間を編集").click();
  const evTextarea = page.locator('.event-card form[data-autosave-action="event-update"] textarea[name="text"]');
  await evTextarea.fill("自動保存された本文");
  await page.locator('#save-status[data-save-state="dirty"]').waitFor();
  await page.locator('#save-status[data-save-state="saved"]').waitFor();

  // Adjust subtitle position and playhead and wait for autosave.
  await page.locator("#subtitle-position").selectOption("top");
  await page.locator("#preview-scrubber").fill("1200");
  await page.locator("#preview-scrubber").dispatchEvent("input");
  await page.waitForTimeout(550);
  await page.locator('#save-status[data-save-state="saved"]').waitFor();

  // Force kill server immediately!
  await stop({ force: true });

  // Restart and verify everything was restored via 続きから.
  await start();
  await page.locator("article").filter({ hasText: "自動保存検証" }).getByText(/続きから/).click();
  assert.equal(await page.locator("h1").innerText(), "場面A");
  await page.locator(".event-card p").filter({ hasText: "自動保存された本文" }).waitFor();
  await page.locator(`#use-${missingUseId}.is-focused`).waitFor();
  await page.locator(".return-bar").getByRole("button", { name: "← 元の場所へ戻る" }).waitFor();
  assert.equal(await page.locator("#subtitle-position").inputValue(), "top");
  assert.equal(Number(await page.locator("#preview-scrubber").inputValue()), 1200);

  // Screenshot normal saved workspace with revisions & return bar.
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(80);
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth, `overflow at ${width}: ${JSON.stringify(overflow)}`);
    await page.screenshot({ path: join(shots, `ff016-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  // --- Case 2: Unwritable file -> shows 保存失敗 without overwriting, retry succeeds after unlock ---
  const beforeReadOnlyBytes = readFileSync(origInfo.path);
  readOnlyFile = origInfo.path;
  chmodSync(origInfo.path, 0o444);
  allowHttpError = true;
  await page.getByText("出来事の文・仮尺・間を編集").click();
  const evTextarea2 = page.locator('.event-card form[data-autosave-action="event-update"] textarea[name="text"]');
  await evTextarea2.fill("書込不可の間の編集");
  await page.locator('#save-status[data-save-state="error"]').waitFor();
  await page.locator("#save-retry").waitFor();
  assert.deepEqual(readFileSync(origInfo.path), beforeReadOnlyBytes);

  // Restore permission and click Retry -> saves cleanly!
  chmodSync(origInfo.path, 0o644);
  readOnlyFile = "";
  allowHttpError = false;
  await page.locator("#save-retry").click();
  await page.locator('#save-status[data-save-state="saved"]').waitFor();
  assert.equal(loadProject(origInfo.path).draft.scenes[0].events[0].text, "書込不可の間の編集");

  // --- Case 4b: Fork fixed old revision as a separate draft -> original draft & adoption remain intact ---
  await page.locator(`[data-revision-row="${revId}"]`).getByRole("button", { name: "別案として開く" }).click();
  await page.locator(".origin-banner").waitFor();
  assert.match(await page.locator("h2").innerText(), /別案/);
  await page.locator(".scene-card").filter({ hasText: "場面A" }).getByRole("button", { name: "場面A", exact: true }).click();
  await page.locator(".event-card p").filter({ hasText: "最初の出来事" }).waitFor();

  // Edit the branch draft via autosave.
  await page.getByText("出来事の文・仮尺・間を編集").click();
  await page.locator('.event-card form[data-autosave-action="event-update"] textarea[name="text"]').fill("別案で直した本文");
  await page.locator('#save-status[data-save-state="dirty"]').waitFor();
  await page.locator('#save-status[data-save-state="saved"]').waitFor();

  // Restart and confirm BOTH the original draft AND the branch coexist cleanly!
  await stop();
  await start();
  const afterBranchOrig = loadProject(origInfo.path);
  assert.equal(afterBranchOrig.draft.scenes[0].events[0].text, "書込不可の間の編集");
  assert.equal(afterBranchOrig.revisions[0].edit.scenes[0].events[0].text, "最初の出来事");
  assert.equal(afterBranchOrig.adoptedRevisionId, revId);
  const branchInfo = findByTitle(`自動保存検証（別案: 初期固定）`);
  assert.ok(branchInfo);
  assert.equal(branchInfo.project.draft.scenes[0].events[0].text, "別案で直した本文");
  assert.equal(branchInfo.project.adoptedRevisionId, null);

  // --- Case 3: Corrupted primary save -> never overwritten, recovers from last readable backup as separate project ---
  await stop();
  writeFileSync(origInfo.path, '{"format":');
  await start();
  const brokenCard = page.locator("article.error").filter({ hasText: origInfo.file });
  await brokenCard.getByText(/上書き保護中/).waitFor();
  await brokenCard.getByRole("button", { name: "最後に読める版から別案を開く" }).click();
  await page.locator(".origin-banner").waitFor();
  assert.match(await page.locator("h2").innerText(), /復旧版/);
  assert.equal(readFileSync(origInfo.path, "utf8"), '{"format":');

  assert.deepEqual(unexpectedHttpErrors, []);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});

test("FF-017: 通常起動で試写・中断・出力中の編集と再開", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "fff-screening-"));
  const server = spawn(process.execPath, [studio], { cwd, stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => server.kill());
  const [url] = await once(server.stdout, "data");
  const browser = await chromium.launch({ channel: "msedge" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.goto(url.toString().trim());
  await page.getByText("＋ 新規作品").click();
  await page.getByLabel("作品名").fill("試写の操作試験");
  await page.getByText("作成して開く").click();
  await page.getByText("＋ 場面を追加（原典なしでも可）").click();
  await page.getByLabel("場面名").fill("開始時");
  await page.getByLabel("最初の出来事の文（任意）").fill("操作確認");
  await page.getByLabel("仮尺 (ms、任意)").fill("20000");
  await page.getByRole("button", { name: "場面を追加" }).click();
  const start = page.locator("#export-start");
  const status = page.locator("#export-status");
  const waitStatus = text => status.filter({ hasText: text }).waitFor();
  await start.click();
  await waitStatus("書き出し失敗");
  await page.getByText("＋ 使用箇所を追加（不足・素材割当）").click();
  const form = page.locator(".event-card form").filter({ has: page.getByRole("button", { name: "使用箇所を追加" }) });
  await form.locator('[name="role"]').selectOption("picture");
  await form.locator('[name="mode"]').selectOption("missing");
  await form.locator('[name="missing"]').fill("試験画面");
  await form.locator('[name="durationMs"]').fill("20000");
  await form.getByRole("button", { name: "使用箇所を追加" }).click();
  const card = page.locator(".use-card").first();
  const details = card.locator("details").first();
  if (!await details.evaluate(d => d.open)) await details.locator("summary").first().click();
  await card.locator("details.boxed > summary").click();
  // Existing UI screenshot, used only in the temporary technical test project.
  await card.locator('input[type="file"]').setInputFiles(fileURLToPath(new URL("../artifacts/fff-current-review-screenshot.png", import.meta.url)));
  await card.getByRole("button", { name: "取り込んで割り当て" }).click();
  await page.locator(".approval").waitFor({ state: "attached" });
  await page.locator("#export-assets summary").click();
  await page.locator(".approval input[type=checkbox]").check();
  await page.getByLabel("確認した利用条件").fill("一時プロジェクトでの操作試験のみ");
  const file = await page.locator("body").getAttribute("data-project-file");
  const read = () => loadProject(join(cwd, "projects", file));
  await start.click();
  await waitStatus("書き出し成功");
  const first = read().exports[0];
  const video = page.locator("#screening video");
  await video.evaluate(v => v.play());
  await page.waitForFunction(() => document.querySelector("#screening video").currentTime > 0.5);
  assert.match(await page.locator("#screening-version").innerText(), new RegExp(first.revisionId));
  await video.evaluate(v => { v.pause(); v.currentTime = 4; });
  await page.locator("#screening-watch").filter({ hasText: "位置 4.00秒" }).waitFor();
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#screening video").currentTime >= 3.99);
  await video.evaluate(v => { v.playbackRate = 4; return v.play(); });
  await page.waitForFunction(() => document.querySelector("#screening video").ended);
  await page.locator("#screening-watch").filter({ hasText: "途中" }).waitFor();
  await start.click();
  await page.locator("#export-cancel").click();
  await waitStatus("書き出し中断");
  assert.equal(read().exports.length, 1);
  assert.equal(await page.locator("#screening-list").inputValue(), first.id);
  await start.click();
  await page.locator("#export-cancel").waitFor();
  const job = read().screeningJob;
  await page.getByText("場面名・開始固定・省略を編集").click();
  const duplicate = await page.evaluate(async file => (await (await fetch("/screening", {
    method: "POST", body: new URLSearchParams({ file, action: "start" }),
  })).json()).job, file);
  assert.equal(duplicate.id, job.id);
  await page.locator('[data-autosave-action="scene-rename"] [name=title]').fill("書き出し中に変更");
  await page.locator('#save-status[data-save-state="saved"]').waitFor();
  assert.equal(read().screeningJob.state, "running");
  await waitStatus("今の作業案と差あり");
  await waitStatus("書き出し成功");
  const p = read();
  assert.equal(p.exports.length, 2);
  assert.equal(p.draft.scenes[0].title, "書き出し中に変更");
  assert.equal(p.revisions.find(r => r.id === job.revisionId).edit.scenes[0].title, "開始時");
  assert.equal(await page.locator("#screening-list").inputValue(), job.id);
  assert.match(await page.locator("#screening-version").innerText(), /今の作業案と差あり/);
  await video.evaluate(v => { v.playbackRate = 4; return v.play(); });
  await page.locator("#screening-watch").filter({ hasText: "全編視聴済み" }).waitFor();
  await page.locator("#screening-list").selectOption(first.id);
  await page.locator("#screening-watch").filter({ hasText: "途中" }).waitFor();
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.locator("#screening").evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.locator("#screening").screenshot({ path: join(process.argv[2] || cwd, "ff017-" + width + ".png") });
  }
  assert.deepEqual(errors, []);
});

test("FF-019: 再生を止めずに印を付け、感想を後で足し、再起動と新しい版の後も元の動画に残る", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "fff-marks-ui-"));
  mkdirSync(join(cwd, "projects"));
  const outputDir = join(cwd, "projects", "_exports");
  const project = createProject("marks-ui", "印の操作試験");
  const image = fileURLToPath(new URL("../artifacts/fff-current-review-screenshot.png", import.meta.url));
  const picture = await importAsset(project, image, { kind: "image", source: "screen.png" });
  project.draft.scenes.push(
    { id: "s1", title: "はじめ", events: [{ id: "e1", text: "着く", durationMs: 4000 }], uses: [{ id: "u1", eventId: "e1", role: "picture", assetVersionId: picture.id }] },
    { id: "s2", title: "おわり", events: [{ id: "e2", text: "帰る", durationMs: 4000 }], uses: [{ id: "u2", eventId: "e2", role: "picture", assetVersionId: null, missing: "帰りの画がない" }] });
  reviewAsset(picture, { useId: "u1", purpose: "試写", terms: "試験のみ", confirmed: true, decision: "accepted" });
  const { exportRecord } = await exportDraft(project, { outputDir, record: true });
  const path = join(cwd, "projects", "marks-ui.json");
  saveProject(path, project);
  const browser = await chromium.launch({ channel: "msedge" });
  t.after(() => browser.close());
  const errors = [];
  const open = async () => {
    const server = spawn(process.execPath, [studio], { cwd, stdio: ["ignore", "pipe", "inherit"] });
    t.after(() => server.kill());
    const [url] = await once(server.stdout, "data");
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", err => errors.push(err.message));
    await page.goto(url.toString().trim().replace(/\/$/, "") + "/work?file=marks-ui.json");
    await page.waitForFunction(() => document.querySelector("#screening video").readyState >= 2);
    return { server, page };
  };
  let { server, page } = await open();
  const marks = () => loadProject(path).marks ?? [];
  const items = () => page.locator("#mark-list > li");
  const video = () => page.locator("#screening video");

  await video().evaluate(v => { v.muted = true; return v.play(); });
  await page.waitForFunction(() => document.querySelector("#screening video").currentTime > 0.5);
  await page.keyboard.press("m");
  await items().first().waitFor();
  assert.equal(await video().evaluate(v => v.paused), false, "印を付けても再生は続く");
  await page.waitForFunction(() => document.querySelector("#screening video").currentTime > 4.3);
  await page.locator("#mark-add").click();
  await items().nth(1).waitFor();
  assert.equal(await video().evaluate(v => v.paused), false);
  assert.match(await items().nth(1).innerText(), /おわり ・ 帰る[\s\S]*この時の不足 ・ 帰りの画がない/);
  await page.locator("#whole-mark summary").click();
  await page.locator("#whole-scope").filter({ hasText: "途中までの感想" }).waitFor();
  await page.waitForFunction(() => document.querySelector("#screening video").ended);
  await page.locator("#screening-watch").filter({ hasText: "全編視聴済み" }).waitFor();
  await page.locator("#whole-scope").filter({ hasText: "全編を見た後" }).waitFor();
  const at = marks().map(m => m.atMs);

  // 感想の欄で m を打っても、印は増えない。打ってすぐ閉じても残る。
  const text = items().first().locator("textarea");
  await text.click();
  await page.keyboard.type("mmm もう少し長く");
  await page.locator("#whole-form select").selectOption("うまく言えない");
  await page.locator("#whole-form").getByRole("button").click();
  await items().nth(2).filter({ hasText: "全体の感想" }).waitFor();
  await items().first().locator("select").selectOption("気になる");
  await video().evaluate(v => { v.currentTime = 2; });
  await items().first().getByRole("button", { name: "今の位置まで" }).click();
  await items().first().getByText(/範囲 0:0.*〜0:02\.0/).waitFor();
  // 始まりが終わりより後になる指定は断り、前の範囲を残す。
  await video().evaluate(v => { v.currentTime = 3; });
  await items().first().getByRole("button", { name: "今の位置から" }).click();
  await items().first().getByText(/未保存 ・ 印の範囲/).waitFor();
  await items().first().getByText(/範囲 0:0.*〜0:02\.0/).waitFor();
  await items().nth(1).getByRole("button", { name: "取り消す" }).click();
  await page.waitForFunction(() => document.querySelectorAll("#mark-list > li").length === 2);
  await page.getByRole("button", { name: "元に戻す" }).click();
  await items().nth(2).waitFor();
  await items().nth(1).locator("textarea").click();
  await page.keyboard.type("閉じる直前");
  const closing = page.waitForRequest(r => r.postData()?.includes("mark-edit"));
  await page.goto("about:blank");
  await closing;
  for (let i = 0; i < 50 && marks()[1].text !== "閉じる直前"; i++) await new Promise(r => setTimeout(r, 100));
  const before = marks();
  assert.deepEqual(before.map(m => [m.text, m.reaction, m.watch.complete]),
    [["mmm もう少し長く", "気になる", false], ["閉じる直前", "", false], ["", "うまく言えない", true]]);
  assert.deepEqual(before.map(m => m.atMs), at.concat(undefined));
  assert.deepEqual([before[0].exportId, before[0].context.eventId, before[0].conditions.muted], [exportRecord.id, "e1", true]);
  await page.close();
  server.kill();
  await once(server, "exit");

  const next = loadProject(path);
  next.draft.scenes[0].events[0].durationMs = 6000;
  await exportDraft(next, { outputDir, record: true });
  saveProject(path, next);
  ({ server, page } = await open());
  assert.deepEqual(marks(), before);
  const list = page.locator("#screening-list");
  const newer = next.exports.at(-1).id;
  await list.selectOption(newer);
  await page.locator("#marks-title").filter({ hasText: "0件（ほかの動画に 3件）" }).waitFor();
  await list.selectOption(exportRecord.id);
  await items().nth(2).waitFor();
  await page.waitForFunction(() => document.querySelector("#screening video").readyState >= 2);
  await items().nth(1).getByRole("button", { name: /を開く/ }).click();
  await page.waitForFunction(ms => Math.abs(document.querySelector("#screening video").currentTime * 1000 - ms) < 60, before[1].atMs);
  const shots = process.argv[2] || cwd;
  mkdirSync(shots, { recursive: true });
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "横あふれ " + width);
    await page.locator("#screening").screenshot({ path: join(shots, "ff019-" + width + ".png") });
  }
  assert.deepEqual(errors, []);
});

test("FF-038: 試写の一覧から公開の準備を開き、書き出しの後から出所を記入する", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "fff-publish-ui-"));
  mkdirSync(join(cwd, "projects"));
  const project = createProject("publish-ui", "公開の準備の操作試験");
  // 技術試験だけに使う既存の画面写真と、生成した短い無音でない音。
  const image = fileURLToPath(new URL("../artifacts/fff-current-review-screenshot.png", import.meta.url));
  const tone = join(cwd, "tone.wav");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=duration=2", tone], { windowsHide: true });
  const picture = await importAsset(project, image, { kind: "image", source: "screen.png" });
  const voice = await importAsset(project, tone, { kind: "audio", source: "tone.wav" });
  const tone2 = join(cwd, "tone2.wav");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=550:duration=2", tone2], { windowsHide: true });
  const voice2 = await importAsset(project, tone2, { kind: "audio", source: "tone2.wav" });
  const line = join(cwd, "line.txt");
  writeFileSync(line, "字幕の試験");
  const caption = await importAsset(project, line, { kind: "text", source: "line.txt" });
  project.draft.scenes.push({ id: "s1", title: "場面", events: [{ id: "e1", text: "操作確認", durationMs: 2000 }, { id: "e2", text: "続き", durationMs: 2000 }], uses: [
    { id: "u1", eventId: "e1", role: "picture", assetVersionId: picture.id },
    { id: "u2", eventId: "e1", role: "narration", assetVersionId: voice.id, durationMs: 2000 },
    { id: "u3", eventId: "e2", role: "narration", assetVersionId: voice2.id, durationMs: 2000 },
    { id: "u4", eventId: "e1", role: "subtitle", assetVersionId: caption.id, durationMs: 2000 },
  ] });
  for (const [asset, useId] of [[picture, "u1"], [voice, "u2"], [voice2, "u3"], [caption, "u4"]]) {
    reviewAsset(asset, { useId, purpose: "試写", terms: "試験のみ", confirmed: true, decision: "accepted" });
  }
  const { exportRecord } = await exportDraft(project, { outputDir: join(cwd, "projects", "_exports"), record: true });
  const path = join(cwd, "projects", "publish-ui.json");
  saveProject(path, project);

  const server = spawn(process.execPath, [studio], { cwd, stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => server.kill());
  const [url] = await once(server.stdout, "data");
  const browser = await chromium.launch({ channel: "msedge" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  const origin = url.toString().trim().replace(/\/$/, "");
  await page.goto(origin + "/work?file=publish-ui.json");
  await page.locator("#screening-publish").click();
  await page.locator("#publish-verdict").filter({ hasText: "公開用は未完" }).waitFor();
  const shots = process.argv[2] || cwd;
  mkdirSync(shots, { recursive: true });
  const shoot = async suffix => {
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "横あふれ " + width);
      await page.screenshot({ path: join(shots, `ff038-${suffix}-${width}.png`), fullPage: true });
    }
  };
  await shoot("before");
  await page.locator("summary").filter({ hasText: "screen.png" }).click();
  const form = page.locator('details[open] form[action="/publish"]');
  for (const [name, value] of Object.entries({
    title: "操作試験の素材", author: "試験", url: "https://example.test/screen", license: "試験のみ", changes: "なし",
  })) await form.locator(`[name="${name}"]`).fill(value);
  await form.getByRole("button", { name: "保存" }).click();
  await page.locator("summary").filter({ hasText: "screen.png ・ 記入済み" }).waitFor();
  assert.match(await page.locator("#publish-credit").inputValue(), /操作試験の素材 ／ 作者: 試験/);
  const saved = loadProject(path);
  assert.equal(saved.assetVersions[0].credit.license, "試験のみ");
  assert.equal(saved.assetVersions[1].credit, undefined);
  assert.equal(saved.exports[0].id, exportRecord.id);
  await shoot("after");
  // 分割した語り: 一度の記入を、同じ役割の未記入の素材へ入れる。
  await page.locator("summary").filter({ hasText: "tone.wav" }).click();
  const batch = page.locator('details[open] form[action="/publish"]');
  await batch.locator('[name="voice"]').fill("試験の合成音声");
  await batch.locator('[name="fill"]').check();
  await batch.getByRole("button", { name: "保存" }).click();
  await page.locator("#publish-credit").filter({ hasText: "試験の合成音声" }).waitFor();
  assert.deepEqual(loadProject(path).assetVersions.map(a => a.credit?.voice ?? a.credit?.title),
    ["操作試験の素材", "試験の合成音声", "試験の合成音声", undefined]);
  // 記録に字幕の件数が残っていても、字幕ファイルの現物が無ければ未完に戻る。
  const captions = loadProject(path).exports.find(e => e.id === exportRecord.id).files.subtitles;
  renameSync(captions, captions + ".moved");
  await page.reload();
  await page.locator("li").filter({ hasText: "字幕ファイルがありません" }).waitFor();
  await page.locator("#publish-verdict").filter({ hasText: "公開用は未完" }).waitFor();
  assert.deepEqual(errors, []);
});
