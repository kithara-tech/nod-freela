import type { PlataformaReuniao } from "../../contracts/reunioes.ts";

/** ADA-327: de que plataforma é o link, e o link que o nod pode guardar (sem a query, onde vai a senha do Zoom). Puro. */
export type LinkDeReuniao = { plataforma: PlataformaReuniao; url: string; exibicao: string };

// Só https, sem usuário nem porta. O domínio não tem `URL`: a forma aceita é esta expressão.
const FORMA = /^(?:https:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(\/[^\s?#]*)(\?[^\s#]*)?(#\S*)?$/i;

export function lerLinkDeReuniao(texto: string): LinkDeReuniao | null {
  const m = FORMA.exec(texto.trim().replace(/[).,;>\]]+$/, ""));
  if (!m) return null;
  const host = m[1]!.toLowerCase();
  const caminho = m[2]!;
  const plataforma: PlataformaReuniao | null =
    host === "meet.google.com" && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/.test(caminho) ? "meet"
    : (host === "zoom.us" || host.endsWith(".zoom.us")) && /^\/(j\/\d{8,}|my\/[\w.-]+)\/?$/.test(caminho) ? "zoom"
    : (host === "teams.microsoft.com" && caminho.startsWith("/l/meetup-join/")) || (host === "teams.live.com" && caminho.startsWith("/meet/")) ? "teams"
    : null;
  return plataforma ? { plataforma, url: `https://${host}${caminho}${m[3] ?? ""}`, exibicao: `https://${host}${caminho.replace(/\/$/, "")}` } : null;
}
