import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";
import { activityIcs, fileSlug, googleCalendarUrl } from "@/lib/calendar";

describe("CSV", () => {
  it("põe cada célula entre aspas e duplica as aspas de dentro", () => {
    expect(csvCell('Diz "olá"')).toBe('"Diz ""olá"""');
    expect(csvCell(3)).toBe('"3"');
  });

  it.each(["=1+1", "+351 912 345 678", "-2", "@SOMA(A1)", "\tx"])("não deixa '%s' ser uma fórmula no Excel", (v) => {
    expect(csvCell(v)).toBe(`"'${v}"`);
  });

  it("números negativos continuam números", () => {
    expect(csvCell(-2)).toBe('"-2"');
  });

  it("toCsv começa com BOM e separa as colunas com ;", () => {
    const csv = toCsv([["Nome", "Pessoas"], ["Ana", 2]]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe('"Nome";"Pessoas"\r\n"Ana";"2"');
  });
});

describe("calendário", () => {
  const activity = {
    id: "abc",
    title: "Caminhada solidária",
    description: "Trazer água; boné, e boa disposição.\nAté já!",
    date: new Date("2026-12-03T09:00:00Z"),
    endsAt: null,
    location: "Rio Uíma",
  };

  it("fileSlug tira acentos e espaços", () => {
    expect(fileSlug("Caminhada solidária pelo Rio Uíma!")).toBe("caminhada-solidaria-pelo-rio-uima");
  });

  it("sem hora de fim, o evento dura 2 horas", () => {
    expect(googleCalendarUrl(activity)).toContain("dates=20261203T090000Z%2F20261203T110000Z");
  });

  it("o .ics escapa ; , e mudanças de linha", () => {
    const ics = activityIcs(activity);
    expect(ics).toContain("DTSTART:20261203T090000Z");
    expect(ics).toContain("DTEND:20261203T110000Z");
    expect(ics.replace(/\r\n /g, "")).toContain("DESCRIPTION:Trazer água\\; boné\\, e boa disposição.\\nAté já!");
  });

  it("o .ics nunca tem linhas com mais de 75 bytes", () => {
    const ics = activityIcs({ ...activity, description: "é".repeat(300) });
    for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });
});
