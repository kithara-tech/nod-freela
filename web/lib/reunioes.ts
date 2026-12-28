// ADA-327: o que a seção Reuniões do painel do bot lê. Mesmo molde de web/lib/slack.ts: a tela pede, o controlador
// (registrado pelo main.ts) busca e redesenha.
import type { ReuniaoDto } from "../../src/contracts/reunioes.ts";

export type VistaReunioes = { ligado: boolean; indisponivel: string | null; aviso: { versao: number; texto: string }; avisoAceito: boolean; reunioes: ReuniaoDto[] };

const RELER_MS = 15_000;
const FINAIS: ReadonlySet<ReuniaoDto["estado"]> = new Set(["pronta", "falhou", "cancelada"]);
/** Com reunião em andamento, o estado muda pelo serviço, sem ação na tela: relê enquanto a seção está à vista. */
const VIVA_MS = 4_000;
const agendadas = new Set<string>();
const vistas = new Map<string, { vista: VistaReunioes | null; lidoEm: number }>();
let versao = 0;
let ler: ((agenteId: string) => Promise<VistaReunioes>) | null = null;
let redesenhar = (): void => {};

export const versaoDasReunioes = (): number => versao;
export const vistaDasReunioes = (agenteId: string): VistaReunioes | null => vistas.get(agenteId)?.vista ?? null;

export function registrarReunioes(o: { ler(agenteId: string): Promise<VistaReunioes>; render(): void }): { reler(agenteId: string): Promise<void> } {
  ler = o.ler;
  redesenhar = o.render;
  return { reler: (id) => buscar(id) };
}

export function pedirReunioes(agenteId: string): void {
  if (Date.now() - (vistas.get(agenteId)?.lidoEm ?? 0) >= RELER_MS) void buscar(agenteId);
}

async function buscar(agenteId: string): Promise<void> {
  if (!ler) return;
  const antes = vistas.get(agenteId)?.vista ?? null;
  vistas.set(agenteId, { vista: antes, lidoEm: Date.now() });
  try {
    const vista = await ler(agenteId);
    vistas.set(agenteId, { vista, lidoEm: Date.now() });
    if (JSON.stringify(vista) !== JSON.stringify(antes)) { versao += 1; redesenhar(); }
    if (vista.reunioes.some((r) => !FINAIS.has(r.estado))) agendar(agenteId);
  } catch {
    // Sem leitura a seção não aparece; a próxima abertura do painel tenta de novo.
  }
}

function agendar(agenteId: string): void {
  if (agendadas.has(agenteId)) return;
  agendadas.add(agenteId);
  setTimeout(() => {
    agendadas.delete(agenteId);
    const pagina = (globalThis as { document?: { querySelector(seletor: string): unknown } }).document;
    if (pagina?.querySelector(".gv-reunioes")) void buscar(agenteId);
  }, VIVA_MS);
}
