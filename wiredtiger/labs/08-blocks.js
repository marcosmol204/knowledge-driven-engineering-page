// You delete half the orders, and the collection's file stays the same size. Where did the space go? Does compact give it back?
import { randomBytes } from "node:crypto";
import { startInstance } from "./order.js";

const url = "mongodb://127.0.0.1:27017/blocks";
const ORDERS = 250_000;
const BATCH = 10_000;
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

const shop = await startInstance({ url });
const orders = shop.db.db.collection("orders");
await shop.db.db.dropDatabase();

// Ids count up, so "the older half" is a range. The payload is random: compression cannot shrink it to nothing.
let next = 1;
async function save(count) {
  for (let done = 0; done < count; done += BATCH) {
    await orders.insertMany(Array.from({ length: BATCH }, () => ({ _id: next++, customer: `Customer ${next}`, status: "paid", total: 42, notes: randomBytes(1000) })));
  }
}

/** A checkpoint first: the sizes are the ones saved on disk, and freed space is reusable only after one. */
async function measure(label) {
  await shop.db.db.admin().command({ fsync: 1 });
  const { storageSize, freeStorageSize, count } = await shop.db.db.command({ collStats: "orders" });
  console.log(label.padEnd(32), "documents:", count.toLocaleString("en").padStart(7), "  file:", mb(storageSize).padStart(10), "  free inside it:", mb(freeStorageSize).padStart(10));
  return { storageSize, freeStorageSize };
}

/** Delete the older half of what is in the collection. */
async function deleteOlderHalf() {
  const count = await orders.countDocuments();
  const [{ _id: middle }] = await orders.find().sort({ _id: 1 }).skip(count / 2 - 1).limit(1).toArray();
  await orders.deleteMany({ _id: { $lte: middle } });
}

console.log(`Saving ${ORDERS.toLocaleString("en")} orders of about 1 KB each...\n`);
await save(ORDERS);
const saved = await measure("1. saved");
await deleteOlderHalf();
const deleted = await measure("2. deleted the older half");
await save(ORDERS);
const grown = await measure("3. saved the same number again");
await deleteOlderHalf();
const again = await measure("4. deleted half of the rest");
await shop.db.db.command({ compact: "orders" });
const compacted = await measure("5. compact");

await shop.db.db.dropDatabase();
await shop.db.close();

const sameSize = Math.abs(deleted.storageSize - saved.storageSize) < 0.02 * saved.storageSize;
const freeAfterDelete = deleted.freeStorageSize > 0.4 * saved.storageSize;
const reused = grown.storageSize - deleted.storageSize < 0.6 * saved.storageSize; // without reuse, the same orders would add a whole file
const shrunk = compacted.storageSize < again.storageSize;
if (!sameSize || !freeAfterDelete || !reused || !shrunk) process.exitCode = 1;
