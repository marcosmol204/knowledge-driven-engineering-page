// What part 1's labs share: a small server of their own, and instances of the shop's backend.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import mongoose from "mongoose";

const run = promisify(execFile);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

/** Start a server, run the lab with it, and always remove it. */
export async function withServer({ name, port, cores, nofile = 64000 }, lab) {
  const env = { ...process.env, PORT: port, CORES: cores, NOFILE: nofile };
  const compose = async (...args) =>
    (await run("docker", ["compose", "-f", new URL("server.yml", import.meta.url).pathname, "-p", `mongodb-labs-${name}`, ...args], { env })).stdout;
  try {
    await compose("up", "-d", "--wait");
    return await lab({ port, restart: async () => { await compose("restart", "mongo"); await compose("up", "-d", "--wait"); }, sh: (script) => compose("exec", "-T", "mongo", "sh", "-c", script) });
  } finally {
    await compose("down", "-v");
  }
}

const orderSchema = new mongoose.Schema({ customer: Number, status: String, total: Number, note: String });

/** One instance of the backend: its own pool. */
export async function instance(port, options = {}) {
  const db = await mongoose.createConnection(`mongodb://127.0.0.1:${port}/shop`, options).asPromise();
  return { db, Order: db.model("Order", orderSchema), status: () => db.db.admin().serverStatus() };
}

/** 20,000 orders from 1,000 customers. Returns the ID of the one we follow. */
export async function seed(Order) {
  await Order.insertMany(Array.from({ length: 20000 }, (_, i) => ({ customer: i % 1000, status: "paid", total: i, note: "x".repeat(200) })));
  return (await Order.findOne({ customer: 7 }))._id;
}
