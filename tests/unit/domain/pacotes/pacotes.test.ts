import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exportarBot, exportarSkill, exportarTime, type BotParaExportar } from "../../../../src/domain/pacotes/exportar.ts";
import { buscarNaGaleria, catalogoDaGaleria, itemDaGaleria } from "../../../../src/domain/pacotes/galeria.ts";
import { lerOrigem } from "../../../../src/domain/pacotes/origem.ts";
import { missaoDoBot, revisarPacote, type ContextoRevisao } from "../../../../src/domain/pacotes/revisao.ts";
import { blocoDeSkills, podeAdicionarSkill } from "../../../../src/domain/pacotes/skills.ts";
import type { PacoteNod } from "../../../../src/contracts/pacote.ts";
import { lerPacote } from "../../../../src/domain/pacote.ts";
import { MODELOS_DE_BOT } from "../../../../src/domain/roteiro-onboarding.ts";

type Pacote = PacoteNod & Record<string, unknown>;
const PASTA = new URL("../../../../pacotes/galeria/", import.meta.url);
const arquivos = readdirSync(PASTA).map((nome) => ({ nome, bruto: JSON.parse(readFileSync(new URL(`${nome}/nod-pacote.json`, PASTA), "utf8")) as unknown }));
const CATALOGO = ["gmail", "slack", "clickup", "googlecalendar"];
const contexto: ContextoRevisao = { versaoNod: "1.0.0-rc.19", sha256: (t) => String(t.length), catalogo: CATALOGO, botsExistentes: [], appPermitido: () => true };
const bot: BotParaExportar = {
  nome: "Vera", titulo: "Atendimento", descricao: "Responde clientes e avisa no slack.", forma: "shape-hex", cor: "c-blue",
  rotinas: [{ instrucao: "Resuma o dia.", cron: "0 8 * * 1-5", fusoIana: "America/Porto_Velho", quando: "dias úteis às 08:00" }],
  apps: [{ slug: "gmail", nivel: "escrever" }],
};

function revisado(bruto: unknown, extra: Partial<ContextoRevisao> = {}) {
  const r = revisarPacote(bruto, { ...contexto, ...extra });
  if (!r.ok) throw new Error(r.motivos.join("; "));
  return r.revisao;
}
const motivos = (bruto: unknown, extra: Partial<ContextoRevisao> = {}): string => {
  const r = revisarPacote(bruto, { ...contexto, ...extra });
  return r.ok ? "" : r.motivos.join("; ");
};
const exportado = () => {
  const r = exportarBot(bot, CATALOGO);
  if (!r.ok) throw new Error(r.motivo);
  return JSON.parse(r.exportado.arquivo) as Pacote;
};

describe("exportar", () => {
  it("ida e volta do mesmo bot dá um bot equivalente", () => {
    const b = revisado(exportado()).pacote.bot!;
    expect([b.nome, b.titulo, missaoDoBot(b), b.forma, b.cor]).toEqual([bot.nome, bot.titulo, bot.descricao, bot.forma, bot.cor]);
    expect(b.rotinas.map((r) => [r.pedido, r.cron, r.fuso])).toEqual([["Resuma o dia.", "0 8 * * 1-5", "America/Porto_Velho"]]);
  });

  it("declara o app concedido e, como opcional, o citado sem acesso", () => {
    expect(exportado().apps_conectados.map((a: Pacote["apps_conectados"][number]) => [a.slug, a.nivel, a.opcional === true])).toEqual([["gmail", "escrever", false], ["slack", "ler", true]]);
  });

  it("só leva o que está na lista, mesmo que o objeto traga mais", () => {
    const comSegredo = { ...bot, memoria: "segredo-da-memoria", token: "sk-123", conversas: ["segredo-da-conversa"] } as BotParaExportar;
    const r = exportarBot(comSegredo, CATALOGO);
    expect(r.ok && /segredo-da|sk-123/.test(r.exportado.arquivo)).toBe(false);
  });

  it("missão longa vai para as instruções e volta inteira", () => {
    const longa = "a".repeat(3000);
    const r = exportarBot({ ...bot, descricao: longa, apps: [] }, []);
    expect(r.ok && missaoDoBot(r.exportado.pacote.bot!)).toBe(longa);
  });

  it("time e skill exportados passam pela revisão", () => {
    const t = exportarTime({ nome: "Produto", bots: [bot, { ...bot, nome: "Nara" }] }, CATALOGO);
    const s = exportarSkill({ nome: "Revisar PR", descricao: "Revisa.", instrucoes: "Leia o diff." }, CATALOGO);
    if (!t.ok || !s.ok) throw new Error("não exportou");
    expect(revisado(JSON.parse(t.exportado.arquivo)).dto.bots.map((b) => b.nome)).toEqual(["Vera", "Nara"]);
    expect(revisado(JSON.parse(s.exportado.arquivo)).dto.skill?.instrucoes).toBe("Leia o diff.");
  });
});

