import type { EstadoReuniao } from "../../contracts/reunioes.ts";

/** ADA-327: a máquina de estados da reunião a partir dos eventos do serviço. Evento velho ou repetido não volta o estado. */
const ORDEM: Record<EstadoReuniao, number> = { agendada: 0, entrando: 1, sala_de_espera: 2, gravando: 3, processando: 4, pronta: 5, falhou: 5, cancelada: 5 };
export const ESTADOS_FINAIS: ReadonlySet<EstadoReuniao> = new Set(["pronta", "falhou", "cancelada"]);

export const EVENTOS_DO_SERVICO = {
  "bot.joining_call": "entrando",
  "bot.in_waiting_room": "sala_de_espera",
  "bot.in_call_not_recording": "entrando",
  "bot.in_call_recording": "gravando",
  "bot.call_ended": "processando",
  "bot.done": "processando",
  "bot.fatal": "falhou",
} as const satisfies Record<string, EstadoReuniao>;

export function proximoEstado(atual: EstadoReuniao, evento: string): EstadoReuniao | null {
  const alvo = (EVENTOS_DO_SERVICO as Record<string, EstadoReuniao>)[evento];
  if (!alvo || ESTADOS_FINAIS.has(atual) || ORDEM[alvo] <= ORDEM[atual]) return null;
  return alvo;
}

export function fraseDoEstado(estado: EstadoReuniao, subCodigo?: string | null): string {
  if (estado === "falhou") {
    if (subCodigo?.includes("waiting_room")) return "ninguém deixou o bot entrar";
    return "não conseguiu entrar";
  }
  return { agendada: "entrada marcada", entrando: "entrando", sala_de_espera: "na sala de espera", gravando: "na reunião", processando: "saiu; preparando o resumo", pronta: "terminou", cancelada: "cancelada" }[estado];
}
