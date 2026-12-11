export const config = {
  port: Number(process.env.PORT ?? 3000),
  pgUrl: process.env.PG_URL ?? 'postgres://app:app_password@localhost:5433/polyglot',
  mongoUrl: process.env.MONGO_URL ?? 'mongodb://localhost:27018',
  mongoDb: process.env.MONGO_DB ?? 'polyglot',
  logSql: process.env.LOG_SQL !== '0',
};
