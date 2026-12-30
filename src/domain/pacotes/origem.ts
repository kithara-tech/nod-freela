import { lerReferenciaGithub, urlDoPacote } from "../instalar-app.ts";

/**
 * ADA-326: do que a pessoa colou para o endereço que o buscador aceita. Só o GitHub (repositório, arquivo e gist): um
 * https qualquer abriria porta de SSRF que o épico não pediu.
 */
export type OrigemLida = { tipo: "repositorio" | "arquivo_do_github" | "gist"; url: string; referencia: string };

const PARTE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,99})$/;
const GIST = /^(?:https:\/\/)?gist\.github(?:usercontent)?\.com\/([A-Za-z0-9-]{1,39})\/([0-9a-f]{8,64})(?:\/.*)?$/i;
const ARQUIVO = /^(?:https:\/\/)?(?:github\.com\/([^/?#]+)\/([^/?#]+)\/(?:blob|raw)\/|raw\.githubusercontent\.com\/([^/?#]+)\/([^/?#]+)\/)([^?#]+\.json)(?:[?#].*)?$/i;

export function lerOrigem(texto: unknown): OrigemLida | null {
  if (typeof texto !== "string") return null;
  const t = texto.trim();
  if (!t || t.length > 300) return null;
  const gist = GIST.exec(t);
  if (gist) {
    const [, dono = "", id = ""] = gist;
    return { tipo: "gist", url: `https://gist.githubusercontent.com/${dono}/${id}/raw/nod-pacote.json`, referencia: `gist:${dono}/${id}` };
  }
  const arq = ARQUIVO.exec(t);
  if (arq) {
    const dono = arq[1] ?? arq[3] ?? "", repo = arq[2] ?? arq[4] ?? "", partes = (arq[5] ?? "").split("/");
    if (!PARTE.test(dono) || !PARTE.test(repo) || partes.length > 8 || !partes.every((p) => PARTE.test(p))) return null;
    return { tipo: "arquivo_do_github", url: `https://raw.githubusercontent.com/${dono}/${repo}/${partes.join("/")}`, referencia: `${dono}/${repo}/${partes.slice(1).join("/")}` };
  }
  const repo = lerReferenciaGithub(t);
  return repo ? { tipo: "repositorio", url: urlDoPacote(repo), referencia: repo.repo } : null;
}
