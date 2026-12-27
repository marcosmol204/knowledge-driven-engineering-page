// Four WiredTiger rules your code can't see. Run all of them, or one: npm run gotchas -- 2
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";

const only = Number(process.argv[2]) || 0;
const port = 27025 + only; // a server of its own, "gotchas" in docker-compose.yml, so two tests can run side by side
const url = `mongodb://127.0.0.1:${port}/gotchas?directConnection=true`;
const compose = (...args) => execFileSync("docker", ["compose", "-p", `wiredtiger-gotchas-${only}`, "--profile", "gotchas", ...args], { stdio: "ignore", env: { ...process.env, GOTCHAS_PORT: port } });
const n = (x) => Math.round(x).toLocaleString("en");
const check = (ok, what) => { if (!ok) { console.log("  NOT AS EXPECTED:", what); process.exitCode = 1; } };
let db, client;

/** WiredTiger's own numbers for one index. */
const tree = async (name, index) => (await db.collection(name).aggregate([{ $collStats: { storageStats: {} } }]).next()).storageStats.indexDetails[index];

/** Keys are kept in order: the same orders, with random IDs and with IDs that grow with time. */
async function randomIds() {
  const { UUID } = mongoose.mongo.BSON;
  const START = 1_500_000, MORE = 200_000, BATCH = 10_000;
  const v7 = () => { // a UUID that starts with the time
    const b = randomBytes(16);
    b.writeUIntBE(Date.now(), 0, 6);
    b[6] = (b[6] & 0x0f) | 0x70;
    b[8] = (b[8] & 0x3f) | 0x80;
    return new UUID(b);
  };
  console.log(`\n1. Keys are kept in order. ${n(START)} orders, then ${n(MORE)} more:`);
  const result = {};
  for (const [label, id] of [["random (UUID v4)", () => new UUID(randomUUID())], ["by time (UUID v7)", v7]]) {
    await db.dropDatabase();
    const orders = db.collection("orders");
    const add = async (count) => {
      let i = 0;
      await Promise.all(Array.from({ length: 4 }, async () => { while (i < count) { i += BATCH; await orders.insertMany(Array.from({ length: BATCH }, () => ({ _id: id(), total: 42 })), { ordered: false }); } }));
    };
    await add(START);
    const before = await tree("orders", "_id_"), t = performance.now();
    await add(MORE);
    const seconds = (performance.now() - t) / 1000, after = await tree("orders", "_id_");
    const read = after.cache["pages read into cache"] - before.cache["pages read into cache"];
    const wrote = (after.cache["bytes written from cache"] - before.cache["bytes written from cache"]) / 1e6;
    result[label[0]] = read;
    const size = (await db.command({ collStats: "orders" })).indexSizes._id_ / 1e6;
    console.log(`  ${label.padEnd(18)} index pages read from disk: ${n(read).padStart(8)}   index written: ${n(wrote).padStart(6)} MB   index size: ${n(size).padStart(4)} MB   took ${seconds.toFixed(1)} s`);
  }
  check(result.r > 10 * Math.max(result.b, 1), "random IDs read far more index pages");
}

/** A key can't be changed in place: the same updates, with four indexes that hold the status, and four that don't. */
async function changingKeys() {
  const ORDERS = 200_000, UPDATES = 50_000, AT_ONCE = 50;
  const others = ["customer", "city", "total", "day"];
  const any = (max) => Math.floor(Math.random() * max);
  console.log(`\n2. A key can't be changed in place. ${n(ORDERS)} orders, and ${n(UPDATES)} of them go from pending to paid:`);
  const result = [];
  for (const [label, key] of [["4 indexes without status", (f) => ({ [f]: 1 })], ["4 indexes with status", (f) => ({ status: 1, [f]: 1 })]]) {
    await db.dropDatabase();
    const orders = db.collection("orders");
    for (const f of others) await orders.createIndex(key(f), { name: f });
    for (let i = 0; i < ORDERS; i += 10_000) await orders.insertMany(Array.from({ length: 10_000 }, (_, j) => ({ _id: i + j, status: "pending", customer: any(1e6), city: any(1e6), total: any(1e6), day: any(1e6) })));
    const save = () => db.admin().command({ fsync: 1 }); // a checkpoint, so every changed page is written and counted
    const calls = async () => {
      const sum = { removed: 0, added: 0, wrote: 0 };
      for (const f of others) {
        const t = await tree("orders", f);
        sum.removed += t.cursor["remove calls"];
        sum.added += t.cursor["insert calls"];
        sum.wrote += t.cache["bytes written from cache"] / 1e6;
      }
      return sum;
    };
    await save();
    const before = await calls();
    let i = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (i < UPDATES) await orders.updateOne({ _id: (i++ * 7919) % ORDERS }, { $set: { status: "paid" } }); }));
    await save();
    const after = await calls(), [removed, added, wrote] = ["removed", "added", "wrote"].map((k) => after[k] - before[k]);
    result.push(removed + added);
    console.log(`  ${label.padEnd(26)} keys deleted: ${n(removed).padStart(7)}   keys added: ${n(added).padStart(7)}   written to the indexes: ${n(wrote).padStart(4)} MB`);
  }
  check(result[0] === 0 && result[1] >= 1.9 * others.length * UPDATES, "only the indexes with status change");
}

