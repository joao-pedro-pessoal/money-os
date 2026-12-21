/**
 * Tries the bank preview (F38) on this computer with invented data.
 *
 * Starts a PostgreSQL of its own in a temporary folder, fills in two fictional
 * accounts and opens the site at http://localhost:3100. Every address and
 * secret is set here, so a `.env` in this folder, and the database it names,
 * are never used. Everything is thrown away on Ctrl+C.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

// Installed by EXPERIMENTAR_BANCO.cmd in a folder of its own, ignored by Git:
// a database server is not something the app depends on.
const { default: EmbeddedPostgres } = await import(pathToFileURL(join(import.meta.dirname, "../.local-checkpoints/bank-demo/node_modules/embedded-postgres/dist/index.js")).href);

const SITE_PORT = 3100;
const secret = () => randomBytes(24).toString("hex");
const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().once("error", reject);
  server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

const adminPassword = secret(), appPassword = secret(), sitePassword = secret().slice(0, 12);
const port = await freePort();
const folder = mkdtempSync(join(tmpdir(), "moneyos-bank-demo-"));
const database = new EmbeddedPostgres({
  databaseDir: join(folder, "data"),
  user: "postgres", password: adminPassword, port, persistent: false, onLog: () => {},
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
});

const adminUrl = `postgres://postgres:${adminPassword}@127.0.0.1:${port}/bank_demo`;
const env = {
  ...process.env,
  DATABASE_ADMIN_URL: adminUrl,
  DATABASE_URL: `postgres://moneyos_app:${appPassword}@127.0.0.1:${port}/bank_demo`,
  APP_DB_PASSWORD: appPassword,
  APP_SECRET: secret(), APP_EMAIL: "demo@example.test", APP_PASSWORD: sitePassword,
  ENCRYPTION_KEY: "", SYNC_SECRET: "", CRON_SECRET: "", COOKIE_SECURE: "false",
  APP_EDITION: process.argv.includes("--money") ? "money" : "full", OWNER_FULL_EDITION: "",
  BANKING_MODE: "owner", BANKING_PROVIDER: "fixture", BANKING_ENV: "test",
  BANKING_ORIGIN: `http://localhost:${SITE_PORT}`,
};
for (const key of Object.keys(env)) if (key.startsWith("VERCEL")) delete env[key];

let site;
let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  site?.kill();
  try { await database.stop(); } catch { /* it never started */ }
  try { rmSync(folder, { recursive: true, force: true }); } catch { /* still in use; it is only the temporary folder */ }
  process.exit(code);
}
process.on("SIGINT", () => void stop(0));
process.on("SIGTERM", () => void stop(0));

function script(name) {
  const done = spawnSync(process.execPath, ["--import", "tsx", `scripts/${name}`], { env, encoding: "utf8" });
  if (done.status !== 0) throw new Error(`${name}: ${done.stderr || done.stdout}`);
}

try {
  console.log("A preparar uma base de dados temporaria com dados ficticios...");
  await database.initialise();
  await database.start();
  await database.createDatabase("bank_demo");
  script("migrate.ts");
  script("app-role.ts");
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  const day = new Date(); day.setDate(day.getDate() - 5); day.setHours(12, 0, 0, 0);
  await client.query("INSERT INTO users(id) VALUES('owner') ON CONFLICT DO NOTHING");
  await client.query(`INSERT INTO accounts(id,user_id,institution,name,account_type,currency,balance) VALUES
    ('demo-eur','owner','Banco Exemplo','Conta fictícia','bank','EUR','987.50'),
    ('demo-usd','owner','Banco Exemplo','Conta fictícia em dólares','bank','USD','50.00')`);
  await client.query(`INSERT INTO transactions(id,user_id,account_id,date,amount,currency,type,description)
    VALUES('demo-shop','owner','demo-eur',$1,'-12.50','EUR','expense','Compras da semana')`, [day]);
  await client.end();

  site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(SITE_PORT), "-H", "localhost"], { env, stdio: "inherit" });
  site.on("exit", code => void stop(code ?? 0));
  console.log(`
Abra:            http://localhost:${SITE_PORT}/import/bank
Email:           demo@example.test
Palavra-passe:   ${sitePassword}

Ao entrar aparece um codigo de recuperacao. Aqui nao e preciso guarda-lo.
Mantenha esta janela aberta. Para parar e apagar tudo: Ctrl+C.
`);
} catch (error) {
  console.error("Nao foi possivel arrancar a demonstracao:", error instanceof Error ? error.message : error);
  await stop(1);
}
