"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { revalidatePath, updateTag } from "next/cache";
import { after } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { TAGS } from "@/lib/data";
import { currentSessionId, destroySession } from "@/lib/session";
import { lockActivity, notifyPromoted, promoteWaitlist, type Promoted } from "@/lib/waitlist";
import { MASTER_LEVEL } from "@/lib/permissions";
import { ChangePasswordSchema, ProfileSchema, fieldErrors, formValues, type FormState } from "@/lib/validation";

export async function updateProfile(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = ProfileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };

  const taken = await db.user.findFirst({
    where: { email: parsed.data.email, NOT: { id: user.id } },
    select: { id: true },
  });
  if (taken) return { values, errors: { email: ["Já existe uma conta com este email."] } };

  await db.user.update({
    where: { id: user.id },
    data: parsed.data,
  });
  revalidatePath("/area", "layout");
  return { ok: true, message: "Perfil atualizado." };
}

export async function changePassword(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = ChangePasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!(await bcrypt.compare(parsed.data.currentPassword, passwordHash))) {
    return { errors: { currentPassword: ["Palavra-passe atual incorreta."] } };
  }

  const newHash = await bcrypt.hash(parsed.data.password, 12);
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { passwordHash: newHash } }),
    // Termina as sessões noutros dispositivos; esta continua aberta.
    db.session.deleteMany({ where: { userId: user.id, NOT: { id: await currentSessionId() } } }),
  ]);
  return { ok: true, message: "Palavra-passe alterada. As sessões noutros dispositivos foram terminadas." };
}

/** RGPD: o utilizador pode apagar a própria conta e todas as inscrições. */
export async function deleteAccount(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!(await bcrypt.compare(String(formData.get("password") ?? ""), passwordHash))) {
    return { errors: { password: ["Palavra-passe incorreta."] } };
  }

  if (user.role.level >= MASTER_LEVEL) {
    const masters = await db.user.count({ where: { role: { level: { gte: MASTER_LEVEL } } } });
    if (masters <= 1) return { message: "És o único Master. Promove outra pessoa antes de apagares a conta." };
  }

  await destroySession();
  // Apagar a conta apaga as inscrições: os lugares que ficam livres vão para a lista de espera.
  const promoted = await db.$transaction(async (tx) => {
    const registrations = await tx.registration.findMany({ where: { userId: user.id }, select: { activityId: true } });
    // Bloqueia sempre pela mesma ordem, para duas transações não ficarem à espera uma da outra.
    const activityIds = registrations.map((r) => r.activityId).sort();
    for (const id of activityIds) await lockActivity(tx, id);
    await tx.user.delete({ where: { id: user.id } });
    const promoted: Promoted[] = [];
    for (const id of activityIds) promoted.push(...(await promoteWaitlist(tx, id)));
    return promoted;
  });

  if (promoted.length) after(() => notifyPromoted(promoted));
  updateTag(TAGS.activities);
  redirect("/?conta=apagada");
}
