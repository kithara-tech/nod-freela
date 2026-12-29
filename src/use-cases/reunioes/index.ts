import { experimentoLigado } from "../quadro.ts";
import { TETO_REUNIOES_VIVAS, type ModoReuniao, type ReuniaoDto } from "../../contracts/reunioes.ts";
import type { PayloadPropostaReuniao } from "../../contracts/conversa.ts";
import type { ArgsReunioes, ResultadoReunioes } from "../../contracts/ferramentas-reunioes.ts";
import type { Executor } from "../../contracts/evento.ts";
import type { RuntimeEvent } from "../../contracts/evento.ts";
import { ErroDeDominio } from "../../domain/erro.ts";
import { VERSAO_AVISO_REUNIAO } from "../../domain/reunioes/consentimento.ts";
import { ESTADOS_FINAIS, fraseDoEstado, proximoEstado } from "../../domain/reunioes/estado.ts";
import { chamaOBot } from "../../domain/reunioes/mencao.ts";
import { lerLinkDeReuniao } from "../../domain/reunioes/plataforma.ts";
import { entradaDoResumo, lerTarefasPropostas, participantesDe, textoDaTranscricao } from "../../domain/reunioes/resumo.ts";
import type { FalaTranscrita } from "../../contracts/reunioes.ts";
import { redigirSegredos } from "../../domain/segredos.ts";
import type { Reuniao } from "../../repositories/reunioes.repo.ts";
import { autoriaPessoa, evento, PRAZO_DECISAO_MS } from "../apoio-l7.ts";
import { PRAZO_DECISAO_PADRAO_MS } from "../autoria-evento.ts";
import { EXECUTORES_QUADRO } from "../acoes/quadro.ts";
import type { CasoDeUso, Deps } from "../tipos.ts";

/**
 * ADA-327: o bot em reuniões. Nada aqui chama a rede: quem precisa do serviço pede um efeito para depois do commit
 * (`Deps.aposCommit`), tratado em src/adapters/recall/orquestrar.ts.
 */

const dto = (r: Reuniao, temTranscricao: boolean): ReuniaoDto => ({
  id: r.id, agenteId: r.agenteId, conversaId: r.conversaId, plataforma: r.plataforma, url: r.url, modo: r.modo, estado: r.estado,
  frase: fraseDoEstado(r.estado, r.subCodigo), entrarEm: r.entrarEm, entrouEm: r.entrouEm, saiuEm: r.saiuEm,
  participantes: r.participantes, temTranscricao, criadoEm: r.criadoEm,
});

const textoDoCartao = (r: Pick<Reuniao, "estado" | "subCodigo" | "url">): string => `Reunião (${r.url}): ${fraseDoEstado(r.estado, r.subCodigo)}.`;

/** Regrava o cartão da conversa com o estado atual; a primeira vez, cria a linha. */
export async function atualizarCartao(deps: Deps, id: string): Promise<RuntimeEvent[]> {
  const r = await deps.repos.reunioes.porId(id);
  if (!r) return [];
  const payload = { kind: "reuniao" as const, reuniaoId: r.id, estado: r.estado, frase: fraseDoEstado(r.estado, r.subCodigo), modo: r.modo };
  const autoria = autoriaPessoa(deps.escopo.pessoaId, "regra:reuniao");
  let mensagemId = r.mensagemId;
  if (mensagemId) await deps.repos.mensagens.atualizarSistema(mensagemId, { texto: textoDoCartao(r), payload });
  else {
    const m = await deps.repos.mensagens.criar({ conversaId: r.conversaId, autoria, kind: "sistema", assunto: "reuniao.estado", texto: textoDoCartao(r), payload, confianca: "confiavel" });
    if (!m) return [];
    mensagemId = m.id;
    await deps.repos.reunioes.ligarMensagem(r.id, m.id);
  }
  return [evento(deps, "mensagem_criada", autoria, { mensagem_id: mensagemId, kind: "sistema" }, { conversaId: r.conversaId })];
}

