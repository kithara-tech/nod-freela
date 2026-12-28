// ADA-327: o serviço de reunião de mentira, para os testes. Guarda as chamadas e devolve o que o teste mandar.
import type { ClienteRecall, PedidoDeBot } from "../../contracts/cliente-recall.ts";
import type { FalaTranscrita } from "../../contracts/reunioes.ts";

export type RecallFalso = ClienteRecall & {
  pedidos: PedidoDeBot[];
  saidas: string[];
  noChat: { bot: string; texto: string }[];
  midiasApagadas: string[];
  falas: FalaTranscrita[];
  recusar: boolean;
};

export function criarRecallFalso(): RecallFalso {
  let n = 0;
  const falso: RecallFalso = {
    pedidos: [], saidas: [], noChat: [], midiasApagadas: [], falas: [], recusar: false,
    async criarBot(p) {
      if (falso.recusar) throw new Error("recusado");
      falso.pedidos.push(p);
      return { recallBotId: `bot-falso-${++n}-${p.metadados.reuniao}` };
    },
    async tirarBot(id) { falso.saidas.push(id); },
    async mandarNoChat(bot, texto) { falso.noChat.push({ bot, texto }); },
    async transcricao() { return falso.falas; },
    async apagarMidia(id) { falso.midiasApagadas.push(id); },
  };
  return falso;
}
