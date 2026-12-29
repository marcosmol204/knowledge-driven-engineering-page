// 1,000 customers search their orders at the same time, on a server with two cores. Does a bigger pool make it faster?
import { instance, median, seed, sleep, withServer } from "./shop.js";

const REQUESTS = 1000;

await withServer({ name: "pool", port: 27040, cores: "0,1" }, async ({ port, sh }) => {
  const other = await instance(port, { maxPoolSize: 5 });
  const id = await seed(other.Order);
  const cpu = async () => Number((await sh("cat /sys/fs/cgroup/cpu.stat")).match(/usage_usec (\d+)/)[1]);

  /** The burst through one pool, while another instance reads one order by its ID again and again. */
  async function burst(pool, request) {
    const shop = await instance(port, { maxPoolSize: pool });
    const reads = [];
    let running = true;
    const reader = (async () => {
      while (running) {
        const t = performance.now();
        await other.Order.findById(id);
        reads.push(performance.now() - t);
        await sleep(10);
      }
    })();
    const used = await cpu(), start = performance.now(), waits = [];
    await Promise.all(Array.from({ length: REQUESTS }, async (_, i) => { await request(shop.Order, i); waits.push(performance.now() - start); }));
    const seconds = (performance.now() - start) / 1000;
    running = false;
    await reader;
    const cores = ((await cpu()) - used) / 1e6 / seconds;
    await shop.db.close();
    return { perSecond: REQUESTS / seconds, wait: median(waits), read: median(reads), cores };
  }

  async function compare(title, pools, rounds, request) {
    console.log(title);
    const found = pools.map(() => []);
    for (let r = 0; r < rounds; r++) for (const [i, pool] of pools.entries()) found[i].push(await burst(pool, request)); // in turns, so a slow moment hits all
    pools.forEach((pool, i) => {
      const m = (key) => median(found[i].map((f) => f[key]));
      console.log(`  pool ${String(pool).padStart(4)}   ${String(Math.round(m("perSecond"))).padStart(5)} a second   half answered in ${String(Math.round(m("wait"))).padStart(5)} ms   the other instance's findById ${m("read").toFixed(1).padStart(6)} ms   cores busy ${m("cores").toFixed(1)}`);
    });
  }

  await burst(10, (Order, i) => Order.find({ customer: i }).lean()); // warm up
  await compare("Searches that read all 20,000 orders (no index): the work is the processor's", [2, 10, 100, 500], 3, (Order, i) => Order.find({ customer: i }).lean());
  await compare("Requests that only wait 20 ms on the server, as for a disk", [2, 10], 1, (Order) => Order.findOne({ _id: id, $where: "sleep(20) || true" }).lean());
  await other.db.close();
});
