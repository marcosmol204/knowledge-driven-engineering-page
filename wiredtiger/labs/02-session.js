// How many WiredTiger sessions does MongoDB open for 500 connections? And for 100 open transactions?
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { ORDER_ID, seed, startInstance } from "./order.js";

const url = "mongodb://127.0.0.1:27018/shop?directConnection=true"; // transactions need a replica set
const INSTANCES = 5;
const POOL = 100;
const TRANSACTIONS = 100;

// A fresh start: MongoDB keeps the sessions it has opened, so an earlier run would change the numbers.
execFileSync("docker", ["compose", "restart", "replica"], { stdio: "ignore" });
execFileSync("docker", ["compose", "up", "-d", "--wait", "replica"], { stdio: "ignore" });

const one = await startInstance({ url });
await seed(one.Order);
const status = () => one.db.db.admin().serverStatus();
const show = async (label) => {
  const s = await status();
  const sessions = s.wiredTiger.session["open session count"];
  console.log(label.padEnd(34), "client connections:", String(s.connections.current).padStart(3), "  WiredTiger sessions:", String(sessions).padStart(3));
  return sessions;
};
const before = await show("One instance");

const instances = await Promise.all(Array.from({ length: INSTANCES }, () => startInstance({ url, maxPoolSize: POOL, minPoolSize: POOL })));
const deadline = Date.now() + 30_000;
while ((await status()).connections.current < INSTANCES * POOL) {
  if (Date.now() > deadline) throw new Error("the pools did not fill in 30 seconds");
  await wait(200);
}
await show("Five more, 500 connections, idle");

const clientSessions = await Promise.all(Array.from({ length: TRANSACTIONS }, (_, i) => instances[i % INSTANCES].db.startSession()));
await show(`${TRANSACTIONS} startSession()`);

// One after another, so a hundred requests never need more than one session at the same time.
for (let i = 0; i < TRANSACTIONS; i++) await instances[i % INSTANCES].Order.findById(ORDER_ID);
const read = await show(`${TRANSACTIONS} findById, one by one`);

for (const [i, session] of clientSessions.entries()) {
  session.startTransaction();
  await instances[i % INSTANCES].Order.findById(ORDER_ID).session(session);
}
const held = await show(`${TRANSACTIONS} transactions, left open`); // each one has read our order, and now waits
await Promise.all(clientSessions.map((session) => session.commitTransaction()));
await show("All committed");

// One transaction changes the order, and waits. Another request tries to change the same order.
const [session] = clientSessions;
session.startTransaction();
await instances[0].Order.updateOne({ _id: ORDER_ID }, { status: "processing" }).session(session);
const other = () => instances[1].Order.updateOne({ _id: ORDER_ID }, { status: "cancelled" }).maxTimeMS(1000);
const blocked = await other().then(() => "went through", (e) => `gave up after a second, ${e.codeName}`);
console.log("\nAnother change to the same order:", blocked);
await session.commitTransaction();
const after = await other().then(() => "went through", (e) => e.codeName);
console.log("After the commit:", after);

await Promise.all(clientSessions.map((session) => session.endSession()));
await Promise.all([one, ...instances].map(({ db }) => db.close()));
if (read - before > 5 || held - read < TRANSACTIONS - 10 || !blocked.includes("MaxTimeMSExpired") || after !== "went through") process.exitCode = 1;
