import type { ItemDaGaleria, OrigemPacote, TipoItemDaGaleria } from "../../../contracts/galeria.ts";
import { ErroDeDominio } from "../../../domain/erro.ts";
import { buscarNaGaleria, itemDaGaleria } from "../../../domain/pacotes/galeria.ts";
import { lerOrigem } from "../../../domain/pacotes/origem.ts";
import { criarRevisao, desfazerLoteDeSkill, exportarPacote, instalarPacote, lerRevisao, listarSkillsDoBot, removerSkill, type EntradaRevisar } from "../../../use-cases/pacotes.ts";
import { versaoDoNod } from "../../pacotes/buscador-github.ts";
import { galeriaDoRepositorio } from "../../pacotes/galeria.ts";
import type { Rota } from "../roteador.ts";
import { corpoObjeto, criarExecutor, texto, type DepsRotas } from "./executar-caso.ts";

const ID = "(?<id>[0-9a-f-]{36})";

/** O JSON de um pacote a partir da origem. A busca no GitHub é rede: fica fora de qualquer transação. */
async function ler(d: DepsRotas, corpo: Record<string, unknown>): Promise<{ ok: true; entrada: EntradaRevisar } | { ok: false; motivo: string }> {
  const origem = texto(corpo.origem) as OrigemPacote;
  if (origem === "galeria") {
    const bruto = galeriaDoRepositorio().brutos.get(texto(corpo.nome));
    return bruto ? { ok: true, entrada: { origem, referencia: texto(corpo.nome), bruto, versaoNod: versaoDoNod() } } : { ok: false, motivo: "esse item não está na galeria" };
  }
  if (origem === "arquivo") {
    try {
      return { ok: true, entrada: { origem, referencia: texto(corpo.nome) || "arquivo", bruto: JSON.parse(texto(corpo.conteudo)) as unknown, versaoNod: versaoDoNod() } };
    } catch {
      return { ok: false, motivo: "o arquivo não é um JSON" };
    }
  }
  const alvo = lerOrigem(texto(corpo.link));
  if (origem !== "link" || !alvo) return { ok: false, motivo: "cole o endereço de um repositório, arquivo ou gist do GitHub" };
  const r = await d.services.pacotes?.buscar(alvo.url);
  if (!r) return { ok: false, motivo: "a busca de pacotes não está disponível neste servidor" };
  return r.ok ? { ok: true, entrada: { origem, referencia: alvo.referencia, bruto: r.bruto, versaoNod: r.versaoNod } } : { ok: false, motivo: r.erro };
}

/** ADA-326: galeria, exportar, revisar, instalar e as skills de um bot. */
export function rotasPacotes(d: DepsRotas): Rota[] {
  const executar = criarExecutor(d);
  const itens = (): ItemDaGaleria[] => galeriaDoRepositorio().pacotes.map(itemDaGaleria);
  return [
    { metodo: "GET", padrao: /^\/galeria$/, async handler(ctx) {
      ctx.json(200, { itens: buscarNaGaleria(itens(), new URL(ctx.req.url ?? "/", "http://127.0.0.1").searchParams.get("q") ?? "") });
    } },
    { metodo: "POST", acao: "pacotes.exportar", padrao: /^\/pacotes\/exportar$/, async handler(ctx) {
      const c = corpoObjeto(await ctx.corpo());
      ctx.json(200, await executar(ctx.escopo, exportarPacote, { tipo: texto(c.tipo) as TipoItemDaGaleria, id: texto(c.id) }));
    } },
    { metodo: "POST", acao: "pacotes.revisar", padrao: /^\/pacotes\/revisoes$/, async handler(ctx) {
      const lido = await ler(d, corpoObjeto(await ctx.corpo()));
      if (!lido.ok) return ctx.json(200, { ok: false, motivos: [lido.motivo] });
      ctx.json(200, await executar(ctx.escopo, criarRevisao, lido.entrada));
    } },
    { metodo: "GET", padrao: new RegExp(`^/pacotes/revisoes/${ID}$`), async handler(ctx) {
      ctx.json(200, await executar(ctx.escopo, async (deps) => ({ data: await lerRevisao(deps, ctx.params.id ?? "", versaoDoNod()) }), null));
    } },
    { metodo: "POST", acao: "pacotes.instalar", padrao: new RegExp(`^/pacotes/revisoes/${ID}/instalar$`), async handler(ctx) {
      const c = corpoObjeto(await ctx.corpo());
      const alvo = texto(c.alvo);
      ctx.json(201, await executar(ctx.escopo, instalarPacote, { revisaoId: ctx.params.id ?? "", hash: texto(c.hash), ...(alvo ? { alvo } : {}), versaoNod: versaoDoNod() }));
    } },
    { metodo: "GET", padrao: new RegExp(`^/agentes/${ID}/skills$`), async handler(ctx) {
      ctx.json(200, await executar(ctx.escopo, async (deps) => ({ data: { skills: await listarSkillsDoBot(deps, ctx.params.id ?? "") } }), null));
    } },
    { metodo: "DELETE", acao: "skills.remover", padrao: new RegExp(`^/agentes/${ID}/skills/(?<skill>[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$`, "i"), async handler(ctx) {
      ctx.json(200, await executar(ctx.escopo, removerSkill, { agenteId: ctx.params.id ?? "", skillId: ctx.params.skill ?? "" }));
    } },
    { metodo: "POST", acao: "skills.desfazer", padrao: new RegExp(`^/skills/lotes/${ID}/desfazer$`), async handler(ctx) {
      const loteId = ctx.params.id;
      if (!loteId) throw new ErroDeDominio("entrada_invalida");
      ctx.json(200, await executar(ctx.escopo, desfazerLoteDeSkill, { loteId }));
    } },
  ];
}
