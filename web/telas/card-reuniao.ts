import type { PayloadPropostaReuniao, Proposta } from "../../src/contracts/conversa.ts";
import type { PayloadMensagem } from "../../src/contracts/mensagem.ts";
import { cardProposta } from "../lib/card-proposta.ts";
import { botao, esc } from "../lib/render.ts";

/** ADA-327: o cartão de estado da reunião e o cartão do que a pessoa decide (tarefas, entrar, apagar a transcrição). */
const VIVOS = new Set(["agendada", "entrando", "sala_de_espera", "gravando"]);

export function cartaoDeEstado(p: Extract<PayloadMensagem, { kind: "reuniao" }>): string {
  const vivo = VIVOS.has(p.estado);
  const outro = p.modo === "ouvir" ? "participar" : "ouvir";
  return cardProposta({
    titulo: `Reunião: ${p.frase}`,
    classe: "card-reuniao",
    linhas: [esc(p.modo === "participar" ? "Responde no chat da reunião quando mencionado" : "Só ouvindo")],
    ...(vivo ? { acoes: `${botao("tirar-da-reuniao", "Tirar da reunião", { classe: "cp-sim", id: p.reuniaoId })}${botao("modo-da-reuniao", outro === "participar" ? "Deixar participar" : "Só ouvir", { classe: "cp-nao", id: p.reuniaoId, dados: { modo: outro } })}` } : {}),
  });
}

export function corpoDaReuniao(p: PayloadPropostaReuniao): string {
  if (p.pedido === "entrar") return `<p>${esc(p.titulo)}</p><p>${esc(p.modo === "participar" ? "Vai responder no chat da reunião quando mencionado." : "Vai só ouvir.")} Avisa no chat da reunião que está transcrevendo.</p>`;
  if (p.pedido === "apagar") return `<p>${esc(p.titulo)}</p><p>A transcrição é apagada e não volta. O resumo fica.</p>`;
  return p.tarefas.map((t, i) => {
    const detalhe = [t.responsavel, t.prazo].filter(Boolean).join(" · ");
    return `<label class="lote-item"><input type="checkbox" data-reuniao-i="${i}" checked /> <span>${esc(t.titulo)}${detalhe ? ` <small>${esc(detalhe)}</small>` : ""}</span></label>`;
  }).join("");
}

export const verboDaReuniao = (p: PayloadPropostaReuniao): string => (p.pedido === "entrar" ? "Entrar" : p.pedido === "apagar" ? "Apagar" : "Criar as marcadas");

export function renderCardDeReuniao(p: Pick<Proposta, "id">, c: PayloadPropostaReuniao, aberto: boolean): string {
  const titulo = c.pedido === "entrar" ? "Entrar nesta reunião?" : c.pedido === "apagar" ? "Apagar a transcrição?" : "Criar as tarefas da reunião?";
  return cardProposta({
    id: p.id,
    titulo,
    classe: "card-reuniao",
    extra: corpoDaReuniao(c),
    ...(aberto ? { acoes: `${botao("decidir-reuniao", verboDaReuniao(c), { classe: "cp-sim", id: p.id })}${botao("recusar-decisao", "Agora não", { classe: "cp-nao", id: p.id })}` } : {}),
  });
}
