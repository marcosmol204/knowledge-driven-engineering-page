// Your app gave up. Is the query still running on the server? Three ways to give up, on a read and on a write.
import { instance, seed, sleep, withServer } from "./shop.js";

await withServer({ name: "operations", port: 27045, cores: "0,1" }, async ({ port }) => {
  const own = await instance(port, { maxPoolSize: 2 });
  const id = await seed(own.Order);
  const admin = own.db.db.admin();
  const profile = own.db.db.collection("system.profile");

  console.log("slow-operation threshold", await own.db.db.command({ profile: -1 }).then((p) => `${p.slowms} ms`));
  console.log("defaultMaxTimeMS        ", JSON.stringify((await admin.command({ getClusterParameter: "defaultMaxTimeMS" })).clusterParameters[0].readOperations));

  await own.db.db.command({ profile: 0 });
  await own.db.db.createCollection("system.profile", { capped: true, size: 50e6 });
  await own.db.db.command({ profile: 2 });

  // A slow report: each of 3,000 orders looks up the customer's other orders, with no index.
  const slowRead = (Order, options) =>
    Order.aggregate([{ $limit: 3000 }, { $lookup: { from: "orders", localField: "customer", foreignField: "customer", as: "theirs" } }, { $count: "n" }]).option(options);
  // A slow write: change 3,000 orders, taking 1 ms over each.
  // Each try marks the orders with its own field, so we can count how many it reached.
  const mark = (tag) => `mark_${tag.replace(/\W/g, "_")}`;
  const slowWrite = (Order, options) =>
    Order.updateMany({ total: { $lt: 3000 }, $where: "sleep(1) || true" }, { $set: { [mark(options.comment ?? "alone")]: true } }, { ...options, strict: false });

  const running = async (tag) => (await admin.command({ currentOp: 1, "command.comment": tag })).inprog.length;

  /** Give up after 1 s in one of the four ways, then watch the server. */
  async function giveUp(how, kind, client, call) {
    const tag = `${kind} ${how}`;
    const shop = await instance(port, client);
    await shop.Order.findById(id); // connect first
    const start = performance.now();
    let heard, error = "no error";
    await call(shop, tag).then(() => {}, (e) => { error = e.codeName || e.name; });
    heard = (performance.now() - start) / 1000;
    let most = 0;
    await sleep(200);
    const stillAfter = await running(tag);
    for (let n = stillAfter; n; n = await running(tag)) { most = Math.max(most, n); await sleep(100); }
    const done = await profile.find({ "command.comment": tag }).toArray();
    const ends = done.map((d) => `${d.errName || "finished"} after ${(d.millis / 1000).toFixed(1)} s`);
    if (kind === "write") ends.push(`orders left changed: ${await own.db.db.collection("orders").countDocuments({ [mark(tag)]: true })} of 3000`);
    console.log(`${tag.padEnd(34)} app heard ${error} at ${heard.toFixed(1)} s | running 0.2 s later: ${stillAfter} | server: ${ends.join("; ")}`);
    await shop.db.close();
  }

  const appTimer = (work) => Promise.race([work, sleep(1000).then(() => Promise.reject(Object.assign(new Error(), { name: "app timer" })))]);

  for (const [kind, slow] of [["read", slowRead], ["write", slowWrite]]) {
    console.log(`\n${kind}, alone:`);
    let t = performance.now();
    await slow(own.Order, {});
    console.log(`  takes ${((performance.now() - t) / 1000).toFixed(1)} s`);
    await giveUp("app timer 1 s", kind, {}, (s, tag) => appTimer(slow(s.Order, { comment: tag }).then((x) => x)));
    await giveUp("socketTimeoutMS 1000", kind, { socketTimeoutMS: 1000 }, (s, tag) => slow(s.Order, { comment: tag }));
    await giveUp("maxTimeMS 1000", kind, {}, (s, tag) => slow(s.Order, { comment: tag, maxTimeMS: 1000 }));
  }

  // The sale-day case: the app's timer fires, and the customer tries again, four times.
  console.log("\nThe customer tries again: 4 requests, each given up after 1 s by the app's own timer");
  const shop = await instance(port, { maxPoolSize: 10 });
  await shop.Order.findById(id);
  const tries = [];
  for (let i = 1; i <= 4; i++) {
    tries.push(appTimer(slowRead(shop.Order, { comment: "retry" }).then((x) => x)).catch(() => {}));
    await sleep(1000);
    console.log(`  after ${i} s: ${await running("retry")} copies running`);
  }
  while (await running("retry")) await sleep(100);
  const times = (await profile.find({ "command.comment": "retry" }).toArray()).map((d) => (d.millis / 1000).toFixed(1));
  console.log(`  each took: ${times.join(", ")} s`);
  await shop.db.close();
  await own.db.close();
});
