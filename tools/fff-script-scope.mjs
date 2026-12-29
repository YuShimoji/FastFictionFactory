// 台本を一回きりに保つ検査（決まり R8、docs/product-brief.md）。
//   node tools/fff-script-scope.mjs            追跡中の全ファイルを見る（GitHub Actions）
//   node tools/fff-script-scope.mjs --staged   commit する分だけを見る（.githooks/pre-commit）
// 本人が名指しで指定した台本だけは、ファイルかカードの見出しに次の1行があれば通す。
//   owner_script: 2026-12-30「本人の原文」
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WORD = /台本|脚本/;
const RULE = /\bR8\b/;
const OWNER = /^[\s"'-]*owner_script["']?\s*[:：]\s*["']?\d{4}-\d{2}-\d{2}\s*「[^」]{4,}」/m;
const DOCUMENT = /\.(?:md|txt|jsonl?|csv|tsv|ya?ml|html)$/i;
const SCRIPT_NAME = /(?:台本|脚本|screenplay|narration[-_]?script)[^/]*\.(?:md|txt|jsonl?|csv|tsv|ya?ml|html)$|\.(?:srt|vtt|ass|sbv|fountain|fdx)$/i;
const CARD = /^(?:board|docs\/haiku)\/cards\/([A-Z][A-Z0-9-]*-\d{3,5})\.md$/;
const POLISH = /(?:台本|脚本)[^。\n]{0,24}(?:磨|推敲|改稿|作り込|練り|書き直|見直|採否|採用|確認を(?:求|待|受け))/;
const STATE_DOCS = new Set([
  "AGENTS.md", "CONTINUATION.md", "docs/product-brief.md", "docs/haiku/RUNBOOK.md",
  ".scratch/video-production/map.md",
]);
// 旧作の受入済みの成果物。AGENTS.md の決まりで変えないため、この2件だけを除く。
const LEGACY = new Set([
  "artifacts/editorial-derivative/narration-script.derived.md",
  "artifacts/editorial-handoff/narration-script.md",
]);
const SPEAKER_KEYS = ["speaker", "話者", "narrator"];
const LINE_KEYS = ["text", "line", "dialogue", "narration", "本文", "台詞", "セリフ", "語り"];

function spokenEntries(value) {
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + spokenEntries(item), 0);
  if (!value || typeof value !== "object") return 0;
  const has = (keys) => keys.some((key) => typeof value[key] === "string" && value[key].trim());
  return (has(SPEAKER_KEYS) && has(LINE_KEYS) ? 1 : 0) + spokenEntries(Object.values(value));
}