async function reuniaoDaDona(deps: Deps, id: string): Promise<Reuniao> {
  const r = await deps.repos.reunioes.porId(id, { travar: true });
  if (!r) throw new ErroDeDominio("nao_encontrado", { cause: "reunião" });
  return r;
}

export const aceitarAvisoDeReuniao: CasoDeUso<{ versao: number }, { ok: true }> = async (deps, input) => {
  if (input.versao !== VERSAO_AVISO_REUNIAO) throw new ErroDeDominio("estado_invalido", { cause: "o aviso mudou" });
  await deps.repos.reunioes.aceitarAviso(input.versao);
  return { data: { ok: true } };
};

export const mandarBot: CasoDeUso<{ agenteId: string; conversaId?: string | null; url: string; modo?: ModoReuniao; entrarEm?: number | null }, { reuniao: ReuniaoDto }> = async (deps, input) => {
  if (deps.reunioesLigadas === false) throw new ErroDeDominio("nao_permitido", { cause: "reuniões desligadas neste servidor" });
  const link = lerLinkDeReuniao(input.url);
  if (!link) throw new ErroDeDominio("entrada_invalida", { cause: "o link não é do Meet, do Zoom nem do Teams" });
  const modo = input.modo ?? "ouvir";
  if (modo !== "ouvir" && modo !== "participar") throw new ErroDeDominio("entrada_invalida", { cause: "modo" });
  const agente = await deps.repos.agentes.buscar(input.agenteId);
  // v1: a dona manda o próprio bot.
  if (!agente || agente.ownerId !== deps.escopo.pessoaId) throw new ErroDeDominio("nao_encontrado", { cause: "bot" });
  if (!(await deps.repos.reunioes.aceitouAviso(VERSAO_AVISO_REUNIAO))) throw new ErroDeDominio("estado_invalido", { cause: "aceite o aviso de gravação na tela antes de mandar o bot" });
  if ((await deps.repos.reunioes.vivas()) >= TETO_REUNIOES_VIVAS) throw new ErroDeDominio("estado_invalido", { cause: `já há ${TETO_REUNIOES_VIVAS} reuniões em andamento` });
  const entrarEm = typeof input.entrarEm === "number" && input.entrarEm > deps.agora() ? input.entrarEm : null;
  const conversa = input.conversaId ? await deps.repos.conversas.buscar(input.conversaId) : (await deps.repos.conversas.buscarPropriaDoAgente(agente.id)) ?? (await deps.repos.conversas.criar({ tipo: "propria", agenteId: agente.id, visibility: "privado" }));
  if (!conversa) throw new ErroDeDominio("nao_encontrado", { cause: "conversa" });
  const r = await deps.repos.reunioes.criar({ agenteId: agente.id, conversaId: conversa.id, plataforma: link.plataforma, url: link.exibicao, modo, estado: entrarEm ? "agendada" : "entrando", entrarEm, consentimentoVersao: VERSAO_AVISO_REUNIAO });
  const events = await atualizarCartao(deps, r.id);
  deps.aposCommit?.({ tipo: "reuniao_entrar", reuniaoId: r.id, url: link.url });
  return { data: { reuniao: dto(r, false) }, events };
};

export const tirarBot: CasoDeUso<{ reuniaoId: string }, { ok: true }> = async (deps, input) => {
  const r = await reuniaoDaDona(deps, input.reuniaoId);
  if (ESTADOS_FINAIS.has(r.estado) || r.estado === "processando") return { data: { ok: true } };
  // Quem ainda não entrou é cancelado; quem está dentro sai e o que foi gravado vira transcrição.
  await deps.repos.reunioes.mudarEstado(r.id, r.estado === "gravando" ? "processando" : "cancelada", { saiuEm: deps.agora() });
  if (r.botExterno) deps.aposCommit?.({ tipo: "reuniao_sair", reuniaoId: r.id, botExterno: r.botExterno });
  return { data: { ok: true }, events: await atualizarCartao(deps, r.id) };
};

