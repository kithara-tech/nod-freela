import { createHash, randomUUID } from "node:crypto";
import type { PacoteEmRevisaoDto, OrigemPacote, SkillDoBotDto, TipoItemDaGaleria } from "../contracts/galeria.ts";
import type { PerfilBotPacote } from "../contracts/pacote.ts";
import type { Agente, CorAgente, FormaAgente } from "../contracts/agente.ts";
import type { RuntimeEvent } from "../contracts/evento.ts";
import { TETO_NOME_TIME } from "../contracts/time.ts";
import { separarChave } from "../domain/contas-do-app.ts";
import { catalogoDoPiso } from "../domain/catalogo-marketplace.ts";
import { ErroDeDominio } from "../domain/erro.ts";
import { ehNod } from "../domain/nod.ts";
import { exportarBot, exportarSkill, exportarTime, type BotParaExportar, type Exportado } from "../domain/pacotes/exportar.ts";
import { botsDoPacote, missaoDoBot, nomesLivres, revisarPacote, type ContextoRevisao } from "../domain/pacotes/revisao.ts";
import { podeAdicionarSkill } from "../domain/pacotes/skills.ts";
import { permissoesDoPacote } from "../domain/instalar-app.ts";
import { proximaDaRotina, quandoDaRotina, ehWebhook } from "../domain/rotina-texto.ts";
import { chaveDoTime } from "../domain/times.ts";
import { appPermitidoNoWorkspace } from "../domain/workspace-seguranca.ts";
import { criarTime, listarTimes } from "./acoes/times.ts";
import { autoriaPessoa, evento } from "./autoria-evento.ts";
import { criarAgente } from "./criar-agente.ts";
import { exigirCriacaoOuCompartilhamentoBot } from "./politica-workspace.ts";
import type { CasoDeUso, Deps } from "./tipos.ts";

/**
 * ADA-326: exportar, revisar e instalar pacotes de bot, time e skill. A busca do arquivo (GitHub, galeria) é do
 * adaptador e roda fora da transação; aqui chega o JSON. Instalar só aceita o id e o hash de uma revisão gravada, e
 * nada é concedido: rotinas nascem pausadas e o app pedido é só avisado.
 */

/** Quanto a revisão vale para o Instalar. */
export const VALIDADE_REVISAO_MS = 60 * 60 * 1000;
const sha256 = (t: string): string => createHash("sha256").update(t).digest("hex");

async function botsDaPessoa(deps: Deps): Promise<Agente[]> {
  const todos = await deps.repos.agentes.listar({ incluirOcultos: true });
  return todos.filter((b) => b.ownerId === deps.escopo.pessoaId && b.dono === "pessoa" && b.excluidoEm === null);
}

async function catalogo(deps: Deps): Promise<string[]> {
  const conectados = (await deps.repos.conectores.listar()).map((c) => separarChave(c.slug)?.app ?? c.slug);
  return [...new Set([...catalogoDoPiso().map((a) => a.slug), ...conectados])];
}

export async function contextoDaRevisao(deps: Deps, o: { versaoNod: string; daGaleria: boolean }): Promise<ContextoRevisao> {
  const [bots, skills, seg] = await Promise.all([botsDaPessoa(deps), deps.repos.pacotes.skillsAtivas(), deps.repos.segurancaWorkspace.buscar()]);
  return {
    versaoNod: o.versaoNod,
    daGaleria: o.daGaleria,
    sha256,
    catalogo: await catalogo(deps),
    botsExistentes: bots.map((b) => ({ id: b.id, nome: b.nome, ehNod: ehNod(b), skills: skills.filter((s) => s.agenteId === b.id).map((s) => s.slug) })),
    appPermitido: (slug) => appPermitidoNoWorkspace(slug, seg),
  };
}

export type EntradaRevisar = { origem: OrigemPacote; referencia: string; bruto: unknown; versaoNod: string };
export type SaidaRevisar = { ok: true; revisao: PacoteEmRevisaoDto } | { ok: false; motivos: string[] };

export const criarRevisao: CasoDeUso<EntradaRevisar, SaidaRevisar> = async (deps, input) => {
  const r = revisarPacote(input.bruto, await contextoDaRevisao(deps, { versaoNod: input.versaoNod, daGaleria: input.origem === "galeria" }));
  if (!r.ok) return { data: { ok: false, motivos: r.motivos } };
  const g = await deps.repos.pacotes.guardarRevisao({ origem: input.origem, referencia: input.referencia, pacote: r.revisao.pacote, hash: r.revisao.hash, expiraEm: deps.agora() + VALIDADE_REVISAO_MS });
  return { data: { ok: true, revisao: { id: g.id, hash: g.hash, origem: g.origem, referencia: g.referencia, expiraEm: g.expiraEm, instaladoEm: null, revisao: r.revisao.dto } } };
};

