import { test } from "node:test";
import assert from "node:assert/strict";
import { appItems, capsuleLine, Registry, sweepSchedule } from "../_lib/screenContext";
import type { ContextItem } from "../_lib/types";

const item = (id: string): ContextItem => ({ id, label: id, value: "v", source: "screen", ref: { kind: "ui", id } });

test("each screen registers its items and unregisters them when it leaves", () => {
  const r = new Registry();
  let changes = 0; r.subscribe(() => changes++);
  r.set("approval", [item("ask"), item("amount")]);
  r.set("capsule", [item("limit")]);
  assert.deepEqual(r.items().map((i) => i.id), ["ask", "amount", "limit"]);
  r.set("approval", [item("ask")]);                       // the screen updates what it shows
  assert.deepEqual(r.items().map((i) => i.id), ["ask", "limit"]);
  r.remove("approval");                                   // screen unmounts
  assert.deepEqual(r.items().map((i) => i.id), ["limit"]);
  assert.equal(changes, 4);
});

test("sweep adds exactly the registered items that are on the page, top to bottom", () => {
  const items = [item("btn_approve"), item("ask"), item("ev_hidden"), item("not_rendered")];
  const plan = sweepSchedule(items, { ask: 10, ev_hidden: 400, btn_approve: 700 }, 800, 700);
  assert.deepEqual(plan.map((p) => p.item.id), ["ask", "ev_hidden", "btn_approve"]);
  assert.ok(plan.every((p, n) => n === 0 || p.atMs >= plan[n - 1].atMs));
  assert.ok(plan.every((p) => p.atMs >= 0 && p.atMs <= 700));
  // below the fold: reached at the end of the sweep, never dropped
  assert.equal(sweepSchedule([item("far")], { far: 5000 }, 800, 700)[0].atMs, 700);
});

test("Celia is app-wide: the capsule line and what she knows don't depend on the page", () => {
  const mk = (id: string, status: string, cents: number, name: string) =>
    ({ intent_id: id, case_id: "c", customer_id: "C", customer_name: name, invoice_id: "I", payee: "p", terms: { installments: 1, amount_each_cents: cents }, total_cents: cents, hash: "h", status } as any);
  const intents = [mk("a", "pending", 4800000, "Acme Corp"), mk("b", "signed", 1000000, "Beta"), mk("c", "needs_approval", 120050, "Gamma")];
  assert.equal(capsuleLine(intents), "Celia · 2 need you");
  assert.equal(capsuleLine([intents[0]]), "Celia · 1 needs you");
  assert.equal(capsuleLine([intents[1]]), "Celia · all handled");
  const trust = { limit_cents: 500000, pending_promotion: { proposed_ceiling_cents: 4000000 } } as any;
  const items = appItems(intents, trust);
  assert.deepEqual(items.map((i) => i.id), ["app_a", "app_c", "app_limit", "app_promotion", "app_handled"]);
  assert.equal(items[0].value, "Payment plan · $48,000 · needs you");
  assert.equal(items[1].value, "Payment plan · $1,200.50 · needs you");
  assert.equal(items[2].value, "acts alone up to $5,000");
  assert.ok(items.every((i) => i.ref && i.source));
});
