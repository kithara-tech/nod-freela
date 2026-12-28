import { readdirSync, readFileSync } from "node:fs";
import { catalogoDaGaleria, type PacoteDaGaleria } from "../../domain/pacotes/galeria.ts";

/** ADA-326: os pacotes de pacotes/galeria, lidos uma vez. O nome é a pasta; o pedido nunca vira caminho. */
const RAIZ = new URL("../../../pacotes/galeria/", import.meta.url);
let lida: { pacotes: PacoteDaGaleria[]; brutos: Map<string, unknown> } | null = null;

export function galeriaDoRepositorio(): { pacotes: PacoteDaGaleria[]; brutos: Map<string, unknown> } {
  if (lida) return lida;
  const arquivos = readdirSync(RAIZ, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => ({ nome: d.name, bruto: JSON.parse(readFileSync(new URL(`${d.name}/nod-pacote.json`, RAIZ), "utf8")) as unknown }));
  lida = { pacotes: catalogoDaGaleria(arquivos), brutos: new Map(arquivos.map((a) => [a.nome, a.bruto])) };
  return lida;
}
