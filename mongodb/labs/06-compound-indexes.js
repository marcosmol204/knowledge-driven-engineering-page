// You have the index. Why isn't it used? One query, three orders of the same three fields.
import assert from "node:assert/strict";
import { instance, median, withServer } from "./shop.js";

await withServer({ name: "compound", port: 27049, cores: "0,1" }, async ({ port }) => {
  const { db } = await instance(port, { maxPoolSize: 1 });
  const orders = db.collection("orders");

  // 200,000 orders from 10 stores, one a minute, with totals from 0 to 999 spread evenly.
  const total = (i) => (Math.imul(i, 2654435761) >>> 16) % 1000;
  for (let from = 0; from < 200_000; from += 10_000) {
    await orders.insertMany(Array.from({ length: 10_000 }, (_, j) => {
      const i = from + j;
      return { store: i % 10, date: i, total: total(i), note: "x".repeat(200) };
    }));
  }

  const ESR = { store: 1, date: 1, total: 1 }, ERS = { store: 1, total: 1, date: 1 }, SER = { date: 1, store: 1, total: 1 };
  for (const key of [ESR, ERS, SER]) await orders.createIndex(key);

  /** One store's orders over a total, newest first, twenty of them. */
  async function measure(name, over, hint) {
    const find = () => {
      const q = orders.find({ store: 3, total: { $gt: over } }).sort({ date: -1 }).limit(20);
      return hint ? q.hint(hint) : q;
    };
    const { executionStats: e, queryPlanner } = await find().explain("executionStats");
    const stages = [];
    let sorted = 0;
    for (let s = e.executionStages; s; s = s.inputStage) {
      stages.unshift(s.stage);
      if (s.stage === "SORT") sorted = s.totalDataSizeSorted;
    }
    for (let i = 0; i < 5; i++) await find().toArray();
    await db.db.command({ profile: 0 });
    await db.db.collection("system.profile").drop().catch(() => {});
    await db.db.createCollection("system.profile", { capped: true, size: 10e6 });
    await db.db.command({ profile: 2 });
    for (let i = 0; i < 50; i++) assert.equal((await find().toArray()).length, e.nReturned);
    await db.db.command({ profile: 0 });
    const profile = await db.db.collection("system.profile").find({ op: "query", ns: "shop.orders" }).toArray();
    console.log(name.padEnd(28), stages.join(">").padEnd(26), String(e.nReturned).padStart(5), String(e.totalKeysExamined).padStart(8),
      String(e.totalDocsExamined).padStart(8), (sorted / 1e6).toFixed(2).padStart(9), median(profile.map((p) => p.cpuNanos / 1e6)).toFixed(3).padStart(10),
      "  chosen:", JSON.stringify(queryPlanner.winningPlan.inputStage?.indexName ?? queryPlanner.winningPlan.inputStage?.inputStage?.indexName));
  }
  for (const over of [500, 998]) {
    console.log(`\ntotal > ${over}: ${await orders.countDocuments({ store: 3, total: { $gt: over } })} orders of store 3 match`);
    console.log("index".padEnd(28), "plan".padEnd(26), "  ret     keys     docs sorted MB     cpu ms");
    await measure("store, date, total", over, ESR);
    await measure("store, total, date", over, ERS);
    await measure("date, store, total", over, SER);
    await measure("MongoDB's own choice", over);
  }

  // Skipping the first field.
  const one = await db.db.createCollection("first");
  for (let i = 0; i < 1000; i++) await one.insertOne({ store: i % 10, date: i, total: total(i) });
  await one.createIndex(ESR);
  console.log();
  for (const [name, filter] of [["store", { store: 3 }], ["store and date", { store: 3, date: { $gt: 500 } }], ["store and total", { store: 3, total: { $gt: 500 } }],
    ["date", { date: { $gt: 500 } }], ["total", { total: { $gt: 500 } }]]) {
    const { queryPlanner, executionStats: e } = await db.collection("first").find(filter).explain("executionStats");
    const stages = [];
    for (let s = queryPlanner.winningPlan; s; s = s.inputStage) stages.unshift(s.stage);
    console.log("filter on", name.padEnd(16), stages.join(">").padEnd(16), "returned", e.nReturned, " keys", e.totalKeysExamined, " docs", e.totalDocsExamined);
  }

  // Twelve orders, small enough to draw: every entry of each index in the order the tree keeps them, and what one search reads.
  const shelf = await db.db.createCollection("shelf");
  const totals = [70, 640, 820, 310, 990, 120, 560, 90, 450, 880, 200, 730];
  await shelf.insertMany(totals.map((t, i) => ({ _id: i + 1, store: (i % 3) + 1, date: i + 1, total: t, note: "" })));
  for (const [name, key] of [["ESR", ESR], ["ERS", ERS], ["SER", SER]]) {
    await shelf.createIndex(key);
    const all = await shelf.find({}, { projection: { _id: 0, ...key } }).hint(key).toArray();
    console.log("\nshelf", name, all.map((d) => Object.keys(key).map((k) => d[k]).join("/")).join("  "));
    const q = shelf.find({ store: 2, total: { $gt: 500 } }).sort({ date: -1 }).limit(2).hint(key);
    const { executionStats: e } = await q.explain("executionStats");
    console.log("  keys", e.totalKeysExamined, " docs", e.totalDocsExamined, " results", (await q.toArray()).map((d) => `date ${d.date} total ${d.total}`).join(", "));
  }

  const fails = async (work) => { try { await work(); return "allowed"; } catch (e) { return e.message; } };
  const wide = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}`, 1]));
  console.log("\n32 fields:", await fails(() => shelf.createIndex(wide(32))));
  console.log("33 fields:", await fails(() => shelf.createIndex(wide(33))));
  await db.close();
});
