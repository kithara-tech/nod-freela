import { grupoConfig, linhaConfig } from "../lib/linha-config.ts";
import type { VistaReunioes } from "../lib/reunioes.ts";
import { botao, esc } from "../lib/render.ts";

/** ADA-327: o painel do bot › Reuniões (só da dona, só com a flag). Só peças que as Configurações já usam. */
export function secaoReunioes(v: VistaReunioes | null, agenteId: string): string {
  if (!v?.ligado) return "";
  if (v.indisponivel) return grupoConfig("Reuniões", [], { nota: v.indisponivel, classe: "gv-reunioes" });
  const nova = [
    `<div class="lc-linha"><input class="apv-input" type="url" name="link" aria-label="Link da reunião" placeholder="Link do Meet, Zoom ou Teams" autocomplete="off">${botao("mandar-para-reuniao", "Entrar", { classe: "sm", id: agenteId })}</div>`,
    linhaConfig({ titulo: "Participar", detalhe: "Responde no chat da reunião quando mencionado", controle: { tipo: "switch", ligado: false, acao: "alternar-participar" } }),
  ];
  const passadas = v.reunioes.slice(0, 8).map((r) =>
    linhaConfig({
      titulo: r.url.replace(/^https:\/\//, ""),
      detalhe: r.frase,
      ...(r.temTranscricao ? { controle: { tipo: "html" as const, html: `${botao("ver-transcricao-reuniao", "Ver", { classe: "sm", id: r.id, aria: `Ver a transcrição de ${esc(r.url)}` })}${botao("apagar-transcricao-reuniao", "Apagar", { classe: "sm", id: r.id, dados: { agente: agenteId }, aria: `Apagar a transcrição de ${esc(r.url)}` })}` } } : {}),
    }),
  );
  return grupoConfig("Reuniões", [...nova, ...passadas], { classe: "gv-reunioes", listaAttrs: `data-reuniao-form="${esc(agenteId)}"` });
}
