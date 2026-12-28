import { describe, expect, it } from "vitest";
import { criarClienteRecall } from "../../../src/adapters/recall/cliente.ts";

type Chamada = { url: string; metodo: string; auth: string | null };
function comRespostas(respostas: Response[]): { chamadas: Chamada[]; cliente: ReturnType<typeof criarClienteRecall> } {
  const chamadas: Chamada[] = [];
  const falso: typeof fetch = async (url, init) => {
    chamadas.push({ url: String(url), metodo: init?.method ?? "GET", auth: new Headers(init?.headers).get("authorization") });
    return respostas.shift() ?? new Response(null, { status: 500 });
  };
  return { chamadas, cliente: criarClienteRecall({ chave: "k", regiao: "eu-central-1", urlEventos: "https://nod.example/api/recall/eventos", fetch: falso }) };
}
const json = (v: unknown, status = 200): Response => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });

describe("cliente do serviço de reunião", () => {
  it("quem já entrou sai por leave_call quando o DELETE recusa", async () => {
    const { chamadas, cliente } = comRespostas([json({}, 405), json({})]);
    await cliente.tirarBot("abc");
    expect(chamadas.map((c) => [c.metodo, c.url])).toEqual([
      ["DELETE", "https://eu-central-1.recall.ai/api/v1/bot/abc/"],
      ["POST", "https://eu-central-1.recall.ai/api/v1/bot/abc/leave_call/"],
    ]);
  });
  it("baixa a transcrição sem mandar a chave e junta as palavras por quem falou", async () => {
    const { chamadas, cliente } = comRespostas([
      json({ recordings: [{ media_shortcuts: { transcript: { data: { download_url: "https://arquivos.example/t" } } } }] }),
      json([{ participant: { name: "Ana" }, words: [{ text: "Vamos", start_timestamp: { relative: 1 }, end_timestamp: { relative: 1.5 } }, { text: "lançar", start_timestamp: { relative: 2 }, end_timestamp: { relative: 2.5 } }] }]),
    ]);
    expect(await cliente.transcricao("abc")).toEqual([{ falante: "Ana", texto: "Vamos lançar", inicioMs: 1000, fimMs: 2500 }]);
    expect(chamadas.map((c) => c.auth)).toEqual(["Token k", null]);
  });
  it("erro leva só o status", async () => {
    await expect(comRespostas([json({ detail: "segredo" }, 401)]).cliente.apagarMidia("abc")).rejects.toThrow("recall: 401");
  });
});
