import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { toLisbonInputValue } from "@/lib/utils";
import {
  TEST_PASSWORD,
  asCurrentUser,
  createActivity,
  createUser,
  form,
  hasTestDb,
  pause,
  registrationsOf,
  resetDb,
} from "../support/app";

// ─── O que depende do Next.js é substituído; o resto (Prisma, transações, regras) é real ───

const state = vi.hoisted(() => ({
  user: null as CurrentUser | null,
  after: [] as (() => unknown)[],
  emails: [] as { to: string; subject: string }[],
}));

vi.mock("next/cache", () => ({ updateTag: vi.fn(), revalidatePath: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void state.after.push(fn) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/session", () => ({ destroySession: vi.fn(), currentSessionId: async () => "" }));
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendEmailSafely: async (mail: { to: string; subject: string }) => void state.emails.push({ to: mail.to, subject: mail.subject }),
}));
vi.mock("@/lib/auth", () => {
  class ForbiddenError extends Error {
    constructor() {
      super("Não tens permissão para fazer isto.");
    }
  }
  const can = (u: CurrentUser | null, p: string) => !!u && u.permissions.includes(p as never);
  return {
    ForbiddenError,
    can,
    getCurrentUser: async () => state.user,
    requireUser: async () => {
      if (!state.user) throw new Error("REDIRECT /entrar");
      return state.user;
    },
    assertPermission: async (p: string) => {
      if (!can(state.user, p)) throw new ForbiddenError();
      return state.user!;
    },
  };
});

const { saveRegistration, cancelRegistration } = await import("@/app/actions/registrations");
const { deleteAccount } = await import("@/app/actions/account");
const { saveActivity, changeUserBirthDate } = await import("@/app/actions/admin");

// ─── Ajudas ──────────────────────────────────────────────────────────

type User = Awaited<ReturnType<typeof createUser>>;

/** Inscreve `user` (ou altera a inscrição) como se tivesse enviado o formulário. */
async function register(user: User, activityId: string, participants = 1, extra: Record<string, string> = {}) {
  state.user = asCurrentUser(user);
  const result = await saveRegistration(undefined, form({ activityId, participants, ...extra }));
  await pause();
  return result;
}

async function cancel(user: User, activityId: string) {
  state.user = asCurrentUser(user);
  await cancelRegistration(form({ activityId }));
}

/** Corre o que as actions deixaram para depois da resposta (os emails). */
async function flushAfter() {
  const queued = state.after.splice(0);
  for (const fn of queued) await fn();
}

const emailsTo = (user: User) => state.emails.filter((e) => e.to === user.email).map((e) => e.subject);
/** Emails "Saíste da lista de espera" recebidos por `user`. */
const promotedEmailsTo = (user: User) => emailsTo(user).filter((s) => s.startsWith("Saíste da lista de espera"));

