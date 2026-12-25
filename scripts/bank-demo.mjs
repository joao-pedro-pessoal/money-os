/**
 * Tries the bank preview (F38) on this computer with invented data.
 *
 * Starts a PostgreSQL of its own, fills in two fictional accounts and opens the
 * site at http://localhost:3100. Every address and secret is set here, so a
 * `.env` in this folder, and the database it names, are never used. Everything
 * is thrown away on Ctrl+C.
 *
 * With `--sandbox [file.pem]` the banks are the test ones of Enable Banking. The
 * file is the key its site downloads for a Sandbox application, named after the
 * application's id. Only its location is passed on; this script never opens it.
 * Here the database, its passwords, the key's location and the sealed bank
 * connections stay in `.local-checkpoints/bank-demo/guardado`, because a
 * connection that reads on opening means nothing if closing forgets it.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, relative, isAbsolute } from "node:path";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import pg from "pg";

// Installed by EXPERIMENTAR_BANCO.cmd in a folder of its own, ignored by Git:
// a database server is not something the app depends on.
const HOME = join(import.meta.dirname, "../.local-checkpoints/bank-demo");
const { default: EmbeddedPostgres } = await import(pathToFileURL(join(HOME, "node_modules/embedded-postgres/dist/index.js")).href);
const { pg_ctl } = await import(pathToFileURL(join(HOME, `node_modules/@embedded-postgres/${{ win32: "windows", darwin: "darwin", linux: "linux" }[process.platform]}-${process.arch}/dist/index.js`)).href);
// Importing it ends the process at once on these. `stop` below closes things first.
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"];
for (const signal of SIGNALS) process.removeAllListeners(signal);

const SITE_PORT = 3100;
const SITE_LOG = join(HOME, "site.log"), DATABASE_LOG = join(HOME, "base.log");

const sandboxAt = process.argv.indexOf("--sandbox");
const KEPT = join(HOME, "guardado"), SETTINGS = join(KEPT, "definicoes.json");
/** Raised when what an earlier version left can no longer be opened: its database had other migrations. */
const VERSION = 2;
/** Written once everything is in place, so a first run cut short starts over. */
const found = (() => { try { return sandboxAt < 0 ? null : JSON.parse(readFileSync(SETTINGS, "utf8")); } catch { return null; } })();
const kept = found?.version === VERSION ? found : null;

async function sandboxSettings() {
  if (sandboxAt < 0) return { BANKING_PROVIDER: "fixture", BANKING_ENV: "test", ENABLE_BANKING_APP_ID: "", ENABLE_BANKING_PRIVATE_KEY_PATH: "", BANKING_STORE_PATH: "" };
  let given = process.argv[sandboxAt + 1] || (found && existsSync(found.keyPath) ? found.keyPath : "");
  if (!given) {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    given = await ask.question("Arraste para aqui o ficheiro .pem e carregue em Enter: ");
    ask.close();
  }
  let file;
  try { file = realpathSync(given.trim().replace(/^"|"$/g, "")); } catch { return "Nao encontrei o ficheiro .pem indicado."; }
  const id = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(basename(file))?.[0];
  if (!file.toLowerCase().endsWith(".pem") || !id) return "O ficheiro tem de ser o .pem descarregado do Enable Banking, com o nome original.";
  const inside = relative(realpathSync(process.cwd()), file);
  if (!inside.startsWith("..") && !isAbsolute(inside)) return "Tire o ficheiro .pem de dentro da pasta do Money OS e tente de novo.";
  return { BANKING_PROVIDER: "enable_banking", BANKING_ENV: "sandbox", ENABLE_BANKING_APP_ID: id, ENABLE_BANKING_PRIVATE_KEY_PATH: file, BANKING_STORE_PATH: join(KEPT, "ligacoes") };
}
const banking = await sandboxSettings();
if (typeof banking === "string") { console.error(banking); process.exit(1); }
const secret = () => randomBytes(24).toString("hex");
const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().once("error", reject);
  server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

