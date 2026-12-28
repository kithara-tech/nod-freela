// ADA-327: reuniões do bot. Tudo da dona (RLS); a transcrição é apagável sem apagar o registro.
import type { EstadoReuniao, FalaTranscrita, ModoReuniao, PlataformaReuniao } from "../contracts/reunioes.ts";
import type { Conn, Escopo } from "../shared/types.ts";
import { ms, msOuNull } from "./conversao.ts";

export type Reuniao = {
  id: string;
  agenteId: string;
  conversaId: string;
  plataforma: PlataformaReuniao;
  url: string;
  botExterno: string | null;
  modo: ModoReuniao;
  estado: EstadoReuniao;
  subCodigo: string | null;
  entrarEm: number | null;
  entrouEm: number | null;
  saiuEm: number | null;
  participantes: string[];
  mensagemId: string | null;
  turnoResumoId: string | null;
  criadoEm: number;
  falasApagadasEm: number | null;
};

type Linha = {
  id: string; agente_id: string; conversa_id: string; plataforma: PlataformaReuniao; url_exibicao: string; bot_externo: string | null;
  modo: ModoReuniao; estado: EstadoReuniao; sub_codigo: string | null; entrar_em: Date | null; entrou_em: Date | null; saiu_em: Date | null;
  participantes: string[]; mensagem_id: string | null; turno_resumo_id: string | null; criado_em: Date; falas_apagadas_em: Date | null;
};
const COLUNAS = "id, agente_id, conversa_id, plataforma, url_exibicao, bot_externo, modo, estado, sub_codigo, entrar_em, entrou_em, saiu_em, participantes, mensagem_id, turno_resumo_id, criado_em, falas_apagadas_em";
const para = (l: Linha): Reuniao => ({
  id: l.id, agenteId: l.agente_id, conversaId: l.conversa_id, plataforma: l.plataforma, url: l.url_exibicao, botExterno: l.bot_externo,
  modo: l.modo, estado: l.estado, subCodigo: l.sub_codigo, entrarEm: msOuNull(l.entrar_em), entrouEm: msOuNull(l.entrou_em), saiuEm: msOuNull(l.saiu_em),
  participantes: l.participantes, mensagemId: l.mensagem_id, turnoResumoId: l.turno_resumo_id, criadoEm: ms(l.criado_em), falasApagadasEm: msOuNull(l.falas_apagadas_em),
});
const VIVAS = ["agendada", "entrando", "sala_de_espera", "gravando"];

