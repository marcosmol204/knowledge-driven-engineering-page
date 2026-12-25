// MongoDB confirms a payment, then crashes. Is the order still paid?
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { ORDER_ID, seed, startInstance } from "./order.js";

const url = "mongodb://127.0.0.1:27018/shop?directConnection=true";
const compose = (...args) => execFileSync("docker", ["compose", ...args], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
const start = Date.now();
const say = (text) => console.log(`${((Date.now() - start) / 1000).toFixed(1).padStart(5)}s  ${text}`);

let { db, Order } = await startInstance({ url });
await seed(Order);
await Order.updateOne({ _id: ORDER_ID }, { status: "pending" });
await wait(1000);
await db.db.admin().command({ fsync: 1 }); // a checkpoint now, so the data files hold "pending"
say("checkpoint: the data files say pending");

const order = await Order.findById(ORDER_ID);
order.status = "paid";
// Default write concern: "majority". MongoDB answers when the change is on disk, on most of the servers. Here, the only one.
await order.save();
say("order.save() returned: paid");

await wait(1000);
compose("kill", "--signal", "SIGKILL", "replica"); // no goodbye: the process is gone, and its memory with it
say("mongod crashed");
await db.close();

// The same files without the journal, opened by a throwaway mongod on a copy.
const copy = `cp -r /data/db /tmp/db && rm -f /tmp/db/journal/* /tmp/db/mongod.lock &&
  mongod --dbpath /tmp/db --fork --logpath /tmp/log >/dev/null &&
  mongosh --quiet shop --eval 'print("status=" + db.orders.findOne().status)'`;
const without = compose("run", "--rm", "--no-deps", "-T", "--entrypoint", "bash", "replica", "-c", copy).match(/status=(\w+)/)?.[1];
say(`a copy opened without its journal says: ${without}`);

compose("up", "-d", "--wait", "replica");
({ db, Order } = await startInstance({ url }));
const { status } = await Order.findById(ORDER_ID);
say(`mongod restarted, findById says: ${status}`);
await db.close();
if (status !== "paid" || without !== "pending") process.exitCode = 1;
