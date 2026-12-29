import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { criarBuscadorDePacotes, versaoDoNod } from "../../src/adapters/pacotes/buscador-github.ts";
import { galeriaDoRepositorio } from "../../src/adapters/pacotes/galeria.ts";
import { itemDaGaleria } from "../../src/domain/pacotes/galeria.ts";
import { concluirLinkDePacote, conferirLinkDePacote, decidirPacote, gerirPacotesNoChat } from "../../src/use-cases/gerir-pacotes.ts";
import { criarRevisao, desfazerLoteDeSkill, exportarPacote, instalarPacote, VALIDADE_REVISAO_MS } from "../../src/use-cases/pacotes.ts";
import type { SegurancaWorkspace } from "../../src/domain/workspace-seguranca.ts";
import type { Tx } from "../../src/shared/types.ts";
import { depsSobreTrx, executar, MARLON } from "../helpers/deps-l6.ts";
import { agenteComConversa, autoriaPessoa } from "../helpers/fabricas.ts";
import { describeIntegracao } from "../helpers/integracao.ts";
import { withRollback } from "../helpers/with-rollback.ts";

/** ADA-326: exportar, revisar, instalar e skills, no Postgres. É o contrato das ações `pacotes.*` e `skills.*`. */
describeIntegracao("pacotes: exportar, importar e instalar (ADA-326)", () => {
  const galeria = () => { const g = galeriaDoRepositorio(); return { itens: g.pacotes.map(itemDaGaleria), brutos: g.brutos }; };

  async function montar(trx: Tx) {
    const services = { ...depsSobreTrx(trx, MARLON).services, pacotes: { buscar: async () => ({ ok: false as const, erro: "sem rede no teste" }), galeria, versaoNod: versaoDoNod } };
    const d = depsSobreTrx(trx, MARLON, { services });
    const bot = await agenteComConversa(trx, MARLON, { nome: "Faustino" });
    const turno = await d.repos.turnos.enfileirar({ executor: "catcher", conversaId: bot.conversaId, agenteId: bot.agenteId, origem: "conversa", prazoEm: Date.now() + 600_000, profundidade: 0, entradaTexto: "pedido", entradaConfianca: "confiavel", modelo: "auto" });
    if (!turno) throw new Error("turno");
    return { d, bot, ctx: { turnoId: turno.id, agenteId: bot.agenteId, conversaId: bot.conversaId } };
  }
  type M = Awaited<ReturnType<typeof montar>>;

  async function revisarDaGaleria(m: M, nome: string) {
    const r = await executar(m.d, criarRevisao, { origem: "galeria", referencia: nome, bruto: galeria().brutos.get(nome), versaoNod: versaoDoNod() });
    if (!r.data.ok) throw new Error(r.data.motivos.join("; "));
    return r.data.revisao;
  }
  const instalar = (m: M, r: { id: string; hash: string }, alvo?: string) => executar(m.d, instalarPacote, { revisaoId: r.id, hash: r.hash, ...(alvo ? { alvo } : {}), versaoNod: versaoDoNod() });
  const vivos = async (m: M) => (await m.d.repos.agentes.listar({ incluirOcultos: true })).filter((a) => a.excluidoEm === null);

  it("instala um bot da galeria com as rotinas pausadas e sem nenhum acesso", async () => {
    await withRollback(MARLON, async (trx) => {
      const m = await montar(trx);
      const r = await instalar(m, await revisarDaGaleria(m, "secretario"));
      const id = r.data.bots[0]!.id;
      const rotinas = await m.d.repos.rotinas.listarDoAgente(id);
      expect(rotinas.length).toBeGreaterThan(0);
      expect(rotinas.every((x) => x.estado === "pausada")).toBe(true);
      expect(await m.d.repos.concessoes.doAgente(id)).toEqual([]);
    });
  });

  it("instala o time da galeria num time novo", async () => {
    await withRollback(MARLON, async (trx) => {
      const m = await montar(trx);
      const r = await instalar(m, await revisarDaGaleria(m, "atendimento-e-agenda"));
      expect(r.data.bots).toHaveLength(2);
      const secoes = (await vivos(m)).filter((a) => r.data.bots.some((b) => b.id === a.id)).map((a) => a.secao);
      expect(new Set(secoes)).toEqual(new Set(["Atendimento e agenda"]));
    });
  });

  it("só instala o que foi revisado: hash diferente, segunda vez e revisão vencida são recusados", async () => {
    await withRollback(MARLON, async (trx) => {
      const m = await montar(trx);
      const revisao = await revisarDaGaleria(m, "secretario");
      await expect(instalar(m, { id: revisao.id, hash: "0".repeat(64) })).rejects.toMatchObject({ codigo: "estado_invalido" });
      await instalar(m, revisao);
      await expect(instalar(m, revisao)).rejects.toMatchObject({ codigo: "estado_invalido" });
      const outra = await revisarDaGaleria(m, "secretario");
      const depois = { ...m.d, agora: () => Date.now() + VALIDADE_REVISAO_MS + 1000 };
      await expect(executar(depois, instalarPacote, { revisaoId: outra.id, hash: outra.hash, versaoNod: versaoDoNod() })).rejects.toMatchObject({ codigo: "estado_invalido" });
    });
  });

  it("exportar e instalar de volta dá um bot equivalente, sem a memória no arquivo", async () => {
    await withRollback(MARLON, async (trx) => {
      const m = await montar(trx);
      const original = (await instalar(m, await revisarDaGaleria(m, "coordenador"))).data.bots[0]!;
      await trx`insert into agente_memorias (tenant_id, owner_id, agente_id, tipo, texto, origem) values (${MARLON.tenantId}, ${MARLON.pessoaId}, ${original.id}, 'fato', 'FRASE-DA-MEMORIA', 'agente')`;
      const conector = await m.d.repos.conectores.criar({ nome: "GitHub", slug: "github", transporte: "stdio", comando: "node", declaracao: "nao-toca" });
      await m.d.repos.conectores.registrarSonda(conector!.id, { ok: true, catalogo: [{ nome: "listar_prs", descricao: "lista PRs", schema: { type: "object" }, readOnlyHint: true }], agora: Date.now() });
      await trx`update conectores set env_cifrado = 'SEGREDO-CIFRADO-EXEMPLO' where id = ${conector!.id}`;
      const consentimento = await m.d.repos.mensagens.criar({ conversaId: m.bot.conversaId, autoria: autoriaPessoa(MARLON.pessoaId), kind: "consentimento", texto: "ok", confianca: "confiavel" });
      await m.d.repos.concessoes.conceder({ agenteId: original.id, conectorId: conector!.id, capacidade: "listar_prs", mensagemId: consentimento!.id });
      expect((await trx`select 1 from agente_memorias where agente_id = ${original.id}`).count).toBe(1);
      const { arquivo } = (await executar(m.d, exportarPacote, { tipo: "bot", id: original.id })).data;
      expect(arquivo).not.toContain("FRASE-DA");
      expect(arquivo).not.toContain("SEGREDO-CIFRADO");
      expect(arquivo).toContain("github");
      expect(arquivo).toContain("ler");
      const r = await executar(m.d, criarRevisao, { origem: "arquivo", referencia: "a.json", bruto: JSON.parse(arquivo), versaoNod: versaoDoNod() });
      if (!r.data.ok) throw new Error(r.data.motivos.join("; "));
      const copia = (await instalar(m, r.data.revisao)).data.bots[0]!;
      const retrato = async (id: string) => {
        const a = (await m.d.repos.agentes.buscar(id))!;
        return [a.titulo, a.descricao, a.forma, a.cor, (await m.d.repos.rotinas.listarDoAgente(id)).map((x) => [x.cron, x.fusoIana, x.instrucao]).sort()];
      };
      expect(await retrato(copia.id)).toEqual(await retrato(original.id));
      expect(copia.nome).not.toBe(original.nome);
    });
  });

  it("skill em todos entra em cada bot e o Desfazer tira de todos", async () => {
    await withRollback(MARLON, async (trx) => {
      const m = await montar(trx);
      await agenteComConversa(trx, MARLON, { nome: "Ana" });
      const r = await instalar(m, await revisarDaGaleria(m, "escrita-direta"), "todos");
      expect(r.data.skills.length).toBeGreaterThanOrEqual(2);
      expect(await m.d.repos.pacotes.skillsAtivas()).toHaveLength(r.data.skills.length);
      await executar(m.d, desfazerLoteDeSkill, { loteId: r.data.loteId! });
      expect(await m.d.repos.pacotes.skillsAtivas()).toEqual([]);
    });
  });

  it("pelo chat só abre o card; quem instala é o clique, e recusar não instala", async () => {
    await withRollback(MARLON, async (trx) => {
      const m = await montar(trx);
      const antes = (await vivos(m)).length;
      const pedir = async () => (await executar(m.d, gerirPacotesNoChat, { ...m.ctx, acao: "revisar", galeria: "secretario" })).data;
      const nao = await pedir();
      expect(nao).toMatchObject({ ok: true });
      expect((await vivos(m)).length).toBe(antes);
      if (!nao.ok) throw new Error(nao.erro);
      await executar(m.d, decidirPacote, { decisaoId: nao.decisao_id!, recusar: true, versaoNod: versaoDoNod() });
      expect((await vivos(m)).length).toBe(antes);
      const sim = await pedir();
      if (!sim.ok) throw new Error(sim.erro);
      await executar(m.d, decidirPacote, { decisaoId: sim.decisao_id!, recusar: false, versaoNod: versaoDoNod() });
      expect((await vivos(m)).length).toBe(antes + 1);
    });
  });

  it("turno que leu conteúdo de fora não abre card nem exporta", async () => {
    await withRollback(MARLON, async (trx) => {
      const m = await montar(trx);
      await m.d.repos.turnos.contaminar(m.ctx.turnoId, Date.now());
      for (const acao of ["revisar", "exportar"] as const) {
        expect((await executar(m.d, gerirPacotesNoChat, { ...m.ctx, acao, galeria: "secretario", nome: "Faustino" })).data).toMatchObject({ ok: false });
      }
    });
  });

  it("skill em todos quando todos os bots já têm devolve loteId null", async () => {
    await withRollback(MARLON, async (trx) => {
      const m = await montar(trx);
      const r1 = await instalar(m, await revisarDaGaleria(m, "escrita-direta"), "todos");
      expect(r1.data.skills.length).toBeGreaterThanOrEqual(1);
      expect(r1.data.loteId).not.toBeNull();
      const r2 = await instalar(m, await revisarDaGaleria(m, "escrita-direta"), "todos");
      expect(r2.data.skills).toEqual([]);
      expect(r2.data.loteId).toBeNull();
    });
  });

  it("importa pacote de repositório GitHub público ponta a ponta pelo chat (com fetch mockado)", async () => {
    await withRollback(MARLON, async (trx) => {
      const m = await montar(trx);
      const bruto: unknown = JSON.parse(readFileSync(new URL("../../docs/evidencias/ada-326/nod-pacote.json", import.meta.url), "utf8"));
      const buscador = criarBuscadorDePacotes({
        versaoNod: versaoDoNod(),
        buscar: async (url) => {
          expect(url).toContain("raw.githubusercontent.com/exemplo/repo/");
          return new Response(JSON.stringify(bruto), { status: 200, headers: { "content-type": "application/json" } });
        },
      });
      const pedido = { ...m.ctx, acao: "revisar" as const, link: "https://github.com/exemplo/repo/blob/main/nod-pacote.json" };
      const fase1 = await conferirLinkDePacote(m.d, pedido);
      expect("url" in fase1).toBe(true);
      if (!("url" in fase1)) throw new Error("esperava url");
      const busca = await buscador.buscar(fase1.url);
      expect(busca.ok).toBe(true);
      const antes = (await vivos(m)).length;
      const fase2 = await concluirLinkDePacote(m.d, pedido, fase1.referencia, busca);
      expect(fase2.data.ok).toBe(true);
      if (!fase2.data.ok) throw new Error(fase2.data.erro);
      await executar(m.d, decidirPacote, { decisaoId: fase2.data.decisao_id!, recusar: false, versaoNod: versaoDoNod() });
      expect((await vivos(m)).length).toBe(antes + 1);
      const [comSlug] = await trx<{ id: string }[]>`select id from agentes where pacote_slug = 'exemplo/revisor' and excluido_em is null`;
      const novo = (await vivos(m)).find((a) => a.id === comSlug?.id);
      expect(novo).toBeTruthy();
      expect(await m.d.repos.concessoes.doAgente(novo!.id)).toEqual([]);
      const rotinas = await m.d.repos.rotinas.listarDoAgente(novo!.id);
      expect(rotinas.every((r) => r.estado === "pausada")).toBe(true);
    });
  });

  it("respeita travas do ADA-319: criacaoBots desligado bloqueia instalar/exportar e appsRestrito recusa app fora da lista", async () => {
    await withRollback(MARLON, async (trx) => {
      const m = await montar(trx);
      const comPolitica = (seg: SegurancaWorkspace) => ({
        ...m.d,
        repos: { ...m.d.repos, segurancaWorkspace: { ...m.d.repos.segurancaWorkspace, buscar: async () => seg } },
      });
      const rev = await revisarDaGaleria(m, "secretario");
      const dDesligado = comPolitica({ dominiosPermitidos: [], linkAprovacao: false, criacaoBots: "desligado", proativas: true, appsRestrito: false, appsPermitidos: [] });
      await expect(executar(dDesligado, instalarPacote, { revisaoId: rev.id, hash: rev.hash, versaoNod: versaoDoNod() })).rejects.toMatchObject({ codigo: "nao_permitido" });
      await expect(executar(dDesligado, exportarPacote, { tipo: "bot", id: m.bot.agenteId })).rejects.toMatchObject({ codigo: "nao_permitido" });

      const dAppsRestrito = comPolitica({ dominiosPermitidos: [], linkAprovacao: false, criacaoBots: "todos", proativas: true, appsRestrito: true, appsPermitidos: [] });
      const revAtendente = await executar(dAppsRestrito, criarRevisao, { origem: "galeria", referencia: "atendente", bruto: galeria().brutos.get("atendente"), versaoNod: versaoDoNod() });
      expect(revAtendente.data.ok).toBe(false);
    });
  });
});
