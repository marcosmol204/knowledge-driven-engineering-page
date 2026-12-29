// Start here: save an order, kill the primary, read the order from the new primary.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const file = new URL("replica-set.yml", import.meta.url).pathname;
const compose = async (...args) => (await run("docker", ["compose", "-f", file, ...args])).stdout.trim();
const members = ["mongo1", "mongo2", "mongo3"];
const shell = (member, script, uri = "mongodb://localhost/shop") => compose("exec", "-T", member, "mongosh", "--quiet", uri, "--eval", script);
const set = "mongodb://mongo1,mongo2,mongo3/shop?replicaSet=shop";
const until = async (member, script) => { for (;;) { if ((await shell(member, script).catch(() => "")) === "true") return; await sleep(500); } };

try {
  await compose("up", "-d");
  await until("mongo1", "db.adminCommand('ping').ok === 1");
  await shell("mongo1", `rs.initiate({ _id: "shop", members: [${members.map((m, i) => `{ _id: ${i}, host: "${m}:27017" }`)}] })`);
  await until("mongo1", "rs.status().members.filter((m) => m.stateStr === 'SECONDARY').length === 2 && db.hello().isWritablePrimary");

  console.log("write concern by default:", await shell("mongo1", "JSON.stringify(db.adminCommand({ getDefaultRWConcern: 1 }).defaultWriteConcern)"));
  console.log("election timeout:        ", await shell("mongo1", "rs.conf().settings.electionTimeoutMillis + ' ms'"));
  console.log("saved:                   ", await shell("mongo1", `JSON.stringify(db.orders.insertOne({ _id: 1, customer: 7, status: "paid" }))`, set));

  const killed = Date.now();
  await compose("kill", "mongo1");
  console.log("killed the primary, mongo1");
  const order = await shell("mongo2", "JSON.stringify({ ...db.orders.findOne({ _id: 1 }), from: db.hello().me })", set);
  console.log(`read after ${((Date.now() - killed) / 1000).toFixed(1)} s: `, order);
} finally {
  await compose("down", "-v");
}
