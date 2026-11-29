import { describe, expect, it } from "vitest";
import {
  ActivitySchema,
  BirthDateSchema,
  GuardianSchema,
  ParticipantsSchema,
  RegisterSchema,
  fieldErrors,
} from "@/lib/validation";

const register = {
  username: "  Ana.Silva ",
  name: "Ana Silva",
  email: "Ana@Exemplo.PT",
  birthDate: "2005-04-10",
  password: "segredo123",
  confirmPassword: "segredo123",
  consent: "on",
};

describe("registo", () => {
  it("aceita dados válidos e normaliza utilizador e email", () => {
    const r = RegisterSchema.parse(register);
    expect(r.username).toBe("ana.silva");
    expect(r.email).toBe("ana@exemplo.pt");
  });

  it("exige letras e números na palavra-passe", () => {
    const r = RegisterSchema.safeParse({ ...register, password: "12345678", confirmPassword: "12345678" });
    expect(r.success).toBe(false);
  });

  it("as palavras-passe têm de coincidir", () => {
    const r = RegisterSchema.safeParse({ ...register, confirmPassword: "outra123" });
    expect(!r.success && fieldErrors(r.error).confirmPassword).toEqual(["As palavras-passe não coincidem."]);
  });

  it("exige o consentimento da política de privacidade", () => {
    expect(RegisterSchema.safeParse({ ...register, consent: undefined }).success).toBe(false);
  });

  it("recusa caracteres estranhos no nome de utilizador", () => {
    expect(RegisterSchema.safeParse({ ...register, username: "ana silva" }).success).toBe(false);
  });
});

describe("data de nascimento", () => {
  it("aceita uma data no passado", () => {
    expect(BirthDateSchema.safeParse("2013-09-15").success).toBe(true);
  });

  it.each(["2999-01-01", "1899-12-31", "15/09/2013", ""])("recusa '%s'", (v) => {
    expect(BirthDateSchema.safeParse(v).success).toBe(false);
  });
});

describe("encarregado de educação", () => {
  const guardian = { guardianName: "Maria Silva", guardianPhone: "912 345-678", guardianConsent: "on" };

  it("limpa espaços e hífenes do telemóvel", () => {
    expect(GuardianSchema.parse(guardian).guardianPhone).toBe("912345678");
  });

  it("aceita indicativo internacional", () => {
    expect(GuardianSchema.safeParse({ ...guardian, guardianPhone: "+351 912 345 678" }).success).toBe(true);
  });

  it("exige a autorização", () => {
    expect(GuardianSchema.safeParse({ ...guardian, guardianConsent: undefined }).success).toBe(false);
  });

  it("recusa telemóveis curtos", () => {
    expect(GuardianSchema.safeParse({ ...guardian, guardianPhone: "1234" }).success).toBe(false);
  });
});

describe("número de pessoas", () => {
  it("converte o texto do formulário", () => {
    expect(ParticipantsSchema.parse("3")).toBe(3);
  });

  it.each(["0", "21", "1.5", "abc"])("recusa '%s'", (v) => {
    expect(ParticipantsSchema.safeParse(v).success).toBe(false);
  });
});

describe("atividade", () => {
  const activity = {
    title: "Caminhada",
    description: "Uma caminhada pelo rio.",
    date: "2026-12-03T09:00",
    registrationOpens: "2026-11-18T10:00",
    registrationEnds: "2026-12-01T10:00",
    limited: "yes",
    capacity: "40",
    visibility: "EXTERNAL",
    link: "",
  };

  it("aceita uma atividade com limite", () => {
    const a = ActivitySchema.parse(activity);
    expect(a.link).toBeUndefined();
    expect(a.location).toBeNull();
  });

  it.each(["0", "2.5", ""])("com limite, recusa a capacidade '%s'", (capacity) => {
    expect(ActivitySchema.safeParse({ ...activity, capacity }).success).toBe(false);
  });

  it("sem limite, ignora a capacidade", () => {
    expect(ActivitySchema.safeParse({ ...activity, limited: "no", capacity: "" }).success).toBe(true);
  });

  it("o link tem de ser um URL", () => {
    expect(ActivitySchema.safeParse({ ...activity, link: "exemplo.pt" }).success).toBe(false);
  });
});
