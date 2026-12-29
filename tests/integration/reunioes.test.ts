import { randomUUID } from "node:crypto";
import { autoriaAgente } from "../../src/use-cases/autoria-evento.ts";
import { emitirPlanoTurno } from "../../src/use-cases/emitir-plano-turno.ts";
import { propagarSessaoDoTurno } from "../../src/use-cases/sessao-do-turno.ts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { criarRecallFalso, type RecallFalso } from "../../src/adapters/recall/falso.ts";
import { criarOrquestradorDeReunioes } from "../../src/adapters/recall/orquestrar.ts";
import { criarRotasReunioes } from "../../src/adapters/http/rotas/reunioes.ts";
import { executar, type DentroDeTx } from "../../src/adapters/http/rotas/dentro-de-tx.ts";
import type { EfeitoAposCommit } from "../../src/contracts/acoes.ts";
import { vincularEscopo } from "../../src/db/tx.ts";
import { VERSAO_AVISO_REUNIAO } from "../../src/domain/reunioes/consentimento.ts";
import { assinar } from "../../src/services/assinatura-recall.ts";
import type { Escopo, Tx } from "../../src/shared/types.ts";
import { aceitarAvisoDeReuniao, decidirCartaoDeReuniao, encaminharTranscricao, lerTranscricao, mandarBot, proporTarefasDoResumo, reunioesNoChat } from "../../src/use-cases/reunioes/index.ts";
import type { Deps } from "../../src/use-cases/tipos.ts";
import { aplicarLoteQuadro } from "../../src/use-cases/quadro.ts";
import { depsSobre } from "../helpers/deps-l7.ts";
import { agenteComConversa } from "../helpers/fabricas.ts";
import { PESSOA_ANA, PESSOA_MARLON, TENANT_PADRAO } from "../helpers/ids.ts";
import { describeIntegracao } from "../helpers/integracao.ts";
import { servidorDeTeste, type ServidorDeTeste } from "../helpers/servidor-de-teste.ts";
import { withRollback } from "../helpers/with-rollback.ts";

/** ADA-327 no Postgres, com o serviço de reunião falso: do pedido ao bot até a tarefa aprovada. */
const DONA: Escopo = { tenantId: TENANT_PADRAO, pessoaId: PESSOA_ANA };
const OUTRA: Escopo = { tenantId: TENANT_PADRAO, pessoaId: PESSOA_MARLON };
const SEGREDO = `whsec_${Buffer.from("segredo de teste").toString("base64")}`;
const LINK = "https://us02web.zoom.us/j/1234567890?pwd=senha";

let trx: Tx;
const efeitos: EfeitoAposCommit[] = [];
const depsDe = (escopo: Escopo): Deps => ({ ...depsSobre(trx, escopo).deps, reunioesLigadas: true, aposCommit: (e) => void efeitos.push(e) });
const dentro: DentroDeTx = async (escopo, fn) => {
  await vincularEscopo(trx, escopo);
  return fn(depsDe(escopo));
};

