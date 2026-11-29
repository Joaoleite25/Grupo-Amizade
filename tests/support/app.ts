// Ajudas para os testes de integração: correm as server actions a sério contra
// uma base de dados de teste. Só o que depende do Next.js (sessão, cookies, cache,
// redirecionamentos) e o envio de emails são substituídos — ver os vi.mock em cada teste.
import bcrypt from "bcryptjs";
import type { CurrentUser } from "@/lib/auth";
import { ALL_PERMISSIONS, MASTER_LEVEL, type Permission } from "@/lib/permissions";
import { db } from "@/lib/db";

export const hasTestDb = !!process.env.TEST_DATABASE_URL;

/** Apaga tudo entre testes (a base de dados de teste acaba sempre em "_test"). */
export async function resetDb() {
  await db.$executeRawUnsafe(
    `TRUNCATE "Registration", "Session", "PasswordResetToken", "Activity", "User", "Role" RESTART IDENTITY CASCADE`,
  );
}

const DAY = 24 * 60 * 60 * 1000;

export async function createRole(level: number, permissions: Permission[] = []) {
  return db.role.create({ data: { name: `Nível ${level}`, level, permissions } });
}

let counter = 0;

/** Palavra-passe de todas as contas de teste. */
export const TEST_PASSWORD = "segredo123";
let hash: Promise<string> | undefined;
const passwordHash = () => (hash ??= bcrypt.hash(TEST_PASSWORD, 4)); // custo baixo: só para testes

export async function createUser({
  level = 1,
  permissions = [],
  birthDate = "2000-01-01",
}: { level?: number; permissions?: Permission[]; birthDate?: string } = {}) {
  const role = (await db.role.findUnique({ where: { level } })) ?? (await createRole(level, permissions));
  const n = ++counter;
  return db.user.create({
    data: {
      username: `pessoa${n}`,
      name: `Pessoa ${n}`,
      email: `pessoa${n}@exemplo.test`,
      birthDate: new Date(`${birthDate}T00:00:00Z`),
      passwordHash: await passwordHash(),
      roleId: role.id,
    },
    include: { role: true },
  });
}

/** O utilizador como o vê `getCurrentUser()` (o Master tem todas as permissões). */
export function asCurrentUser(user: Awaited<ReturnType<typeof createUser>>): CurrentUser {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    email: user.email,
    birthDate: user.birthDate,
    role: { id: user.role.id, name: user.role.name, level: user.role.level },
    permissions: user.role.level >= MASTER_LEVEL ? ALL_PERMISSIONS : user.role.permissions,
  };
}

/** Atividade com inscrições abertas, daqui a uma semana. */
export async function createActivity(data: { capacity?: number | null; visibility?: "INTERNAL" | "EXTERNAL"; date?: Date } = {}) {
  const now = Date.now();
  return db.activity.create({
    data: {
      title: "Caminhada",
      description: "Uma caminhada pelo rio.",
      date: data.date ?? new Date(now + 7 * DAY),
      registrationOpens: new Date(now - DAY),
      registrationEnds: new Date(now + 6 * DAY),
      capacity: data.capacity === undefined ? 10 : data.capacity,
      visibility: data.visibility ?? "EXTERNAL",
    },
  });
}

export function form(fields: Record<string, string | number>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, String(v));
  return fd;
}

/** Estado das inscrições de uma atividade, por ordem de chegada: { pessoa1: "confirmada", ... }. */
export async function registrationsOf(activityId: string) {
  const rows = await db.registration.findMany({
    where: { activityId },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { username: true } } },
  });
  return Object.fromEntries(rows.map((r) => [r.user.username, `${r.waitlisted ? "espera" : "confirmada"}:${r.participants}`]));
}

export const pause = () => new Promise((r) => setTimeout(r, 5)); // garante createdAt diferentes
