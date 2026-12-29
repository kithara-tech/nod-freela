import type { DefinicaoAcao } from "../../contracts/acoes.ts";
import type { JsonSchema } from "../../contracts/json-schema.ts";

/** ADA-327: o bot em reuniões. Mandar grava gente de fora e custa dinheiro: arriscada (vira cartão em qualquer modo). */
const objeto = (properties: Record<string, JsonSchema>, required: readonly string[]): JsonSchema => ({ type: "object", properties, required, additionalProperties: false });
const reuniao: JsonSchema = { type: "string", maxLength: 36 };
const modo: JsonSchema = { type: "string", enum: ["ouvir", "participar"] };
const vivo = { estado: "vivo", via: { ferramenta: "reunioes" }, contrato: "tests/integration/reunioes.test.ts" } as const;

export const ACOES_REUNIOES = [
  { id: "reunioes.mandar_bot", titulo: "Mandar o bot entrar numa reunião", schema: objeto({ url: { type: "string", maxLength: 1000 }, modo, entrarEm: { type: "number" } }, ["url"]), risco: "arriscada", cartaoNoChat: true, chat: vivo, casoDeUso: "reunioes.mandar_bot" },
  { id: "reunioes.tirar_bot", titulo: "Tirar o bot da reunião", schema: objeto({ reuniaoId: reuniao }, ["reuniaoId"]), risco: "muda", cartaoNoChat: false, chat: vivo, casoDeUso: "reunioes.tirar_bot" },
  { id: "reunioes.mudar_modo", titulo: "Trocar entre só ouvir e participar da reunião", schema: objeto({ reuniaoId: reuniao, modo }, ["reuniaoId", "modo"]), risco: "muda", cartaoNoChat: false, chat: vivo, casoDeUso: "reunioes.mudar_modo" },
  { id: "reunioes.encaminhar", titulo: "Deixar outro bot ler a transcrição de uma reunião", schema: objeto({ reuniaoId: reuniao, agenteId: { type: "string", maxLength: 36 } }, ["reuniaoId", "agenteId"]), risco: "muda", cartaoNoChat: false, chat: vivo, casoDeUso: "reunioes.encaminhar" },
  { id: "reunioes.apagar_transcricao", titulo: "Apagar a transcrição de uma reunião", schema: objeto({ reuniaoId: reuniao }, ["reuniaoId"]), risco: "arriscada", cartaoNoChat: true, chat: vivo, casoDeUso: "reunioes.apagar_transcricao" },
  { id: "reunioes.aceitar_aviso", titulo: "Aceitar o aviso de gravação de reuniões", risco: "pessoa_confirma", cartaoNoChat: false, chat: { estado: "nunca", motivo: "o consentimento é a resposta da própria pessoa, na tela" } },
] as const satisfies readonly DefinicaoAcao[];
