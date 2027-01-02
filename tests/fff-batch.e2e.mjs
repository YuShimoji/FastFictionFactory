// Run with Playwright on NODE_PATH and Edge installed. Optional argument: screenshot directory.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadProject } from "../tools/fff-project.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const studio = fileURLToPath(new URL("../tools/fff-studio.mjs", import.meta.url));

test("FF-037: 音声20件と本文20行を一度に取り込み、合わない時は何も足さない", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "fff-batch-e2e-"));
  const wavs = Array.from({ length: 20 }, (_, i) => join(cwd, `${i + 1}.wav`));
  wavs.forEach((wav, i) => execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i",
    `sine=frequency=${300 + i * 10}:duration=${(1 + i / 20).toFixed(2)}`, wav]));
  const broken = join(cwd, "20.mp3");
  writeFileSync(broken, "not audio");
  const lines = wavs.map((_, i) => `${i + 1}番目の文。`);

  const server = spawn(process.execPath, [studio], { cwd, stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => server.kill());
  const [url] = await once(server.stdout, "data");
  const browser = await chromium.launch({ channel: "msedge" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.goto(url.toString().trim());
  await page.getByText("＋ 新規作品").click();
  await page.getByLabel("作品名").fill("一括取込の試験");
  await page.getByText("作成して開く").click();
  await page.getByText("＋ 場面を追加（原典なしでも可）").click();
  await page.getByLabel("場面名").fill("一場面目");
  await page.getByRole("button", { name: "場面を追加" }).click();
  const library = join(cwd, "projects");
  const read = () => loadProject(join(library, readdirSync(library).find(f => f.endsWith(".json"))));

  await page.getByText("＋ 語りと字幕をまとめて取り込む").click();
  const form = page.locator("#batch-form");
  const check = page.locator("#batch-check");
  const submit = form.getByRole("button", { name: "まとめて取り込む" });
  const before = JSON.stringify(read().draft);

  await form.locator("[name=audio]").setInputFiles(wavs);
  await form.locator("[name=lines]").fill(lines.slice(0, 19).join("\n"));
  await check.getByText("音声は20件、本文は19行です。").waitFor();
  assert.ok(await submit.isDisabled());

  await form.locator("[name=lines]").fill(lines.join("\n"));
  await check.locator("li").nth(19).filter({ hasText: "20.wav 20番目の文。" }).waitFor();
  await page.waitForFunction(() => !document.querySelector("#batch-form button").disabled);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await form.screenshot({ path: join(process.argv[2] || cwd, `ff037-${width}.png`) });
  }

  // The last recording is unreadable: 19 good ones must not slip in.
  await form.locator("[name=audio]").setInputFiles([...wavs.slice(0, 19), broken]);
  await check.locator("li").nth(19).filter({ hasText: "20.mp3" }).waitFor();
  await page.waitForFunction(() => !document.querySelector("#batch-form button").disabled);
  await form.locator("[name=source]").fill("試験用の正弦波");
  await submit.click();
  await check.getByText("音声として読めません: 20.mp3").waitFor();
  assert.equal(JSON.stringify(read().draft), before);
  assert.equal(read().assetVersions.length, 0);

  await form.locator("[name=audio]").setInputFiles(wavs);
  await check.locator("li").nth(19).filter({ hasText: "20.wav" }).waitFor();
  await page.waitForFunction(() => !document.querySelector("#batch-form button").disabled);
  await form.locator("[name=pauseMs]").fill("200");
  await form.locator("[name=terms]").fill("試験のみ");
  await submit.click();
  await page.locator(".event-card").nth(19).waitFor();
  const [scene] = read().draft.scenes;
  assert.deepEqual(scene.events.map(e => e.text), lines);
  const voices = scene.uses.filter(u => u.role === "narration");
  voices.forEach((use, i) => assert.ok(Math.abs(use.durationMs - (1000 + i * 50)) <= 5));
  assert.equal(scene.uses.filter(u => u.role === "subtitle").length, 20);
  assert.equal(await page.locator(".approval").count(), 0);
  assert.deepEqual(errors, []);
});