const { adminPassword, appPassword, appSecret, sitePassword } = kept
  ?? { adminPassword: secret(), appPassword: secret(), appSecret: secret(), sitePassword: `teste-${randomInt(100_000, 1_000_000)}` }; // Typed by hand, for invented data on this computer only.
const port = await freePort();
const folder = sandboxAt < 0 ? mkdtempSync(join(tmpdir(), "moneyos-bank-demo-")) : KEPT;
const databaseDir = join(folder, "dados"), databaseLock = join(databaseDir, "postmaster.pid");
const database = new EmbeddedPostgres({
  databaseDir,
  user: "postgres", password: adminPassword, port, persistent: true, onLog: () => {},
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});

const adminUrl = `postgres://postgres:${adminPassword}@127.0.0.1:${port}/bank_demo`;
const env = {
  ...process.env,
  DATABASE_ADMIN_URL: adminUrl,
  DATABASE_URL: `postgres://moneyos_app:${appPassword}@127.0.0.1:${port}/bank_demo`,
  APP_DB_PASSWORD: appPassword,
  APP_SECRET: appSecret, APP_EMAIL: "demo@example.test", APP_PASSWORD: sitePassword,
  ENCRYPTION_KEY: "", SYNC_SECRET: "", CRON_SECRET: "", COOKIE_SECURE: "false",
  APP_EDITION: process.argv.includes("--money") ? "money" : "full", OWNER_FULL_EDITION: "",
  BANKING_MODE: "owner", ...banking,
  BANKING_ORIGIN: `http://localhost:${SITE_PORT}`,
};
for (const key of Object.keys(env)) if (key.startsWith("VERCEL")) delete env[key];

/**
 * Closing the window on Windows ends every program that shares its console, and
 * PostgreSQL would be cut off mid-write. `windowsHide` gives it a hidden console
 * of its own, so it is still there for `closeDatabase` to close properly.
 */
const control = (...args) => spawnSync(pg_ctl, [...args, "-D", databaseDir, "-w"], { stdio: "ignore", windowsHide: true }).status === 0;
const openDatabase = () => control("start", "-t", "60", "-l", DATABASE_LOG, "-o", `-p ${port} -c listen_addresses=127.0.0.1`);
/** Lets PostgreSQL finish writing and close. Also ends one left running by a copy that was killed. */
function closeDatabase() {
  if (existsSync(databaseLock) && !control("stop", "-m", "fast", "-t", "20")) control("stop", "-m", "immediate", "-t", "5");
}

