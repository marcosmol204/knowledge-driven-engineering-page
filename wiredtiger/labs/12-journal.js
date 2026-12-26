// A payment is confirmed, and the server is killed at once. Is the order still there? It depends on the write concern.
import { execFileSync } from "node:child_process";
import { startInstance } from "./order.js";

const url = "mongodb://127.0.0.1:27024/shop?directConnection=true"; // "journal" in docker-compose.yml
const ORDERS = 300;
const compose = (...args) => execFileSync("docker", ["compose", "--profile", "journal", ...args], { stdio: "ignore" });

/** Confirms ORDERS payments with the given write concern, kills the server, and counts the payments left after the restart. */
async function round(writeConcern) {
  compose("up", "-d", "--wait", "journal");
  const shop = await startInstance({ url });
  const orders = shop.db.db.collection("orders");
  await orders.deleteMany({});
  await shop.db.db.admin().command({ fsync: 1 }); // the empty collection is saved first, so an old order cannot come back
  await orders.insertMany(Array.from({ length: ORDERS }, (_, i) => ({ _id: i, status: "paid" })), { writeConcern });
  await shop.db.close(true);
  execFileSync("docker", ["kill", "--signal", "SIGKILL", "wiredtiger-labs-journal"]); // no goodbye: whatever is not in the journal yet is gone
  compose("up", "-d", "--wait", "journal");
  const again = await startInstance({ url });
  const kept = await again.db.db.collection("orders").countDocuments();
  await again.db.close(true);
  return kept;
}

try {
  const withoutJournal = await round({ w: 1, j: false });
  const withJournal = await round({ w: 1, j: true });
  console.log(`${ORDERS} payments confirmed, then the server is killed at once.\n`);
  console.log(`  w: 1, j: false   ${String(withoutJournal).padStart(4)} of ${ORDERS} still there`);
  console.log(`  w: 1, j: true    ${String(withJournal).padStart(4)} of ${ORDERS} still there`);
  if (withJournal !== ORDERS || withoutJournal === ORDERS) process.exitCode = 1;
} finally {
  compose("rm", "--stop", "--force", "--volumes", "journal");
}
