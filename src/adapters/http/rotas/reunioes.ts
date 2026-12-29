// ADA-327: as rotas das reuniões. As da dona exigem a flag `reunioes.bot`; o webhook do serviço é público e só no
// modo compartilhado. O escopo do webhook vem dos metadados que o nod pôs no bot, conferidos dentro da transação.
import type { RespostaMutacao } from "../../../contracts/api.ts";
import type { Executor } from "../../../contracts/evento.ts";
import type { ModoReuniao } from "../../../contracts/reunioes.ts";
import { ErroDeDominio } from "../../../domain/erro.ts";
import { redigirSegredos } from "../../../domain/segredos.ts";
import { envolverNaoConfiavel } from "../../mcp-proxy/moldura.ts";
import { AVISO_DE_GRAVACAO, VERSAO_AVISO_REUNIAO } from "../../../domain/reunioes/consentimento.ts";
import { CORPO_MAX_WEBHOOK } from "../../../domain/rotina-webhook.ts";
import { log } from "../../../obs/log.ts";
import { conferirAssinatura } from "../../../services/assinatura-recall.ts";
import type { Escopo } from "../../../shared/types.ts";
import { aceitarAvisoDeReuniao, apagarTranscricao, encaminharTranscricao, lerTranscricao, listarReunioes, mandarBot, mudarModo, receberEventoDeReuniao, tirarBot, type DesfechoDoEvento } from "../../../use-cases/reunioes/index.ts";
import type { CtxPublico, Ctx, Rota } from "../roteador.ts";
import { lerBruto } from "../util.ts";
import { ipDe } from "./conta.ts";
import { executar, type DentroDeTx } from "./dentro-de-tx.ts";
import { corpoObjeto, texto, textoOpcional } from "./executar-caso.ts";
import { criarLimites } from "./webhook.ts";

