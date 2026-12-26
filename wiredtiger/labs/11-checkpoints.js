// Every minute, MongoDB saves the data files. Why not every five seconds, to be safer? Same orders, same changes: which server writes more to disk?
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { startInstance } from "./order.js";

const SERVERS = [
  { label: "syncdelay 60 s (default)", port: 27022, service: "every60" },
  { label: "syncdelay 5 s", port: 27023, service: "every5" },
];
const ORDERS = 20_000;
const PER_SECOND = 2_000;
const SECONDS = 65; // a bit over a minute, so the default server makes at least one full checkpoint
const TICK = 50; // ms: all the changes of one tick go out at once
const PER_TICK = (PER_SECOND * TICK) / 1000;
const TICKS = (SECONDS * 1000) / TICK;
const mb = (bytes) => (bytes / 1e6).toFixed(1);

const compose = (args) => execFileSync("docker", ["compose", "--profile", "checkpoints", ...args], { stdio: "ignore" });

// Both servers get the same orders and the same changes: a seeded sequence, not Math.random.
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const docs = Array.from({ length: ORDERS }, (_, i) => ({ _id: i, status: "pending", v: 0, notes: randomBytes(1000) }));
const changes = Array.from({ length: PER_SECOND * SECONDS }, () => {
  const filter = { _id: Math.floor(random() * ORDERS) };
  return random() < 0.5 ? [filter, { $inc: { v: 1 } }] : [filter, { $set: { status: random() < 0.5 ? "paid" : "shipped" } }];
});

const written = async (shop) => (await shop.db.db.command({ collStats: "orders" })).wiredTiger.cache["bytes written from cache"];
const checkpoints = async (shop) => (await shop.db.db.admin().command({ serverStatus: 1 })).wiredTiger.checkpoint["total succeed number of checkpoints"];

async function open({ port }) {
  const shop = await startInstance({ url: `mongodb://127.0.0.1:${port}/checkpoints?directConnection=true` });
  await shop.db.db.dropDatabase();
  for (let i = 0; i < ORDERS; i += 5_000) await shop.db.db.collection("orders").insertMany(docs.slice(i, i + 5_000));
  await shop.db.db.admin().command({ fsync: 1 }); // saved first, so the numbers count only the changes
  return shop;
}

/** The changes, and the bytes written for each 5 seconds, then for the final save (the same on both servers). */
async function sale(shop) {
  const orders = shop.db.db.collection("orders");
  const start = await written(shop), checks = await checkpoints(shop);
  let last = start;
  const windows = [];
  for (let tick = 0; tick < TICKS; tick++) {
    const t = Date.now();
    await Promise.all(changes.slice(tick * PER_TICK, (tick + 1) * PER_TICK).map(([filter, update]) => orders.updateOne(filter, update)));
    await wait(Math.max(0, TICK - (Date.now() - t)));
    if ((tick + 1) % (5_000 / TICK) === 0) {
      const now = await written(shop);
      windows.push(now - last);
      last = now;
    }
  }
  await shop.db.db.admin().command({ fsync: 1 });
  const end = await written(shop);
  windows.push(end - last);
  return { windows, bytes: end - start, checkpoints: (await checkpoints(shop)) - checks };
}

compose(["up", "-d", "--wait", ...SERVERS.map((s) => s.service)]);
const shops = [];
try {
  for (const s of SERVERS) shops.push(await open(s));
  const [slow, fast] = await Promise.all(shops.map(sale));

  console.log(`${ORDERS.toLocaleString("en")} orders, then ${PER_SECOND.toLocaleString("en")} changes a second for ${SECONDS} seconds. The same changes on both.\n`);
  console.log(`${"seconds".padStart(9)}${SERVERS.map((s) => s.label.padStart(28)).join("")}`);
  slow.windows.forEach((bytes, i) => {
    const label = i < slow.windows.length - 1 ? `${i * 5}-${i * 5 + 5}` : "final save";
    console.log(`${label.padStart(9)}${`${mb(bytes)} MB`.padStart(28)}${`${mb(fast.windows[i])} MB`.padStart(28)}`);
  });
  console.log(`\n${"total".padStart(9)}${`${mb(slow.bytes)} MB`.padStart(28)}${`${mb(fast.bytes)} MB`.padStart(28)}`);
  console.log(`${"checkpoints, final save included".padStart(9)}${String(slow.checkpoints).padStart(28)}${String(fast.checkpoints).padStart(28)}`);

  if (slow.checkpoints < 2 || fast.checkpoints < 3 * slow.checkpoints || fast.bytes < 2 * slow.bytes) process.exitCode = 1;
} finally {
  for (const shop of shops) await shop.db.db.dropDatabase().then(() => shop.db.close());
  compose(["rm", "--stop", "--force", "--volumes", ...SERVERS.map((s) => s.service)]);
}
