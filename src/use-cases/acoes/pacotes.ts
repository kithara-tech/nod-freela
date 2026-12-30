import { gerirPacotesNoChat, decidirPacote } from "../gerir-pacotes.ts";
import { desfazerLoteDeSkill, exportarPacote, removerSkill } from "../pacotes.ts";

/** Os executores das ações da ADA-326: a tela e o chat (gerir-pacotes.ts) chamam estes. */
export const EXECUTORES_PACOTES = {
  "pacotes.exportar": exportarPacote,
  "pacotes.revisar": gerirPacotesNoChat,
  "pacotes.instalar": decidirPacote,
  "skills.remover": removerSkill,
  "skills.desfazer": desfazerLoteDeSkill,
} as const;
