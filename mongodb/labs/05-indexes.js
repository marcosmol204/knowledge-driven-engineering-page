// What does an index actually store? One customer's orders, found without an index, with one, and from the index alone.
import assert from "node:assert/strict";
import { instance, median, withServer } from "./shop.js";

await withServer({ name: "indexes", port: 27048, cores: "0,1" }, async ({ port, restart }) => {
  let { db } = await instance(port, { maxPoolSize: 1 });
  let orders = db.collection("orders");

  // 200,000 orders from 10,000 customers. 19 in 20 are paid.
  for (let from = 0; from < 200_000; from += 10_000) {
    await orders.insertMany(Array.from({ length: 10_000 }, (_, i) => ({
      customer: (from + i) % 10_000, status: (from + i) % 20 ? "paid" : "failed", total: from + i, note: "x".repeat(200),
    })));
  }

  // Why a scan costs what it does: start with an empty cache and count what each query brings in from disk.
  const table = async () => (await orders.aggregate([{ $collStats: { storageStats: {} } }]).toArray())[0].storageStats;
  const cold = async (name, filter) => {
    await db.close();
    await restart();
    ({ db } = await instance(port, { maxPoolSize: 1 }));
    orders = db.collection("orders");
    const read = async () => {
      const { cache } = (await table()).wiredTiger;
      return { pages: cache["pages read into cache"], bytes: cache["bytes read into cache"] };
    };
    const before = await read();
    const e = (await orders.find(filter).explain("executionStats")).executionStats;
    const after = await read();
    console.log(name.padEnd(20), "docs examined:", e.totalDocsExamined, " pages read into the cache:", after.pages - before.pages,
      " MB:", ((after.bytes - before.bytes) / 1e6).toFixed(2));
  };
  const s = await table();
  console.log("collection: MB of documents", (s.size / 1e6).toFixed(1), " MB on disk", (s.storageSize / 1e6).toFixed(1), " average bytes", s.avgObjSize);
  await cold("cold, no index", { customer: 7 });
  await orders.createIndex({ customer: 1 });
  await cold("cold, with index", { customer: 7 });
  await orders.dropIndex({ customer: 1 });

  /** The plan, what it looked at, and the server's processor time and the app's wait for one run (medians of 50). */
  async function measure(name, filter, options = {}) {
    const find = () => orders.find(filter, { batchSize: 200_000, ...options });
    const { executionStats: e, queryPlanner } = await find().explain("executionStats");
    const stages = [];
    for (let s = queryPlanner.winningPlan; s; s = s.inputStage) stages.unshift(s.stage);
    for (let i = 0; i < 5; i++) await find().toArray();
    await db.db.command({ profile: 0 });
    await db.db.collection("system.profile").drop().catch(() => {});
    await db.db.createCollection("system.profile", { capped: true, size: 10e6 });
    await db.db.command({ profile: 2 });
    const times = [];
    for (let i = 0; i < 50; i++) {
      const start = performance.now();
      assert.equal((await find().toArray()).length, e.nReturned);
      times.push(performance.now() - start);
    }
    await db.db.command({ profile: 0 });
    const cpu = (await db.db.collection("system.profile").find({ op: "query", ns: "shop.orders" }).toArray()).map((p) => p.cpuNanos / 1e6);
    assert.equal(cpu.length, 50);
    console.log(name.padEnd(34), stages.join(">").padEnd(26), String(e.nReturned).padStart(8), String(e.totalKeysExamined).padStart(8),
      String(e.totalDocsExamined).padStart(8), median(cpu).toFixed(3).padStart(10), median(times).toFixed(2).padStart(9));
  }
  const header = () => console.log("query".padEnd(34), "plan".padEnd(26), "returned     keys     docs     cpu ms    app ms");
  const mine = { customer: 7 };
  const two = { projection: { _id: 0, customer: 1, total: 1 } };
  header();
  await measure("no index", mine);
  await orders.createIndex({ customer: 1 });
  await measure("index on customer", mine);
  await orders.createIndex({ customer: 1, total: 1 });
  await measure("index on customer, total", mine, { hint: { customer: 1, total: 1 } });
  await measure("only customer and total", mine, { ...two, hint: { customer: 1, total: 1 } });
  await measure("same, but _id comes back too", mine, { projection: { customer: 1, total: 1 }, hint: { customer: 1, total: 1 } });

  // What one entry holds: the values, and where the record is.
  console.log("\nentries:", await orders.find(mine, { returnKey: true, showRecordId: true, hint: { customer: 1 }, limit: 3 }).toArray());
  console.log("with total:", await orders.find(mine, { returnKey: true, showRecordId: true, hint: { customer: 1, total: 1 }, limit: 3 }).toArray());
  console.log("record IDs:", await orders.find(mine, { projection: { _id: 0, total: 1 }, showRecordId: true, limit: 3 }).toArray());

  // A field that barely narrows the search.
  console.log();
  header();
  await orders.createIndex({ status: 1 });
  for (const status of ["failed", "paid"]) {
    await measure(`${status}: collection scan`, { status }, { hint: { $natural: 1 } });
    await measure(`${status}: index on status`, { status }, { hint: { status: 1 } });
    await measure(`${status}: MongoDB's own choice`, { status });
  }


  // The index alone, when there is a lot to return.
  console.log();
  header();
  await orders.createIndex({ status: 1, total: 1 });
  const by = { hint: { status: 1, total: 1 } };
  await measure("failed totals: index + records", { status: "failed" }, { ...by, projection: { _id: 0, total: 1, customer: 1 } });
  await measure("failed totals: index alone", { status: "failed" }, { ...by, projection: { _id: 0, total: 1 } });

  // The _id index, and a collection that does without it: its documents are stored in _id order.
  const clustered = await db.db.createCollection("clustered", { clusteredIndex: { key: { _id: 1 }, unique: true } });
  await clustered.insertOne({ _id: 7 });
  await db.db.createCollection("plain");
  await db.collection("plain").insertOne({ _id: 7 });
  console.log();
  for (const name of ["plain", "clustered"]) {
    const { queryPlanner, executionStats } = await db.collection(name).find({ _id: 7 }).explain("executionStats");
    const { indexSizes } = (await db.collection(name).aggregate([{ $collStats: { storageStats: {} } }]).toArray())[0].storageStats;
    console.log(name.padEnd(10), "plan:", queryPlanner.winningPlan.stage, " keys:", executionStats.totalKeysExamined, " index files:", Object.keys(indexSizes).join(", ") || "none");
  }

  // The kinds of index: the same order, and what each one stores for it.
  const order = { _id: 1, customer: 7, total: 40, items: [{ sku: "A1" }, { sku: "B2" }, { sku: "C3" }],
    location: { type: "Point", coordinates: [34.99, 32.79] }, note: "leave the boxes with the neighbours" };
  const kinds = [
    ["single field", { customer: 1 }], ["compound", { customer: 1, total: 1 }], ["multikey", { "items.sku": 1 }],
    ["geospatial", { location: "2dsphere" }], ["text", { note: "text" }], ["hashed", { customer: "hashed" }],
  ];
  const one = await db.db.createCollection("one");
  await one.insertOne(order);
  console.log();
  for (const [name, key] of kinds) {
    const index = await one.createIndex(key);
    const { keysPerIndex } = await db.db.command({ validate: "one" });
    const entries = name === "text"
      ? await one.find({ $text: { $search: "boxes neighbours" } }, { returnKey: true }).toArray()
      : await one.find({}, { returnKey: true, hint: index }).toArray();
    console.log(name.padEnd(13), "entries for one order:", keysPerIndex[index], " returnKey:", JSON.stringify(entries));
  }

  const fails = async (work) => { try { await work(); return "allowed"; } catch (e) { return e.message; } };
  await one.dropIndexes();
  await one.createIndex({ customer: "hashed" });
  const range = await one.find({ customer: { $gt: 5 } }).explain();
  console.log("\nrange query with only a hashed index:", range.queryPlanner.winningPlan.stage);
  console.log("two arrays in one compound index:", await fails(async () => {
    await one.createIndex({ a: 1, b: 1 });
    await one.insertOne({ a: [1, 2], b: [3, 4] });
  }));
  await one.createIndex({ note: "text" });
  const text = await one.find({ $text: { $search: order.note } }).explain();
  console.log("the note's words as entries:", text.queryPlanner.winningPlan.inputStage?.parsedTextQuery?.terms ?? text.queryPlanner.winningPlan.parsedTextQuery.terms);
  console.log("a second text index:", await fails(() => one.createIndex({ other: "text" })));

  // Every entry of every kind of index for nine orders, in the order the tree keeps them.
  const shelf = await db.db.createCollection("shelf");
  const places = [[34.99, 32.79], [34.78, 32.08], [35.21, 31.77], [34.99, 32.80], [34.95, 29.56], [34.79, 31.25], [35.50, 33.89], [34.65, 31.80], [35.30, 32.70]];
  const notes = ["leave the boxes with the neighbours", "call before delivery", "ring the bell twice", "a gift, no receipt", "fragile glass inside",
    "leave at the door", "office closes at five", "second floor, no lift", "boxes are heavy"];
  const skus = [["A1", "B2", "C3"], ["B2"], ["D4"], ["A1"], ["C3", "E5"], ["F6"], ["B2", "D4"], ["E5"], ["A1", "F6"]];
  await shelf.insertMany(places.map((at, i) => ({ _id: i + 1, customer: [7, 3, 9, 1, 5, 8, 2, 6, 4][i], total: 40 + ((i * 37) % 90),
    items: skus[i].map((sku) => ({ sku })), location: { type: "Point", coordinates: at }, note: notes[i] })));
  for (const [name, key] of kinds) {
    const index = await shelf.createIndex(key);
    if (name !== "text") {
      const all = await shelf.find({}, { returnKey: true, hint: index }).showRecordId().toArray();
      console.log("\nshelf", name, JSON.stringify(all.map((e) => Object.values(e).map(String))));
    }
  }
  for (const word of ["box", "leave", "call", "ring", "gift", "fragile", "office", "floor", "door", "receipt", "heavy"])
    console.log("text", word, "-> records", (await shelf.find({ $text: { $search: word } }, { projection: { _id: 1 } }).toArray()).map((d) => d._id).join(","));
  // Which order each hashed or cell number belongs to.
  console.log("shelf entries in all:", (await db.db.command({ validate: "shelf" })).keysPerIndex);
  for (const [name, key] of [["geospatial", { location: "2dsphere" }], ["hashed", { customer: "hashed" }]]) {
    const out = [];
    for (let i = 1; i <= 9; i++) {
      const [e] = await shelf.find({ _id: i }, { returnKey: true, hint: key }).toArray();
      out.push(`${i}:${Object.values(e)[0]}`);
    }
    console.log(name, "record:number", out.join(" "));
  }
  const bounds = async (filter, hint) => {
    const x = await shelf.find(filter).hint(hint).explain("executionStats");
    let s = x.queryPlanner.winningPlan;
    while (s.inputStage) s = s.inputStage;
    console.log(JSON.stringify(filter), JSON.stringify(s.indexBounds), "keys", x.executionStats.totalKeysExamined, "returned", x.executionStats.nReturned);
  };
  console.log();
  await bounds({ customer: 7, total: { $gte: 40 } }, { customer: 1, total: 1 });
  await bounds({ "items.sku": "B2" }, { "items.sku": 1 });
  await bounds({ location: { $geoWithin: { $centerSphere: [[34.99, 32.79], 5 / 6378] } } }, { location: "2dsphere" });
  await bounds({ customer: 7 }, { customer: "hashed" });
  await db.close();
});
