import { FORMATO_PACOTE, MAX_ROTINAS_BOT, TETO_DESCRICAO, TETO_TEXTO_CURTO, type AppConectadoPedido, type PacoteNod, type PerfilBotPacote, type RotinaPacote, type SecaoTimePacote, type SkillPacote } from "../../contracts/pacote.ts";
import { lerPacote } from "../pacote.ts";
import { appsCitados } from "./citados.ts";

/**
 * ADA-326: o pacote é montado pela LISTA do que entra, nunca copiando o objeto do banco. Memória, conversa, credencial,
 * máquina e conta de IA não têm campo de onde sair. Puro (ADR-018).
 */

export type BotParaExportar = {
  nome: string;
  titulo: string;
  descricao: string;
  forma: string;
  cor: string;
  rotinas: readonly { instrucao: string; cron: string; fusoIana: string; quando: string }[];
  apps: readonly { slug: string; nivel: "ler" | "escrever" }[];
};

export type Exportado = { pacote: PacoteNod; arquivo: string; deFora: string[] };
export type ResultadoExportar = { ok: true; exportado: Exportado } | { ok: false; motivo: string };

/** O que nunca sai, para a tela e o chat dizerem antes de baixar. */
export const FICA_DE_FORA: readonly string[] = ["memória", "conversas e arquivos", "acessos e credenciais", "máquina e contas de IA"];

const AUTOR = "Pessoa do nod";
const VERSAO = "1.0.0";

/** O nome em slug: sem acento, minúsculas, dígitos e hífen, até 40. */
export function nomeEmSlug(nome: string): string {
  const s = nome.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return s || "pacote";
}

const RESERVADOS = new Set(["conversa", "quadro", "arquivos", "conector", "nod", "canvas"]);
const slugDoPacote = (nome: string): string => {
  const s = nomeEmSlug(nome);
  return `meu/${RESERVADOS.has(s) ? `${s}-exportado` : s}`;
};
const curto = (texto: string, teto: number): string => {
  const t = texto.replace(/\s+/g, " ").trim();
  return t.length <= teto ? t : `${t.slice(0, teto - 1).trimEnd()}…`;
};

function perfil(bot: BotParaExportar): PerfilBotPacote {
  const missao = bot.descricao.trim() || bot.titulo.trim() || bot.nome;
  const longa = missao.length > TETO_DESCRICAO;
  const rotinas: RotinaPacote[] = bot.rotinas.slice(0, MAX_ROTINAS_BOT).map((r) => ({
    nome: curto(r.instrucao, TETO_TEXTO_CURTO),
    quando: curto(r.quando, TETO_TEXTO_CURTO),
    pedido: r.instrucao.trim().slice(0, TETO_DESCRICAO),
    cron: r.cron,
    fuso: r.fusoIana,
  }));
  return {
    nome: curto(bot.nome, 60),
    titulo: curto(bot.titulo, TETO_TEXTO_CURTO),
    descricao: longa ? missao.slice(0, TETO_DESCRICAO) : missao,
    instrucoes: longa ? missao : "",
    rotinas,
    forma: bot.forma,
    cor: bot.cor,
  };
}

/**
 * Os apps do pacote: os concedidos (com o nível) e os que o texto cita sem acesso, como opcionais — sem isto a própria
 * revisão recusaria o pacote exportado por "acesso não declarado".
 */
function appsDoPacote(bots: readonly BotParaExportar[], catalogo: readonly string[]): AppConectadoPedido[] {
  const niveis = new Map<string, "ler" | "escrever">();
  for (const b of bots) for (const a of b.apps) if (niveis.get(a.slug) !== "escrever") niveis.set(a.slug, a.nivel);
  const saida: AppConectadoPedido[] = [...niveis].map(([slug, nivel]) => ({ slug, nivel, motivo: "usado por este bot" }));
  const textos = bots.flatMap((b) => [b.descricao, b.titulo, ...b.rotinas.map((r) => r.instrucao)]);
  for (const slug of appsCitados(textos, catalogo)) if (!niveis.has(slug)) saida.push({ slug, nivel: "ler", motivo: "citado nas instruções", opcional: true });
  return saida.sort((a, b) => a.slug.localeCompare(b.slug));
}

/** O próprio validador confere a saída: o que ele recusa não sai. */
function fechar(pacote: PacoteNod, deFora: string[]): ResultadoExportar {
  const lido = lerPacote(pacote);
  if (!lido.ok) return { ok: false, motivo: `não dá para exportar: ${lido.problemas.slice(0, 3).map((p) => `${p.caminho}: ${p.motivo}`).join("; ")}` };
  return { ok: true, exportado: { pacote: lido.pacote, arquivo: `${JSON.stringify(lido.pacote, null, 2)}\n`, deFora } };
}

const base = (nome: string, descricao: string, apps: AppConectadoPedido[]): Omit<PacoteNod, "tipo"> => ({
  formato: FORMATO_PACOTE, slug: slugDoPacote(nome), nome: curto(nome, 60), descricao: descricao.trim().slice(0, TETO_DESCRICAO) || nome,
  autor: { nome: AUTOR }, versao: VERSAO, nodMinimo: "1.0.0-rc.1", preco: { modelo: "gratis" }, permissoes: [], apps_conectados: apps, ferramentas: [],
});

const avisos = (bots: readonly BotParaExportar[], webhooks: number): string[] => [
  ...FICA_DE_FORA,
  ...(webhooks > 0 ? [`${webhooks} rotina(s) disparada(s) por webhook`] : []),
  ...(bots.some((b) => b.rotinas.length > MAX_ROTINAS_BOT) ? [`rotinas além das ${MAX_ROTINAS_BOT} primeiras`] : []),
];

export function exportarBot(bot: BotParaExportar, catalogo: readonly string[], webhooks = 0): ResultadoExportar {
  const p = perfil(bot);
  return fechar({ ...base(bot.nome, p.descricao, appsDoPacote([bot], catalogo)), tipo: "bot", bot: p }, avisos([bot], webhooks));
}

export function exportarTime(time: { nome: string; bots: readonly BotParaExportar[] }, catalogo: readonly string[], webhooks = 0): ResultadoExportar {
  if (time.bots.length === 0) return { ok: false, motivo: "o time não tem bots" };
  const bots = time.bots.map(perfil);
  const secoes: SecaoTimePacote[] = [{ nome: curto(time.nome, 60), bots: bots.map((b) => b.nome) }];
  return fechar({ ...base(time.nome, `Time ${time.nome}`, appsDoPacote(time.bots, catalogo)), tipo: "time", time: { bots, secoes } }, avisos(time.bots, webhooks));
}

export function exportarSkill(skill: SkillPacote, catalogo: readonly string[]): ResultadoExportar {
  const apps: AppConectadoPedido[] = appsCitados([skill.instrucoes, skill.descricao], catalogo).map((slug) => ({ slug, nivel: "ler", motivo: "citado nas instruções", opcional: true }));
  return fechar({ ...base(skill.nome, skill.descricao, apps), tipo: "skill", skill }, [...FICA_DE_FORA]);
}
