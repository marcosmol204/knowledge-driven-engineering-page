// Do the items belong inside the order? The same orders, stored both ways, read and changed.
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { instance, median, withServer } from "./shop.js";

const item = (i) => ({ sku: `SKU-${String(i).padStart(6, "0")}`, name: "Wireless mouse, black, 2.4 GHz", qty: 1, price: 1999 });

await withServer({ name: "documents", port: 27047, cores: "0,1" }, async ({ port }) => {
  const { db } = await instance(port, { maxPoolSize: 2 });
  const embedded = db.collection("orders");
  const headers = db.collection("order_headers");
  const lines = db.collection("order_items");
  await lines.createIndex({ order: 1, sku: 1 });

  // For each size: 50 orders, stored both ways.
  const sizes = [5, 100, 5000];
  const ids = {};
  for (const n of sizes) {
    ids[n] = [];
    for (let o = 0; o < 50; o++) {
      const _id = new mongoose.Types.ObjectId();
      const items = Array.from({ length: n }, (_, i) => item(i));
      await embedded.insertOne({ _id, customer: o, status: "paid", items });
      await headers.insertOne({ _id, customer: o, status: "paid" });
      await lines.insertMany(items.map((x) => ({ order: _id, ...x })));
      ids[n].push(_id);
    }
  }

  const profile = db.db.collection("system.profile");
  /** Run it 200 times: the app's median time, and the server's processor time and commands for each run. */
  async function measure(work) {
    for (let i = 0; i < 20; i++) await work(i);
    await db.db.command({ profile: 0 });
    await profile.drop().catch(() => {});
    await db.db.createCollection("system.profile", { capped: true, size: 50e6 });
    await db.db.command({ profile: 2 });
    const times = [];
    for (let i = 0; i < 200; i++) {
      const start = performance.now();
      await work(i);
      times.push(performance.now() - start);
    }
    await db.db.command({ profile: 0 });
    const [s] = await profile.aggregate([
      { $match: { ns: /^shop\.order/ } },
      { $group: { _id: null, commands: { $sum: 1 }, cpu: { $sum: "$cpuNanos" }, bytes: { $sum: "$responseLength" } } },
    ]).toArray();
    return { app: median(times), cpu: s.cpu / 200 / 1e6, commands: s.commands / 200, kb: s.bytes / 200 / 1024 };
  }

  const show = (what, n, r) =>
    console.log(what.padEnd(26), String(n).padStart(5), r.commands.toFixed(1).padStart(9), r.kb.toFixed(1).padStart(10), r.cpu.toFixed(3).padStart(12), r.app.toFixed(2).padStart(10));
  console.log("work".padEnd(26), "items  commands   reply KB   server cpu ms   app ms");
  for (const n of sizes) {
    const id = (i) => ids[n][i % 50];
    show("read, embedded", n, await measure(async (i) => {
      const order = await embedded.findOne({ _id: id(i) });
      assert.equal(order.items.length, n);
    }));
    show("read, referenced", n, await measure(async (i) => {
      const [order, items] = await Promise.all([headers.findOne({ _id: id(i) }), lines.find({ order: id(i) }, { batchSize: 10000 }).toArray()]);
      assert.equal(items.length, n);
      assert.ok(order);
    }));
    show("change one item, embedded", n, await measure(async (i) => {
      const r = await embedded.updateOne({ _id: id(i), "items.sku": item(n - 1).sku }, { $inc: { "items.$.qty": 1 } });
      assert.equal(r.modifiedCount, 1);
    }));
    show("change one item, ref.", n, await measure(async (i) => {
      const r = await lines.updateOne({ order: id(i), sku: item(n - 1).sku }, { $inc: { qty: 1 } });
      assert.equal(r.modifiedCount, 1);
    }));
    show("read the status, embedded", n, await measure((i) => embedded.findOne({ _id: id(i) }, { projection: { status: 1 } })));
    show("read the status, ref.", n, await measure((i) => headers.findOne({ _id: id(i) })));
  }

  // How far can one order grow?
  const _id = new mongoose.Types.ObjectId();
  await embedded.insertOne({ _id, items: [] });
  let count = 0;
  try {
    for (;;) {
      await embedded.updateOne({ _id }, { $push: { items: { $each: Array.from({ length: 1000 }, (_, i) => item(count + i)) } } });
      count += 1000;
    }
  } catch (e) {
    const [{ size }] = await embedded.aggregate([{ $match: { _id } }, { $project: { size: { $bsonSize: "$$ROOT" } } }]).toArray();
    console.log(`\nrefused after ${count} items, at ${(size / 1024 / 1024).toFixed(1)} MB: ${e.code} ${e.message}`);
  }
  await db.close();
});
