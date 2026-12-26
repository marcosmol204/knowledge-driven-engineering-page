// You delete half the orders, on one server and on a replica set. Why does the replica set's file grow?
import { randomBytes } from "node:crypto";
import { startInstance } from "./order.js";

const SERVERS = [
  ["one server", "mongodb://127.0.0.1:27017/reconciliation"],
  ["replica set", "mongodb://127.0.0.1:27018/reconciliation?directConnection=true"],
];
const ORDERS = 100_000;
const BATCH = 10_000;
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`.padStart(9);

async function run([name, url]) {
  const shop = await startInstance({ url });
  const db = shop.db.db;
  const orders = db.collection("orders");
  await db.dropDatabase();
  // The payload is random: compression cannot shrink it to nothing.
  for (let first = 1; first <= ORDERS; first += BATCH) {
    await orders.insertMany(Array.from({ length: BATCH }, (_, i) => ({ _id: first + i, customer: `Customer ${first + i}`, status: "paid", total: 42, notes: randomBytes(1000) })));
  }
  /** A checkpoint first, so the sizes are the ones saved on disk. "written" is everything WiredTiger wrote for this collection so far. */
  async function measure() {
    await db.admin().command({ fsync: 1 });
    const { storageSize, freeStorageSize, count, wiredTiger } = await db.command({ collStats: "orders" });
    return { file: storageSize, free: freeStorageSize, count, written: wiredTiger.cache["bytes written from cache"] };
  }
  const saved = await measure();
  await orders.deleteMany({ _id: { $lte: ORDERS / 2 } });
  const deleted = await measure();
  await db.dropDatabase();
  await shop.db.close();
  return { name, saved, deleted };
}

console.log(`${ORDERS.toLocaleString("en")} orders of about 1 KB each. Then we delete the older half.\n`);
const results = await Promise.all(SERVERS.map(run));
for (const { name, saved, deleted } of results) {
  console.log(name.padEnd(12), "file before:", mb(saved.file), "  after:", mb(deleted.file), "  free inside it:", mb(deleted.free), "  written by the delete:", mb(deleted.written - saved.written));
}

const [single, replica] = results;
const same = single.deleted.file < 1.15 * single.saved.file; // a checkpoint in the middle of the delete can add a little
const grew = replica.deleted.file > 1.3 * replica.saved.file;
if (!same || !grew || results.some((r) => r.deleted.count !== ORDERS / 2)) process.exitCode = 1;
