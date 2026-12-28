import type { PayloadPropostaPacote, ResultadoPacotes, ArgsPacotes } from "../contracts/ferramentas-pacotes.ts";
import type { RuntimeEvent } from "../contracts/evento.ts";
import type { ContextoFerramenta } from "../contracts/servicos.ts";
import { ehErroDeDominio, ErroDeDominio } from "../domain/erro.ts";
import { ehNod } from "../domain/nod.ts";
import { FICA_DE_FORA } from "../domain/pacotes/exportar.ts";
import { buscarNaGaleria } from "../domain/pacotes/galeria.ts";
import { lerOrigem } from "../domain/pacotes/origem.ts";
import { log } from "../obs/log.ts";
import { autoriaPessoa, evento, PRAZO_DECISAO_PADRAO_MS } from "./autoria-evento.ts";
import { criarRevisao, desfazerLoteDeSkill, exportarPacote, instalarPacote, removerSkill, type EntradaRevisar } from "./pacotes.ts";
import { autoriaDoAgente } from "./registrar-negacao.ts";
import { emSavepoint } from "./savepoint.ts";
import type { CasoDeUso, Deps } from "./tipos.ts";

/**
 * A via do chat da ADA-326. Cercas como as do gerir_times: turno do bot da pessoa, na conversa com ela, sem conteúdo de
 * fora. Revisar abre o card; só o clique da pessoa instala, em qualquer modo de aprovação (não há decisão pelo modo aqui).
 * A galeria e o link chegam prontos do adaptador (arquivo e rede ficam fora do caso de uso).
 */
export type EntradaPacotes = ContextoFerramenta & ArgsPacotes;
export type BuscaDoLink = { ok: true; bruto: unknown; versaoNod: string } | { ok: false; erro: string };
type Saida = { data: ResultadoPacotes; events: RuntimeEvent[] };
const nao = (erro: string, instrucao = "Nada mudou. Diga o motivo à pessoa em uma frase."): Saida => ({ data: { ok: false, erro, instrucao }, events: [] });
const igual = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

async function meusBots(deps: Deps): Promise<{ id: string; nome: string }[]> {
  const todos = await deps.repos.agentes.listar({ incluirOcultos: true });
  return todos.filter((b) => b.ownerId === deps.escopo.pessoaId && b.dono === "pessoa" && b.excluidoEm === null && !ehNod(b));
}

export async function conferirTurnoDePacotes(deps: Deps, input: ContextoFerramenta): Promise<string | null> {
  const turno = await deps.repos.turnos.buscar(input.turnoId);
  if (!turno || turno.agenteId !== input.agenteId || turno.conversaId !== input.conversaId || turno.origem !== "conversa" || turno.profundidade !== 0) return "pacotes só vale na conversa em que a pessoa falou com você";
  const agente = await deps.repos.agentes.buscar(input.agenteId);
  if (!agente || agente.ownerId !== deps.escopo.pessoaId || (turno.sobProcuracaoDe != null && turno.sobProcuracaoDe !== deps.escopo.pessoaId)) return "só um bot da pessoa, falando com ela, mexe nos pacotes dela";
  if (turno.pararSolicitadoEm != null || turno.estado === "interrompido") return "este turno foi parado";
  if (turno.entradaConfianca !== "confiavel" || (await deps.repos.turnos.contaminado(turno.id))) return "este turno leu conteúdo de fora: só a pedido direto da pessoa";
  return null;
}

/** Fase 1 do link: `{ url }` = busque fora da transação e chame de novo com o que veio. */
export async function conferirLinkDePacote(deps: Deps, input: EntradaPacotes): Promise<{ url: string; referencia: string } | Saida> {
  const cerca = await conferirTurnoDePacotes(deps, input);
  if (cerca) return nao(cerca);
  const alvo = lerOrigem(input.link ?? "");
  return alvo ? { url: alvo.url, referencia: alvo.referencia } : nao("cole o endereço de um repositório, arquivo ou gist do GitHub");
}

/** Fase 2: o que veio do link é de fora; o turno fica sujo e o card só existe se o pacote passar na revisão. */
export async function concluirLinkDePacote(deps: Deps, input: EntradaPacotes, referencia: string, busca: BuscaDoLink): Promise<Saida> {
  const cerca = await conferirTurnoDePacotes(deps, input);
  if (cerca) return nao(cerca);
  await deps.repos.turnos.contaminar(input.turnoId, deps.agora());
  if (!busca.ok) return nao(`não deu para ler o pacote de ${referencia}: ${busca.erro}`);
  return revisar(deps, input, { origem: "link", referencia, bruto: busca.bruto, versaoNod: busca.versaoNod });
}

