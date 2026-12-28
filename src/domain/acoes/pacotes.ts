import type { DefinicaoAcao } from "../../contracts/acoes.ts";
import type { JsonSchema } from "../../contracts/json-schema.ts";
import { FERRAMENTAS_PACOTES } from "../../contracts/ferramentas-pacotes.ts";

/**
 * As ações da galeria (ADA-326). Instalar é "pessoa_confirma": o chat só abre o card (acao revisar) e o clique da pessoa
 * instala, em todo modo de aprovação.
 */
const P = FERRAMENTAS_PACOTES.pacotes.properties;
const objeto = (properties: Record<string, JsonSchema>, required: readonly string[]): JsonSchema => ({ type: "object", properties, required, additionalProperties: false });
const vivo = { estado: "vivo", via: { ferramenta: "pacotes" }, contrato: "tests/integration/pacotes.test.ts" } as const;

export const ACOES_PACOTES = [
  { id: "pacotes.exportar", titulo: "Exportar um bot, time ou skill", schema: objeto({ tipo: P.tipo, nome: P.nome }, ["nome"]), risco: "muda", cartaoNoChat: false, chat: vivo, casoDeUso: "pacotes.exportar" },
  { id: "pacotes.revisar", titulo: "Revisar um pacote antes de instalar", schema: objeto({ link: P.link, galeria: P.galeria, bot: P.bot }, []), risco: "muda", cartaoNoChat: false, chat: vivo, casoDeUso: "pacotes.revisar" },
  { id: "pacotes.instalar", titulo: "Instalar o pacote revisado (bots, time ou skill)", schema: objeto({ link: P.link, galeria: P.galeria, bot: P.bot }, []), risco: "pessoa_confirma", cartaoNoChat: true, chat: vivo, casoDeUso: "pacotes.instalar" },
  { id: "skills.remover", titulo: "Tirar uma skill de um bot", schema: objeto({ bot: P.bot, nome: P.nome }, ["bot", "nome"]), risco: "muda", cartaoNoChat: false, chat: vivo, casoDeUso: "skills.remover" },
  { id: "skills.desfazer", titulo: "Desfazer a skill aplicada em todos os bots", schema: objeto({ nome: P.nome }, ["nome"]), risco: "muda", cartaoNoChat: false, chat: vivo, casoDeUso: "skills.desfazer" },
] as const satisfies readonly DefinicaoAcao[];
