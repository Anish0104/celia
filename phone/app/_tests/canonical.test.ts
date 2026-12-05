import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson, decisionHash, intentHash, sha256Hex } from "../_lib/canonical";

const repo = process.env.CELIA_REPO!;
const vectors = JSON.parse(readFileSync(join(repo, "public/fixtures/app/canonical_vectors.json"), "utf8"));

test("canonical JSON + SHA-256 match the backend's vectors", async () => {
  for (const c of vectors.cases) {
    assert.equal(canonicalJson(c.obj), c.canonical, c.name);
    assert.equal(await sha256Hex(c.canonical), c.sha256, c.name);
  }
});

test("intent hash = the signing module's hash of intent.json", async () => {
  const intent = JSON.parse(readFileSync(join(repo, "public/fixtures/app/intent.json"), "utf8"));
  // intent.json's canonical includes invoice_id but the object itself lacks that field (fixture gap):
  // fill it from the canonical, then the hash must match the signing module's.
  assert.equal(await intentHash({ ...JSON.parse(intent.canonical), ...intent, invoice_id: JSON.parse(intent.canonical).invoice_id }), intent.hash);
});

test("mock intents carry the hash of their signed fields", async () => {
  const { intents } = JSON.parse(readFileSync(join(repo, "public/fixtures/app/intents.json"), "utf8"));
  for (const i of intents) assert.equal(await intentHash(i), i.hash, i.intent_id);
});

test("decline signs a different hash than approve", async () => {
  const h = "d8e83de052160efea110ac6fccf27411aba0679eee02985dd5c4cb21a48bd1da";
  assert.equal(await decisionHash("decline", "int_77c", h), vectors.cases[1].sha256);
  assert.notEqual(await decisionHash("approve", "int_77c", h), await decisionHash("decline", "int_77c", h));
});

test("floats are refused (money is integer cents)", () => {
  assert.throws(() => canonicalJson({ a: 1.5 }));
});
