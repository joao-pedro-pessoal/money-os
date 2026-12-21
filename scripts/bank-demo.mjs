/**
 * Tries the bank preview (F38) on this computer with invented data.
 *
 * Starts a PostgreSQL of its own in a temporary folder, fills in two fictional
 * accounts and opens the site at http://localhost:3100. Every address and
 * secret is set here, so a `.env` in this folder, and the database it names,
 * are never used. Everything is thrown away on Ctrl+C.
 *
 * With `--sandbox <file.pem>` the banks are the test ones of Enable Banking. The
 * file is the key its site downloads for a Sandbox application, named after the
 * application's id. Only its location is passed on; this script never opens it.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { closeSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, relative, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

// Installed by EXPERIMENTAR_BANCO.cmd in a folder of its own, ignored by Git:
// a database server is not something the app depends on.
const { default: EmbeddedPostgres } = await import(pathToFileURL(join(import.meta.dirname, "../.local-checkpoints/bank-demo/node_modules/embedded-postgres/dist/index.js")).href);

const SITE_PORT = 3100;
const SITE_LOG = join(import.meta.dirname, "../.local-checkpoints/bank-demo/site.log");

function sandboxSettings() {
  const at = process.argv.indexOf("--sandbox");
  if (at < 0) return { BANKING_PROVIDER: "fixture", BANKING_ENV: "test", ENABLE_BANKING_APP_ID: "", ENABLE_BANKING_PRIVATE_KEY_PATH: "" };
  let file;
  try { file = realpathSync((process.argv[at + 1] ?? "").trim().replace(/^"|"$/g, "")); } catch { return "Nao encontrei o ficheiro .pem indicado."; }
  const id = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(basename(file))?.[0];
  if (!file.toLowerCase().endsWith(".pem") || !id) return "O ficheiro tem de ser o .pem descarregado do Enable Banking, com o nome original.";
  const inside = relative(realpathSync(process.cwd()), file);
  if (!inside.startsWith("..") && !isAbsolute(inside)) return "Tire o ficheiro .pem de dentro da pasta do Money OS e tente de novo.";
  return { BANKING_PROVIDER: "enable_banking", BANKING_ENV: "sandbox", ENABLE_BANKING_APP_ID: id, ENABLE_BANKING_PRIVATE_KEY_PATH: file };
}
const banking = sandboxSettings();
if (typeof banking === "string") { console.error(banking); process.exit(1); }
const secret = () => randomBytes(24).toString("hex");
const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().once("error", reject);
  server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

const adminPassword = secret(), appPassword = secret(), sitePassword = `teste-${randomInt(100_000, 1_000_000)}`; // Typed by hand, for invented data on this computer only.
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
  BANKING_MODE: "owner", ...banking,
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
  // Another copy left open would answer here with its own password.
  await new Promise((resolve, reject) => {
    const probe = createServer().once("error", () => reject(new Error(`a porta ${SITE_PORT} ja esta a ser usada. Feche a outra janela do Money OS e tente de novo.`)));
    probe.listen(SITE_PORT, "localhost", () => probe.close(resolve));
  });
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

  // The site writes to a file, not to this window: on Windows, selecting text in
  // a window holds up whatever is printing to it, and the site would stop answering.
  const log = openSync(SITE_LOG, "w");
  site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(SITE_PORT), "-H", "localhost"], { env, stdio: ["ignore", log, log] });
  closeSync(log);
  site.on("exit", (code, signal) => {
    if (stopping) return;
    console.error(`\nO site parou sozinho (${signal ?? code}). Ultimas linhas de ${SITE_LOG}:\n`);
    console.error(readFileSync(SITE_LOG, "utf8").split("\n").slice(-25).join("\n"));
    void stop(1);
  });

  console.log("A preparar o site. A primeira vez pode demorar alguns minutos; nao feche esta janela.");
  // Each page is built when first asked for, so ask here before inviting anyone.
  const started = Date.now();
  for (const page of ["/login", "/import/bank"]) {
    for (;;) {
      if (stopping) break;
      try {
        const answer = await fetch(`http://localhost:${SITE_PORT}${page}`, { redirect: "manual", signal: AbortSignal.timeout(180_000) });
        if (answer.status < 500) break;
      } catch { /* not listening yet */ }
      if (Date.now() - started > 10 * 60_000) throw new Error(`o site nao respondeu em 10 minutos. Registo: ${SITE_LOG}`);
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  if (!stopping) {
    const address = `http://localhost:${SITE_PORT}/import/bank`;
    console.log(`
PRONTO. O navegador vai abrir. Se nao abrir, escreva la este endereco:

Endereco:        ${address}
Email:           demo@example.test
Palavra-passe:   ${sitePassword}

Ao entrar aparece um codigo de recuperacao. Aqui nao e preciso guarda-lo.
Mantenha esta janela aberta. Para parar e apagar tudo: Ctrl+C.
`);
    if (process.platform === "win32") spawn("explorer.exe", [address], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  }
} catch (error) {
  console.error("Nao foi possivel arrancar a demonstracao:", error instanceof Error ? error.message : error);
  await stop(1);
}
