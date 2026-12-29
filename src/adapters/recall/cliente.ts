// ADA-327: adaptador do Recall.ai (ADR-211). Formatos conferidos na documentação pública em 2026-12-27; o teste com conta
// real ainda não foi feito. Nenhuma mensagem crua nem chave sai daqui: o erro leva só o status.
import type { ClienteRecall, PedidoDeBot } from "../../contracts/cliente-recall.ts";
import type { FalaTranscrita } from "../../contracts/reunioes.ts";

export class ErroRecall extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`recall: ${status}`);
    this.name = "ErroRecall";
    this.status = status;
  }
}

// A resposta é de fora: cada campo é conferido antes de usar.
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const segundos = (v: unknown): number => Math.round((typeof obj(v).relative === "number" ? (obj(v).relative as number) : 0) * 1000);

function enderecoDaTranscricao(bot: unknown): string | null {
  for (const g of lista(obj(bot).recordings)) {
    const url = obj(obj(obj(obj(g).media_shortcuts).transcript).data).download_url;
    if (typeof url === "string" && url.startsWith("https://")) return url;
  }
  return null;
}

function falasDe(blocos: unknown): FalaTranscrita[] {
  return lista(blocos).flatMap((b) => {
    const palavras = lista(obj(b).words).map(obj).filter((w) => typeof w.text === "string");
    const primeira = palavras[0], ultima = palavras.at(-1);
    if (!primeira || !ultima) return [];
    const nome = obj(obj(b).participant).name;
    return [{ falante: typeof nome === "string" ? nome : "", texto: palavras.map((w) => w.text as string).join(" "), inicioMs: segundos(primeira.start_timestamp), fimMs: segundos(ultima.end_timestamp ?? ultima.start_timestamp) }];
  });
}

export function corpoDoPedido(p: PedidoDeBot, urlEventos: string): Record<string, unknown> {
  return {
    meeting_url: p.urlReuniao,
    bot_name: p.nomeDoBot.slice(0, 100),
    ...(p.entrarEm ? { join_at: new Date(p.entrarEm).toISOString() } : {}),
    metadata: p.metadados,
    chat: { on_bot_join: { send_to: "everyone", message: p.mensagemDeEntrada } },
    recording_config: {
      transcript: { provider: p.transcricao === "legendas" ? { meeting_captions: {} } : { recallai_streaming: { language_code: "auto", mode: "prioritize_accuracy" } } },
      // Sempre assinado: o modo pode mudar com a reunião em andamento; quem decide responder é o nod.
      realtime_endpoints: [{ type: "webhook", url: urlEventos, events: ["participant_events.chat_message"] }],
      retention: { type: "timed", hours: 24 },
    },
    automatic_leave: { waiting_room_timeout: 600, noone_joined_timeout: 600, everyone_left_timeout: { timeout: 30 } },
  };
}

export function criarClienteRecall(o: { chave: string; regiao: string; urlEventos: string; fetch?: typeof fetch }): ClienteRecall {
  const buscar = o.fetch ?? fetch;
  if (!/^[a-z]{2}-[a-z]+-\d$/.test(o.regiao)) throw new ErroRecall(0);
  const base = `https://${o.regiao}.recall.ai/api/v1`;
  async function chamar(metodo: "GET" | "POST" | "DELETE", caminho: string, corpo?: unknown): Promise<unknown> {
    const r = await buscar(`${base}${caminho}`, {
      method: metodo,
      headers: { authorization: `Token ${o.chave}`, ...(corpo ? { "content-type": "application/json" } : {}) },
      ...(corpo ? { body: JSON.stringify(corpo) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) throw new ErroRecall(r.status);
    return r.status === 204 ? null : r.json();
  }
  const bot = (id: string): string => `/bot/${encodeURIComponent(id)}/`;
  return {
    async criarBot(p) {
      const id = obj(await chamar("POST", "/bot/", corpoDoPedido(p, o.urlEventos))).id;
      if (typeof id !== "string" || !id || id.length > 100) throw new ErroRecall(502);
      return { recallBotId: id };
    },
    async tirarBot(id) {
      // DELETE só vale para o marcado que ainda não entrou (405 depois): aí é leave_call.
      try {
        await chamar("DELETE", bot(id));
      } catch (e) {
        if (!(e instanceof ErroRecall) || e.status !== 405) throw e;
        await chamar("POST", `${bot(id)}leave_call/`);
      }
    },
    async mandarNoChat(id, texto) {
      await chamar("POST", `${bot(id)}send_chat_message/`, { message: texto.slice(0, 4000) });
    },
    async transcricao(id) {
      const url = enderecoDaTranscricao(await chamar("GET", bot(id)));
      if (!url) return [];
      // O endereço já vem assinado: vai sem a chave.
      const r = await buscar(url, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new ErroRecall(r.status);
      return falasDe(await r.json());
    },
    async apagarMidia(id) {
      await chamar("POST", `${bot(id)}delete_media/`);
    },
  };
}
