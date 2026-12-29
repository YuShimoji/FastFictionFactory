import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { check, inspect } from "../tools/fff-script-scope.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rules = (file, text) => inspect(file, text).map(({ rule }) => rule);
const cue = (n) => ({ speaker: "語り手", kind: "語り", text: `見本の文 ${n}` });
const draft = (extra = {}) => JSON.stringify({ ...extra, scenes: [{ passages: [{ cues: [cue(1), cue(2), cue(3)] }] }] });
const card = ({ title = "書き出しを直す", done = "試験が通る", status = "ready", header = "", body = "" } = {}) =>
  `---\nid: FF-900\ntitle: ${title}\nstatus: ${status}\ndone_when: ${done}\n${header}---\n## やること\n\n${body}\n\n## 履歴\n- 台本を磨く話は履歴なら残ってよい\n`;

test("a script is found by its content, whatever the file is called", () => {
  assert.deepEqual(rules("board/out/FF-900.json", draft()), ["script-file"]);
  assert.deepEqual(rules("docs/notes.md", "語り手: 一\n語り手: 二\n語り手: 三\n"), ["script-file"]);
  assert.deepEqual(rules("docs/talk.txt", "春「一」\n夏「二」\n春「三」\n夏「四」\n春「五」\n"), ["script-file"]);
  assert.deepEqual(rules("board/out/短縮台本.md", "本文"), ["script-file"]);
  assert.deepEqual(rules("board/out/one.srt", "1"), ["script-file"]);
});

test("ordinary data and documents are left alone", () => {
  assert.deepEqual(rules("board/out/a.json", JSON.stringify([{ text: "一" }, { text: "二" }, { text: "三" }])), []);
  assert.deepEqual(rules("docs/guide.md", "台本は一回きりにする。\n- 目的: 確かめる\n- 本人: 「採用」\n"), []);
});

test("only a script the owner named, with date and words, is allowed", () => {
  const owner = "2026-12-30「この台本を正式に使う」";
  assert.deepEqual(rules("board/out/a.json", JSON.stringify({ owner_script: owner, scenes: [cue(1), cue(2), cue(3)] }, null, 1)), []);
  assert.deepEqual(rules("board/out/a.json", draft({ owner_script: "yes" })), ["script-file"]);
  const goal = { title: "台本を直す" };
  assert.deepEqual(rules("board/cards/FF-900.md", card({ ...goal, header: `owner_script: ${owner}\n` })), []);
  assert.deepEqual(rules("board/cards/FF-900.md", card({ ...goal, header: "owner_script: 本人の了承\n" })), ["owner-format", "card-goal"]);
});

test("a card may use a one-off script but not make one its goal, polish it or borrow it", () => {
  const file = "board/cards/FF-900.md";
  assert.deepEqual(rules(file, card({ body: "1. 台本を一回きりで作り、oneoff/FF-900/ に置く。" })), []);
  assert.deepEqual(rules(file, card({ title: "語りの短縮台本を用意する" })), ["card-goal"]);
  assert.deepEqual(rules(file, card({ done: "本人が確認した約10分の台本がある" })), ["card-goal"]);
  assert.deepEqual(rules(file, card({ body: "1. 台本の言い回しを推敲する。" })), ["card-work"]);
  assert.deepEqual(rules(file, card({ body: "1. D:/AI-Runs/FastFictionFactory/oneoff/FF-018/ の文を使う。" })), ["card-borrow"]);
  assert.deepEqual(rules(file, card({ title: "台本を用意する", status: "done" })), []);
});

test("canon and status documents may mention scripts only under the rule", () => {
  assert.deepEqual(rules("CONTINUATION.md", "| 台本案の確認 | 進める / 直す |\n"), ["state-doc"]);
  assert.deepEqual(rules("CONTINUATION.md", "台本は一回きり（R8）。\n"), []);
  assert.deepEqual(rules("docs/product-brief.md", "- R8 一回きり\n  - 台本は手段。\n- 台本を磨く。\n"), ["state-doc"]);
});

test("the hook refuses a new violation and does not block unrelated commits", (t) => {
  const repo = mkdtempSync(path.join(os.tmpdir(), "fff-script-scope-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(repo, "no-global-config"), GIT_CONFIG_NOSYSTEM: "1" };
  for (const key of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX)$/.test(key)) delete env[key];
  const git = (...args) => execFileSync("git", args, { cwd: repo, env, encoding: "utf8", stdio: "pipe" });
  const put = (file, text) => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), text);
    git("add", "--", file);
  };
  const commit = (...args) => spawnSync("git", ["commit", "-m", "x", ...args], { cwd: repo, env, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.invalid");
  mkdirSync(path.join(repo, "tools"));
  cpSync(path.join(root, "tools/fff-script-scope.mjs"), path.join(repo, "tools/fff-script-scope.mjs"));
  cpSync(path.join(root, ".githooks"), path.join(repo, ".githooks"), { recursive: true });
  // 決まりより前からあった違反を、hook を配線する前に入れておく
  put("board/cards/FF-901.md", card({ title: "台本を用意する" }));
  assert.equal(commit().status, 0);
  git("config", "core.hooksPath", ".githooks");
  for (const name of ["pre-commit", "commit-msg"]) chmodSync(path.join(repo, ".githooks", name), 0o755);

  put("board/out/FF-900.json", draft());
  const refused = commit();
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /FF-900\.json \[script-file\]/);
  // かんばんの道具と同じ、パス指定の commit でも止まり、別のカードだけの commit は通る
  assert.notEqual(commit("--", "board/out/FF-900.json").status, 0);
  put("board/cards/FF-900.md", card());
  assert.equal(commit("--", "board/cards/FF-900.md").status, 0);
  git("rm", "-q", "--cached", "board/out/FF-900.json");
  put("board/cards/FF-901.md", card({ title: "台本を用意する", status: "doing" }));
  assert.equal(commit().status, 0, "前からある違反では、状態の更新を止めない");
  put("board/cards/FF-901.md", card({ title: "台本を用意する", status: "doing", body: "台本を磨く。" }));
  assert.match(commit().stderr, /FF-901\.md \[card-work\]/);
  assert.deepEqual(check({ cwd: repo }).map(({ rule }) => rule), ["card-goal", "card-work"]);

  // .git/hooks にある端末ごとの hook も動き続ける
  git("restore", "--staged", "--worktree", "board/cards/FF-901.md");
  writeFileSync(path.join(repo, ".git/hooks/pre-commit"), "#!/bin/sh\necho local-hook >&2\nexit 1\n");
  chmodSync(path.join(repo, ".git/hooks/pre-commit"), 0o755);
  put("docs/a.md", "一\n");
  const chained = commit();
  assert.notEqual(chained.status, 0);
  assert.match(chained.stderr, /local-hook/);
});

test("this repository has no script in its canon", () => {
  assert.deepEqual(check({ cwd: root }), []);
});