/** 話者と本文の組が並ぶ文書か。名前を変えて置かれた台本も見つける。 */
export function looksLikeScript(file, text) {
  if (/\.json$/i.test(file)) {
    try { return spokenEntries(JSON.parse(text)) >= 3; } catch { /* 壊れた JSON は行で見る */ }
  }
  const lines = text.split(/\r?\n/);
  const count = (pattern) => lines.filter((line) => pattern.test(line)).length;
  return count(/^[\s\-*>|{"']*(?:speaker|話者)["']?\s*[:：]/i) >= 3
    || count(/^[\s\-*>|]*(?:語り手|ナレーター|ナレーション)\s*(?:[:：|]|「)/) >= 3
    || count(/^[\s\-*>|]*[^\s「」:：|]{1,10}\s*[:：|]?\s*「[^」]+」\s*\|?\s*$/) >= 5;
}

function readCard(text) {
  const [, header = "", rest = text] = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/) ?? [];
  const field = (name) => header.match(new RegExp(`^${name}:[ \\t]*(.*)$`, "m"))?.[1].trim() ?? "";
  const haikuStatus = rest.match(/^Status:\s*(\w+)/m)?.[1] ?? "";
  const body = rest.split(/^## 履歴\s*$/m)[0];
  return {
    header, body,
    closed: (field("status") || haikuStatus) === "done",
    goal: header ? `${field("title")}\n${field("done_when")}` : body.match(/^# .*$/m)?.[0] ?? "",
  };
}

/** 1ファイル分の違反を返す。rule は同じ違反が前からあったかを比べる鍵。 */
export function inspect(file, text) {
  const found = [];
  const add = (rule, message) => found.push({ file, rule, message });
  const card = file.match(CARD);

  if (card) {
    const { header, body, closed, goal } = readCard(text);
    if (closed) return found;
    if (/^owner_script:[ \t]*\S/m.test(header) && !OWNER.test(header)) {
      add("owner-format", "owner_script は「日付「本人の原文」」の形で書く。");
    }
    if (OWNER.test(header)) return found;
    if (WORD.test(goal)) add("card-goal", "題名か完了条件が台本になっている。台本は手段として、使うカードの中で一回きりで作る。");
    if (body.split(/\r?\n/).some((line) => POLISH.test(line) && !RULE.test(line))) {
      add("card-work", "台本の作り込み・採否・確認を作業にしている。");
    }
    if ([...body.matchAll(/oneoff[\\/]+([A-Z][A-Z0-9-]*-\d{3,5})/g)].some(([, id]) => id !== card[1])) {
      add("card-borrow", "他のカードの一回きりの台本を使っている。");
    }
    return found;
  }

  if (STATE_DOCS.has(file)) {
    let underRule = false;
    for (const line of text.split(/\r?\n/)) {
      underRule = RULE.test(line) || (underRule && /^\s+\S/.test(line));
      if (WORD.test(line) && !underRule) {
        add("state-doc", `正本・状態文書が台本を現在の仕事として扱っている: ${line.trim().slice(0, 60)}`);
        break;
      }
    }
    return found;
  }

  if (LEGACY.has(file) || OWNER.test(text)) return found;
  if (SCRIPT_NAME.test(file) || (DOCUMENT.test(file) && looksLikeScript(file, text))) {
    add("script-file", "台本の現物がリポジトリに入っている。");
  }
  return found;
}

const relevant = (file) => DOCUMENT.test(file) || SCRIPT_NAME.test(file);

export function check({ cwd = process.cwd(), staged = false } = {}) {
  const git = (...args) => execFileSync("git", ["-c", "core.quotepath=off", ...args],
    { cwd, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
  const list = (...args) => git(...args).split("\0").filter(Boolean).filter(relevant);
  if (!staged) {
    const top = git("rev-parse", "--show-toplevel").trim();
    return list("ls-files", "-z", "--full-name", ":/")
      .flatMap((file) => inspect(file, readFileSync(path.join(top, file), "utf8")));
  }
  return list("diff", "--cached", "--name-only", "-z", "--no-renames", "--diff-filter=ACM").flatMap((file) => {
    const now = inspect(file, git("show", `:${file}`));
    if (!now.length) return now;
    // 前からある違反では止めない。無関係なカードの更新まで動かなくなるため、新しい違反だけを拒否する。
    let before = [];
    try { before = inspect(file, git("show", `HEAD:${file}`)).map(({ rule }) => rule); } catch { /* 新規ファイル */ }
    return now.filter(({ rule }) => !before.includes(rule));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const found = check({ staged: process.argv.includes("--staged") });
  if (found.length) {
    console.error(`台本の決まり R8（docs/product-brief.md）に反する変更が ${found.length} 件あります。`);
    for (const { file, rule, message } of found) console.error(`- ${file} [${rule}] ${message}`);
    console.error("直し方: 台本はリポジトリの外の <RunsRoot>/FastFictionFactory/oneoff/<カードID>/ に置き、そのカードの中だけで使う。");
    console.error("本人が名指しで指定した台本だけは、該当のファイルかカードの見出しに「owner_script: 日付「本人の原文」」を書く。");
    process.exitCode = 1;
  } else {
    console.log("台本の決まり R8: 違反なし");
  }
}