/** A revisão gravada, recalculada contra o que a pessoa tem agora (nomes livres, quem já tem a skill). */
export async function lerRevisao(deps: Deps, id: string, versaoNod: string): Promise<PacoteEmRevisaoDto> {
  const g = await deps.repos.pacotes.buscarRevisao(id);
  if (!g) throw new ErroDeDominio("nao_encontrado", { cause: "revisão de pacote" });
  const r = revisarPacote(g.pacote, await contextoDaRevisao(deps, { versaoNod, daGaleria: g.origem === "galeria" }));
  if (!r.ok) throw new ErroDeDominio("estado_invalido", { cause: r.motivos.join("; ") });
  return { id: g.id, hash: g.hash, origem: g.origem, referencia: g.referencia, expiraEm: g.expiraEm, instaladoEm: g.instaladoEm, revisao: r.revisao.dto };
}

export type EntradaInstalarPacote = { revisaoId: string; hash: string; alvo?: string; versaoNod: string };
export type SaidaInstalarPacote = { tipo: TipoItemDaGaleria; bots: { id: string; nome: string }[]; skills: SkillDoBotDto[]; loteId: string | null };

const PADRAO_DA_ROTINA = {
  fonte: "o que a instrução pede",
  entregavel: "uma resposta nesta conversa",
  limitesAprovacao: "pedir aprovação antes de enviar ou mudar qualquer coisa fora do nod",
  politicaSemDado: "dizer o que faltou e parar",
} as const;

async function instalarBot(deps: Deps, b: PerfilBotPacote, nome: string, avisoDeApps: string | null): Promise<{ id: string; nome: string; events: RuntimeEvent[] }> {
  const criado = await criarAgente(deps, {
    dono: "pessoa", nome, titulo: b.titulo, descricao: missaoDoBot(b),
    ...(b.forma ? { forma: b.forma as FormaAgente } : {}), ...(b.cor ? { cor: b.cor as CorAgente } : {}),
    ...(avisoDeApps ? { mensagem: `${nome} foi instalado de um pacote. ${avisoDeApps}` } : {}),
    ...(deps.modeloPadrao ? { modelo: deps.modeloPadrao } : {}),
  });
  const { agente, conversa } = criado.data;
  for (const r of b.rotinas) {
    if (r.cron === undefined) continue;
    const quando = { cron: r.cron, fusoIana: r.fuso ?? deps.fusoPadrao ?? "America/Sao_Paulo" };
    const rotina = await deps.repos.rotinas.criar({ agenteId: agente.id, conversaId: conversa.id, ...quando, ...PADRAO_DA_ROTINA, instrucao: r.pedido, estado: "pausada", acessos: null, gatilho: "horario", provedor: null, eventos: null, proximaExecucao: proximaDaRotina(quando, deps.agora()) });
    if (!rotina) throw new ErroDeDominio("estado_invalido", { cause: "rotina do pacote não criada" });
  }
  return { id: agente.id, nome: agente.nome, events: criado.events ?? [] };
}

