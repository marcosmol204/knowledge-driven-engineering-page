// Which queries does MongoDB count as the same? And which one costs the server the most?
import { instance, seed, sleep, withServer } from "./shop.js";

await withServer({ name: "shape", port: 27046, cores: "0,1" }, async ({ port }) => {
  const { db, Order } = await instance(port, { maxPoolSize: 2 });
  await seed(Order);
  const profile = () => db.db.collection("system.profile");
  const restart = async () => {
    await db.db.command({ profile: 0 });
    await db.db.collection("system.profile").drop().catch(() => {});
    await db.db.createCollection("system.profile", { capped: true, size: 50e6 });
    await db.db.command({ profile: 2 });
  };
  await restart();

  // strict: false and lean() keep Mongoose from changing the types we send.
  const find = (filter, sort) => Order.collection.find(filter).sort(sort ?? {});
  const variants = [
    ["first", find({ customer: 7, status: "paid" })],
    ["other values", find({ customer: 500, status: "refunded" })],
    ["other order of fields", find({ status: "paid", customer: 7 })],
    ["$in with one value", find({ customer: { $in: [7] }, status: "paid" })],
    ["$in with three values", find({ customer: { $in: [7, 8, 9] }, status: "paid" })],
    ["customer as text", find({ customer: "7", status: "paid" })],
    ["a sort added", find({ customer: 7, status: "paid" }, { total: 1 })],
    ["one more field", find({ customer: 7, status: "paid", total: { $gt: 10 } })],
  ];
  console.log("query".padEnd(24), "found   queryHash   planCacheKey   queryShapeHash");
  for (const [name, cursor] of variants) {
    const found = (await cursor.comment(name).toArray()).length;
    const p = await profile().findOne({ "command.comment": name });
    console.log(name.padEnd(24), String(found).padStart(5), "  ", p.queryHash, "  ", p.planCacheKey, "    ", p.queryShapeHash?.slice(0, 8) ?? "(none)");
  }

  // The shop: a report that runs rarely, and a search that runs all the time.
  await restart();
  const report = () => Order.aggregate([{ $limit: 1500 }, { $lookup: { from: "orders", localField: "customer", foreignField: "customer", as: "theirs" } }, { $count: "n" }]);
  await report();
  let before = performance.now();
  for (let i = 0; i < 3000; i++) await Order.find({ customer: i % 1000 }).lean();
  before = performance.now() - before;
  await sleep(500);
  const rows = await profile().aggregate([
    { $match: { ns: "shop.orders", queryHash: { $exists: true } } },
    { $group: { _id: "$queryHash", times: { $sum: 1 }, each: { $avg: "$millis" }, total: { $sum: "$millis" }, cpu: { $sum: "$cpuNanos" }, slowest: { $max: "$millis" }, what: { $first: "$op" } } },
    { $sort: { total: -1 } },
  ]).toArray();
  console.log("\nby queryHash        times   each (ms)   total (ms)   over 100 ms?");
  for (const r of rows) console.log(r._id, r.what.padEnd(8), String(r.times).padStart(6), r.each.toFixed(0).padStart(9), String(r.total).padStart(12), "   ", r.slowest > 100 ? "yes: in the slow log" : "no: never logged");

  // The fix for the one that costs the most.
  await Order.collection.createIndex({ customer: 1 });
  await restart();
  let indexed = performance.now();
  for (let i = 0; i < 3000; i++) await Order.find({ customer: i % 1000 }).lean();
  indexed = performance.now() - indexed;
  await sleep(500);
  const [after] = await profile().aggregate([{ $match: { ns: "shop.orders", op: "query" } }, { $group: { _id: "$queryHash", total: { $sum: "$millis" }, cpu: { $sum: "$cpuNanos" } } }]).toArray();
  console.log(`\nprocessor time of the searches: ${(rows.find((r) => r.times === 3000).cpu / 1e9).toFixed(1)} s without the index, ${(after.cpu / 1e9).toFixed(1)} s with it`);
  console.log(`\nwith an index on customer: the same 3,000 searches take ${after.total} ms in total`);
  console.log(`as the app waits for them, one at a time: ${(before / 1000).toFixed(1)} s without the index, ${(indexed / 1000).toFixed(1)} s with it`);

  const stats = await db.db.admin().command({ aggregate: 1, pipeline: [{ $queryStats: {} }], cursor: {} }).then((r) => `${r.cursor.firstBatch.length} entries`, (e) => e.message);
  console.log("\n$queryStats:", stats);
  await db.close();
});