describe.skipIf(!hasTestDb)("inscrições, vagas e lista de espera", () => {
  beforeEach(async () => {
    await resetDb();
    state.user = null;
    state.after = [];
    state.emails = [];
  });

  it("confirma a inscrição quando há vagas e envia o email", async () => {
    const ana = await createUser();
    const activity = await createActivity({ capacity: 5 });

    const result = await register(ana, activity.id, 2);
    await flushAfter();

    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("confirmada") });
    expect(await registrationsOf(activity.id)).toEqual({ [ana.username]: "confirmada:2" });
    expect(emailsTo(ana)).toHaveLength(1);
  });

  it("sem vagas, a inscrição fica em lista de espera com a posição", async () => {
    const [ana, rui] = [await createUser(), await createUser()];
    const activity = await createActivity({ capacity: 2 });

    await register(ana, activity.id, 2);
    const result = await register(rui, activity.id, 1);

    expect(result?.message).toContain("lista de espera (posição 1)");
    expect(await registrationsOf(activity.id)).toEqual({ [ana.username]: "confirmada:2", [rui.username]: "espera:1" });
  });

  it("ninguém passa à frente da fila, mesmo que caiba", async () => {
    const [ana, rui, eva] = [await createUser(), await createUser(), await createUser()];
    const activity = await createActivity({ capacity: 3 });

    await register(ana, activity.id, 2); // sobra 1 lugar
    await register(rui, activity.id, 2); // não cabe: fila
    await register(eva, activity.id, 1); // cabia, mas o Rui chegou primeiro

    expect(await registrationsOf(activity.id)).toEqual({
      [ana.username]: "confirmada:2",
      [rui.username]: "espera:2",
      [eva.username]: "espera:1",
    });
  });

  it("ao cancelar, confirma a fila por ordem e pára no primeiro que não cabe", async () => {
    const [ana, rui, eva, ze] = [await createUser(), await createUser(), await createUser(), await createUser()];
    const activity = await createActivity({ capacity: 3 });

    await register(ana, activity.id, 2);
    await register(rui, activity.id, 1); // cheio
    await register(eva, activity.id, 3); // fila 1
    await register(ze, activity.id, 1); // fila 2

    await cancel(rui, activity.id); // fica 1 lugar: a Eva (3) não cabe, e o Zé não lhe passa à frente
    expect(await registrationsOf(activity.id)).toEqual({
      [ana.username]: "confirmada:2",
      [eva.username]: "espera:3",
      [ze.username]: "espera:1",
    });

    await cancel(ana, activity.id); // ficam 3 lugares: entra a Eva; o Zé já não cabe
    await flushAfter();
    expect(await registrationsOf(activity.id)).toEqual({ [eva.username]: "confirmada:3", [ze.username]: "espera:1" });
    expect(promotedEmailsTo(eva)).toHaveLength(1);
    expect(promotedEmailsTo(ze)).toHaveLength(0);
  });

  it("reduzir o número de pessoas liberta lugares para a fila", async () => {
    const [ana, rui] = [await createUser(), await createUser()];
    const activity = await createActivity({ capacity: 3 });

    await register(ana, activity.id, 3);
    await register(rui, activity.id, 1);
    const result = await register(ana, activity.id, 2);

    expect(result?.message).toBe("Inscrição atualizada.");
    expect(await registrationsOf(activity.id)).toEqual({ [ana.username]: "confirmada:2", [rui.username]: "confirmada:1" });
  });

  it("não deixa aumentar uma inscrição confirmada para além das vagas", async () => {
    const [ana, rui] = [await createUser(), await createUser()];
    const activity = await createActivity({ capacity: 3 });

    await register(ana, activity.id, 2);
    await register(rui, activity.id, 1);
    const result = await register(ana, activity.id, 3);

    expect(result?.message).toContain("Só há lugar para 2 pessoas");
    expect(await registrationsOf(activity.id)).toEqual({ [ana.username]: "confirmada:2", [rui.username]: "confirmada:1" });
  });

  it("com inscrições em simultâneo, o limite nunca é ultrapassado", async () => {
    // Sem o bloqueio (SELECT ... FOR UPDATE), várias pessoas veem a mesma vaga livre ao
    // mesmo tempo e ficam todas confirmadas. Várias rondas para a corrida acontecer de certeza.
    const users = [];
    for (let i = 0; i < 20; i++) users.push(await createUser());

    for (let round = 0; round < 5; round++) {
      const activity = await createActivity({ capacity: 2 });
      await Promise.all(
        users.map((u) => {
          state.user = asCurrentUser(u); // cada chamada lê o utilizador logo ao começar
          return saveRegistration(undefined, form({ activityId: activity.id, participants: 1 }));
        }),
      );

      const rows = await db.registration.findMany({ where: { activityId: activity.id } });
      expect(rows).toHaveLength(20);
      expect(rows.filter((r) => !r.waitlisted)).toHaveLength(2);
    }
  }, 30_000);

  it("menores de 16 anos precisam da autorização do encarregado", async () => {
    const activity = await createActivity({ capacity: null });
    const tenYearsBefore = new Date(activity.date);
    tenYearsBefore.setUTCFullYear(tenYearsBefore.getUTCFullYear() - 10);
    const kid = await createUser({ birthDate: tenYearsBefore.toISOString().slice(0, 10) });

    const refused = await register(kid, activity.id);
    expect(refused?.errors?.guardianName).toBeDefined();
    expect(await registrationsOf(activity.id)).toEqual({});

    const ok = await register(kid, activity.id, 1, {
      guardianName: "Maria Silva",
      guardianPhone: "912 345 678",
      guardianConsent: "on",
    });
    expect(ok?.ok).toBe(true);
    const saved = await db.registration.findFirstOrThrow({ where: { activityId: activity.id } });
    expect(saved).toMatchObject({ guardianName: "Maria Silva", guardianPhone: "912345678" });
    expect(saved.guardianConsentAt).toBeInstanceOf(Date);
  });

  it("atividades internas só para quem tem permissão", async () => {
    const activity = await createActivity({ visibility: "INTERNAL" });
    const user = await createUser({ level: 1 });
    const staff = await createUser({ level: 2, permissions: ["INTERNAL_ACTIVITIES"] });

    expect((await register(user, activity.id))?.message).toBe("Esta atividade é só para membros do grupo.");
    expect((await register(staff, activity.id))?.ok).toBe(true);
  });

  it("recusa inscrições fora do prazo", async () => {
    const ana = await createUser();
    const activity = await createActivity();
    await db.activity.update({ where: { id: activity.id }, data: { registrationEnds: new Date(Date.now() - 1000) } });

    expect((await register(ana, activity.id))?.message).toBe("As inscrições já fecharam.");
  });

  it("apagar a conta liberta os lugares para a lista de espera", async () => {
    const [ana, rui] = [await createUser(), await createUser()];
    const activity = await createActivity({ capacity: 2 });
    await register(ana, activity.id, 2);
    await register(rui, activity.id, 1);

    state.user = asCurrentUser(ana);
    await expect(deleteAccount(undefined, form({ password: TEST_PASSWORD }))).rejects.toThrow("REDIRECT /?conta=apagada");
    await flushAfter();

    expect(await db.user.findUnique({ where: { id: ana.id } })).toBeNull();
    expect(await registrationsOf(activity.id)).toEqual({ [rui.username]: "confirmada:1" });
    expect(promotedEmailsTo(rui)).toHaveLength(1);
  });

  it("apagar a conta exige a palavra-passe", async () => {
    const ana = await createUser();
    state.user = asCurrentUser(ana);

    const result = await deleteAccount(undefined, form({ password: "errada123" }));
    expect(result?.errors?.password).toEqual(["Palavra-passe incorreta."]);
    expect(await db.user.findUnique({ where: { id: ana.id } })).not.toBeNull();
  });
});