export async function gerirPacotes(deps: Deps, input: EntradaPacotes): Promise<Saida> {
  if (input.acao === "buscar") return { data: { ok: true, itens: buscarNaGaleria(deps.services.pacotes?.galeria?.().itens ?? [], input.termo ?? ""), instrucao: "Para instalar, chame pacotes com acao revisar e galeria = o nome do item." }, events: [] };
  const cerca = await conferirTurnoDePacotes(deps, input);
  if (cerca) return nao(cerca);
  try {
    if (input.acao === "revisar") {
      const bruto = deps.services.pacotes?.galeria?.().brutos.get(input.galeria ?? "");
      const versaoNod = deps.services.pacotes?.versaoNod?.();
      if (!bruto || !versaoNod) return nao("diga o link do GitHub ou o nome de um item da galeria");
      return await revisar(deps, input, { origem: "galeria", referencia: input.galeria ?? "", bruto, versaoNod });
    }
    if (input.acao === "exportar") return await exportar(deps, input);
    return await tirarSkill(deps, input);
  } catch (e) {
    if (!ehErroDeDominio(e)) throw e;
    return nao(typeof e.cause === "string" ? e.cause : e.codigo);
  }
}

async function revisar(deps: Deps, input: EntradaPacotes, lido: EntradaRevisar): Promise<Saida> {
  const r = await criarRevisao(deps, lido);
  if (!r.data.ok) return nao(`não dá para instalar: ${r.data.motivos.join("; ")}`);
  const { id, hash, revisao, referencia } = r.data.revisao;
  let alvo: string | null = null;
  if (revisao.tipo === "skill") {
    const bot = input.bot?.trim() ?? "";
    const achado = igual(bot, "todos") ? "todos" : revisao.alvosDaSkill.find((b) => igual(b.nome, bot))?.id;
    if (!achado) return nao("diga qual bot recebe a skill, ou \"todos\"", "Nada mudou. Pergunte à pessoa e chame de novo.");
    alvo = achado;
  }
  const linhas = [
    ...revisao.bots.map((b) => `Bot ${b.nome}${b.titulo ? ` · ${b.titulo}` : ""}${b.rotinas.length ? ` · ${b.rotinas.length} rotina(s), pausadas` : ""}`),
    ...(revisao.skill ? [`Skill para ${alvo === "todos" ? "todos os seus bots" : revisao.alvosDaSkill.find((b) => b.id === alvo)?.nome ?? "o bot"}: ${revisao.skill.descricao}`] : []),
    ...revisao.permissoes.map((p) => `Pede: ${p.frase}`),
  ];
  const payload: PayloadPropostaPacote = { kind: "pacote", revisaoId: id, hash, tipo: revisao.tipo, nome: revisao.nome, origem: referencia, alvo, linhas, turnoId: input.turnoId };
  const proposta = await deps.repos.propostas.criar({ conversaId: input.conversaId, agenteId: input.agenteId, payload });
  if (!proposta) throw new ErroDeDominio("estado_invalido", { cause: "o card não foi criado" });
  const agora = deps.agora();
  const autoria = autoriaDoAgente(deps.escopo, input.agenteId);
  const decisao = await deps.repos.decisoes.criar({ id: proposta.id, tipo: "pacote", agenteId: input.agenteId, conversaId: input.conversaId, turnoId: input.turnoId, prazoDecisaoEm: agora + PRAZO_DECISAO_PADRAO_MS, frase: `Instalar ${revisao.nome} (${referencia})` });
  const events = [evento(deps.escopo, { kind: "proposta_criada", autoria, agora, conversaId: input.conversaId, turnoId: input.turnoId, dados: { proposta_id: proposta.id, kind: "pacote" } })];
  if (decisao) events.push(evento(deps.escopo, { kind: "decisao_criada", autoria, agora, conversaId: input.conversaId, turnoId: input.turnoId, dados: { decisao_id: decisao.id, tipo: "pacote" } }));
  return { data: { ok: true, decisao_id: proposta.id, instrucao: "O card Instalar está na conversa. Diga em uma frase que ela precisa confirmar ali; não diga que instalou." }, events };
}

async function exportar(deps: Deps, input: EntradaPacotes): Promise<Saida> {
  const tipo = input.tipo ?? "bot";
  const nome = input.nome?.trim() ?? "";
  const candidatos = tipo === "bot" ? await meusBots(deps)
    : tipo === "time" ? await deps.repos.times.listar()
    : await deps.repos.pacotes.skillsAtivas();
  const alvo = candidatos.find((c) => c.id === nome || igual(c.nome, nome));
  if (!alvo) return nao(`não achei ${tipo === "bot" ? "o bot" : tipo === "time" ? "o time" : "a skill"} "${nome}"`);
  const r = await exportarPacote(deps, { tipo, id: alvo.id });
  return { data: { ok: true, arquivo: r.data.arquivo, nome_do_arquivo: "nod-pacote.json", instrucao: `Entregue este JSON à pessoa sem mudar nada (publique como artefato nod-pacote.json). Ficaram de fora: ${[...FICA_DE_FORA, ...r.data.deFora].join(", ")}.` }, events: [] };
}

