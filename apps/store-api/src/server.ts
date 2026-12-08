import { buildApp } from "./build.js";

const { app, cfg } = await buildApp();
const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`store-api on http://localhost:${port} (${cfg.network}, asset ${cfg.asset})`));
