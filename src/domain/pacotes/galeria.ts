import type { ItemDaGaleria, TipoItemDaGaleria } from "../../contracts/galeria.ts";
import type { PacoteNod } from "../../contracts/pacote.ts";
import { lerPacote } from "../pacote.ts";

/** ADA-326: a galeria são os pacotes do autor `nod` no repositório (curadoria = PR). Puro: o JSON chega por parâmetro. */
export type PacoteDaGaleria = { nome: string; pacote: PacoteNod };

export function catalogoDaGaleria(arquivos: readonly { nome: string; bruto: unknown }[]): PacoteDaGaleria[] {
  return arquivos.flatMap(({ nome, bruto }) => {
    const l = lerPacote(bruto, { daGaleria: true });
    if (!l.ok || !l.pacote.slug.startsWith("nod/") || l.pacote.tipo === "app") return [];
    return [{ nome, pacote: l.pacote }];
  }).sort((a, b) => a.pacote.nome.localeCompare(b.pacote.nome, "pt-BR"));
}

export function itemDaGaleria({ nome, pacote: p }: PacoteDaGaleria): ItemDaGaleria {
  return { nome, slug: p.slug, tipo: p.tipo as TipoItemDaGaleria, titulo: p.nome, descricao: p.descricao, versao: p.versao, apps: p.apps_conectados.map((a) => a.slug) };
}

const semAcento = (t: string): string => t.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase();

export function buscarNaGaleria(itens: readonly ItemDaGaleria[], termo: string): ItemDaGaleria[] {
  const palavras = semAcento(termo).split(/\s+/).filter(Boolean);
  return itens.filter((i) => {
    const texto = semAcento(`${i.titulo} ${i.descricao} ${i.tipo} ${i.apps.join(" ")}`);
    return palavras.every((p) => texto.includes(p));
  });
}