describe.skipIf(!hasTestDb)("gestão de atividades e utilizadores", () => {
  beforeEach(async () => {
    await resetDb();
    state.after = [];
    state.emails = [];
  });

  /** Formulário de edição de uma atividade, com um novo limite. */
  function activityForm(activity: Awaited<ReturnType<typeof createActivity>>, capacity: number) {
    return form({
      id: activity.id,
      title: activity.title,
      description: activity.description,
      date: toLisbonInputValue(activity.date),
      registrationOpens: toLisbonInputValue(activity.registrationOpens),
      registrationEnds: toLisbonInputValue(activity.registrationEnds),
      limited: "yes",
      capacity,
      visibility: activity.visibility,
      link: "",
    });
  }

  it("aumentar o limite confirma quem está na lista de espera", async () => {
    const [ana, rui] = [await createUser(), await createUser()];
    const admin = await createUser({ level: 3, permissions: ["MANAGE_ACTIVITIES"] });
    const activity = await createActivity({ capacity: 1 });
    await register(ana, activity.id);
    await register(rui, activity.id);

    state.user = asCurrentUser(admin);
    const result = await saveActivity(undefined, activityForm(activity, 2));
    await flushAfter();

    expect(result?.ok).toBe(true);
    expect(await registrationsOf(activity.id)).toEqual({ [ana.username]: "confirmada:1", [rui.username]: "confirmada:1" });
    expect(promotedEmailsTo(rui)).toHaveLength(1);
  });

  it("o limite não pode ficar abaixo das pessoas já confirmadas", async () => {
    const ana = await createUser();
    const admin = await createUser({ level: 3, permissions: ["MANAGE_ACTIVITIES"] });
    const activity = await createActivity({ capacity: 5 });
    await register(ana, activity.id, 3);

    state.user = asCurrentUser(admin);
    const result = await saveActivity(undefined, activityForm(activity, 2));

    expect(result?.errors?.capacity?.[0]).toContain("Já há 3 pessoas inscritas");
    expect((await db.activity.findUniqueOrThrow({ where: { id: activity.id } })).capacity).toBe(5);
  });

  it("sem permissão, não se pode editar atividades", async () => {
    const user = await createUser();
    const activity = await createActivity({ capacity: 5 });

    state.user = asCurrentUser(user);
    expect((await saveActivity(undefined, activityForm(activity, 50)))?.message).toBe("Não tens permissão para fazer isto.");
  });

  it("a direção corrige a data de nascimento só de quem está abaixo", async () => {
    const direcao = await createUser({ level: 3, permissions: ["MANAGE_USERS"] });
    const colega = await createUser({ level: 3 });
    const jovem = await createUser({ level: 1, birthDate: "2013-09-15" });
    state.user = asCurrentUser(direcao);
    const change = (u: User, birthDate: string) => changeUserBirthDate(undefined, form({ userId: u.id, birthDate }));

    expect((await change(jovem, "2012-09-15"))?.ok).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: jovem.id } })).birthDate.toISOString()).toBe("2012-09-15T00:00:00.000Z");

    expect((await change(colega, "1990-01-01"))?.message).toBe("Só podes gerir utilizadores abaixo do teu nível.");
    expect((await change(direcao, "1990-01-01"))?.message).toBe("Não podes alterar a tua própria data de nascimento.");
    expect((await change(jovem, "2999-01-01"))?.message).toBe("Data de nascimento inválida.");
  });
});
