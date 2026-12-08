// Vercel entry: exports the Express app (Vercel's Express support serves the default export).
import { buildApp } from "./build.js";

if (!process.env.DATABASE_URL && process.env.VERCEL) process.env.DATABASE_URL = "file:/tmp/trusted-checkout.db";
const { app } = await buildApp();
export default app;
