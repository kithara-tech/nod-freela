import { apagarTranscricao, encaminharTranscricao, mandarBot, mudarModo, tirarBot } from "../reunioes/index.ts";

/** ADA-327: os executores únicos das reuniões (a tela e o chat chegam ao mesmo caso de uso). */
export const EXECUTORES_REUNIOES = {
  "reunioes.mandar_bot": mandarBot,
  "reunioes.tirar_bot": tirarBot,
  "reunioes.mudar_modo": mudarModo,
  "reunioes.encaminhar": encaminharTranscricao,
  "reunioes.apagar_transcricao": apagarTranscricao,
};