export type DepsRotasReunioes = {
  dentro: DentroDeTx;
  agora(): number;
  ligadoPara(escopo: Escopo): boolean;
  /** Sem a chave, o segredo do webhook ou o endereço público, o motivo escrito; nunca cai num falso. */
  indisponivel: string | null;
  segredoWebhook: string;
  executor(): Executor;
  /** Depois do 200 do fim da reunião: busca a transcrição (fora de transação). */
  concluir(escopo: Escopo, reuniaoId: string, botExterno: string): Promise<void>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Do corpo do serviço para o que o caso de uso entende; null = não é de uma reunião do nod. */
export function lerEventoDoServico(corpo: unknown): { tenant: string; pessoa: string; reuniao: string; botExterno: string; evento: string; subCodigo: string | null; mensagem: { de: string; texto: string } | null } | null {
  const data = obj(obj(corpo).data);
  const bot = obj(data.bot);
  const meta = obj(bot.metadata);
  const evento = str(obj(corpo).event), botExterno = str(bot.id), tenant = str(meta.tenant), pessoa = str(meta.pessoa), reuniao = str(meta.reuniao);
  if (!evento || !botExterno || !UUID.test(tenant) || !UUID.test(pessoa) || !UUID.test(reuniao)) return null;
  const interno = obj(data.data);
  const falaNoChat = str(obj(interno.data).text);
  return {
    tenant, pessoa, reuniao, botExterno, evento: evento.slice(0, 100), subCodigo: str(interno.sub_code).slice(0, 100) || null,
    mensagem: evento === "participant_events.chat_message" && falaNoChat ? { de: str(obj(interno.participant).name).slice(0, 100) || "Alguém", texto: falaNoChat.slice(0, 2000) } : null,
  };
}

export function criarRotasReunioes(deps: DepsRotasReunioes): Rota[] {
  const limites = criarLimites(deps.agora);
  const ligada = (escopo: Escopo): void => {
    if (!deps.ligadoPara(escopo)) throw new ErroDeDominio("nao_permitido", { cause: "reuniões desligadas" });
  };
  const ok = (ctx: Ctx, ids: Record<string, string> = {}): void => {
    const resposta: RespostaMutacao = { ok: true, ids };
    ctx.json(200, resposta);
  };
  const id = (ctx: Ctx): string => {
    const v = ctx.params.id ?? "";
    if (!UUID.test(v)) throw new ErroDeDominio("nao_encontrado", { cause: "id" });
    return v;
  };
  const modoDe = (v: unknown): ModoReuniao => (v === "participar" ? "participar" : "ouvir");

  async function eventos(ctx: CtxPublico): Promise<void> {
    if (ctx.req.headers.origin !== undefined) return ctx.json(403, { codigo: "nao_permitido" });
    let cru: Buffer;
    try {
      cru = await lerBruto(ctx.req, CORPO_MAX_WEBHOOK);
    } catch (e) {
      if (e instanceof RangeError) return ctx.json(413, { codigo: "corpo_grande" });
      throw e;
    }
    const bruto = cru.toString("utf8");
    const assinatura = conferirAssinatura(deps.segredoWebhook, ctx.req.headers, bruto, deps.agora());
    if (!assinatura.ok) {
      // Só quem erra a assinatura gasta o limite do IP: o serviço manda muitas mensagens do mesmo lugar.
      return limites.passa(ipDe(ctx.req), null) ? ctx.json(401, { codigo: "nao_permitido" }) : ctx.json(429, { codigo: "limite" });
    }
    let corpo: unknown = null;
    try { corpo = JSON.parse(bruto) as unknown; } catch { corpo = null; }
    const e = lerEventoDoServico(corpo);
    if (!e) return ctx.json(200, { codigo: "ignorado" });
    const escopo: Escopo = { tenantId: e.tenant, pessoaId: e.pessoa };
    // Flag desligada: 200 sem efeito. É o interruptor de emergência.
    if (!deps.ligadoPara(escopo)) return ctx.json(200, { codigo: "desligado" });
    const r = await deps.dentro(escopo, (d) => executar(d, receberEventoDeReuniao, { webhookId: assinatura.id.slice(0, 100), reuniaoId: e.reuniao, botExterno: e.botExterno, evento: e.evento, subCodigo: e.subCodigo, mensagem: e.mensagem ? { ...e.mensagem, emoldurado: envolverNaoConfiavel(redigirSegredos(`${e.mensagem.de}: ${e.mensagem.texto}`.slice(0, 2000)), "reuniao", true) } : null, executor: deps.executor() }));
    const desfecho: DesfechoDoEvento = r.desfecho;
    ctx.json(200, { codigo: desfecho });
    if (desfecho === "concluir") void deps.concluir(escopo, e.reuniao, e.botExterno).catch(() => log("aviso", "reuniao_concluir_falhou", { reuniao_id: e.reuniao }));
  }

  return [
    ...(deps.indisponivel === null ? [{ metodo: "POST" as const, padrao: /^\/recall\/eventos$/, publica: true as const, handler: eventos }] : []),
    {
      metodo: "GET",
      padrao: /^\/agentes\/(?<id>[^/]+)\/reunioes$/,
      async handler(ctx) {
        const ligado = deps.ligadoPara(ctx.escopo);
        const agenteId = id(ctx);
        const r = await deps.dentro(ctx.escopo, async (d) => ({
          reunioes: ligado ? (await listarReunioes(d, { agenteId })).data.reunioes : [],
          avisoAceito: await d.repos.reunioes.aceitouAviso(VERSAO_AVISO_REUNIAO),
        }));
        ctx.json(200, { ligado, indisponivel: deps.indisponivel, aviso: { versao: VERSAO_AVISO_REUNIAO, texto: AVISO_DE_GRAVACAO }, ...r });
      },
    },
    {
      metodo: "GET",
      padrao: /^\/reunioes\/(?<id>[^/]+)$/,
      async handler(ctx) {
        ligada(ctx.escopo);
        ctx.json(200, await deps.dentro(ctx.escopo, (d) => executar(d, lerTranscricao, { reuniaoId: id(ctx) })));
      },
    },
    // Sem o serviço (servidor local ou sem chave) as ações não existem; a leitura segue, para a tela dizer o motivo.
    ...(deps.indisponivel !== null ? [] : ([
    {
      metodo: "POST", acao: "reunioes.aceitar_aviso",
      padrao: /^\/preferencias\/reuniao-consentimento$/,
      async handler(ctx) {
        ligada(ctx.escopo);
        const versao = Number(corpoObjeto(await ctx.corpo()).versao);
        await deps.dentro(ctx.escopo, (d) => executar(d, aceitarAvisoDeReuniao, { versao }));
        ok(ctx);
      },
    },
    {
      metodo: "POST", acao: "reunioes.mandar_bot",
      padrao: /^\/agentes\/(?<id>[^/]+)\/reunioes$/,
      async handler(ctx) {
        ligada(ctx.escopo);
        const c = corpoObjeto(await ctx.corpo());
        const r = await deps.dentro(ctx.escopo, (d) => executar(d, mandarBot, { agenteId: id(ctx), url: texto(c.url), modo: modoDe(c.modo), conversaId: textoOpcional(c.conversaId) ?? null, entrarEm: typeof c.entrarEm === "number" ? c.entrarEm : null }));
        ok(ctx, { reuniaoId: r.reuniao.id, conversaId: r.reuniao.conversaId });
      },
    },
    {
      metodo: "DELETE", acao: "reunioes.tirar_bot",
      padrao: /^\/reunioes\/(?<id>[^/]+)$/,
      async handler(ctx) {
        ligada(ctx.escopo);
        await deps.dentro(ctx.escopo, (d) => executar(d, tirarBot, { reuniaoId: id(ctx) }));
        ok(ctx);
      },
    },
    {
      metodo: "POST", acao: "reunioes.mudar_modo",
      padrao: /^\/reunioes\/(?<id>[^/]+)\/modo$/,
      async handler(ctx) {
        ligada(ctx.escopo);
        const c = corpoObjeto(await ctx.corpo());
        await deps.dentro(ctx.escopo, (d) => executar(d, mudarModo, { reuniaoId: id(ctx), modo: texto(c.modo) as ModoReuniao }));
        ok(ctx);
      },
    },
    {
      metodo: "POST", acao: "reunioes.encaminhar",
      padrao: /^\/reunioes\/(?<id>[^/]+)\/encaminhar$/,
      async handler(ctx) {
        ligada(ctx.escopo);
        const c = corpoObjeto(await ctx.corpo());
        await deps.dentro(ctx.escopo, (d) => executar(d, encaminharTranscricao, { reuniaoId: id(ctx), agenteId: texto(c.agenteId) }));
        ok(ctx);
      },
    },
    {
      metodo: "DELETE", acao: "reunioes.apagar_transcricao",
      padrao: /^\/reunioes\/(?<id>[^/]+)\/falas$/,
      async handler(ctx) {
        ligada(ctx.escopo);
        await deps.dentro(ctx.escopo, (d) => executar(d, apagarTranscricao, { reuniaoId: id(ctx) }));
        ok(ctx);
      },
    },
    ] satisfies Rota[])),
  ];
}
