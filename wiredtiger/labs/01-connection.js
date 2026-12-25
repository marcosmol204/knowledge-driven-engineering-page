// Five instances of a backend, 100 connections each. How many reach the storage engine?
import { execFileSync } from "node:child_process";
import { ORDER_ID, seed, startInstance } from "./order.js";

const INSTANCES = 5;
const POOL = 100;

const compose = (...args) => execFileSync("docker", ["compose", ...args], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });

const one = await startInstance();
await seed(one.Order);
const clients = async () => (await one.db.db.admin().serverStatus()).connections.current;
/** How often this mongod has opened the engine since it started, from its own log. */
const engineOpens = () => compose("logs", "--no-log-prefix", "mongo").split('"MongoDB starting"').at(-1).split('"Opening WiredTiger"').length - 1;
const show = async (label) => console.log(label.padEnd(24), "client connections:", String(await clients()).padStart(3), "  WiredTiger opened:", engineOpens());

const before = await clients();
await show("One instance");

const instances = await Promise.all(Array.from({ length: INSTANCES }, () => startInstance({ maxPoolSize: POOL, minPoolSize: POOL })));
// The pools fill in the background: wait until the server has them all.
const deadline = Date.now() + 30_000;
while ((await clients()) < before + INSTANCES * POOL) {
  if (Date.now() > deadline) throw new Error("the pools did not fill in 30 seconds");
  await new Promise((r) => setTimeout(r, 200));
}
await show("Five more, pools full");

const orders = await Promise.all(instances.flatMap(({ Order }) => Array.from({ length: POOL }, () => Order.findById(ORDER_ID).exec())));
await show(`After ${orders.length} findById`);
console.log("Every call returned:", orders.every((o) => o.id === ORDER_ID) ? `order ${ORDER_ID}, ${orders[0].status}` : "something else");

console.log("\nA second mongod on the same directory:");
let error;
try {
  compose("exec", "-T", "mongo", "timeout", "20", "mongod", "--dbpath", "/data/db", "--port", "27099");
} catch (e) {
  error = String(e.stdout).split("\n").find((l) => l.includes("DBPathInUse"));
}
console.log(error ? JSON.parse(error).attr.error : "it was not refused: unexpected");
if (!error) process.exitCode = 1;

await Promise.all([one, ...instances].map(({ db }) => db.close()));