export const instalarPacote: CasoDeUso<EntradaInstalarPacote, SaidaInstalarPacote> = async (deps, input) => {
  const g = await deps.repos.pacotes.buscarRevisao(input.revisaoId);
  if (!g) throw new ErroDeDominio("nao_encontrado", { cause: "revisão de pacote" });
  if (g.hash !== input.hash) throw new ErroDeDominio("estado_invalido", { cause: "o pacote mudou depois da revisão" });
  if (g.instaladoEm !== null) throw new ErroDeDominio("estado_invalido", { cause: "pacote já instalado" });
  if (g.expiraEm <= deps.agora()) throw new ErroDeDominio("estado_invalido", { cause: "a revisão venceu" });
  // Conferido de novo: a política do workspace pode ter mudado entre a revisão e o Instalar.
  const r = revisarPacote(g.pacote, await contextoDaRevisao(deps, { versaoNod: input.versaoNod, daGaleria: g.origem === "galeria" }));
  if (!r.ok) throw new ErroDeDominio("nao_permitido", { cause: r.motivos.join("; ") });
  if (!(await deps.repos.pacotes.marcarInstalada(g.id, deps.agora()))) throw new ErroDeDominio("estado_invalido", { cause: "pacote já instalado" });
  const p = r.revisao.pacote;
  const events: RuntimeEvent[] = [];
  const agora = deps.agora();

  if (p.tipo === "skill" && p.skill) {
    const bots = (await botsDaPessoa(deps)).filter((b) => !ehNod(b));
    const emTodos = input.alvo === "todos";
    const alvos = emTodos ? bots : bots.filter((b) => b.id === input.alvo);
    if (alvos.length === 0) throw new ErroDeDominio("entrada_invalida", { cause: "escolha o bot que recebe a skill" });
    const ativas = await deps.repos.pacotes.skillsAtivas();
    const candidatoLote = emTodos ? randomUUID() : null;
    const skills: SkillDoBotDto[] = [];
    for (const bot of alvos) {
      const problema = podeAdicionarSkill({ ehNod: false, skills: ativas.filter((s) => s.agenteId === bot.id).map((s) => s.slug) }, p.slug);
      // Em todos: quem já tem fica como está, e o bot no teto é pulado. Num bot só, a recusa é dita.
      if (problema) {
        if (emTodos) continue;
        throw new ErroDeDominio("estado_invalido", { cause: problema === "repetida" ? "o bot já tem essa skill" : "o bot já tem o máximo de skills" });
      }
      const s = await deps.repos.pacotes.adicionarSkill({ agenteId: bot.id, slug: p.slug, versao: p.versao, hash: g.hash, nome: p.skill.nome, instrucoes: p.skill.instrucoes, loteId: candidatoLote });
      if (s) skills.push({ id: s.id, agenteId: s.agenteId, slug: s.slug, versao: s.versao, nome: s.nome, loteId: s.loteId });
    }
    const loteId = skills.length > 0 ? candidatoLote : null;
    if (skills.length > 0) {
      events.push(evento(deps.escopo, { kind: "agente_atualizado", autoria: autoriaPessoa(deps.escopo), agora, dados: { acao: "skill_adicionada", skill: p.slug, bots: skills.length } }));
    }
    return { data: { tipo: "skill", bots: [], skills, loteId }, events };
  }

  await exigirCriacaoOuCompartilhamentoBot(deps);
  const perfis = botsDoPacote(p);
  await deps.repos.agentes.travarNomesDeBots();
  const nomes = nomesLivres(perfis, (await deps.repos.agentes.listar({ incluirOcultos: true, incluirExcluidos: true })).map((a) => a.nome));
  const pede = permissoesDoPacote({ permissoes: p.permissoes, apps_conectados: p.apps_conectados }).map((x) => x.frase);
  const aviso = pede.length ? `Ele pede: ${pede.join("; ")}. Nada foi liberado: dê o acesso quando quiser. As rotinas vieram pausadas.` : null;
  const bots: { id: string; nome: string }[] = [];
  for (const [i, perfilDoBot] of perfis.entries()) {
    const novo = await instalarBot(deps, perfilDoBot, nomes[i] ?? perfilDoBot.nome, aviso);
    events.push(...novo.events);
    await deps.repos.pacotes.marcarOrigem(novo.id, { slug: p.slug, versao: p.versao, hash: g.hash });
    bots.push({ id: novo.id, nome: novo.nome });
  }
  if (p.tipo === "time") {
    const nome = await nomeLivreDeTime(deps, p.time?.secoes[0]?.nome ?? p.nome);
    events.push(...((await criarTime(deps, { nome, bots: bots.map((b) => b.id) })).events ?? []));
  }
  return { data: { tipo: p.tipo as TipoItemDaGaleria, bots, skills: [], loteId: null }, events };
};

async function nomeLivreDeTime(deps: Deps, pedido: string): Promise<string> {
  const tomados = new Set((await listarTimes(deps, {})).data.times.map((t) => chaveDoTime(t.nome)));
  const base = pedido.slice(0, TETO_NOME_TIME - 3);
  for (let n = 1; n < 100; n++) {
    const nome = n === 1 ? base : `${base} ${n}`;
    if (!tomados.has(chaveDoTime(nome))) return nome;
  }
  throw new ErroDeDominio("estado_invalido", { cause: "nome de time" });
}