export function reunioesRepo(conn: Conn, escopo: Escopo) {
  const dono = escopo.pessoaId;
  return {
    async criar(r: { agenteId: string; conversaId: string; plataforma: PlataformaReuniao; url: string; modo: ModoReuniao; estado: EstadoReuniao; entrarEm: number | null; consentimentoVersao: number }): Promise<Reuniao> {
      const [l] = await conn<Linha[]>`
        INSERT INTO reunioes (owner_id, tenant_id, agente_id, conversa_id, plataforma, url_exibicao, modo, estado, entrar_em, consentimento_versao)
        VALUES (${dono}, ${escopo.tenantId}, ${r.agenteId}, ${r.conversaId}, ${r.plataforma}, ${r.url}, ${r.modo}, ${r.estado}, ${r.entrarEm === null ? null : new Date(r.entrarEm)}, ${r.consentimentoVersao})
        RETURNING ${conn.unsafe(COLUNAS)}`;
      return para(l!);
    },
    async porId(id: string, o: { travar?: boolean } = {}): Promise<Reuniao | null> {
      const [l] = await conn<Linha[]>`SELECT ${conn.unsafe(COLUNAS)} FROM reunioes WHERE owner_id = ${dono} AND id = ${id} ${o.travar ? conn`FOR UPDATE` : conn``}`;
      return l ? para(l) : null;
    },
    async listar(agenteId: string | null, limite = 20): Promise<Reuniao[]> {
      const ls = await conn<Linha[]>`SELECT ${conn.unsafe(COLUNAS)} FROM reunioes WHERE owner_id = ${dono} ${agenteId ? conn`AND agente_id = ${agenteId}` : conn``} ORDER BY criado_em DESC LIMIT ${limite}`;
      return ls.map(para);
    },
    async vivas(): Promise<number> {
      const [l] = await conn<{ n: number }[]>`SELECT count(*)::int AS n FROM reunioes WHERE owner_id = ${dono} AND estado = ANY(${VIVAS})`;
      return l?.n ?? 0;
    },
    async ligarBotExterno(id: string, botExterno: string): Promise<void> {
      await conn`UPDATE reunioes SET bot_externo = ${botExterno} WHERE owner_id = ${dono} AND id = ${id}`;
    },
    async mudarEstado(id: string, estado: EstadoReuniao, o: { subCodigo?: string | null; entrouEm?: number; saiuEm?: number } = {}): Promise<void> {
      await conn`UPDATE reunioes SET estado = ${estado},
        sub_codigo = COALESCE(${o.subCodigo ?? null}, sub_codigo),
        entrou_em = COALESCE(entrou_em, ${o.entrouEm === undefined ? null : new Date(o.entrouEm)}),
        saiu_em = COALESCE(saiu_em, ${o.saiuEm === undefined ? null : new Date(o.saiuEm)})
        WHERE owner_id = ${dono} AND id = ${id}`;
    },
    async mudarModo(id: string, modo: ModoReuniao): Promise<void> {
      await conn`UPDATE reunioes SET modo = ${modo} WHERE owner_id = ${dono} AND id = ${id}`;
    },
    async guardarFalas(id: string, falas: readonly FalaTranscrita[], participantes: string[]): Promise<void> {
      for (const [seq, f] of falas.entries()) {
        const texto = f.texto.trim().slice(0, 8000);
        if (!texto) continue;
        await conn`INSERT INTO reuniao_falas (owner_id, tenant_id, reuniao_id, seq, falante, texto, inicio_ms, fim_ms)
          VALUES (${dono}, ${escopo.tenantId}, ${id}, ${seq}, ${f.falante.slice(0, 200)}, ${texto}, ${f.inicioMs}, ${f.fimMs}) ON CONFLICT DO NOTHING`;
      }
      await conn`UPDATE reunioes SET participantes = ${participantes} WHERE owner_id = ${dono} AND id = ${id}`;
    },
    async falas(id: string): Promise<FalaTranscrita[]> {
      const ls = await conn<{ falante: string; texto: string; inicio_ms: string; fim_ms: string }[]>`
        SELECT falante, texto, inicio_ms, fim_ms FROM reuniao_falas WHERE owner_id = ${dono} AND reuniao_id = ${id} ORDER BY seq`;
      return ls.map((l) => ({ falante: l.falante, texto: l.texto, inicioMs: Number(l.inicio_ms), fimMs: Number(l.fim_ms) }));
    },
    async apagarFalas(id: string): Promise<void> {
      await conn`DELETE FROM reuniao_falas WHERE owner_id = ${dono} AND reuniao_id = ${id}`;
      await conn`UPDATE reunioes SET falas_apagadas_em = clock_timestamp() WHERE owner_id = ${dono} AND id = ${id}`;
    },
    async ligarMensagem(id: string, mensagemId: string): Promise<void> {
      await conn`UPDATE reunioes SET mensagem_id = ${mensagemId} WHERE owner_id = ${dono} AND id = ${id}`;
    },
    /** A reunião cujo chat o turno responde (modo participar). */
    async daMencao(turnoId: string): Promise<Reuniao | null> {
      const [l] = await conn<Linha[]>`SELECT ${conn.unsafe(COLUNAS)} FROM reunioes r WHERE r.owner_id = ${dono}
        AND EXISTS (SELECT 1 FROM reuniao_eventos e WHERE e.owner_id = ${dono} AND e.reuniao_id = r.id AND e.webhook_id = ${`turno:${turnoId}`})`;
      return l ? para(l) : null;
    },
    /** Turno de reunião (resumo ou resposta no chat dela): roda sem ferramentas. */
    async ehTurnoDeReuniao(turnoId: string): Promise<boolean> {
      const r = await conn`SELECT 1 FROM reunioes WHERE owner_id = ${dono} AND turno_resumo_id = ${turnoId}
        UNION ALL SELECT 1 FROM reuniao_eventos WHERE owner_id = ${dono} AND webhook_id = ${`turno:${turnoId}`} LIMIT 1`;
      return r.length > 0;
    },
    async ligarTurnoDoResumo(id: string, turnoId: string): Promise<void> {
      await conn`UPDATE reunioes SET turno_resumo_id = ${turnoId} WHERE owner_id = ${dono} AND id = ${id}`;
    },
    async porTurnoDoResumo(turnoId: string): Promise<Reuniao | null> {
      const [l] = await conn<Linha[]>`SELECT ${conn.unsafe(COLUNAS)} FROM reunioes WHERE owner_id = ${dono} AND turno_resumo_id = ${turnoId}`;
      return l ? para(l) : null;
    },
    /** false = este webhook já tinha chegado. */
    async registrarEvento(reuniaoId: string, webhookId: string, tipo: string): Promise<boolean> {
      const r = await conn`INSERT INTO reuniao_eventos (owner_id, tenant_id, reuniao_id, webhook_id, tipo)
        VALUES (${dono}, ${escopo.tenantId}, ${reuniaoId}, ${webhookId}, ${tipo}) ON CONFLICT (tenant_id, webhook_id) DO NOTHING RETURNING id`;
      return r.length > 0;
    },
    async contarEventos(reuniaoId: string, tipo: string, desde: number): Promise<number> {
      const [l] = await conn<{ n: number }[]>`SELECT count(*)::int AS n FROM reuniao_eventos WHERE owner_id = ${dono} AND reuniao_id = ${reuniaoId} AND tipo = ${tipo} AND em >= ${new Date(desde)}`;
      return l?.n ?? 0;
    },
    async encaminhar(reuniaoId: string, agenteId: string): Promise<void> {
      await conn`INSERT INTO reuniao_encaminhamentos (owner_id, tenant_id, reuniao_id, agente_id) VALUES (${dono}, ${escopo.tenantId}, ${reuniaoId}, ${agenteId}) ON CONFLICT DO NOTHING`;
    },
    /** O bot que esteve na reunião, ou um que recebeu o encaminhamento. */
    async botPodeLer(reuniaoId: string, agenteId: string): Promise<boolean> {
      const r = await conn`SELECT 1 FROM reunioes r WHERE r.owner_id = ${dono} AND r.id = ${reuniaoId}
        AND (r.agente_id = ${agenteId} OR EXISTS (SELECT 1 FROM reuniao_encaminhamentos e WHERE e.owner_id = ${dono} AND e.reuniao_id = r.id AND e.agente_id = ${agenteId}))`;
      return r.length > 0;
    },
    async aceitouAviso(versao: number): Promise<boolean> {
      return (await conn`SELECT 1 FROM reuniao_consentimentos WHERE owner_id = ${dono} AND versao = ${versao}`).length > 0;
    },
    async aceitarAviso(versao: number): Promise<void> {
      await conn`INSERT INTO reuniao_consentimentos (owner_id, tenant_id, versao) VALUES (${dono}, ${escopo.tenantId}, ${versao}) ON CONFLICT DO NOTHING`;
    },
  };
}
