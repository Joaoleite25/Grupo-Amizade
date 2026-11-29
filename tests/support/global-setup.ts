import { execSync } from "node:child_process";
import pg from "pg";

/**
 * Antes de todos os testes: se houver TEST_DATABASE_URL, cria a base de dados de teste
 * (se ainda não existir) e aplica as migrações. Sem ela, os testes de integração são saltados.
 */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.warn("\n! TEST_DATABASE_URL não definido: os testes de integração vão ser saltados.\n");
    return;
  }

  const name = new URL(url).pathname.slice(1);
  // Os testes apagam tudo entre cada caso: nunca correr contra a base de dados a sério.
  if (!name.endsWith("_test")) {
    throw new Error(`TEST_DATABASE_URL tem de apontar para uma base de dados que acabe em "_test" (é "${name}").`);
  }

  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (exists.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`);
  await client.end();

  execSync("npx prisma migrate deploy", { stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
}
