// A job changes every order ten times. Why does a file nobody created, WiredTigerHS.wt, outgrow the orders? And what makes it grow?
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { startInstance } from "./order.js";

const url = "mongodb://127.0.0.1:27021/history?directConnection=true"; // a server of its own, "history" in docker-compose.yml
const ORDERS = 20_000;
const BATCH = 5_000;
const compose = (...args) => execFileSync("docker", ["compose", "--profile", "history", ...args], { stdio: "ignore" });
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`.padStart(9);

compose("rm", "--stop", "--force", "history");
compose("up", "-d", "--wait", "history");
const shop = await startInstance({ url });
const db = shop.db.db;
const cache = async () => (await db.admin().serverStatus()).wiredTiger.cache;
/** The size of WiredTigerHS.wt. A checkpoint first, so it is the size saved on disk. */
async function archive() {
  await db.admin().command({ fsync: 1 });
  return (await cache())["history store table on-disk size"];
}

const notes = Array.from({ length: ORDERS }, () => randomBytes(1000)); // random: compression cannot shrink them to nothing
const send = (changes) => async (orders, pass) => {
  for (let i = 0; i < ORDERS; i += BATCH) await orders.bulkWrite(Array.from({ length: BATCH }, (_, j) => changes(i + j, pass)), { ordered: false });
};
const newContent = send((_id, pass) => ({ replaceOne: { filter: { _id }, replacement: { status: `pass ${pass}`, notes: randomBytes(1000) } } }));
const sameContent = send((_id, pass) => ({ replaceOne: { filter: { _id }, replacement: { status: `pass ${pass}`, notes: notes[_id] } } }));
const onlyStatus = send((_id, pass) => ({ updateOne: { filter: { _id }, update: { $set: { status: `pass ${pass}` } } } }));

async function job(label, name, passes, change) {
  const orders = db.collection(name);
  for (let i = 0; i < ORDERS; i += BATCH) await orders.insertMany(Array.from({ length: BATCH }, (_, j) => ({ _id: i + j, status: "pending", notes: notes[i + j] })));
  const before = await archive();
  const { storageSize } = await db.command({ collStats: name });

  // A report that starts now: its first read fixes the moment it sees.
  const report = await shop.db.startSession({ snapshot: true });
  await orders.findOne({ _id: 7 }, { session: report });
  for (let pass = 1; pass <= passes; pass++) await change(orders, pass);
  const grew = (await archive()) - before;

  const reads = (await cache())["history store table reads"];
  const old = await orders.findOne({ _id: 7 }, { session: report });
  const fromArchive = (await cache())["history store table reads"] > reads;
  const now = await orders.findOne({ _id: 7 });
  await report.endSession();
  console.log(label.padEnd(42), "orders:", mb(storageSize), "  archive grew:", mb(grew), `  the shop reads "${now.status}", the report "${old.status}"${fromArchive ? ", from the archive" : ""}`);
  return { grew, ok: old.status === "pending" && now.status === `pass ${passes}` && fromArchive };
}

console.log(`${ORDERS.toLocaleString("en")} orders of about 1 KB each. "The archive" is the history store, WiredTigerHS.wt.\n`);
const ten = await job("10 passes, new content each time", "a", 10, newContent);
const status = await job("10 passes, only the status", "b", 10, onlyStatus);
const same = await job("10 passes, whole order, new status only", "c", 10, sameContent);
const one = await job("1 pass, new content", "d", 1, newContent);

await shop.db.close();
compose("rm", "--stop", "--force", "history");

if (![ten, status, same, one].every((r) => r.ok) || ten.grew < 3 * status.grew || ten.grew < 3 * same.grew || ten.grew < 5 * one.grew) process.exitCode = 1;
