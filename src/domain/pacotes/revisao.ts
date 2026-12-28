import { TETO_DESCRICAO_BOT } from "../../contracts/ferramentas-criar-bots.ts";
import type { PacoteNod, PerfilBotPacote } from "../../contracts/pacote.ts";
import type { RevisaoDePacoteDto } from "../../contracts/galeria.ts";
import { cronValido } from "../rotina-texto.ts";
import { permissoesDoPacote } from "../instalar-app.ts";
import { nomeDaCopia } from "../nome-da-copia.ts";
import { nomeReservadoAoNod } from "../nod.ts";
import { compativel, hashPacote, lerPacote } from "../pacote.ts";
import { pastaDoBot } from "../nativas.ts";
import { appsCitados } from "./citados.ts";

/**
 * ADA-326: do JSON buscado à revisão que a pessoa confirma, ou a recusa com o motivo. Puro (ADR-018): o sha256, o
 * catálogo de apps, os bots que ela já tem e a lista de apps permitidos chegam por parâmetro.
 */

export type ContextoRevisao = {
  versaoNod: string;
  sha256: (texto: string) => string;
  /** Os slugs de app que este nod conhece, para achar app citado e não declarado. */
  catalogo: readonly string[];
  botsExistentes: readonly { id: string; nome: string; ehNod: boolean; skills: readonly string[] }[];
  appPermitido: (slug: string) => boolean;
  /** O pacote veio da pasta da galeria (só assim o autor `nod` é aceito). */
  daGaleria?: boolean;
};

export type Revisao = { pacote: PacoteNod; hash: string; dto: RevisaoDePacoteDto };
export type ResultadoRevisao = { ok: true; revisao: Revisao } | { ok: false; motivos: string[] };

/** A missão do bot instalado: a descrição e, se houver, as instruções (sem repetir o começo). */
export function missaoDoBot(b: Pick<PerfilBotPacote, "descricao" | "instrucoes">): string {
  const d = b.descricao.trim(), i = b.instrucoes.trim();
  if (!i) return d;
  return i.startsWith(d) ? i : `${d}\n\n${i}`;
}

const textosDoBot = (b: PerfilBotPacote): string[] => [b.titulo, missaoDoBot(b), ...b.rotinas.flatMap((r) => [r.nome, r.pedido])];

function textos(p: PacoteNod): string[] {
  if (p.tipo === "bot" && p.bot) return textosDoBot(p.bot);
  if (p.tipo === "time" && p.time) return p.time.bots.flatMap(textosDoBot);
  if (p.tipo === "skill" && p.skill) return [p.skill.descricao, p.skill.instrucoes];
  return [];
}

export const botsDoPacote = (p: PacoteNod): PerfilBotPacote[] => (p.tipo === "bot" && p.bot ? [p.bot] : p.tipo === "time" && p.time ? p.time.bots : []);

/** Os nomes com que os bots vão nascer: repetido vira o nome livre seguinte, como o Duplicar. */
export function nomesLivres(bots: readonly PerfilBotPacote[], existentes: readonly string[]): string[] {
  const tomados = [...existentes];
  return bots.map((b) => {
    const chave = (n: string): string => pastaDoBot(n).toLocaleLowerCase();
    const base = nomeReservadoAoNod(b.nome) ? `${b.nome} (cópia)` : b.nome;
    const nome = tomados.some((t) => chave(t) === chave(base)) ? nomeDaCopia(b.nome, tomados) : base;
    tomados.push(nome);
    return nome;
  });
}

export function revisarPacote(bruto: unknown, c: ContextoRevisao): ResultadoRevisao {
  const lido = lerPacote(bruto, { daGaleria: c.daGaleria === true });
  if (!lido.ok) return { ok: false, motivos: lido.problemas.slice(0, 5).map((p) => `${p.caminho || "(raiz)"}: ${p.motivo}`) };
  const p = lido.pacote;
  const motivos: string[] = [];
  if (p.tipo === "app") motivos.push("é um pacote de app: instale pelo chat com “instala o app dono/repo”");
  if (p.preco.modelo !== "gratis") motivos.push("o pacote é pago; o nod só instala pacotes grátis");
  if (!compativel(p, c.versaoNod)) motivos.push(`o pacote pede o nod ${p.nodMinimo} ou mais novo (este é o ${c.versaoNod})`);
  const declarados = new Set(p.apps_conectados.map((a) => a.slug));
  for (const slug of appsCitados(textos(p), c.catalogo)) {
    if (!declarados.has(slug)) motivos.push(`cita o app ${slug} sem pedir acesso a ele (acesso não declarado)`);
  }
  for (const slug of declarados) if (!c.appPermitido(slug)) motivos.push(`o app ${slug} não está na lista de apps permitidos deste workspace`);
  for (const b of botsDoPacote(p)) {
    if (missaoDoBot(b).length > TETO_DESCRICAO_BOT) motivos.push(`as instruções de ${b.nome} passam de ${TETO_DESCRICAO_BOT} caracteres`);
    for (const r of b.rotinas) if (r.cron !== undefined && !cronValido(r.cron, r.fuso)) motivos.push(`a rotina “${r.nome}” de ${b.nome} tem horário ou fuso inválido`);
  }
  if (motivos.length > 0) return { ok: false, motivos };

  const bots = botsDoPacote(p);
  const nomes = nomesLivres(bots, c.botsExistentes.map((b) => b.nome));
  const recebem = c.botsExistentes.filter((b) => !b.ehNod);
  const dto: RevisaoDePacoteDto = {
    tipo: p.tipo as "bot" | "time" | "skill",
    slug: p.slug, nome: p.nome, descricao: p.descricao, autor: p.autor.nome, versao: p.versao,
    bots: bots.map((b, i) => ({
      nome: nomes[i] ?? b.nome, nomeNoPacote: b.nome, titulo: b.titulo, instrucoes: missaoDoBot(b),
      rotinas: b.rotinas.map((r) => ({ nome: r.nome, quando: r.quando, pedido: r.pedido, agenda: r.cron !== undefined })),
    })),
    skill: p.skill ? { nome: p.skill.nome, descricao: p.skill.descricao, instrucoes: p.skill.instrucoes } : null,
    apps: p.apps_conectados.map((a) => ({ slug: a.slug, nivel: a.nivel, motivo: a.motivo, opcional: a.opcional === true })),
    permissoes: permissoesDoPacote({ permissoes: p.permissoes, apps_conectados: p.apps_conectados }).map((x) => ({ id: x.id, frase: x.frase, motivo: x.motivo })),
    alvosDaSkill: p.tipo === "skill" ? recebem.map((b) => ({ id: b.id, nome: b.nome, jaTem: b.skills.includes(p.slug) })) : [],
  };
  return { ok: true, revisao: { pacote: p, hash: hashPacote(p, c.sha256), dto } };
}
