// What does an open connection cost the server? 1, 10 and 50 instances, each with the driver's default pool of 100.
import { instance, seed, sleep, withServer } from "./shop.js";

const POOL = 100;

/** The most connections a server accepts, for a limit of open files. */
const most = (nofile, port) =>
  withServer({ name: `limit-${nofile}`, port, cores: "4,5", nofile }, async () => {
    const one = await instance(port, { maxPoolSize: 1 });
    const { current, available } = (await one.status()).connections;
    await one.db.close();
    return `open files ${String(nofile).padStart(9)}   most connections ${String(current + available).padStart(7)}`;
  });

const memory = withServer({ name: "connections", port: 27041, cores: "2,3" }, async ({ port, sh }) => {
  const own = await instance(port, { maxPoolSize: 1 });
  const id = await seed(own.Order);
  const measure = async () => {
    const out = await sh('grep -E "VmRSS|Threads" /proc/1/status; grep -E "^kernel " /sys/fs/cgroup/memory.stat');
    const [rss, threads, kernel] = out.match(/\d+/g).map(Number);
    const { current, active } = (await own.status()).connections;
    return { current, active, threads, mb: rss / 1024 + kernel / 1048576 };
  };
  await sleep(2000);
  const base = await measure();
  const show = (label, m) => {
    const each = m.current - base.current > 50 ? `${Math.round(((m.mb - base.mb) * 1024) / (m.current - base.current))} KB each` : "";
    console.log(label.padEnd(30), String(m.current).padStart(5), "connections", String(m.active).padStart(3), "active", String(m.threads).padStart(5), "threads", String(Math.round(m.mb)).padStart(4), "MB ", each);
  };
  show("before", base);
  const all = [];
  /** Every pool runs as many requests at once as it has connections, so each connection works. */
  const each = async (request) => { for (const i of all) await Promise.all(Array.from({ length: POOL }, () => request(i.Order))); };
  for (const count of [1, 10, 50]) {
    all.push(...(await Promise.all(Array.from({ length: count - all.length }, () => instance(port, { minPoolSize: POOL })))));
    while ((await own.status()).connections.current < count * POOL) await sleep(200);
    await each((Order) => Order.findById(id));
    await sleep(1000);
    show(`${count} instance${count > 1 ? "s" : ""}, one findById each`, await measure());
  }
  await each((Order) => Order.aggregate([{ $limit: 200 }, { $group: { _id: "$customer", total: { $sum: "$total" } } }, { $sort: { total: -1 } }]));
  await sleep(1000);
  show("50 instances, a report each", await measure());
  await Promise.all(all.map(({ db }) => db.close()));
  await sleep(1000);
  show("all closed", await measure());
  await own.db.close();
});

const limits = await Promise.all([1024, 64000, 1048576].map((nofile, i) => most(nofile, 27042 + i)));
await memory;
console.log("\n" + limits.join("\n"));
