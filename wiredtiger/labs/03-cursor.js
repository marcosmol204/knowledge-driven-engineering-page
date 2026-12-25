// Who keeps your place in a find, and when is it lost? This lab takes about a minute and a half: it waits for a real timeout.
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { startInstance } from "./order.js";

const ORDERS = 40_000;
const LOOPS = 100;
const PAUSE = 80; // seconds. The server in this lab forgets an idle session after 1 minute, not after the default 30.

const compose = (...args) => execFileSync("docker", ["compose", "--profile", "cursor", ...args], { stdio: "ignore" });
compose("rm", "--stop", "--force", "impatient");
compose("up", "-d", "--wait", "impatient");
try {
  const { db, Order } = await startInstance({ url: "mongodb://127.0.0.1:27019/shop", maxPoolSize: LOOPS });
  // Orders of about 1 KB, like real ones.
  await db.db.collection("orders").insertMany(Array.from({ length: ORDERS }, (_, i) => ({ customer: `Customer ${i}`, status: "paid", total: 42, notes: "x".repeat(900) })));

  const show = async (label) => {
    const s = await db.db.admin().serverStatus();
    const count = { mongo: s.metrics.cursor.open.total, engine: s.wiredTiger.cursor["open cursor count"] };
    console.log(label.padEnd(26), "MongoDB cursors:", String(count.mongo).padStart(3), "  WiredTiger cursors:", String(count.engine).padStart(3));
    return count;
  };
  await Order.findOne({ status: "paid" }); // the first read opens a few cursors that MongoDB keeps
  const before = await show("Before");
  const paused = Array.from({ length: LOOPS }, () => Order.find({ status: "paid" }).cursor());
  // One after another, so the start of a hundred loops never needs more than one place at the same time.
  for (const cursor of paused) await cursor.next(); // each loop has its first order, and stops there
  const during = await show(`${LOOPS} loops, paused`);
  await Promise.all(paused.map((cursor) => cursor.close()));

  /** The usual loop: MongoDB keeps the place. */
  async function withCursor(at, work) {
    let sent = 0;
    try {
      for await (const order of Order.find({ status: "paid" })) if (++sent === at) await work(order);
      return `finished, ${sent} orders`;
    } catch (error) {
      return `stopped after ${sent} orders, ${error.codeName ?? error.name}`;
    }
  }
  /** Our code keeps the place: the last _id it has seen. */
  async function withLastId(at, work) {
    let sent = 0;
    let last = "000000000000000000000000";
    while (true) {
      const orders = await Order.find({ status: "paid", _id: { $gt: last } }).sort({ _id: 1 }).limit(100);
      if (orders.length === 0) return `finished, ${sent} orders`;
      for (const order of orders) if (++sent === at) await work(order);
      last = orders.at(-1)._id;
    }
  }

  console.log(`\nSlow work, ${PAUSE} seconds without asking for more orders:`);
  const slow = () => wait(PAUSE * 1000);
  const [cursorSlow, idSlow] = await Promise.all([withCursor(5000, slow), withLastId(5000, slow)]);
  console.log("  for await (find)  ", cursorSlow);
  console.log("  after the last _id", idSlow);

  console.log("\nThe server restarts in the middle:");
  let restarted;
  const restart = () => (restarted ??= wait(1000).then(() => { compose("restart", "impatient"); compose("up", "-d", "--wait", "impatient"); })); // once, for both loops
  const [cursorRestart, idRestart] = await Promise.all([withCursor(5000, restart), withLastId(5000, restart)]);
  console.log("  for await (find)  ", cursorRestart);
  console.log("  after the last _id", idRestart);

  await db.close();
  const all = `finished, ${ORDERS} orders`;
  if (during.mongo - before.mongo !== LOOPS || during.engine !== before.engine || !cursorSlow.includes("CursorNotFound") || !cursorRestart.startsWith("stopped") || idSlow !== all || idRestart !== all) process.exitCode = 1;
} finally {
  compose("rm", "--stop", "--force", "--volumes", "impatient");
}