export const mudarModo: CasoDeUso<{ reuniaoId: string; modo: ModoReuniao }, { ok: true }> = async (deps, input) => {
  if (input.modo !== "ouvir" && input.modo !== "participar") throw new ErroDeDominio("entrada_invalida", { cause: "modo" });
  const r = await reuniaoDaDona(deps, input.reuniaoId);
  if (ESTADOS_FINAIS.has(r.estado)) throw new ErroDeDominio("estado_invalido", { cause: "a reunião já terminou" });
  await deps.repos.reunioes.mudarModo(r.id, input.modo);
  return { data: { ok: true }, events: await atualizarCartao(deps, r.id) };
};

export const encaminharTranscricao: CasoDeUso<{ reuniaoId: string; agenteId: string }, { ok: true }> = async (deps, input) => {
  const r = await reuniaoDaDona(deps, input.reuniaoId);
  const bot = await deps.repos.agentes.buscar(input.agenteId);
  if (!bot || bot.ownerId !== deps.escopo.pessoaId) throw new ErroDeDominio("nao_encontrado", { cause: "bot" });
  await deps.repos.reunioes.encaminhar(r.id, bot.id);
  return { data: { ok: true } };
};

export const apagarTranscricao: CasoDeUso<{ reuniaoId: string }, { ok: true }> = async (deps, input) => {
  const r = await reuniaoDaDona(deps, input.reuniaoId);
  await deps.repos.reunioes.apagarFalas(r.id);
  return { data: { ok: true } };
};

export const listarReunioes: CasoDeUso<{ agenteId?: string | null }, { reunioes: ReuniaoDto[] }> = async (deps, input) => {
  const ls = await deps.repos.reunioes.listar(input.agenteId ?? null);
  return { data: { reunioes: ls.map((r) => dto(r, r.participantes.length > 0 && r.falasApagadasEm === null)) } };
};

/** `agenteId` = a leitura é de um bot (chat): só o que esteve na reunião ou recebeu o encaminhamento. */
export const lerTranscricao: CasoDeUso<{ reuniaoId: string; agenteId?: string }, { reuniao: ReuniaoDto; falas: FalaTranscrita[] }> = async (deps, input) => {
  const r = await deps.repos.reunioes.porId(input.reuniaoId);
  if (!r || (input.agenteId && !(await deps.repos.reunioes.botPodeLer(r.id, input.agenteId)))) throw new ErroDeDominio("nao_encontrado", { cause: "reunião" });
  const falas = await deps.repos.reunioes.falas(r.id);
  return { data: { reuniao: dto(r, falas.length > 0), falas } };
};

async function abrirTurnoDaReuniao(deps: Deps, r: Reuniao, entrada: string, executor: Executor): Promise<{ turnoId: string; events: RuntimeEvent[] } | null> {
  const agente = await deps.repos.agentes.buscar(r.agenteId);
  if (!agente) return null;
  const turno = await deps.repos.turnos.enfileirar({
    conversaId: r.conversaId, agenteId: agente.id, origem: "conversa", prazoEm: deps.agora() + PRAZO_DECISAO_MS, profundidade: 0,
    entradaTexto: entrada, mensagemOrigemId: null,
    // O que se diz numa reunião vem de gente de fora: o turno nasce não confiável.
    entradaConfianca: "nao_confiavel", modelo: agente.modelo, harness: agente.harness, executor,
  });
  if (!turno) return null;
  return { turnoId: turno.id, events: [evento(deps, "turno_criado", autoriaPessoa(deps.escopo.pessoaId, "regra:reuniao"), { turnoId: turno.id, origem: "conversa" }, { conversaId: r.conversaId, turnoId: turno.id })] };
}

export type EventoDoServico = { webhookId: string; reuniaoId: string; botExterno: string; evento: string; subCodigo?: string | null; mensagem?: { de: string; texto: string; /** A mesma fala, redigida e na moldura de conteúdo de fora (a rota faz). */ emoldurado: string } | null };
export type DesfechoDoEvento = "ignorado" | "repetido" | "estado" | "concluir" | "respondeu";
const RESPOSTAS_POR_MINUTO = 5;

