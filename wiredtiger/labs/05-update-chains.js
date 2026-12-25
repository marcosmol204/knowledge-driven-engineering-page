// Where are two versions of one order? And what happens when every payment updates the same document?
import { execFileSync } from "node:child_process";
import { ORDER_ID, startInstance } from "./order.js";

const url = "mongodb://127.0.0.1:27018/chains?directConnection=true"; // transactions need a replica set
const INSTANCES = 5;
const AT_ONCE = 500;
const PAYMENTS = 20_000;

execFileSync("docker", ["compose", "up", "-d", "--wait", "replica"], { stdio: "ignore" });
const instances = await Promise.all(Array.from({ length: INSTANCES }, () => startInstance({ url, minPoolSize: AT_ONCE / INSTANCES })));
const [{ db, Order }] = instances;
await db.dropDatabase();

// 1. One order, two answers. The report runs in a transaction, so it keeps the view it started with.
await Order.create({ _id: ORDER_ID, customer: "Ana", status: "pending", total: 42 });
const report = await db.startSession();
report.startTransaction({ readConcern: { level: "snapshot" } });
const status = async (session) => (await Order.findById(ORDER_ID).session(session ?? null)).status;
await status(report);
await instances[1].Order.updateOne({ _id: ORDER_ID }, { status: "paid" });
const [you, old] = [await status(), await status(report)];
console.log("After the update, you read:", you, "  the report, still running, reads:", old);
await report.commitTransaction();
await report.endSession();

// 2. Every payment adds one to a counter.
const conflicts = async () => Number((await db.db.admin().serverStatus()).metrics.operation.writeConflicts);
async function count(label, counters) {
  const stats = instances.map((i) => i.db.collection("stats"));
  await stats[0].deleteMany({});
  await stats[0].insertMany(Array.from({ length: counters }, (_, i) => ({ _id: `today-${i}`, paid: 0 })));
  const before = await conflicts();
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async (_, i) => {
    while (next++ < PAYMENTS) await stats[i % INSTANCES].updateOne({ _id: `today-${Math.floor(Math.random() * counters)}` }, { $inc: { paid: 1 } });
  }));
  const again = (await conflicts()) - before;
  const [{ paid }] = await stats[0].aggregate([{ $group: { _id: null, paid: { $sum: "$paid" } } }]).toArray();
  console.log(label.padEnd(13), "payments counted:", paid.toLocaleString("en"), "  write conflicts:", again.toLocaleString("en").padStart(6));
  return { paid, again };
}
console.log(`\n${PAYMENTS.toLocaleString("en")} payments, ${AT_ONCE} at the same time:`);
const one = await count("1 counter", 1);
const many = await count("100 counters", 100);

await db.dropDatabase();
await Promise.all(instances.map((i) => i.db.close()));
if (you !== "paid" || old !== "pending" || one.paid !== PAYMENTS || many.paid !== PAYMENTS || one.again < 5 * many.again) process.exitCode = 1;
