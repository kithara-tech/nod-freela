import type { VistaReunioes } from "../lib/reunioes.ts";
import { botao, esc } from "../lib/render.ts";

/** ADA-327: o painel do bot › Reuniões (só da dona, só com a flag). */
export function secaoReunioes(v: VistaReunioes | null, agenteId: string): string {
  if (!v?.ligado) return "";
  const corpo = v.indisponivel
    ? `<p class="mudo">${esc(v.indisponivel)}</p>`
    : `<form class="gv-reuniao-nova" data-reuniao-form="${esc(agenteId)}"><input type="url" name="link" aria-label="Link da reunião" placeholder="Link do Meet, Zoom ou Teams" required /><label><input type="checkbox" name="participar" /> Participar (responde no chat quando mencionado)</label>${botao("mandar-para-reuniao", "Entrar agora", { classe: "pri", id: agenteId })}</form>`;
  const itens = v.reunioes.slice(0, 8).map((r) => `<li><span>${esc(r.url)} · ${esc(r.frase)}</span>${r.temTranscricao ? `${botao("ver-transcricao-reuniao", "Ver transcrição", { id: r.id })}${botao("apagar-transcricao-reuniao", "Apagar transcrição", { id: r.id, dados: { agente: agenteId } })}` : ""}</li>`).join("");
  return `<section class="gv-secao gv-reunioes" aria-label="Reuniões"><div class="gv-secao-cab"><h3>Reuniões</h3></div><div class="gv-cartao">${corpo}${itens ? `<ul>${itens}</ul>` : ""}</div></section>`;
}