async function tirarSkill(deps: Deps, input: EntradaPacotes): Promise<Saida> {
  const ativas = (await deps.repos.pacotes.skillsAtivas()).filter((s) => igual(s.nome, input.nome ?? ""));
  if (ativas.length === 0) return nao("nenhum bot tem essa skill");
  let r: Awaited<ReturnType<typeof removerSkill>>;
  if (input.acao === "desfazer_skill") {
    const loteId = ativas.filter((s) => s.loteId).at(-1)?.loteId;
    if (!loteId) return nao("essa skill não foi aplicada em todos de uma vez", "Use remover_skill, dizendo o bot.");
    r = await desfazerLoteDeSkill(deps, { loteId });
  } else {
    const bot = (await meusBots(deps)).find((b) => igual(b.nome, input.bot ?? ""));
    const s = ativas.find((x) => x.agenteId === bot?.id);
    if (!bot || !s) return nao("diga de qual bot tirar a skill");
    r = await removerSkill(deps, { agenteId: bot.id, skillId: s.id });
  }
  log("info", "nod_skill_removida", { quantas: r.data.removidas });
  return { data: { ok: true, instrucao: `Feito: a skill saiu de ${r.data.removidas} bot(s).` }, events: r.events ?? [] };
}

export const gerirPacotesNoChat = async (deps: Deps, input: EntradaPacotes): Promise<Saida> => gerirPacotes(deps, input);

/** O clique no card: Instalar ou Agora não. */
export const decidirPacote: CasoDeUso<{ decisaoId: string; recusar: boolean; versaoNod: string }, { bots: { id: string; nome: string }[]; loteId: string | null; obsoleta?: true }> = async (deps, input) => {
  const proposta = await deps.repos.propostas.buscarParaAtualizar(input.decisaoId);
  if (!proposta || proposta.payload.kind !== "pacote") throw new ErroDeDominio("nao_encontrado", { cause: "proposta de pacote" });
  if (proposta.estado !== "pendente") throw new ErroDeDominio("estado_invalido", { cause: `proposta ${proposta.estado}` });
  const c = proposta.payload;
  const agora = deps.agora();
  const events: RuntimeEvent[] = [];
  let bots: { id: string; nome: string }[] = [];
  let loteId: string | null = null;
  let falha: string | null = null;
  if (!input.recusar) {
    try {
      // O savepoint: instalação pela metade não fica; o card fecha com o motivo.
      const r = await emSavepoint(deps, () => instalarPacote(deps, { revisaoId: c.revisaoId, hash: c.hash, ...(c.alvo ? { alvo: c.alvo } : {}), versaoNod: input.versaoNod }));
      bots = r.data.bots;
      loteId = r.data.loteId;
      events.push(...(r.events ?? []));
    } catch (e) {
      if (!ehErroDeDominio(e)) throw e;
      falha = typeof e.cause === "string" ? e.cause : e.codigo;
    }
  }
  const decidida = await deps.repos.decisoes.decidir(input.decisaoId, { por: deps.escopo.pessoaId, agora });
  if (!decidida) throw new ErroDeDominio("estado_invalido", { cause: "decisão já fechada" });
  const recusada = input.recusar || falha !== null;
  await deps.repos.propostas.decidir(proposta.id, recusada ? "recusada" : "confirmada");
  const autoria = autoriaPessoa(deps.escopo);
  const texto = falha ? `${c.nome} não foi instalado: ${falha}. Peça de novo se ainda quiser.` : input.recusar ? `${c.nome} não instalado.` : `${c.nome} instalado.`;
  const mensagem = await deps.repos.mensagens.criar({ conversaId: proposta.conversaId, autoria, kind: "sistema", assunto: "sistema.generico", texto, confianca: "confiavel" });
  if (mensagem) events.push(evento(deps.escopo, { kind: "mensagem_criada", autoria, agora, conversaId: proposta.conversaId, dados: { mensagem_id: mensagem.id, kind: "sistema" } }));
  events.push(evento(deps.escopo, { kind: "decisao_decidida", autoria, agora, conversaId: proposta.conversaId, turnoId: decidida.turnoId, dados: { decisao_id: decidida.id, tipo: "pacote", recusada } }));
  return { data: { bots, loteId, ...(falha ? { obsoleta: true as const } : {}) }, events };
};
