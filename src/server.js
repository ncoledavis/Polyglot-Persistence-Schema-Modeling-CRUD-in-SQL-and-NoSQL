import { createApp } from './app.js';
import { config } from './config.js';
import { closePg, initSchema } from './db/pg.js';
import { closeMongo, getProjectsCollection } from './db/mongo.js';

await initSchema();
await getProjectsCollection(); // fail fast if either database is down

const server = createApp().listen(config.port, () => {
  console.log(`Listening on http://localhost:${config.port}`);
});

async function shutdown() {
  server.close();
  await Promise.allSettled([closePg(), closeMongo()]);
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
