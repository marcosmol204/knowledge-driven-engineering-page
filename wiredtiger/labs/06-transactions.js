// Why does a report count more orders than the shop has? How does a snapshot make two counts agree? And can a snapshot run out?
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { startInstance } from "./order.js";

const url = "mongodb://127.0.0.1:27018/transactions?directConnection=true"; // transactions need a replica set
const INSTANCES = 5;
const AT_ONCE = 50;
const ORDERS = 10_000;
const PAUSE_AFTER = 4_000; // the report is slow: between its two counts, the shop takes this many payments
const WINDOW = 5; // seconds of history, lowered from MongoDB's default of 300

execFileSync("docker", ["compose", "up", "-d", "--wait", "replica"], { stdio: "ignore" });
const instances = await Promise.all(Array.from({ length: INSTANCES }, () => startInstance({ url })));
const [{ db, Order }] = instances;
const admin = db.db.admin();
await db.dropDatabase();
const fmt = (n) => n.toLocaleString("en");
const until = async (ok) => { while (!ok()) await wait(5); };

let paid = 0; // payments made so far
/** Every order goes from pending to paid, one at a time, from all instances at once. */
async function payments(ids) {
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async (_, w) => {
    const { Order: shop } = instances[w % INSTANCES];
    while (next < ids.length) {
      await shop.updateOne({ _id: ids[next++] }, { status: "paid" });
      paid++;
    }
  }));
}
async function reset() {
  await Order.deleteMany({});
  const orders = await Order.insertMany(Array.from({ length: ORDERS }, (_, i) => ({ customer: `Customer ${i}`, status: "pending", total: 42 })));
  paid = 0;
  return orders.map((order) => order._id);
}

// 1. Two counts, while the shop keeps paying. Without a transaction, and then with one snapshot.
async function countTwice(transaction) {
  const pay = payments(await reset());
  const session = transaction ? await db.startSession() : null;
  session?.startTransaction({ readConcern: { level: "snapshot" } });
  const pending = await Order.countDocuments({ status: "pending" }).session(session ?? null);
  await until(() => paid >= PAUSE_AFTER);
  const paidNow = await Order.countDocuments({ status: "paid" }).session(session ?? null);
  await session?.commitTransaction();
  await session?.endSession();
  await pay;
  return { pending, paid: paidNow, sum: pending + paidNow };
}
const plain = await countTwice(false);
const snap = await countTwice(true);
console.log(`${fmt(ORDERS)} orders, all pending at the start. The shop keeps paying while the report runs.\n`);
console.log("Two counts, no transaction:  pending", fmt(plain.pending), "+ paid", fmt(plain.paid), "=", fmt(plain.sum));
console.log("Two counts, one snapshot:    pending", fmt(snap.pending), "+ paid", fmt(snap.paid), "=", fmt(snap.sum));

// 2. A snapshot can run out. Keep writing, so that time moves on, and see how far the snapshot cursor gets.
const before = (await admin.command({ getParameter: 1, minSnapshotHistoryWindowInSeconds: 1 })).minSnapshotHistoryWindowInSeconds;
await admin.command({ setParameter: 1, minSnapshotHistoryWindowInSeconds: WINDOW });
const ticks = db.db.collection("ticks");
let firstBatch = 0, later = 0, error = "none", session = null, cursor = null;
try {
  await reset();
  session = await db.startSession({ snapshot: true });
  cursor = Order.find({}).session(session).batchSize(100).cursor();
  for (; firstBatch < 100; firstBatch++) await cursor.next();
  const end = Date.now() + 10_000;
  while (Date.now() < end) await ticks.updateOne({ _id: "tick" }, { $inc: { n: 1 } }, { upsert: true });
  try { while (await cursor.next()) later++; } catch (e) { error = e.codeName; }
} finally {
  await cursor?.close();
  await session?.endSession();
  await admin.command({ setParameter: 1, minSnapshotHistoryWindowInSeconds: before });
}
console.log(`\nA snapshot cursor, history window ${WINDOW} seconds:`);
console.log("First batch read:", fmt(firstBatch), "orders. Then ten seconds of writes.");
console.log("Next orders read:", fmt(later), "  error:", error);

const restored = (await admin.command({ getParameter: 1, minSnapshotHistoryWindowInSeconds: 1 })).minSnapshotHistoryWindowInSeconds;
await db.dropDatabase();
await Promise.all(instances.map((i) => i.db.close()));
if (plain.sum <= ORDERS || snap.sum !== ORDERS || firstBatch !== 100 || error !== "SnapshotTooOld" || restored !== before) process.exitCode = 1;