/** Unfinished changes stay in the cache: the same update, in one transaction and without one. */
async function hugeTransaction() {
  const ORDERS = 200_000, SMALL = 1_000, SECONDS = 12;
  console.log(`\n3. Unfinished changes stay in the cache. One updateMany over ${n(ORDERS)} orders of about 2 KB, and a cache of 256 MB:`);
  await db.dropDatabase();
  const orders = db.collection("orders");
  for (let i = 0; i < ORDERS; i += 5_000) await orders.insertMany(Array.from({ length: 5_000 }, (_, j) => ({ _id: i + j, status: "pending", notes: randomBytes(1500).toString("base64") })));
  const pay = (session, filter = {}) => orders.updateMany(filter, [{ $set: { status: "paid", notes: { $concat: ["x", "$notes"] } } }], { session });
  const paid = async () => n(await orders.countDocuments({ status: "paid" })).padStart(7);
  const took = (t) => `${((performance.now() - t) / 1000).toFixed(1)} s`;

  let t = performance.now(), tries = 0, error;
  try {
    await client.withSession((session) => session.withTransaction(async () => {
      if (performance.now() - t > SECONDS * 1000) throw new Error("the lab stopped it");
      tries++;
      await pay(session).catch((e) => { error = e; throw e; });
    }));
  } catch {}
  console.log(`  in one transaction      paid: ${await paid()}   tried ${tries} times in ${took(t)}   ${error ? `${error.codeName}: ${error.message.match(/-31800: [^:]*/)?.[0] ?? error.message}` : ""}`);
  const failed = error && !(await orders.countDocuments({ status: "paid" }));

  t = performance.now();
  for (let i = 0; i < ORDERS; i += SMALL) await client.withSession((s) => s.withTransaction(() => pay(s, { _id: { $gte: i, $lt: i + SMALL } })));
  console.log(`  ${n(SMALL)} per transaction   paid: ${await paid()}   in ${took(t)}`);
  check(failed && (await orders.countDocuments({ status: "paid" })) === ORDERS, "the big one fails, the small ones finish");
}

/** Only writes are checked for conflicts: two payments, two wallets, one rule. */
async function writeSkew() {
  const CUSTOMERS = 200;
  console.log(`\n4. Only writes are checked for conflicts. ${CUSTOMERS} customers with $100 in two wallets, and two payments of $100 at the same time:`);
  const wallets = db.collection("wallets"), customers = db.collection("customers");
  const result = {};
  for (const [label, guarded] of [["read, then write", false], ["check inside the write", true]]) {
    await db.dropDatabase();
    await wallets.insertMany(Array.from({ length: CUSTOMERS }, (_, c) => ["a", "b"].map((w) => ({ _id: `${c}-${w}`, customer: c, balance: 50 }))).flat());
    await customers.insertMany(Array.from({ length: CUSTOMERS }, (_, c) => ({ _id: c, total: 100 })));
    let paid = 0, refused = 0, tries = 0;
    const pay = (customer, wallet) => client.withSession((session) => session.withTransaction(async () => {
      tries++;
      if (guarded) {
        const { matchedCount } = await customers.updateOne({ _id: customer, total: { $gte: 100 } }, { $inc: { total: -100 } }, { session });
        if (!matchedCount) return false;
      } else {
        const mine = await wallets.find({ customer }, { session }).toArray();
        if (mine.reduce((sum, w) => sum + w.balance, 0) < 100) return false;
      }
      await wallets.updateOne({ _id: `${customer}-${wallet}` }, { $inc: { balance: -100 } }, { session });
      return true;
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } })).then((ok) => (ok ? paid++ : refused++));
    for (let c = 0; c < CUSTOMERS; c++) await Promise.all([pay(c, "a"), pay(c, "b")]);
    const [{ below }] = await wallets.aggregate([{ $group: { _id: "$customer", total: { $sum: "$balance" } } }, { $group: { _id: null, below: { $sum: { $cond: [{ $lt: ["$total", 0] }, 1, 0] } } } }]).toArray();
    result[label] = below;
    console.log(`  ${label.padEnd(24)} payments accepted: ${paid}   refused: ${String(refused).padStart(3)}   started over: ${tries - 2 * CUSTOMERS}   customers below zero: ${below}`);
  }
  check(result["read, then write"] > 0 && result["check inside the write"] === 0, "only the first one overdraws");
}

const tests = [randomIds, changingKeys, hugeTransaction, writeSkew];
compose("rm", "--stop", "--force", "--volumes", "gotchas");
compose("up", "-d", "--wait", "gotchas");
const connection = await mongoose.createConnection(url, { maxPoolSize: 100 }).asPromise();
db = connection.db;
client = connection.getClient();
try {
  for (const [i, test] of tests.entries()) if (!only || only === i + 1) await test();
} finally {
  await connection.close();
  compose("rm", "--stop", "--force", "--volumes", "gotchas");
}
