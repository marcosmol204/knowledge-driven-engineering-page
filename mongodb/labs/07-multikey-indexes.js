// One order, 500 index entries. Why? An index on an array holds one entry for each value in it.
import assert from "node:assert/strict";
import { instance, median, withServer } from "./shop.js";

await withServer({ name: "multikey", port: 27050, cores: "0,1" }, async ({ port }) => {
  const { db } = await instance(port, { maxPoolSize: 1 });
  const { db: raw } = db;
  const limit = await raw.admin().command({ getParameter: 1, indexMaxNumGeneratedKeysPerDocument: 1 });
  console.log("indexMaxNumGeneratedKeysPerDocument", limit.indexMaxNumGeneratedKeysPerDocument);

  /** Run one write with the profiler on and return what the server recorded. */
  async function profiled(work) {
    await raw.command({ profile: 0 });
    await raw.collection("system.profile").drop().catch(() => {});
    await raw.createCollection("system.profile", { capped: true, size: 20e6 });
    await raw.command({ profile: 2 });
    await work();
    await raw.command({ profile: 0 });
    return raw.collection("system.profile").find({ op: { $in: ["insert", "update", "query"] } }).toArray();
  }

  // Orders of 1, 50 and 500 items, each item a different product.
  const order = (i, n) => ({ _id: i, status: "paid", items: Array.from({ length: n }, (_, j) => ({ sku: (i * n + j * 7) % 10_000, qty: 1 })) });
  console.log("\nitems  entries/order  index MB  insert ms (no index)  insert ms (index)");
  for (const n of [1, 50, 500]) {
    const ms = [];
    for (const indexed of [false, true]) {
      const c = await raw.createCollection(`orders_${n}_${indexed}`);
      if (indexed) await c.createIndex({ "items.sku": 1 });
      const p = await profiled(async () => { for (let i = 0; i < 2000; i++) await c.insertOne(order(i, n)); });
      ms.push(median(p.map((x) => x.cpuNanos / 1e6)));
      if (!indexed) continue;
      await raw.admin().command({ fsync: 1 });
      const keys = (await raw.command({ validate: c.collectionName })).keysPerIndex["items.sku_1"];
      const { storageStats } = (await c.aggregate([{ $collStats: { storageStats: {} } }]).toArray())[0];
      console.log(String(n).padEnd(6), String(keys / 2000).padStart(13), (storageStats.indexSizes["items.sku_1"] / 1e6).toFixed(2).padStart(9), ms[0].toFixed(3).padStart(21), ms[1].toFixed(3).padStart(18));
    }
  }

  // What one write changes in the index.
  const big = raw.collection("orders_500_true");
  console.log();
  for (const [name, update] of [
    ["change the status", { $set: { status: "sent" } }],
    ["change one item's quantity", { $set: { "items.3.qty": 2 } }],
    ["add one item", { $push: { items: { sku: 10_001, qty: 1 } } }],
    ["change one item's product", { $set: { "items.3.sku": 10_002 } }],
  ]) {
    const [p] = await profiled(() => big.updateOne({ _id: 5 }, update));
    console.log(name.padEnd(28), "keys inserted", p.keysInserted ?? 0, " keys deleted", p.keysDeleted ?? 0);
  }
  const [gone] = await (async () => { await raw.command({ profile: 2 }); await big.deleteOne({ _id: 5 }); await raw.command({ profile: 0 }); return raw.collection("system.profile").find({ op: "remove" }).toArray(); })();
  console.log("delete the order".padEnd(28), "keys deleted", gone.keysDeleted);

  // The same product twice in one order.
  const twice = await raw.createCollection("twice");
  await twice.createIndex({ "items.sku": 1 });
  await twice.insertOne({ items: [{ sku: 1 }, { sku: 1 }, { sku: 1 }, { sku: 2 }] });
  console.log("\nitems 1,1,1,2 ->", (await raw.command({ validate: "twice" })).keysPerIndex["items.sku_1"], "entries");

  // Searching: 100,000 orders of 5 items.
  const orders = await raw.createCollection("orders");
  for (let from = 0; from < 100_000; from += 10_000) {
    await orders.insertMany(Array.from({ length: 10_000 }, (_, k) => {
      const i = from + k;
      return { _id: i, items: Array.from({ length: 5 }, (_, j) => ({ sku: (i + j * 13) % 1000, qty: (i + j) % 10, price: (i * 7 + j * 131) % 1000 })) };
    }));
  }
  await orders.createIndex({ "items.sku": 1 });
  await orders.createIndex({ "items.price": 1 });
  async function search(name, filter, projection) {
    const find = () => orders.find(filter, { projection });
    const { executionStats: e, queryPlanner: q } = await find().explain("executionStats");
    const stages = [];
    let bounds;
    for (let s = q.winningPlan; s; s = s.inputStage) { stages.unshift(s.stage); bounds ??= s.indexBounds; }
    const p = await profiled(async () => { for (let i = 0; i < 20; i++) await find().batchSize(200_000).toArray(); });
    console.log(name.padEnd(30), stages.join(">").padEnd(34), "returned", String(e.nReturned).padStart(6), " keys", String(e.totalKeysExamined).padStart(6), " docs", String(e.totalDocsExamined).padStart(6),
      " cpu ms", median(p.filter((x) => x.op === "query").map((x) => x.cpuNanos / 1e6)).toFixed(2), " ", JSON.stringify(bounds));
  }
  console.log();
  await search("one product", { "items.sku": 42 });
  await search("any of five products", { "items.sku": { $in: [1, 14, 27, 40, 53] } });
  await search("only the product field back", { "items.sku": 42 }, { _id: 0, "items.sku": 1 });
  await search("price over 400, under 410", { "items.price": { $gt: 400, $lt: 410 } });
  await search("same, with $elemMatch", { items: { $elemMatch: { price: { $gt: 400, $lt: 410 } } } });

  // Four orders, small enough to draw.
  const shelf = await raw.createCollection("shelf");
  await shelf.insertMany([["apple", "milk"], ["bread"], ["milk", "tea", "apple"], ["milk", "bread"]].map((items, i) => ({ _id: i + 1, items: items.map((name) => ({ name })) })));
  await shelf.createIndex({ "items.name": 1 });
  console.log("\nshelf entries", (await raw.command({ validate: "shelf" })).keysPerIndex["items.name_1"]);
  for (const filter of [{ "items.name": "milk" }, { "items.name": { $in: ["apple", "milk"] } }]) {
    const { executionStats: e } = await shelf.find(filter).explain("executionStats");
    console.log(JSON.stringify(filter), "keys", e.totalKeysExamined, "docs", e.totalDocsExamined, "returned", e.nReturned);
  }

  // Two conditions on one array. Without $elemMatch, two different items may answer them.
  const prices = await raw.createCollection("prices");
  await prices.insertMany([[100, 900], [405], [50, 800], [700]].map((p, i) => ({ _id: i + 1, items: p.map((price) => ({ price })) })));
  await prices.createIndex({ "items.price": 1 });
  for (const filter of [{ "items.price": { $gt: 400, $lt: 410 } }, { items: { $elemMatch: { price: { $gt: 400, $lt: 410 } } } }]) {
    const { executionStats: e, queryPlanner: q } = await prices.find(filter).explain("executionStats");
    console.log(JSON.stringify(filter), "bounds", JSON.stringify(q.winningPlan.inputStage.indexBounds["items.price"]), "keys", e.totalKeysExamined, "docs", e.totalDocsExamined,
      "orders", (await prices.find(filter).toArray()).map((d) => d._id).join(","));
  }

  const fails = async (work) => { try { await work(); return "allowed"; } catch (e) { return e.message; } };
  const two = await raw.createCollection("two");
  await two.createIndex({ tags: 1, sizes: 1 });
  console.log("\ntwo arrays in one index:", await fails(() => two.insertOne({ tags: [1, 2], sizes: [3, 4] })));
  // indexMaxNumGeneratedKeysPerDocument is 100,000, yet a normal index takes more: the source checks it for 2dsphere indexes only.
  const many = await raw.createCollection("many");
  await many.createIndex({ a: 1 });
  await many.insertOne({ a: Array.from({ length: 200_000 }, (_, i) => i) });
  const entries = (await raw.command({ validate: "many" })).keysPerIndex.a_1;
  console.log("one document, 200,000 values:", entries, "entries");
  assert.equal(entries, 200_000);
  await db.close();
});
