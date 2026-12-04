import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { pool } from "../config/db.js";
import { DEMO_USERS, resolverContaSemente } from "./contasSemente.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, "migrations");

async function ensureMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename    VARCHAR(255) PRIMARY KEY,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

async function getAppliedMigrations(client) {
  const { rows } = await client.query("SELECT filename FROM schema_migrations");
  return new Set(rows.map((r) => r.filename));
}

async function seedDemoUsers(client) {
  const habilitado = (process.env.SEED_DEMO_USERS ?? "true") !== "false";
  if (!habilitado) {
    console.log("SEED_DEMO_USERS=false — pulando criação dos usuários de demonstração.");
    return;
  }
  const producao = process.env.NODE_ENV === "production";

  for (const conta of DEMO_USERS) {
    const { email, senha, usaSenhaPadrao } = resolverContaSemente(conta);

    const { rows } = await client.query("SELECT id, password_hash FROM users WHERE email = $1", [email]);
    if (rows.length > 0) {
      if (producao && rows[0].password_hash && (await bcrypt.compare(conta.defaultPassword, rows[0].password_hash))) {
        console.warn(
          `ATENÇÃO: a conta ${email} ainda usa a senha padrão de demonstração e o login dela ` +
            `está BLOQUEADO. Redefina com: node src/db/redefinir-senha.js ${email}`
        );
      }
      continue;
    }

    if (producao && usaSenhaPadrao) {
      console.warn(
        `Conta semente ${email} NÃO criada: em produção é preciso definir ` +
          `SEED_${conta.envPrefix}_PASSWORD com uma senha forte (a padrão é pública no repositório).`
      );
      continue;
    }

    const hash = await bcrypt.hash(senha, 10);
    await client.query(
      `INSERT INTO users (nome, email, password_hash, role, senha_de_terceiro)
       VALUES ($1, $2, $3, $4, true)`,
      [conta.nome, email, hash, conta.role]
    );
    console.log(`Usuário semente criado: ${email} (${conta.role})`);
  }

  await vincularDemoAUeps(client);
}

/* Com o isolamento por UEP no backend (Sprint 4), uma conta sem UEP não vê
   dado de setor nenhum. Para as contas de demonstração continuarem úteis:
   - o Professor demo recebe todas as UEPs, se ainda não tiver nenhuma;
   - Técnico/Estagiário/Aluno demo entram na equipe do Professor demo, na
     primeira UEP (por nome), se ainda estiverem sem UEP e sem professor.
   Só mexe em conta "solta": o que a Diretoria/Professor já configurou fica. */
async function vincularDemoAUeps(client) {
  const emailDe = (prefixo) =>
    process.env[`SEED_${prefixo}_EMAIL`] || DEMO_USERS.find((u) => u.envPrefix === prefixo).defaultEmail;

  const { rows: prof } = await client.query(
    "SELECT id FROM users WHERE email = $1 AND role = 'PROFESSOR'",
    [emailDe("PROFESSOR")]
  );
  if (prof.length === 0) return;
  const professorId = prof[0].id;

  const { rowCount: concedidas } = await client.query(
    `INSERT INTO professor_ueps (professor_id, uep_id)
     SELECT $1, u.id FROM ueps u
     WHERE NOT EXISTS (SELECT 1 FROM professor_ueps WHERE professor_id = $1)
     ON CONFLICT DO NOTHING`,
    [professorId]
  );
  if (concedidas > 0) console.log(`Professor demo: ${concedidas} UEP(s) concedida(s).`);

  const { rows: primeira } = await client.query(
    `SELECT pu.uep_id FROM professor_ueps pu JOIN ueps u ON u.id = pu.uep_id
     WHERE pu.professor_id = $1 ORDER BY u.nome LIMIT 1`,
    [professorId]
  );
  if (primeira.length === 0) return;

  const emailsEquipe = ["TECNICO", "ESTAGIARIO", "ALUNO"].map(emailDe);
  const { rowCount: vinculados } = await client.query(
    `UPDATE users SET professor_id = $1, uep_id = $2, updated_at = now()
     WHERE email = ANY($3::text[]) AND uep_id IS NULL AND professor_id IS NULL
       AND role IN ('TECNICO', 'ESTAGIARIO', 'ALUNO')`,
    [professorId, primeira[0].uep_id, emailsEquipe]
  );
  if (vinculados > 0) console.log(`Equipe demo: ${vinculados} conta(s) vinculada(s) ao Professor demo.`);
}

async function run() {
  const client = await pool.connect();
  try {
    await ensureMigrationsTable(client);
    const applied = await getAppliedMigrations(client);

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`Já aplicada: ${file}`);
        continue;
      }
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf-8");
      console.log(`Aplicando: ${file}`);
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }

    await seedDemoUsers(client);
    console.log("Migrações concluídas com sucesso.");
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error("Falha ao rodar migrações:", err);
  process.exit(1);
});
