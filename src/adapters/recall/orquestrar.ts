// ADA-327: as chamadas ao serviço de reunião, sempre fora de transação: lê, chama, grava.
import type { ClienteRecall } from "../../contracts/cliente-recall.ts";
import type { EfeitoAposCommit } from "../../contracts/acoes.ts";
import type { Executor } from "../../contracts/evento.ts";
import type { RuntimeEvent } from "../../contracts/evento.ts";
import { mensagemDeEntrada } from "../../domain/reunioes/consentimento.ts";
import { log } from "../../obs/log.ts";
import type { Escopo } from "../../shared/types.ts";
import { atualizarCartao, concluirReuniao } from "../../use-cases/reunioes/index.ts";
import type { Deps } from "../../use-cases/tipos.ts";

export type DepsOrquestrar = {
  /** Uma transação no escopo da dona; os eventos devolvidos são gravados nela. */
  comEventos<T>(escopo: Escopo, fn: (d: Deps) => Promise<{ data: T; events?: RuntimeEvent[] }>): Promise<T>;
  cliente: ClienteRecall;
  transcritor: "recall" | "legendas";
  executor(): Executor;
};

type EfeitoDeReuniao = Extract<EfeitoAposCommit, { tipo: "reuniao_entrar" | "reuniao_sair" }>;
const causa = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 80);

export function criarOrquestradorDeReunioes(o: DepsOrquestrar) {
  async function entrar(escopo: Escopo, reuniaoId: string, url: string): Promise<void> {
    const dados = await o.comEventos(escopo, async (d) => {
      const r = await d.repos.reunioes.porId(reuniaoId);
      const agente = r ? await d.repos.agentes.buscar(r.agenteId) : null;
      const pessoa = await d.repos.pessoas.buscar(escopo.pessoaId);
      return { data: r && agente ? { r, nomeDoBot: agente.nome, pessoa: pessoa?.nome ?? "quem me convidou" } : null };
    });
    if (!dados || (dados.r.estado !== "entrando" && dados.r.estado !== "agendada")) return;
    let botExterno: string;
    try {
      botExterno = (await o.cliente.criarBot({
        urlReuniao: url, nomeDoBot: dados.nomeDoBot, entrarEm: dados.r.entrarEm, mensagemDeEntrada: mensagemDeEntrada(dados.nomeDoBot, dados.pessoa),
        receberChat: true, transcricao: o.transcritor, metadados: { tenant: escopo.tenantId, pessoa: escopo.pessoaId, reuniao: reuniaoId },
      })).recallBotId;
    } catch (e) {
      log("aviso", "reuniao_entrar_falhou", { reuniao_id: reuniaoId, causa: causa(e) });
      await o.comEventos(escopo, async (d) => {
        await d.repos.reunioes.mudarEstado(reuniaoId, "falhou", { subCodigo: "servico_recusou" });
        return { data: null, events: await atualizarCartao(d, reuniaoId) };
      });
      return;
    }
    const cancelada = await o.comEventos(escopo, async (d) => {
      const r = await d.repos.reunioes.porId(reuniaoId, { travar: true });
      await d.repos.reunioes.ligarBotExterno(reuniaoId, botExterno);
      return { data: r?.estado === "cancelada" };
    });
    // Cancelada enquanto o serviço respondia: o bot não pode ficar.
    if (cancelada) await o.cliente.tirarBot(botExterno);
  }

  /** Busca a transcrição, grava, abre o resumo e só então pede para apagar a mídia. */
  async function concluir(escopo: Escopo, reuniaoId: string, botExterno: string): Promise<void> {
    try {
      const falas = await o.cliente.transcricao(botExterno);
      await o.comEventos(escopo, (d) => concluirReuniao(d, { reuniaoId, falas, executor: o.executor() }));
      await o.cliente.apagarMidia(botExterno);
    } catch (e) {
      log("aviso", "reuniao_concluir_falhou", { reuniao_id: reuniaoId, causa: causa(e) });
    }
  }

  return {
    concluir,
    async efeito(escopo: Escopo, e: EfeitoDeReuniao): Promise<void> {
      if (e.tipo === "reuniao_entrar") return entrar(escopo, e.reuniaoId, e.url);
      await o.cliente.tirarBot(e.botExterno).catch((erro: unknown) => log("aviso", "reuniao_sair_falhou", { reuniao_id: e.reuniaoId, causa: causa(erro) }));
    },
  };
}
