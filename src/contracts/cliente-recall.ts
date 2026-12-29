import type { FalaTranscrita } from "./reunioes.ts";

/** ADA-327: a porta do serviço de bot de reunião (ADR-211). Trocar de fornecedor é trocar o adaptador. */
export type PedidoDeBot = {
  urlReuniao: string;
  nomeDoBot: string;
  entrarEm: number | null;
  mensagemDeEntrada: string;
  /** Modo participar: assina as mensagens do chat da reunião. */
  receberChat: boolean;
  transcricao: "recall" | "legendas";
  metadados: { tenant: string; pessoa: string; reuniao: string };
};

export interface ClienteRecall {
  criarBot(p: PedidoDeBot): Promise<{ recallBotId: string }>;
  /** Marcado e ainda fora: cancela. Dentro da reunião: sai. */
  tirarBot(recallBotId: string): Promise<void>;
  mandarNoChat(recallBotId: string, texto: string): Promise<void>;
  transcricao(recallBotId: string): Promise<FalaTranscrita[]>;
  apagarMidia(recallBotId: string): Promise<void>;
}