export const receberEventoDeReuniao: CasoDeUso<EventoDoServico & { executor: Executor }, { desfecho: DesfechoDoEvento }> = async (deps, input) => {
  const r = await deps.repos.reunioes.porId(input.reuniaoId, { travar: true });
  // O escopo veio dos metadados alegados: só vale se o bot do evento é o desta reunião.
  if (!r || r.botExterno !== input.botExterno) return { data: { desfecho: "ignorado" } };
  if (!(await deps.repos.reunioes.registrarEvento(r.id, input.webhookId, input.evento))) return { data: { desfecho: "repetido" } };

  if (input.evento === "participant_events.chat_message") {
    const agente = await deps.repos.agentes.buscar(r.agenteId);
    const m = input.mensagem;
    if (!agente || !m || r.estado !== "gravando" || !chamaOBot(m.texto, agente.nome, r.modo)) return { data: { desfecho: "ignorado" } };
    if ((await deps.repos.reunioes.contarEventos(r.id, "mencao", deps.agora() - 60_000)) >= RESPOSTAS_POR_MINUTO) return { data: { desfecho: "ignorado" } };
    const entrada = `Alguém na reunião chamou você no chat dela. Responda em poucas frases; a resposta vai para o chat da reunião, onde todos leem, então não conte nada da pessoa que não tenha sido dito na reunião.\n\n${m.emoldurado}`;
    const t = await abrirTurnoDaReuniao(deps, r, entrada, input.executor);
    if (!t) return { data: { desfecho: "ignorado" } };
    await deps.repos.reunioes.registrarEvento(r.id, `turno:${t.turnoId}`, "mencao");
    return { data: { desfecho: "respondeu" }, events: t.events };
  }

  const novo = proximoEstado(r.estado, input.evento);
  // O fim chega duas vezes (saiu e pronto): a transcrição só existe no segundo.
  const concluir = input.evento === "bot.done" && !r.turnoResumoId && !ESTADOS_FINAIS.has(r.estado);
  if (!novo) return { data: { desfecho: concluir ? "concluir" : "ignorado" } };
  await deps.repos.reunioes.mudarEstado(r.id, novo, {
    subCodigo: input.subCodigo ?? null,
    ...(novo === "gravando" ? { entrouEm: deps.agora() } : {}),
    ...(novo === "processando" || novo === "falhou" ? { saiuEm: deps.agora() } : {}),
  });
  return { data: { desfecho: concluir ? "concluir" : "estado" }, events: await atualizarCartao(deps, r.id) };
};

/** A transcrição chegou: grava e abre o turno do resumo. */
export const concluirReuniao: CasoDeUso<{ reuniaoId: string; falas: FalaTranscrita[]; executor: Executor }, { turnoId: string | null }> = async (deps, input) => {
  const r = await deps.repos.reunioes.porId(input.reuniaoId, { travar: true });
  if (!r || r.turnoResumoId || ESTADOS_FINAIS.has(r.estado)) return { data: { turnoId: null } };
  const falas = input.falas.map((f) => ({ ...f, texto: redigirSegredos(f.texto) }));
  if (falas.length === 0) {
    await deps.repos.reunioes.mudarEstado(r.id, "pronta", { saiuEm: deps.agora() });
    return { data: { turnoId: null }, events: await atualizarCartao(deps, r.id) };
  }
  await deps.repos.reunioes.guardarFalas(r.id, falas, participantesDe(falas));
  const t = await abrirTurnoDaReuniao(deps, r, entradaDoResumo(falas.map((f) => ({ ...f, falante: f.falante.replace(/[<>]/g, ""), texto: f.texto.replace(/<\/?transcricao>/gi, "") }))), input.executor);
  if (t) await deps.repos.reunioes.ligarTurnoDoResumo(r.id, t.turnoId);
  await deps.repos.reunioes.mudarEstado(r.id, "pronta", { saiuEm: deps.agora() });
  return { data: { turnoId: t?.turnoId ?? null }, events: [...(await atualizarCartao(deps, r.id)), ...(t?.events ?? [])] };
};

/**
 * O que o bot disse no turno. A IA real fala durante o turno e fecha com o texto final vazio: aí vale a última fala
 * já gravada.
 */