let site;
/** Not until the site's port is free: the saved database may belong to a copy already open. */
let ours = false;
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  site?.kill();
  if (ours) closeDatabase();
  if (sandboxAt < 0) try { rmSync(folder, { recursive: true, force: true }); } catch { /* still in use; it is only the temporary folder */ }
  process.exit(code);
}
for (const signal of SIGNALS) process.on(signal, () => stop(0));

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
  console.log(kept ? "A abrir a base de dados de teste da ultima vez..." : "A preparar uma base de dados separada, com dados ficticios...");
  ours = true;
  closeDatabase();
  if (found && !kept) {
    // Set aside, not deleted: it may be the only copy of what was tried.
    const aside = `${KEPT}-antes-${Date.now()}`;
    renameSync(KEPT, aside);
    console.log(`Esta versao comeca de novo. Os dados de teste anteriores ficaram em ${aside}`);
  }
  if (!kept) {
    rmSync(databaseDir, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    await database.initialise();
  }
  if (!openDatabase()) throw new Error(`a base de dados de teste nao arrancou. Registo: ${DATABASE_LOG}`);
  if (!kept) {
    const client = new pg.Client({ connectionString: adminUrl.replace(/bank_demo$/, "postgres") });
    await client.connect();
    await client.query("CREATE DATABASE bank_demo");
    await client.end();
  }
  script("migrate.ts");
  script("app-role.ts");
  if (!kept) {
    script("seed.ts");
    const client = new pg.Client({ connectionString: adminUrl });
    await client.connect();
    const daysAgo = days => { const day = new Date(); day.setDate(day.getDate() - days); day.setHours(12, 0, 0, 0); return day; };
    await client.query("INSERT INTO users(id) VALUES('owner') ON CONFLICT DO NOTHING");
    await client.query(`INSERT INTO accounts(id,user_id,institution,name,account_type,currency,balance) VALUES
      ('demo-eur','owner','Banco Exemplo','Conta fictícia','bank','EUR','987.50'),
      ('demo-usd','owner','Banco Exemplo','Conta fictícia em dólares','bank','USD','50.00')`);
    await client.query(`INSERT INTO transactions(id,user_id,account_id,date,amount,currency,type,description)
      VALUES('demo-shop','owner','demo-eur',$1,'-12.50','EUR','expense','Compras da semana')`, [daysAgo(8)]);
    // Filed before, so the same names come in with their category already chosen.
    for (const [description, amount, category] of [["CAFE FICTICIO", "-3.40", "Restaurants"], ["COMBUSTIVEL FICTICIO", "-38.00", "Fuel"], ["ORDENADO FICTICIO", "1200.00", "Salary"]]) {
      await client.query(`INSERT INTO transactions(id,user_id,account_id,date,amount,currency,type,description,category_id)
        SELECT $1,'owner','demo-eur',$2,$3::numeric,'EUR',kind::transaction_type,$4,id FROM categories WHERE name = $5`, [`demo-${category.toLowerCase()}`, daysAgo(45), amount, description, category]);
    }
    await client.end();
  }
  if (sandboxAt >= 0) writeFileSync(SETTINGS, JSON.stringify({ version: VERSION, adminPassword, appPassword, appSecret, sitePassword, keyPath: banking.ENABLE_BANKING_PRIVATE_KEY_PATH }), { mode: 0o600 });

  // The site writes to a file, not to this window: on Windows, selecting text in
  // a window holds up whatever is printing to it, and the site would stop answering.
  const log = openSync(SITE_LOG, "w");
  site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(SITE_PORT), "-H", "localhost"], { env, stdio: ["ignore", log, log] });
  closeSync(log);
  site.on("exit", (code, signal) => {
    if (stopping) return;
    console.error(`\nO site parou sozinho (${signal ?? code}). Ultimas linhas de ${SITE_LOG}:\n`);
    console.error(readFileSync(SITE_LOG, "utf8").split("\n").slice(-25).join("\n"));
    stop(1);
  });

  console.log("A preparar o site. A primeira vez pode demorar alguns minutos; nao feche esta janela.");
  // Each page is built when first asked for, so ask here before inviting anyone.
  const started = Date.now();
  for (const page of ["/login", "/import/bank", "/import/bank/connect"]) {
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
    const address = `http://localhost:${SITE_PORT}${kept ? "/" : "/import/bank"}`;
    console.log(`
PRONTO. O navegador vai abrir. Se nao abrir, escreva la este endereco:

Endereco:        ${address}
Email:           demo@example.test
Palavra-passe:   ${sitePassword}

${kept ? "" : "Ao entrar aparece um codigo de recuperacao. Aqui nao e preciso guarda-lo.\n"}Mantenha esta janela aberta. ${sandboxAt < 0 ? "Para parar e apagar tudo: Ctrl+C." : "Para parar: Ctrl+C.\nOs dados de teste e a ligacao ao banco de teste ficam guardados para a proxima vez."}
`);
    if (process.platform === "win32") spawn("explorer.exe", [address], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  }
} catch (error) {
  console.error("Nao foi possivel arrancar a demonstracao:", error instanceof Error ? error.message : error);
  stop(1);
}