describeIntegracao("ADA-327: bot em reuniões", () => {
  let srv: ServidorDeTeste;
  let recall: RecallFalso;
  let ligado = true;
  let n = 0;
  const concluidas: Promise<void>[] = [];

  const orquestrador = () => criarOrquestradorDeReunioes({ comEventos: (escopo, fn) => dentro(escopo, (d) => executar(d, (dd) => fn(dd), undefined)), cliente: recall, transcritor: "recall", executor: () => "catcher" });
  const rodarEfeitos = async () => {
    for (const e of efeitos.splice(0)) if (e.tipo === "reuniao_entrar" || e.tipo === "reuniao_sair") await orquestrador().efeito(DONA, e);
  };

  beforeAll(async () => {
    recall = criarRecallFalso();
    srv = await servidorDeTeste(criarRotasReunioes({
      dentro, agora: () => Date.now(), ligadoPara: () => ligado, indisponivel: null, segredoWebhook: SEGREDO, executor: () => "catcher",
      concluir: (escopo, id, bot) => { const p = orquestrador().concluir(escopo, id, bot); concluidas.push(p); return p; },
    }));
  });
  afterAll(() => srv.close());

  async function webhook(evento: string, alvo: { reuniaoId: string; bot: string; escopo?: Escopo }, extra: Record<string, unknown> = {}, segredo = SEGREDO) {
    const escopo = alvo.escopo ?? DONA;
    const corpo = JSON.stringify({ event: evento, data: { data: extra, bot: { id: alvo.bot, metadata: { tenant: escopo.tenantId, pessoa: escopo.pessoaId, reuniao: alvo.reuniaoId } } } });
    const id = `msg_${++n}`;
    const ts = Math.floor(Date.now() / 1000);
    const r = await fetch(`${srv.url}/api/recall/eventos`, { method: "POST", headers: { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": assinar(segredo, id, ts, corpo) }, body: corpo });
    return { status: r.status, corpo: (await r.json()) as { codigo: string } };
  }

  async function reuniaoNoAr(t: Tx, modo: "ouvir" | "participar" = "ouvir") {
    trx = t;
    efeitos.length = 0;
    const { agenteId, conversaId } = await agenteComConversa(t, DONA, { nome: "Elis" });
    await dentro(DONA, (d) => aceitarAvisoDeReuniao(d, { versao: VERSAO_AVISO_REUNIAO }));
    const { reuniao } = await dentro(DONA, (d) => executar(d, mandarBot, { agenteId, conversaId, url: LINK, modo }));
    await rodarEfeitos();
    const r = (await dentro(DONA, (d) => d.repos.reunioes.porId(reuniao.id)))!;
    return { agenteId, conversaId, id: r.id, bot: r.botExterno! };
  }

  it("sem o aviso aceito o bot não vai; aceito, entra com o nome dele, avisa no chat e a senha não fica guardada", () =>
    withRollback(DONA, async (t) => {
      trx = t;
      const { agenteId, conversaId } = await agenteComConversa(t, DONA, { nome: "Elis" });
      await expect(dentro(DONA, (d) => mandarBot(d, { agenteId, conversaId, url: LINK }))).rejects.toMatchObject({ codigo: "estado_invalido" });
      const m = await reuniaoNoAr(t);
      const pedido = recall.pedidos.at(-1)!;
      expect(pedido).toMatchObject({ urlReuniao: LINK, nomeDoBot: "Elis" });
      expect(pedido.mensagemDeEntrada).toContain("transcrevendo");
      const r = await dentro(DONA, (d) => d.repos.reunioes.porId(m.id));
      expect([r?.url, r?.estado]).toEqual(["https://us02web.zoom.us/j/1234567890", "entrando"]);
    }));

  it("mandado pelo painel (sem conversa), o cartão cai na conversa que o bot já tem", () =>
    withRollback(DONA, async (t) => {
      trx = t;
      const { agenteId, conversaId } = await agenteComConversa(t, DONA, { nome: "Elis" });
      await dentro(DONA, (d) => aceitarAvisoDeReuniao(d, { versao: VERSAO_AVISO_REUNIAO }));
      const { reuniao } = await dentro(DONA, (d) => executar(d, mandarBot, { agenteId, url: LINK }));
      expect(reuniao.conversaId).toBe(conversaId);
      // O cartão precisa ficar no chat: aviso sem assunto registrado iria para a Atividade e a dona nunca o veria.
      const [cartao] = await t<{ assunto: string }[]>`select assunto from mensagens where conversa_id = ${conversaId} and payload->>'kind' = 'reuniao'`;
      expect(cartao?.assunto).toBe("reuniao.estado");
    }));

  it("o webhook exige assinatura e o bot certo, anda o estado num cartão só e respeita a flag", () =>
    withRollback(DONA, async (t) => {
      const m = await reuniaoNoAr(t);
      const alvo = { reuniaoId: m.id, bot: m.bot };
      expect((await webhook("bot.in_call_recording", alvo, {}, `whsec_${Buffer.from("outro").toString("base64")}`)).status).toBe(401);
      expect((await webhook("bot.in_call_recording", { ...alvo, bot: "bot-de-outro" })).corpo.codigo).toBe("ignorado");
      expect((await webhook("bot.in_call_recording", { ...alvo, escopo: OUTRA })).corpo.codigo).toBe("ignorado");
      ligado = false;
      expect((await webhook("bot.in_call_recording", alvo)).corpo.codigo).toBe("desligado");
      ligado = true;
      await dentro(DONA, async () => {});
      expect((await webhook("bot.in_call_recording", alvo)).corpo.codigo).toBe("estado");
      expect((await webhook("bot.joining_call", alvo)).corpo.codigo).toBe("ignorado");
      const cartoes = (await dentro(DONA, (d) => d.repos.mensagens.listarDaConversa(m.conversaId))).filter((x) => x.payload?.kind === "reuniao");
      expect(cartoes.map((c) => c.payload)).toEqual([expect.objectContaining({ estado: "gravando", frase: "na reunião" })]);
    }));

  it("no modo participar responde só quando chamado, num turno sem ferramentas; no modo ouvir não responde", () =>
    withRollback(DONA, async (t) => {
      const ouve = await reuniaoNoAr(t);
      await webhook("bot.in_call_recording", { reuniaoId: ouve.id, bot: ouve.bot });
      const fala = (texto: string) => ({ data: { text: texto }, participant: { name: "Beto" } });
      expect((await webhook("participant_events.chat_message", { reuniaoId: ouve.id, bot: ouve.bot }, fala("Elis, o que decidimos?"))).corpo.codigo).toBe("ignorado");
      const m = await reuniaoNoAr(t, "participar");
      const alvo = { reuniaoId: m.id, bot: m.bot };
      await webhook("bot.in_call_recording", alvo);
      expect((await webhook("participant_events.chat_message", alvo, fala("bom dia a todos"))).corpo.codigo).toBe("ignorado");
      expect((await webhook("participant_events.chat_message", alvo, fala("Elis, o que decidimos?"))).corpo.codigo).toBe("respondeu");
      const [turno] = await dentro(DONA, (d) => d.repos.turnos.vivosDaConversa(m.conversaId));
      expect(turno).toMatchObject({ entradaConfianca: "nao_confiavel" });
      expect(await dentro(DONA, (d) => d.repos.reunioes.ehTurnoDeReuniao(turno!.id))).toBe(true);
    }));

  it("no fim grava quem falou, apaga a mídia, pede o resumo e só cria no quadro a tarefa que a pessoa marcou", () =>
    withRollback(DONA, async (t) => {
      const m = await reuniaoNoAr(t);
      recall.falas = [{ falante: "Ana", texto: "Vamos lançar sexta.", inicioMs: 0, fimMs: 900 }, { falante: "Beto", texto: "Eu escrevo o post.", inicioMs: 1000, fimMs: 2000 }];
      const alvo = { reuniaoId: m.id, bot: m.bot };
      await webhook("bot.in_call_recording", alvo);
      await webhook("bot.call_ended", alvo);
      expect((await webhook("bot.done", alvo)).corpo.codigo).toBe("concluir");
      await Promise.all(concluidas.splice(0));
      expect(recall.midiasApagadas).toContain(m.bot);
      const r = (await dentro(DONA, (d) => d.repos.reunioes.porId(m.id)))!;
      expect([r.estado, r.participantes]).toEqual(["pronta", ["Ana", "Beto"]]);

      const turno = (await dentro(DONA, (d) => d.repos.turnos.buscar(r.turnoResumoId!)))!;
      expect(turno.entradaTexto).toContain("Beto: Eu escrevo o post.");
      await dentro(DONA, (d) => d.repos.preferencias.gravar({ experimentos: { quadro: true } }));
      await dentro(DONA, (d) => aplicarLoteQuadro(d, { autor: { tipo: "pessoa" }, anfitriaoId: m.agenteId, executor: "catcher", ops: [{ tipo: "criar_quadro", meta: "Lançar" }] }));
      // Como a IA real entrega: a fala já gravada no meio do turno e o texto final vazio.
      await dentro(DONA, (d) => d.repos.mensagens.criar({ conversaId: turno.conversaId, turnoId: turno.id, autoria: autoriaAgente({ agenteId: turno.agenteId, contaDeExecucao: DONA.pessoaId, executor: "local" }), kind: "texto", texto: "Decidiram lançar.\n\nTAREFAS\n- Escrever o post | Beto | sexta\n- Avisar o time | |\nFIM", confianca: "nao_confiavel" }));
      await dentro(DONA, async (d) => d.repos.events.gravarComOutbox(await proporTarefasDoResumo(d, turno, "")));
      const tarefas = async () => Number((await t`SELECT count(*)::int AS n FROM quadro_tarefas WHERE owner_id = ${DONA.pessoaId}`)[0]!.n);
      const antes = await tarefas();
      const [semQuadro] = await t<{ n: number }[]>`SELECT count(*)::int AS n FROM decisoes WHERE tipo = 'reuniao' AND conversa_id = ${m.conversaId}`;
      expect(semQuadro!.n).toBe(1);
      const [decisao] = await t<{ id: string }[]>`SELECT id FROM decisoes WHERE tipo = 'reuniao' AND conversa_id = ${m.conversaId}`;
      const feito = await dentro(DONA, (d) => executar(d, decidirCartaoDeReuniao, { decisaoId: decisao!.id, recusar: false, selecionados: [0], executor: "catcher" }));
      expect(feito.criadas).toBe(1);
      expect(await tarefas()).toBe(antes + 1);
    }));

  it("a transcrição é só da dona e do bot que esteve lá, até ela encaminhar", () =>
    withRollback(DONA, async (t) => {
      const m = await reuniaoNoAr(t);
      await dentro(DONA, (d) => d.repos.reunioes.guardarFalas(m.id, [{ falante: "Ana", texto: "segredo da reunião", inicioMs: 0, fimMs: 1 }], ["Ana"]));
      const { agenteId: outroBot } = await agenteComConversa(t, DONA, { nome: "Rui" });
      await expect(dentro(DONA, (d) => lerTranscricao(d, { reuniaoId: m.id, agenteId: outroBot }))).rejects.toMatchObject({ codigo: "nao_encontrado" });
      await expect(dentro(OUTRA, (d) => lerTranscricao(d, { reuniaoId: m.id }))).rejects.toMatchObject({ codigo: "nao_encontrado" });
      await dentro(DONA, (d) => encaminharTranscricao(d, { reuniaoId: m.id, agenteId: outroBot }));
      expect((await dentro(DONA, (d) => lerTranscricao(d, { reuniaoId: m.id, agenteId: outroBot }))).data.falas).toHaveLength(1);
    }));

  it("pelo chat, entrar só abre o cartão; o bot vai depois do ok, e a senha sai do cartão", () =>
    withRollback(DONA, async (t) => {
      trx = t;
      efeitos.length = 0;
      const { agenteId, conversaId, repos } = await agenteComConversa(t, DONA, { nome: "Elis" });
      await dentro(DONA, (d) => aceitarAvisoDeReuniao(d, { versao: VERSAO_AVISO_REUNIAO }));
      const turno = (await repos.turnos.enfileirar({ conversaId, agenteId, origem: "conversa", prazoEm: Date.now() + 60_000, profundidade: 0, entradaTexto: "entra neste link", mensagemOrigemId: null, entradaConfianca: "confiavel", modelo: "claude-haiku-4-5-20251001", harness: "claude-cli", executor: "catcher" }))!;
      const r = await dentro(DONA, (d) => executar(d, reunioesNoChat, { acao: "entrar", link: LINK, conversaId, agenteId, turnoId: turno.id }));
      expect(r).toMatchObject({ ok: true, decisao_id: expect.any(String) });
      expect(efeitos).toEqual([]);
      await dentro(DONA, (d) => executar(d, decidirCartaoDeReuniao, { decisaoId: (r as { decisao_id: string }).decisao_id, recusar: false, executor: "catcher" }));
      expect(efeitos.map((e) => e.tipo)).toEqual(["reuniao_entrar"]);
      const proposta = await dentro(DONA, (d) => d.repos.propostas.buscar((r as { decisao_id: string }).decisao_id));
      expect(JSON.stringify(proposta?.payload)).not.toContain("senha");
    }));

  it("no modo participar, menção isola todo contexto privado da dona e não grava sessão na conversa", () =>
    withRollback(DONA, async (t) => {
      const m = await reuniaoNoAr(t, "participar");
      const alvo = { reuniaoId: m.id, bot: m.bot };
      await t`insert into agente_memorias (tenant_id, owner_id, agente_id, tipo, texto, origem) values (${DONA.tenantId}, ${DONA.pessoaId}, ${m.agenteId}, 'fato', 'MEMORIA-SECRETA-DA-DONA', 'agente')`;
      await dentro(DONA, (d) => d.repos.conversas.atualizarSessaoCli(m.conversaId, "sessao-privada-da-dona", "catcher", "claude-cli", null));
      await webhook("bot.in_call_recording", alvo);
      expect((await webhook("participant_events.chat_message", alvo, { data: { text: "Elis, resume?" }, participant: { name: "Beto" } })).corpo.codigo).toBe("respondeu");
      const [turno] = await dentro(DONA, (d) => d.repos.turnos.vivosDaConversa(m.conversaId));
      const plano = await dentro(DONA, (d) => emitirPlanoTurno(d, { turnoId: turno!.id, machineId: randomUUID(), executor: "catcher" }));
      expect(plano.data.entrada.sessaoCli).toBeNull();
      expect(plano.data.promptSistema).not.toContain("MEMORIA-SECRETA-DA-DONA");
      expect(plano.data.entrada.texto).not.toContain("MEMORIA-SECRETA-DA-DONA");
      expect(plano.data.catalogo.servidores).toEqual([]);
      await dentro(DONA, (d) => propagarSessaoDoTurno(d, { turno: turno!, sessaoCli: "sessao-da-reuniao", executor: "catcher", harness: "claude-cli", maquinaBifurca: false }));
      const conv = await dentro(DONA, (d) => d.repos.conversas.buscar(m.conversaId));
      expect(conv?.sessaoCli).toBe("sessao-privada-da-dona");
    }));

  it("desligar reunioesLigadas depois de abrir o cartão impede entrar ao aprovar", () =>
    withRollback(DONA, async (t) => {
      trx = t;
      efeitos.length = 0;
      const { agenteId, conversaId, repos } = await agenteComConversa(t, DONA, { nome: "Elis" });
      await dentro(DONA, (d) => aceitarAvisoDeReuniao(d, { versao: VERSAO_AVISO_REUNIAO }));
      const turno = (await repos.turnos.enfileirar({ conversaId, agenteId, origem: "conversa", prazoEm: Date.now() + 60_000, profundidade: 0, entradaTexto: "entra", mensagemOrigemId: null, entradaConfianca: "confiavel", modelo: "claude-haiku-4-5-20251001", harness: "claude-cli", executor: "catcher" }))!;
      const r = await dentro(DONA, (d) => executar(d, reunioesNoChat, { acao: "entrar", link: LINK, conversaId, agenteId, turnoId: turno.id }));
      if (!r.ok) throw new Error(r.erro);
      await expect(executar({ ...depsDe(DONA), reunioesLigadas: false }, decidirCartaoDeReuniao, { decisaoId: r.decisao_id!, recusar: false, executor: "catcher" })).rejects.toMatchObject({ codigo: "nao_permitido" });
      expect(efeitos).toEqual([]);
    }));
});