describe("revisão recusa com o motivo", () => {
  it("JSON que não é pacote, campo desconhecido e campo de segredo", () => {
    expect(motivos("x")).toContain("objeto JSON");
    expect(motivos({ ...exportado(), extra: 1 })).toContain("campo desconhecido");
    expect(motivos({ ...exportado(), token: "x" })).toContain("credencial");
  });

  it("app citado e não declarado", () => {
    expect(motivos({ ...exportado(), apps_conectados: [] })).toContain("acesso não declarado");
  });

  it("app fora da lista do workspace", () => {
    expect(motivos(exportado(), { appPermitido: (s) => s !== "gmail" })).toContain("gmail não está na lista de apps permitidos");
  });

  it("ferramenta em pacote de terceiro, pago e nod novo demais", () => {
    expect(motivos({ ...exportado(), ferramentas: ["apagar_tudo"] })).toContain("não traz ferramenta");
    expect(motivos({ ...exportado(), preco: { modelo: "unico", centavos: 100, moeda: "BRL" } })).toContain("pago");
    expect(motivos({ ...exportado(), nodMinimo: "9.0.0" })).toContain("9.0.0");
  });

  it("rotina com horário inválido", () => {
    const p = exportado();
    p.bot!.rotinas[0]!.cron = "99 * * * *";
    expect(motivos(p)).toContain("horário ou fuso inválido");
  });

  it("nome repetido vira cópia; a skill diz quem já a tem e deixa o Nod de fora", () => {
    const botsExistentes = [{ id: "1", nome: "vera", ehNod: false, skills: ["meu/revisar-pr"] }, { id: "2", nome: "Nod", ehNod: true, skills: [] }];
    expect(revisado(exportado(), { botsExistentes }).dto.bots[0]!.nome).toBe("Vera (cópia)");
    const s = exportarSkill({ nome: "Revisar PR", descricao: "Revisa.", instrucoes: "Leia o diff." }, []);
    if (!s.ok) throw new Error(s.motivo);
    expect(revisado(s.exportado.pacote, { botsExistentes }).dto.alvosDaSkill).toEqual([{ id: "1", nome: "vera", jaTem: true }]);
  });
});

describe("origem", () => {
  it.each([
    ["dono/repo", "https://raw.githubusercontent.com/dono/repo/HEAD/nod-pacote.json"],
    ["https://github.com/dono/repo/tree/main/bots/a", "https://raw.githubusercontent.com/dono/repo/HEAD/bots/a/nod-pacote.json"],
    ["github.com/dono/repo/blob/main/meu.json", "https://raw.githubusercontent.com/dono/repo/main/meu.json"],
    ["https://gist.github.com/dono/0123456789abcdef", "https://gist.githubusercontent.com/dono/0123456789abcdef/raw/nod-pacote.json"],
  ])("%s", (texto, url) => expect(lerOrigem(texto)?.url).toBe(url));

  it.each(["https://exemplo.com/nod-pacote.json", "http://169.254.169.254/x.json", "github.com/dono/repo/blob/main/../../x.json", "file:///etc/passwd", ""])("recusa %s", (t) => expect(lerOrigem(t)).toBeNull());
});

describe("skills", () => {
  it("teto, repetida e Nod", () => {
    expect(podeAdicionarSkill({ ehNod: true, skills: [] }, "a/b")).toBe("nod");
    expect(podeAdicionarSkill({ ehNod: false, skills: ["a/b"] }, "a/b")).toBe("repetida");
    expect(podeAdicionarSkill({ ehNod: false, skills: ["1", "2", "3", "4", "5"] }, "a/b")).toBe("teto");
    expect(podeAdicionarSkill({ ehNod: false, skills: [] }, "a/b")).toBeNull();
  });
  it("sem skill o prompt não muda", () => expect(blocoDeSkills([])).toBe(""));
  it("a skill entra como instrução, sem substituir a missão nem liberar acesso", () => {
    const bloco = blocoDeSkills([{ nome: "Escrita direta", instrucoes: "Responda curto." }]);
    expect(bloco).toContain("## Skills deste bot");
    expect(bloco).toContain("Responda curto.");
    expect(bloco).toContain("não liberam acesso");
  });
});

describe("galeria", () => {
  const catalogo = catalogoDaGaleria(arquivos);
  const itens = catalogo.map(itemDaGaleria);

  it("tem pelo menos 5 itens, dos três tipos, e todos passam pela revisão", () => {
    expect(catalogo.length).toBe(arquivos.length);
    expect(itens.length).toBeGreaterThanOrEqual(5);
    expect(new Set(itens.map((i) => i.tipo))).toEqual(new Set(["bot", "time", "skill"]));
    for (const a of arquivos) {
      expect(motivos(a.bruto, { daGaleria: true })).toBe("");
      expect(motivos(a.bruto)).toContain("reservado");
    }
  });

  it("busca sem acento, por nome e descrição", () => {
    expect(buscarNaGaleria(itens, "secretario").map((i) => i.titulo)).toContain("Secretário");
    expect(buscarNaGaleria(itens, "nada-disso")).toEqual([]);
  });

  it("os bots da galeria são os modelos do onboarding", () => {
    for (const m of Object.values(MODELOS_DE_BOT)) {
      const p = catalogo.find((c) => c.pacote.tipo === "bot" && c.pacote.bot?.nome === m.nome)?.pacote.bot;
      expect([p?.descricao, p?.forma, p?.cor, p?.rotinas.map((r) => r.cron)]).toEqual([m.descricao, m.forma, m.cor, m.rotinas.map((r) => r.cron)]);
    }
  });

  it("o formato aceita skill e recusa campo desconhecido nela", () => {
    const skill = arquivos.find((a) => a.nome === "escrita-direta")!.bruto as Pacote;
    expect(lerPacote(skill, { daGaleria: true }).ok).toBe(true);
    expect(lerPacote({ ...skill, skill: { ...skill.skill!, outra: 1 } }, { daGaleria: true }).ok).toBe(false);
  });
});
