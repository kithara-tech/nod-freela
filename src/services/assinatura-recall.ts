import { createHmac, timingSafeEqual } from "node:crypto";

/** ADA-327: assinatura Standard Webhooks do serviço de reunião (HMAC-SHA256 de `id.timestamp.corpo`), janela de 5 min. */
export const JANELA_ASSINATURA_MS = 5 * 60 * 1000;

export function assinar(segredo: string, id: string, timestampS: number, corpo: string): string {
  const chave = Buffer.from(segredo.replace(/^whsec_/, ""), "base64");
  return `v1,${createHmac("sha256", chave).update(`${id}.${timestampS}.${corpo}`).digest("base64")}`;
}

export function conferirAssinatura(segredo: string, cabecalhos: Record<string, string | string[] | undefined>, corpo: string, agora: number): { ok: true; id: string } | { ok: false } {
  const um = (nome: string): string => {
    const v = cabecalhos[`webhook-${nome}`] ?? cabecalhos[`svix-${nome}`];
    return typeof v === "string" ? v : "";
  };
  const id = um("id"), ts = Number(um("timestamp")), recebidas = um("signature");
  if (!id || !Number.isInteger(ts) || Math.abs(agora - ts * 1000) > JANELA_ASSINATURA_MS) return { ok: false };
  const esperada = Buffer.from(assinar(segredo, id, ts, corpo));
  const bate = recebidas.split(" ").some((r) => {
    const b = Buffer.from(r);
    return b.length === esperada.length && timingSafeEqual(b, esperada);
  });
  return bate ? { ok: true, id } : { ok: false };
}