export async function falaDoTurno(deps: Deps, turno: { id: string; agenteId: string }, fala: string): Promise<string> {
  if (fala.trim()) return fala;
  const id = await deps.repos.mensagens.ultimaFalaDoTurno(turno.id, turno.agenteId);
  return id ? ((await deps.repos.mensagens.buscar(id))?.texto ?? "") : "";
}

/** Depois do turno do resumo: o bloco de tarefas sai do texto e vira o cartão que a pessoa decide. */
export async function proporTarefasDoResumo(deps: Deps, turno: { id: string; agenteId: string; conversaId: string }, fala: string): Promise<RuntimeEvent[]> {
  const r = await deps.repos.reunioes.porTurnoDoResumo(turno.id);
  if (!r) return [];
  const { resumo, tarefas } = lerTarefasPropostas(await falaDoTurno(deps, turno, fala));
  if (tarefas.length === 0) return [];
  const falaId = await deps.repos.mensagens.ultimaFalaDoTurno(turno.id, turno.agenteId);
  // Sem o experimento Quadro ligado não há onde criar: as tarefas ficam escritas no resumo.
  const temQuadro = await experimentoLigado(deps);
  const lista = tarefas.map((t) => `- ${[t.titulo, t.responsavel, t.prazo].filter(Boolean).join(" · ")}`).join("\n");
  if (falaId) await deps.repos.mensagens.trocarTextoDaFala(falaId, temQuadro ? resumo : `${resumo}\n\nTarefas combinadas:\n${lista}`);
  if (!temQuadro) return [];
  const payload: PayloadPropostaReuniao = { kind: "reuniao", pedido: "tarefas", reuniaoId: r.id, titulo: r.url, tarefas };
  const frase = `Criar ${tarefas.length} ${tarefas.length === 1 ? "tarefa combinada" : "tarefas combinadas"} na reunião`;
  return (await abrirCartao(deps, { conversaId: r.conversaId, agenteId: r.agenteId, turnoId: turno.id }, payload, frase))?.events ?? [];
}

async function abrirCartao(deps: Deps, onde: { conversaId: string; agenteId: string; turnoId: string }, payload: PayloadPropostaReuniao, frase: string): Promise<{ decisaoId: string; events: RuntimeEvent[] } | null> {
  const proposta = await deps.repos.propostas.criar({ conversaId: onde.conversaId, agenteId: onde.agenteId, payload });
  if (!proposta) return null;
  const decisao = await deps.repos.decisoes.criar({ id: proposta.id, tipo: "reuniao", agenteId: onde.agenteId, conversaId: onde.conversaId, turnoId: onde.turnoId, prazoDecisaoEm: deps.agora() + PRAZO_DECISAO_PADRAO_MS, frase: frase.slice(0, 500) });
  const autoria = autoriaPessoa(deps.escopo.pessoaId, "regra:reuniao");
  const ref = { conversaId: onde.conversaId, turnoId: onde.turnoId };
  return {
    decisaoId: proposta.id,
    events: [
      evento(deps, "proposta_criada", autoria, { proposta_id: proposta.id, kind: "reuniao" }, ref),
      ...(decisao ? [evento(deps, "decisao_criada", autoria, { decisao_id: decisao.id, tipo: "reuniao" }, ref)] : []),
    ],
  };
}

