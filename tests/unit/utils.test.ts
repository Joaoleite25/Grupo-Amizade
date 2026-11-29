import { describe, expect, it } from "vitest";
import {
  GUARDIAN_AGE,
  ageOn,
  excerpt,
  formatDateTimeRange,
  initials,
  lisbonDayKey,
  parseLisbonDateTime,
  toLisbonInputValue,
} from "@/lib/utils";

const date = (iso: string) => new Date(`${iso}T00:00:00Z`); // como o Prisma devolve um @db.Date

describe("ageOn", () => {
  const birth = date("2010-06-15");

  it("ainda não fez anos na véspera do aniversário", () => {
    expect(ageOn(birth, new Date("2026-06-14T12:00:00Z"))).toBe(15);
  });

  it("faz anos no próprio dia", () => {
    expect(ageOn(birth, new Date("2026-06-15T12:00:00Z"))).toBe(16);
  });

  it("conta o dia na hora de Lisboa, não em UTC", () => {
    // 14 de junho às 23:30 UTC já é dia 15 em Lisboa (hora de verão, UTC+1).
    expect(ageOn(birth, new Date("2026-06-14T23:30:00Z"))).toBe(16);
  });

  it("nascido a 29 de fevereiro faz anos a 1 de março nos anos comuns", () => {
    const leap = date("2008-02-29");
    expect(ageOn(leap, new Date("2026-02-28T12:00:00Z"))).toBe(17);
    expect(ageOn(leap, new Date("2026-03-01T12:00:00Z"))).toBe(18);
  });

  it("a autorização do encarregado é pedida abaixo dos 16 anos", () => {
    expect(GUARDIAN_AGE).toBe(16);
  });
});

describe("parseLisbonDateTime", () => {
  it("no inverno, Lisboa está em UTC", () => {
    expect(parseLisbonDateTime("2026-12-03T09:00")?.toISOString()).toBe("2026-12-03T09:00:00.000Z");
  });

  it("no verão, Lisboa está uma hora à frente de UTC", () => {
    expect(parseLisbonDateTime("2026-07-10T09:00")?.toISOString()).toBe("2026-07-10T08:00:00.000Z");
  });

  it("acerta nos dias da mudança de hora", () => {
    // 2026: a hora muda a 29 de março (01:00 UTC) e a 25 de outubro (01:00 UTC).
    expect(parseLisbonDateTime("2026-03-29T12:00")?.toISOString()).toBe("2026-03-29T11:00:00.000Z");
    expect(parseLisbonDateTime("2026-10-25T12:00")?.toISOString()).toBe("2026-10-25T12:00:00.000Z");
  });

  it("devolve null para texto inválido", () => {
    expect(parseLisbonDateTime("")).toBeNull();
    expect(parseLisbonDateTime("amanhã às 9")).toBeNull();
  });

  it("toLisbonInputValue faz o caminho inverso", () => {
    for (const v of ["2026-01-15T18:30", "2026-07-10T09:00", "2026-10-25T12:00"]) {
      expect(toLisbonInputValue(parseLisbonDateTime(v))).toBe(v);
    }
  });
});

describe("datas na hora de Lisboa", () => {
  it("lisbonDayKey usa o dia de Lisboa", () => {
    expect(lisbonDayKey(new Date("2026-07-10T23:30:00Z"))).toBe("2026-07-11");
  });

  it("formatDateTimeRange junta início e fim no mesmo dia", () => {
    const start = new Date("2026-12-03T09:00:00Z");
    const end = new Date("2026-12-03T12:30:00Z");
    expect(formatDateTimeRange(start, end)).toMatch(/09:00–12:30$/);
  });

  it("formatDateTimeRange mostra as duas datas quando acaba noutro dia", () => {
    const start = new Date("2026-12-03T09:00:00Z");
    const end = new Date("2026-12-04T12:00:00Z");
    expect(formatDateTimeRange(start, end)).toContain(" até ");
  });
});

describe("texto", () => {
  it("initials usa as duas primeiras palavras", () => {
    expect(initials("ana  maria sousa")).toBe("AM");
  });

  it("excerpt corta textos compridos com reticências", () => {
    expect(excerpt("a ".repeat(100), 10)).toBe("a a a a a…");
    expect(excerpt("curto")).toBe("curto");
  });
});