async function paraExportar(deps: Deps, agente: Agente): Promise<{ bot: BotParaExportar; webhooks: number }> {
  const todas = (await deps.repos.rotinas.listarDoAgente(agente.id)).filter((r) => r.excluidoEm === null);
  const niveis = new Map<string, "ler" | "escrever">();
  for (const c of await deps.repos.concessoes.doAgente(agente.id)) {
    const conector = await deps.repos.conectores.buscar(c.conectorId);
    if (!conector) continue;
    const slug = separarChave(conector.slug)?.app ?? conector.slug;
    const leitura = conector.catalogo.find((f) => f.nome === c.capacidade)?.readOnlyHint === true;
    if (niveis.get(slug) !== "escrever") niveis.set(slug, leitura ? "ler" : "escrever");
  }
  return {
    bot: {
      nome: agente.nome, titulo: agente.titulo, descricao: agente.descricao, forma: agente.forma, cor: agente.cor,
      rotinas: todas.filter((r) => !ehWebhook(r)).map((r) => ({ instrucao: r.instrucao, cron: r.cron, fusoIana: r.fusoIana, quando: quandoDaRotina(r) })),
      apps: [...niveis].map(([slug, nivel]) => ({ slug, nivel })),
    },
    webhooks: todas.filter(ehWebhook).length,
  };
}

export type EntradaExportar = { tipo: TipoItemDaGaleria; id: string };

/** Exportar é compartilhar: passa pela trava do workspace (ADA-319). Só o que é da pessoa sai. */
export const exportarPacote: CasoDeUso<EntradaExportar, Exportado> = async (deps, input) => {
  await exigirCriacaoOuCompartilhamentoBot(deps, "compartilhamento_bots_bloqueado");
  const meus = (await botsDaPessoa(deps)).filter((b) => !ehNod(b));
  const apps = await catalogo(deps);
  let r;
  if (input.tipo === "bot") {
    const agente = meus.find((b) => b.id === input.id);
    if (!agente) throw new ErroDeDominio("nao_encontrado", { cause: "bot" });
    const { bot, webhooks } = await paraExportar(deps, agente);
    r = exportarBot(bot, apps, webhooks);
  } else if (input.tipo === "time") {
    const time = (await deps.repos.times.listar()).find((t) => t.id === input.id && t.nome !== "");
    if (!time) throw new ErroDeDominio("nao_encontrado", { cause: "time" });
    const bots = [];
    for (const b of meus.filter((x) => chaveDoTime(x.secao ?? "") === chaveDoTime(time.nome))) bots.push(await paraExportar(deps, b));
    r = exportarTime({ nome: time.nome, bots: bots.map((b) => b.bot) }, apps, bots.reduce((n, b) => n + b.webhooks, 0));
  } else if (input.tipo === "skill") {
    const s = (await deps.repos.pacotes.skillsAtivas()).find((x) => x.id === input.id);
    if (!s) throw new ErroDeDominio("nao_encontrado", { cause: "skill" });
    r = exportarSkill({ nome: s.nome, descricao: s.nome, instrucoes: s.instrucoes }, apps);
  } else throw new ErroDeDominio("entrada_invalida", { cause: "tipo" });
  if (!r.ok) throw new ErroDeDominio("entrada_invalida", { cause: r.motivo });
  return { data: r.exportado };
};

export async function listarSkillsDoBot(deps: Deps, agenteId: string): Promise<SkillDoBotDto[]> {
  return (await deps.repos.pacotes.skillsAtivas(agenteId)).map((s) => ({ id: s.id, agenteId: s.agenteId, slug: s.slug, versao: s.versao, nome: s.nome, loteId: s.loteId }));
}

function mudouSkill(deps: Deps, bots: number): RuntimeEvent {
  return evento(deps.escopo, { kind: "agente_atualizado", autoria: autoriaPessoa(deps.escopo), agora: deps.agora(), dados: { acao: "skill_removida", bots } });
}

export const removerSkill: CasoDeUso<{ agenteId: string; skillId: string }, { removidas: number }> = async (deps, input) => {
  const fora = await deps.repos.pacotes.removerSkills({ id: input.skillId, agenteId: input.agenteId }, deps.agora());
  if (fora.length === 0) throw new ErroDeDominio("nao_encontrado", { cause: "skill" });
  return { data: { removidas: fora.length }, events: [mudouSkill(deps, fora.length)] };
};

export const desfazerLoteDeSkill: CasoDeUso<{ loteId: string }, { removidas: number }> = async (deps, input) => {
  const fora = await deps.repos.pacotes.removerSkills({ loteId: input.loteId }, deps.agora());
  if (fora.length === 0) throw new ErroDeDominio("nao_encontrado", { cause: "lote de skill" });
  return { data: { removidas: fora.length }, events: [mudouSkill(deps, fora.length)] };
};
