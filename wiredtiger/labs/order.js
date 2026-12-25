import mongoose from "mongoose";

export const ORDER_ID = "65f000000000000000000001";
export const orderSchema = new mongoose.Schema({ customer: String, status: String, total: Number, trackingCode: String });
export const URL = "mongodb://127.0.0.1:27017/shop";

/** One instance of the backend: its own connection pool, its own Order model. minPoolSize fills the pool early. */
export async function startInstance({ url = URL, maxPoolSize = 100, minPoolSize = 0 } = {}) {
  const db = await mongoose.createConnection(url, { maxPoolSize, minPoolSize }).asPromise();
  return { db, Order: db.model("Order", orderSchema) };
}

export async function seed(Order) {
  await Order.updateOne({ _id: ORDER_ID }, { customer: "Ana", status: "paid", total: 42 }, { upsert: true });
}
