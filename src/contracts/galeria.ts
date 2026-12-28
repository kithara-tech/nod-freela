/** ADA-326: o que a galeria, a revisão e o exportar mostram. Só tipos. */
export type TipoItemDaGaleria = "bot" | "time" | "skill";
export type OrigemPacote = "link" | "arquivo" | "galeria";

export type ItemDaGaleria = { nome: string; slug: string; tipo: TipoItemDaGaleria; titulo: string; descricao: string; versao: string; apps: string[] };

export type RevisaoDePacoteDto = {
  tipo: TipoItemDaGaleria;
  slug: string;
  nome: string;
  descricao: string;
  autor: string;
  versao: string;
  bots: { nome: string; nomeNoPacote: string; titulo: string; instrucoes: string; rotinas: { nome: string; quando: string; pedido: string; agenda: boolean }[] }[];
  skill: { nome: string; descricao: string; instrucoes: string } | null;
  apps: { slug: string; nivel: "ler" | "escrever"; motivo: string; opcional: boolean }[];
  permissoes: { id: string; frase: string; motivo: string }[];
  /** Só na skill: os bots que podem recebê-la e se já a têm. */
  alvosDaSkill: { id: string; nome: string; jaTem: boolean }[];
};

export type PacoteEmRevisaoDto = { id: string; hash: string; origem: OrigemPacote; referencia: string; expiraEm: number; instaladoEm: number | null; revisao: RevisaoDePacoteDto };

export type SkillDoBotDto = { id: string; agenteId: string; slug: string; versao: string; nome: string; loteId: string | null };
