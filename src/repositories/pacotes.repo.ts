import type { OrigemPacote, SkillDoBotDto } from "../contracts/galeria.ts";
import type { PacoteNod } from "../contracts/pacote.ts";
import type { Conn, Escopo } from "../shared/types.ts";
import { dataOuNull, ms, msOuNull } from "./conversao.ts";

/** ADA-326 (0208): as revisões de pacote e as skills dos bots da pessoa. */

export type PacoteEmRevisao = { id: string; origem: OrigemPacote; referencia: string; pacote: PacoteNod; hash: string; expiraEm: number; instaladoEm: number | null };
export type SkillDoBot = SkillDoBotDto & { instrucoes: string; hash: string };

interface LinhaRevisao { id: string; origem: OrigemPacote; referencia: string; pacote: PacoteNod; hash: string; expira_em: Date; instalado_em: Date | null }
interface LinhaSkill { id: string; agente_id: string; slug: string; versao: string; hash: string; nome: string; instrucoes: string; lote_id: string | null }

const paraRevisao = (l: LinhaRevisao): PacoteEmRevisao => ({ id: l.id, origem: l.origem, referencia: l.referencia, pacote: l.pacote, hash: l.hash, expiraEm: ms(l.expira_em), instaladoEm: msOuNull(l.instalado_em) });
const paraSkill = (l: LinhaSkill): SkillDoBot => ({ id: l.id, agenteId: l.agente_id, slug: l.slug, versao: l.versao, hash: l.hash, nome: l.nome, instrucoes: l.instrucoes, loteId: l.lote_id });

export function pacotesRepo(conn: Conn, escopo: Escopo) {
  return {
    async guardarRevisao(r: { origem: OrigemPacote; referencia: string; pacote: PacoteNod; hash: string; expiraEm: number }): Promise<PacoteEmRevisao> {
      const [l] = await conn<LinhaRevisao[]>`
        insert into pacotes_em_revisao (tenant_id, owner_id, origem, referencia, pacote, hash, expira_em)
        values (${escopo.tenantId}, ${escopo.pessoaId}, ${r.origem}, ${r.referencia.slice(0, 300)}, ${conn.json(r.pacote as never)}, ${r.hash}, ${dataOuNull(r.expiraEm)})
        returning id, origem, referencia, pacote, hash, expira_em, instalado_em`;
      if (!l) throw new Error("revisão não gravada");
      return paraRevisao(l);
    },

    async buscarRevisao(id: string): Promise<PacoteEmRevisao | null> {
      const [l] = await conn<LinhaRevisao[]>`
        select id, origem, referencia, pacote, hash, expira_em, instalado_em from pacotes_em_revisao
        where tenant_id = ${escopo.tenantId} and owner_id = ${escopo.pessoaId} and id = ${id}`;
      return l ? paraRevisao(l) : null;
    },

    /** false = já instalada: é o que impede o duplo clique de instalar duas vezes. */
    async marcarInstalada(id: string, agora: number): Promise<boolean> {
      const r = await conn`
        update pacotes_em_revisao set instalado_em = ${dataOuNull(agora)}
        where tenant_id = ${escopo.tenantId} and owner_id = ${escopo.pessoaId} and id = ${id} and instalado_em is null`;
      return r.count === 1;
    },

    async marcarOrigem(agenteId: string, p: { slug: string; versao: string; hash: string }): Promise<void> {
      await conn`
        update agentes set pacote_slug = ${p.slug}, pacote_versao = ${p.versao}, pacote_hash = ${p.hash}
        where tenant_id = ${escopo.tenantId} and owner_id = ${escopo.pessoaId} and id = ${agenteId}`;
    },

    async skillsAtivas(agenteId?: string): Promise<SkillDoBot[]> {
      const linhas = await conn<LinhaSkill[]>`
        select id, agente_id, slug, versao, hash, nome, instrucoes, lote_id from skills_do_bot
        where tenant_id = ${escopo.tenantId} and owner_id = ${escopo.pessoaId} and removido_em is null
          ${agenteId ? conn`and agente_id = ${agenteId}` : conn``}
        order by criado_em, id`;
      return linhas.map(paraSkill);
    },

    async adicionarSkill(s: { agenteId: string; slug: string; versao: string; hash: string; nome: string; instrucoes: string; loteId: string | null }): Promise<SkillDoBot | null> {
      const [l] = await conn<LinhaSkill[]>`
        insert into skills_do_bot (tenant_id, owner_id, agente_id, slug, versao, hash, nome, instrucoes, lote_id)
        values (${escopo.tenantId}, ${escopo.pessoaId}, ${s.agenteId}, ${s.slug}, ${s.versao}, ${s.hash}, ${s.nome}, ${s.instrucoes}, ${s.loteId})
        on conflict do nothing
        returning id, agente_id, slug, versao, hash, nome, instrucoes, lote_id`;
      return l ? paraSkill(l) : null;
    },

    /** Remoção suave: uma skill (`id`) ou o lote inteiro do "em todos os meus bots". Devolve o que saiu. */
    async removerSkills(filtro: { id: string; agenteId?: string } | { loteId: string }, agora: number): Promise<SkillDoBot[]> {
      const linhas = await conn<LinhaSkill[]>`
        update skills_do_bot set removido_em = ${dataOuNull(agora)}
        where tenant_id = ${escopo.tenantId} and owner_id = ${escopo.pessoaId} and removido_em is null
          ${"loteId" in filtro ? conn`and lote_id = ${filtro.loteId}` : conn`and id = ${filtro.id} ${filtro.agenteId ? conn`and agente_id = ${filtro.agenteId}` : conn``}`}
        returning id, agente_id, slug, versao, hash, nome, instrucoes, lote_id`;
      return linhas.map(paraSkill);
    },
  };
}