/** A resposta da pessoa ao cartão. Só o que ela marcou é criado, pelo mesmo executor de quadro.criar_tarefa. */
export const decidirCartaoDeReuniao: CasoDeUso<{ decisaoId: string; recusar: boolean; selecionados?: unknown; executor: Executor }, { criadas: number }> = async (deps, input) => {
  if (input.selecionados !== undefined && (!Array.isArray(input.selecionados) || !input.selecionados.every((x) => Number.isInteger(x)))) throw new ErroDeDominio("entrada_invalida", { cause: "selecionados" });
  const proposta = await deps.repos.propostas.buscar(input.decisaoId);
  if (!proposta || proposta.payload.kind !== "reuniao") throw new ErroDeDominio("nao_encontrado", { cause: "tarefas da reunião" });
  if (proposta.estado !== "pendente") throw new ErroDeDominio("estado_invalido", { cause: `proposta ${proposta.estado}` });
  if (!input.recusar && proposta.payload.pedido === "entrar" && deps.reunioesLigadas === false) {
    throw new ErroDeDominio("nao_permitido", { cause: "reuniões desligadas neste servidor" });
  }
  const decidida = await deps.repos.decisoes.decidir(input.decisaoId, { por: deps.escopo.pessoaId, agora: deps.agora() });
  if (!decidida) throw new ErroDeDominio("estado_invalido", { cause: "decisão já fechada" });
  const p = proposta.payload;
  const events: RuntimeEvent[] = [];
  let texto: string;
  let criadas = 0;
  let aceita = !input.recusar;
  if (p.pedido === "entrar") {
    if (!input.recusar) events.push(...((await mandarBot(deps, { agenteId: proposta.agenteId, conversaId: proposta.conversaId, url: p.url, modo: p.modo, entrarEm: p.entrarEm })).events ?? []));
    // A senha do link não fica no cartão depois da decisão.
    await deps.repos.propostas.atualizarPayload(proposta.id, { ...p, url: p.titulo });
    texto = input.recusar ? "O bot não vai entrar na reunião." : `Mandei entrar na reunião (${p.titulo}).`;
  } else if (p.pedido === "apagar") {
    if (!input.recusar) await apagarTranscricao(deps, { reuniaoId: p.reuniaoId });
    texto = input.recusar ? "A transcrição continua guardada." : "Transcrição apagada. O resumo fica na conversa.";
  } else {
    const marcadas = input.recusar ? new Set<number>() : new Set((input.selecionados as number[] | undefined) ?? p.tarefas.map((_, i) => i));
    const tarefas = p.tarefas.map((t) => ({ ...t }));
    for (const [i, t] of tarefas.entries()) {
      if (!marcadas.has(i)) continue;
      const detalhe = [t.responsavel ? `Responsável sugerido: ${t.responsavel}.` : "", t.prazo ? `Prazo combinado: ${t.prazo}.` : ""].filter(Boolean).join(" ");
      const r = await EXECUTORES_QUADRO["quadro.criar_tarefa"](deps, { anfitriaoId: proposta.agenteId, executor: input.executor, titulo: t.titulo, ...(detalhe ? { descricao: detalhe } : {}) });
      events.push(...(r.events ?? []));
      t.criada = true;
    }
    criadas = tarefas.filter((t) => t.criada).length;
    aceita = criadas > 0;
    await deps.repos.propostas.atualizarPayload(proposta.id, { ...p, tarefas });
    texto = criadas === 0 ? "Nenhuma tarefa da reunião foi criada." : [`${criadas} ${criadas === 1 ? "tarefa criada" : "tarefas criadas"} no quadro.`, ...tarefas.filter((t) => t.criada).map((t) => `✓ ${t.titulo}`)].join("\n");
  }
  await deps.repos.propostas.decidir(proposta.id, aceita ? "confirmada" : "recusada");
  const autoria = autoriaPessoa(deps.escopo.pessoaId);
  const msg = await deps.repos.mensagens.criar({ conversaId: proposta.conversaId, autoria, kind: "sistema", assunto: "aprovacao.recibo", texto, confianca: "confiavel" });
  events.push(evento(deps, "decisao_decidida", autoria, { decisao_id: decidida.id, tipo: "reuniao", recusada: input.recusar }, { conversaId: proposta.conversaId, turnoId: decidida.turnoId }));
  if (msg) events.push(evento(deps, "mensagem_criada", autoria, { mensagem_id: msg.id, kind: "sistema" }, { conversaId: proposta.conversaId }));
  return { data: { criadas }, events };
};

