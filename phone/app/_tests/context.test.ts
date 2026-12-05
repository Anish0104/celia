import { test } from "node:test";
import assert from "node:assert/strict";
import { Registry, sweepSchedule } from "../_lib/screenContext";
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
