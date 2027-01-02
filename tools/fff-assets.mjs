import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { copyFile, mkdir, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";

const kinds = ["text", "audio", "image", "video"];
const decisions = ["pending", "accepted", "rejected"];

function required(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(name);
}

async function contentId(path) {
  const info = await stat(path);
  if (!info.isFile() || !info.size) throw new TypeError("Expected a non-empty file");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return "sha256:" + hash.digest("hex");
}

// The caller supplies the media kind. Import does not decode or approve a file.
// Only request a managed copy when retention is permitted.
export async function importAsset(project, file, { kind, source, storeDir }) {
  if (!kinds.includes(kind)) throw new TypeError("asset.kind");
  required(source, "asset.source");
  const original = resolve(file);
  const id = await contentId(original);
  let path = original;
  if (storeDir !== undefined) {
    required(storeDir, "storeDir");
    const dir = resolve(storeDir);
    await mkdir(dir, { recursive: true });
    path = join(dir, id.slice(7) + extname(original));
    try {
      await copyFile(original, path, constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    if (await contentId(path) !== id) throw new Error("Stored content mismatch");
  }
  // Check after the last await so simultaneous imports share a single version.
  const existing = project.assetVersions.find(asset => asset.id === id);
  if (existing) {
    if (existing.kind !== kind || existing.source !== source) {
      throw new Error("Conflicting kind or source for this content");
    }
    if (storeDir !== undefined) existing.path = path;
    return existing;
  }
  const asset = { id, kind, path, original, source, importedAt: new Date().toISOString(), reviews: [] };
  project.assetVersions.push(asset);
  return asset;
}

export async function referenceState(asset, candidate = asset.path) {
  try {
    return await contentId(candidate) === asset.id ? "linked" : "different-content";
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(error.code)) return "missing";
    if (error instanceof TypeError || ["EACCES", "EPERM", "EISDIR"].includes(error.code)) return "unreadable";
    throw error;
  }
}

export async function reconnectAsset(asset, candidate) {
  const path = resolve(candidate);
  const state = await referenceState(asset, path);
  if (state === "linked") asset.path = path;
  return state;
}

function validateReview({ purpose, useId, terms, confirmed, decision }) {
  required(purpose, "purpose");
  required(useId, "useId");
  if (typeof confirmed !== "boolean" || typeof terms !== "string" || !decisions.includes(decision)) {
    throw new TypeError("Invalid asset review");
  }
  if (confirmed) required(terms, "terms");
}

// 出所の情報。すべて任意の文字列で、無い古い保存もそのまま開ける。
export const CREDIT_FIELDS = ["title", "author", "url", "license", "changes", "voice"];

function validateCredit(credit) {
  if (!credit || typeof credit !== "object" || Array.isArray(credit) ||
      Object.entries(credit).some(([key, value]) => !CREDIT_FIELDS.includes(key) || typeof value !== "string")) {
    throw new TypeError("Invalid asset credit");
  }
}

// 全体を置き換える。空欄は残さず、すべて空なら出所の情報そのものを消す。
export function setAssetCredit(asset, input) {
  const credit = {};
  for (const key of CREDIT_FIELDS) {
    const value = String(input[key] ?? "").trim();
    if (value) credit[key] = value;
  }
  if (Object.keys(credit).length) asset.credit = credit;
  else delete asset.credit;
}

export function validateImportedAsset(asset) {
  if (!/^sha256:[a-f0-9]{64}$/.test(asset.id) || !kinds.includes(asset.kind) || !Array.isArray(asset.reviews)) {
    throw new TypeError("Invalid imported asset");
  }
  required(asset.source, "source");
  required(asset.original, "original");
  required(asset.importedAt, "importedAt");
  if ("credit" in asset) validateCredit(asset.credit);
  const seen = new Set();
  for (const review of asset.reviews) {
    validateReview(review);
    const key = JSON.stringify([review.purpose, review.useId]);
    if (seen.has(key)) throw new TypeError("Duplicate asset review");
    seen.add(key);
  }
}

function findReview(asset, purpose, useId) {
  return asset.reviews.find(item => item.purpose === purpose && item.useId === useId);
}

// A full replacement prevents a changed condition from inheriting confirmation.
export function reviewAsset(asset, { purpose, useId, terms = "", confirmed = false, decision = "pending" }) {
  const review = { purpose, useId, terms, confirmed, decision };
  validateReview(review);
  const previous = findReview(asset, purpose, useId);
  if (previous) Object.assign(previous, review);
  else asset.reviews.push(review);
}

export async function assetState(asset, purpose, useId) {
  const reference = await referenceState(asset);
  if (reference !== "linked") return reference;
  const review = findReview(asset, purpose, useId);
  if (review?.decision === "rejected") return "rejected";
  if (review?.confirmed !== true) return "terms-unconfirmed";
  return review.decision;
}
