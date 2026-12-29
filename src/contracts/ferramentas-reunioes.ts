import type { JsonSchema } from "./json-schema.ts";

/** reunioes (ADA-327): o bot manda-se para uma reunião, sai, muda de modo e lê o que foi dito nas reuniões dele. */
export const ACOES_REUNIOES_CHAT = ["entrar", "sair", "modo", "listar", "ler", "encaminhar", "apagar_transcricao"] as const;

export const FERRAMENTAS_REUNIOES = {
  reunioes: {
    type: "object",
    description:
      "Reuniões no Meet, Zoom e Teams. entrar: pede para entrar (link; \"das 15h\" = ache o link na agenda antes); abre um cartão e nada entra sem o ok da pessoa. modo \"ouvir\" (padrão) só transcreve; \"participar\" responde no chat da reunião quando mencionado. listar, sair, modo, ler (a transcrição de uma reunião sua), encaminhar (deixa outro bot ler) e apagar_transcricao (cartão). Para pôr o bot numa reunião use sempre esta ferramenta: não abra o link no navegador.",
    properties: {
      acao: { type: "string", enum: [...ACOES_REUNIOES_CHAT] },
      link: { type: "string", maxLength: 1000, description: "entrar: o link da reunião." },
      horario: { type: "string", maxLength: 40, description: "entrar: ISO 8601 com fuso, se for mais tarde." },
      modo: { type: "string", enum: ["ouvir", "participar"] },
      reuniao: { type: "string", maxLength: 36, description: "O id que listar devolve." },
      bot: { type: "string", maxLength: 60, description: "encaminhar: o nome do bot que vai poder ler." },
    },
    required: ["acao"],
    additionalProperties: false,
  },
} as const satisfies Record<string, JsonSchema>;

export type ArgsReunioes = { acao: (typeof ACOES_REUNIOES_CHAT)[number]; link?: string; horario?: string; modo?: "ouvir" | "participar"; reuniao?: string; bot?: string };

export type ResultadoReunioes =
  | { ok: false; erro: string }
  | { ok: true; decisao_id?: string; instrucao?: string; reunioes?: { id: string; link: string; estado: string; modo: string; quando: string }[]; transcricao?: string; participantes?: string[] };

export type ContratoFerramentasReunioes = { reunioes: { args: ArgsReunioes; resultado: ResultadoReunioes } };
