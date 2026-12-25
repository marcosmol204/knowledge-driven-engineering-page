// Every write only changes a page in memory. So why do writes start to wait for the disk?
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { Types } from "mongoose";
import { startInstance } from "./order.js";

const url = "mongodb://127.0.0.1:27020/cache?directConnection=true"; // a server of its own, "small" in docker-compose.yml
const ORDERS = 300_000;
const INSTANCES = 5;
const AT_ONCE = 200; // requests at the same time, at most
const PER_SECOND = 2_000; // the same traffic in every run
const SECONDS = 40;
const STEP = 5; // seconds in one line of the table

const compose = (args, env = {}) => execFileSync("docker", ["compose", "--profile", "cache", ...args], { stdio: "ignore", env: { ...process.env, ...env } });
const any = (n) => Math.floor(Math.random() * n);
const ids = Array.from({ length: ORDERS }, () => new Types.ObjectId());
const WROTE = "application threads page write from cache to disk count"; // pages that requests had to write themselves

/** The same server and the same data, on a disk with this speed. */
async function connect(disk) {
  compose(["up", "-d", "--wait", "small"], { DISK: disk });
  return Promise.all(Array.from({ length: INSTANCES }, () => startInstance({ url, minPoolSize: AT_ONCE / INSTANCES })));
}

async function sale(label, disk) {
  const instances = await connect(disk);
  const [{ db }] = instances;
  const cache = async () => (await db.db.admin().serverStatus()).wiredTiger.cache;
  await db.collection("orders").aggregate([{ $group: { _id: null, n: { $sum: { $strLenCP: "$notes" } } } }]).toArray(); // all orders into memory first
  await db.db.admin().command({ fsync: 1 }); // and nothing dirty
  const rows = Array.from({ length: SECONDS / STEP }, () => ({ took: [], dirty: 0, wrote: 0 }));
  let last = (await cache())[WROTE], next = 0, busy = true;
  const start = performance.now(), now = () => performance.now() - start;
  const row = () => rows[Math.floor(now() / 1000 / STEP)];
  const watch = (async () => {
    for (; busy; await sleep(200)) {
      const c = await cache(), r = row();
      if (r) { r.dirty = Math.max(r.dirty, c["tracked dirty bytes in the cache"] / c["maximum bytes configured"]); r.wrote += c[WROTE] - last; }
      last = c[WROTE];
    }
  })();
  await Promise.all(Array.from({ length: AT_ONCE }, async (_, i) => {
    while (now() < SECONDS * 1000) {
      const due = (next++ * 1000) / PER_SECOND;
      if (due > now()) await sleep(due - now());
      const t = now();
      await instances[i % INSTANCES].Order.updateOne({ _id: ids[any(ORDERS)] }, { status: "paid", customer: `Customer ${any(ORDERS)}` });
      row()?.took.push(now() - t);
    }
  }));
  busy = false;
  await watch;
  await Promise.all(instances.map((i) => i.db.close()));
  console.log(`\n${label}\n  seconds   writes a second   half of them took under   dirty, at most   pages written by requests`);
  rows.forEach((r, i) => {
    r.took.sort((a, b) => a - b);
    r.median = r.took[r.took.length >> 1] ?? Infinity;
    console.log(`${`${i * STEP}-${(i + 1) * STEP}`.padStart(9)}${Math.round(r.took.length / STEP).toLocaleString("en").padStart(18)}${`${r.median.toFixed(1)} ms`.padStart(26)}${`${(r.dirty * 100).toFixed(0)}%`.padStart(17)}${r.wrote.toLocaleString("en").padStart(28)}`);
  });
  return rows;
}

compose(["rm", "--stop", "--force", "--volumes", "small"]);
console.log(`Saving ${ORDERS.toLocaleString("en")} orders. Then the sale: ${PER_SECOND.toLocaleString("en")} writes a second, ${SECONDS} seconds.`);
const [{ db }, ...others] = await connect("2000mb");
for (let i = 0; i < ORDERS; i += 5_000) {
  await db.collection("orders").insertMany(ids.slice(i, i + 5_000).map((_id) => ({ _id, customer: `Customer ${any(ORDERS)}`, status: "pending", total: 42, notes: randomBytes(600).toString("base64") })));
}
await db.collection("orders").createIndex({ customer: 1 });
await Promise.all([db, ...others.map((i) => i.db)].map((d) => d.close()));

const slow = await sale("A slow disk, 30 MB a second", "30mb");
const fast = await sale("The same server with a fast disk", "2000mb");
compose(["rm", "--stop", "--force", "--volumes", "small"]);
const helped = (rows) => rows.reduce((n, r) => n + r.wrote, 0);
if (slow.at(-1).median < 5 * fast.at(-1).median || helped(slow) < 3 * helped(fast)) process.exitCode = 1;
