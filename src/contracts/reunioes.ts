/** ADA-327: o bot em reuniões. Só texto: o nod não guarda áudio nem vídeo. */
export type PlataformaReuniao = "meet" | "zoom" | "teams";
export type ModoReuniao = "ouvir" | "participar";
export const ESTADOS_REUNIAO = ["agendada", "entrando", "sala_de_espera", "gravando", "processando", "pronta", "falhou", "cancelada"] as const;
export type EstadoReuniao = (typeof ESTADOS_REUNIAO)[number];
/** Reuniões vivas por pessoa ao mesmo tempo (custo por hora de bot). */
export const TETO_REUNIOES_VIVAS = 3;

export type FalaTranscrita = { falante: string; texto: string; inicioMs: number; fimMs: number };
export type TarefaProposta = { titulo: string; responsavel: string | null; prazo: string | null };

export type ReuniaoDto = {
  id: string;
  agenteId: string;
  conversaId: string;
  plataforma: PlataformaReuniao;
  /** O link sem a query (a senha do Zoom não fica). */
  url: string;
  modo: ModoReuniao;
  estado: EstadoReuniao;
  frase: string;
  entrarEm: number | null;
  entrouEm: number | null;
  saiuEm: number | null;
  participantes: string[];
  temTranscricao: boolean;
  criadoEm: number;
};

/**
 * ADA-327: o cartão que a pessoa decide sobre uma reunião: as tarefas propostas (só as marcadas são criadas), o pedido do
 * bot de chat para entrar e o de apagar a transcrição. A url inteira (com a senha) só fica até a decisão.
 */
export type PayloadPropostaReuniao = { kind: "reuniao"; titulo: string } & (
  | { pedido: "tarefas"; reuniaoId: string; tarefas: (TarefaProposta & { criada?: boolean })[] }
  | { pedido: "entrar"; url: string; modo: "ouvir" | "participar"; entrarEm: number | null }
  | { pedido: "apagar"; reuniaoId: string }
);
