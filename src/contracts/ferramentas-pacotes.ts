import type { JsonSchema } from "./json-schema.ts";

/**
 * pacotes (ADA-326): o bot exporta, procura na galeria, abre a revisão de um pacote e tira skill. Instalar é sempre o
 * card que a pessoa confirma: não há ação da ferramenta que instale.
 */
export const ACOES_PACOTES_CHAT = ["buscar", "revisar", "exportar", "remover_skill", "desfazer_skill"] as const;

export const FERRAMENTAS_PACOTES = {
  pacotes: {
    type: "object",
    description:
      "Galeria de bots, times e skills. buscar: o que há na galeria. revisar: abre o card Instalar de um pacote (link do GitHub ou nome da galeria; numa skill, diga o bot ou \"todos\"); NADA é instalado sem a pessoa confirmar no card. exportar: gera o nod-pacote.json de um bot, time ou skill, sem segredos, memória nem conversas. remover_skill e desfazer_skill (tira de todos os que receberam juntos).",
    properties: {
      acao: { type: "string", enum: [...ACOES_PACOTES_CHAT] },
      termo: { type: "string", maxLength: 80, description: "buscar: o que procurar." },
      link: { type: "string", maxLength: 300, description: "revisar: repositório, arquivo ou gist do GitHub." },
      galeria: { type: "string", maxLength: 60, description: "revisar: o nome do item devolvido por buscar." },
      tipo: { type: "string", enum: ["bot", "time", "skill"], description: "exportar." },
      nome: { type: "string", maxLength: 60, description: "exportar: o bot, time ou skill. remover_skill e desfazer_skill: a skill." },
      bot: { type: "string", maxLength: 60, description: "remover_skill: de qual bot. revisar de skill: o bot que recebe, ou \"todos\"." },
    },
    required: ["acao"],
    additionalProperties: false,
  },
} as const satisfies Record<string, JsonSchema>;

export type ArgsPacotes = { acao: (typeof ACOES_PACOTES_CHAT)[number]; termo?: string; link?: string; galeria?: string; tipo?: "bot" | "time" | "skill"; nome?: string; bot?: string };

export type ResultadoPacotes =
  | { ok: true; instrucao: string; itens?: unknown[]; arquivo?: string; nome_do_arquivo?: string; decisao_id?: string }
  | { ok: false; erro: string; instrucao: string };

export type ContratoFerramentasPacotes = { pacotes: { args: ArgsPacotes; resultado: ResultadoPacotes } };

/** O card Instalar no chat: o que a pessoa lê antes de confirmar. `hash` prende o Instalar à revisão mostrada. */
export type PayloadPropostaPacote = {
  kind: "pacote";
  revisaoId: string;
  hash: string;
  tipo: "bot" | "time" | "skill";
  nome: string;
  origem: string;
  /** Só skill: o id do bot que recebe, ou "todos". */
  alvo: string | null;
  linhas: string[];
  turnoId: string;
};