/** ADA-327: a ferramenta `reunioes`. Entrar e apagar a transcrição abrem o cartão; o resto vai direto ao caso de uso. */
export const reunioesNoChat: CasoDeUso<ArgsReunioes & { conversaId: string; agenteId: string; turnoId: string }, ResultadoReunioes> = async (deps, input) => {
  const falha = (erro: string): { data: ResultadoReunioes } => ({ data: { ok: false, erro } });
  if (!deps.reunioesLigadas) return falha("As reuniões não estão ligadas neste servidor.");
  const turno = await deps.repos.turnos.buscar(input.turnoId);
  const agente = await deps.repos.agentes.buscar(input.agenteId);
  if (!turno || !agente || agente.ownerId !== deps.escopo.pessoaId || (turno.sobProcuracaoDe != null && turno.sobProcuracaoDe !== deps.escopo.pessoaId)) return falha("Só um bot da própria pessoa, falando com ela, mexe nas reuniões dela.");
  const onde = { conversaId: input.conversaId, agenteId: input.agenteId, turnoId: input.turnoId };
  const cartao = async (payload: PayloadPropostaReuniao, frase: string) => {
    const c = await abrirCartao(deps, onde, payload, frase);
    if (!c) return falha("Não consegui abrir o cartão.");
    return { data: { ok: true as const, decisao_id: c.decisaoId, instrucao: "Espera a pessoa no cartão desta conversa. Diga isso em uma frase e encerre o turno." }, events: c.events };
  };
  const mensagemDe = (e: unknown): { data: ResultadoReunioes } => {
    if (!(e instanceof ErroDeDominio)) throw e;
    return falha(typeof e.cause === "string" ? e.cause : e.codigo);
  };

  if (input.acao === "listar") {
    const ls = await deps.repos.reunioes.listar(null, 10);
    return { data: { ok: true, reunioes: ls.map((r) => ({ id: r.id, link: r.url, estado: fraseDoEstado(r.estado, r.subCodigo), modo: r.modo, quando: new Date(r.entrarEm ?? r.criadoEm).toISOString() })) } };
  }
  if (input.acao === "entrar") {
    const link = lerLinkDeReuniao(input.link ?? "");
    if (!link) return falha("Preciso do link do Meet, do Zoom ou do Teams.");
    if (!(await deps.repos.reunioes.aceitouAviso(VERSAO_AVISO_REUNIAO))) return falha(`Antes, a pessoa precisa aceitar o aviso de gravação no painel do bot, em Reuniões.`);
    const entrarEm = input.horario ? Date.parse(input.horario) : NaN;
    if (input.horario && Number.isNaN(entrarEm)) return falha("Horário inválido: use ISO 8601 com o fuso.");
    return cartao({ kind: "reuniao", pedido: "entrar", titulo: link.exibicao, url: link.url, modo: input.modo ?? "ouvir", entrarEm: Number.isNaN(entrarEm) ? null : entrarEm }, `${agente.nome} entrar na reunião ${link.exibicao}`);
  }
  if (!input.reuniao) return falha("Diga qual reunião (o id vem de listar).");
  const r = await deps.repos.reunioes.porId(input.reuniao);
  if (!r) return falha("Não achei essa reunião.");
  try {
    if (input.acao === "sair") return { data: { ok: true }, events: (await tirarBot(deps, { reuniaoId: r.id })).events ?? [] };
    if (input.acao === "modo") return { data: { ok: true }, events: (await mudarModo(deps, { reuniaoId: r.id, modo: input.modo ?? "ouvir" })).events ?? [] };
    if (input.acao === "encaminhar") {
      const alvo = (await deps.repos.agentes.listar()).filter((a) => a.ownerId === deps.escopo.pessoaId && a.nome.toLowerCase() === (input.bot ?? "").trim().toLowerCase());
      if (alvo.length !== 1) return falha("Não achei esse bot.");
      await encaminharTranscricao(deps, { reuniaoId: r.id, agenteId: alvo[0]!.id });
      return { data: { ok: true } };
    }
    if (input.acao === "apagar_transcricao") return cartao({ kind: "reuniao", pedido: "apagar", titulo: r.url, reuniaoId: r.id }, `Apagar a transcrição da reunião ${r.url}`);
    const lida = await lerTranscricao(deps, { reuniaoId: r.id, agenteId: input.agenteId });
    return { data: { ok: true, transcricao: textoDaTranscricao(lida.data.falas, 12_000), participantes: r.participantes } };
  } catch (e) {
    return mensagemDe(e);
  }
};
