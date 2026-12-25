// Same collection, same order: how many pages does WiredTiger read to find it by _id, without an index, and with one?
import { execFileSync } from "node:child_process";
import { startInstance } from "./order.js";

const ORDERS = 1_000_000;
const WANTED = 500_000; // the order we look for, in the middle
const url = "mongodb://127.0.0.1:27017/btree";
const trackingCode = `TRK-${WANTED}`;
const compose = (...args) => execFileSync("docker", ["compose", ...args], { stdio: "ignore" });

let shop = await startInstance({ url });
await shop.db.dropDatabase();
console.log(`Saving ${ORDERS.toLocaleString("en")} orders...`);
let id;
for (let first = 1; first <= ORDERS; first += 10_000) {
  const orders = Array.from({ length: 10_000 }, (_, i) => ({ customer: `Customer ${first + i}`, status: "paid", total: 42, trackingCode: `TRK-${first + i}`, notes: "x".repeat(400) }));
  const { insertedIds } = await shop.db.db.collection("orders").insertMany(orders);
  id ??= WANTED < first + 10_000 ? insertedIds[WANTED - first] : undefined;
}

/** What WiredTiger counted, for the collection's tree and for each index's tree. */
async function trees() {
  const [{ storageStats: s }] = await shop.Order.aggregate([{ $collStats: { storageStats: {} } }]);
  return { collection: s.wiredTiger, ...s.indexDetails };
}
/** Restart, so that almost nothing is in memory. Then find the order once. */
async function find(label, filter) {
  await shop.db.close();
  compose("restart", "mongo");
  compose("up", "-d", "--wait", "mongo");
  shop = await startInstance({ url });
  const before = await trees();
  const order = await shop.Order.findOne(filter);
  const after = await trees();
  const pages = Object.keys(after).map((tree) => [tree, after[tree].cache["pages read into cache"] - before[tree].cache["pages read into cache"]]);
  const { executionStats } = await shop.Order.findOne(filter).explain("executionStats");
  const total = pages.reduce((sum, [, n]) => sum + n, 0);
  console.log(label.padEnd(30), "orders read:", executionStats.totalDocsExamined.toLocaleString("en").padStart(7), "  pages read from disk:", String(total).padStart(5), "  ", pages.filter(([, n]) => n).map(([tree, n]) => `${tree} ${n}`).join(", "));
  if (order?.id !== id.toString()) throw new Error("that is not our order");
  return { total, read: executionStats.totalDocsExamined };
}

const byId = await find("findById(id)", { _id: id });
const without = await find("findOne({ trackingCode })", { trackingCode });
await shop.Order.collection.createIndex({ trackingCode: 1 });
const withIndex = await find("the same, with an index", { trackingCode });

// The price: one new order is one write in every tree.
const writes = async () => Object.entries(await trees()).map(([tree, s]) => [tree, s.cursor["insert calls"]]);
const before = Object.fromEntries(await writes());
await shop.Order.create({ customer: "Ana", status: "paid", total: 42, trackingCode: "TRK-new" });
const added = (await writes()).map(([tree, n]) => [tree, n - before[tree]]);
console.log("\nOne new order, writes per tree:", added.map(([tree, n]) => `${tree} ${n}`).join(", "));

await shop.db.dropDatabase();
await shop.db.close();
if (byId.read !== 1 || byId.total > 8 || without.read !== WANTED || without.total < 1000 || withIndex.read !== 1 || withIndex.total > 8 || added.length !== 3 || added.some(([, n]) => n !== 1)) process.exitCode = 1;
