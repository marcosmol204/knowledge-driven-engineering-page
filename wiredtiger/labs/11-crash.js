// The server is killed in the middle of thousands of changes, five times. Do the collection and its index still agree?
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { startInstance } from "./order.js";

const url = "mongodb://127.0.0.1:27022/crash?serverSelectionTimeoutMS=20000"; // "every60" in docker-compose.yml
const ORDERS = 50_000;
const BATCH = 10_000;
const CRASHES = 5;
const compose = (...args) => execFileSync("docker", ["compose", "--profile", "checkpoints", ...args], { stdio: "ignore" });

compose("rm", "--stop", "--force", "every60");
compose("up", "-d", "--wait", "every60");
let shop = await startInstance({ url });
let orders = shop.db.db.collection("orders");
await orders.createIndex({ status: 1 }); // the index is a file of its own, and every change below changes both
for (let i = 0; i < ORDERS; i += BATCH) await orders.insertMany(Array.from({ length: BATCH }, (_, j) => ({ _id: i + j, status: "pending", notes: randomBytes(1000) })));

let agreed = 0;
for (let crash = 1; crash <= CRASHES; crash++) {
  let changes = 0;
  const writers = Array.from({ length: 50 }, async () => {
    try { for (;;) { await orders.updateOne({ _id: Math.floor(Math.random() * ORDERS) }, { $set: { status: `${crash} ${Math.random()}` } }); changes++; } } catch { /* the server is gone */ }
  });
  await wait(2_000);
  shop.db.db.admin().command({ fsync: 1 }).catch(() => {}); // start a checkpoint, and crash a moment later
  await wait(40 * crash);
  compose("kill", "--signal", "SIGKILL", "every60");
  await Promise.all(writers);
  await shop.db.close(true);

  compose("up", "-d", "--wait", "every60");
  shop = await startInstance({ url });
  orders = shop.db.db.collection("orders");
  const { valid, nrecords, keysPerIndex } = await shop.db.db.command({ validate: "orders", full: true });
  if (valid && nrecords === ORDERS && keysPerIndex.status_1 === ORDERS) agreed++;
  console.log(`crash ${crash}, after ${changes.toLocaleString("en").padStart(6)} changes   orders: ${nrecords.toLocaleString("en")}   in the index: ${keysPerIndex.status_1.toLocaleString("en")}   valid: ${valid}`);
}

await shop.db.close();
compose("rm", "--stop", "--force", "every60");
if (agreed !== CRASHES) process.exitCode = 1;
