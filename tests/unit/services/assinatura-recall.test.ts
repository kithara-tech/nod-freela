import { describe, expect, it } from "vitest";
import { assinar, conferirAssinatura, JANELA_ASSINATURA_MS } from "../../../src/services/assinatura-recall.ts";

const SEGREDO = `whsec_${Buffer.from("um segredo de teste").toString("base64")}`;
const AGORA = 1_800_000_000_000;
const TS = AGORA / 1000;
const cabecalhos = (prefixo: string, assinatura: string, ts = TS) => ({ [`${prefixo}-id`]: "msg_1", [`${prefixo}-timestamp`]: String(ts), [`${prefixo}-signature`]: assinatura });

describe("assinatura do webhook de reunião", () => {
  const boa = assinar(SEGREDO, "msg_1", TS, "{}");
  it.each(["webhook", "svix"])("aceita o prefixo %s, mesmo com outra assinatura junto", (p) => {
    expect(conferirAssinatura(SEGREDO, cabecalhos(p, `v1,errada ${boa}`), "{}", AGORA)).toEqual({ ok: true, id: "msg_1" });
  });
  it("recusa corpo mudado, segredo errado, fora da janela e sem cabeçalho", () => {
    expect(conferirAssinatura(SEGREDO, cabecalhos("webhook", boa), "{ }", AGORA).ok).toBe(false);
    expect(conferirAssinatura(`whsec_${Buffer.from("outro").toString("base64")}`, cabecalhos("webhook", boa), "{}", AGORA).ok).toBe(false);
    expect(conferirAssinatura(SEGREDO, cabecalhos("webhook", boa), "{}", AGORA + JANELA_ASSINATURA_MS + 1000).ok).toBe(false);
    expect(conferirAssinatura(SEGREDO, {}, "{}", AGORA).ok).toBe(false);
  });
  it.each(["", "whsec_", "x", "   "])("recusa segredo vazio ou base64 de 0 bytes (%j)", (segredoInvalido) => {
    const forjada = assinar(segredoInvalido, "msg_1", TS, "{}");
    expect(conferirAssinatura(segredoInvalido, cabecalhos("webhook", forjada), "{}", AGORA).ok).toBe(false);
  });
});
