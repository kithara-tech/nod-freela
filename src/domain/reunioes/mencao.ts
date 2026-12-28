import type { ModoReuniao } from "../../contracts/reunioes.ts";

/** ADA-327: a mensagem do chat da reunião chama o bot? Nome como palavra inteira, sem acento nem caixa. */
const normal = (t: string): string => t.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase();

export function chamaOBot(mensagem: string, nomeDoBot: string, modo: ModoReuniao): boolean {
  if (modo !== "participar") return false;
  const nome = normal(nomeDoBot).trim();
  if (!nome) return false;
  const escapado = nome.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])@?${escapado}($|[^\\p{L}\\p{N}])`, "u").test(normal(mensagem));
}
