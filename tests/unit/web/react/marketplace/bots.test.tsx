import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PacoteEmRevisaoDto, SkillDoBotDto } from "../../../../../src/contracts/galeria.ts";
import { Bots, type ApiDosPacotes } from "../../../../../web/react/marketplace/bots.tsx";

const revisaoSkill: PacoteEmRevisaoDto = {
  id: "00000000-0000-4000-8000-000000000001",
  hash: "a".repeat(64),
  origem: "galeria",
  referencia: "escrita-direta",
  expiraEm: Date.now() + 3_600_000,
  instaladoEm: null,
  revisao: {
    tipo: "skill",
    slug: "escrita-direta",
    nome: "Escrita direta",
    versao: "1.0.0",
    autor: "nod",
    descricao: "Respostas objetivas.",
    bots: [],
    skill: { nome: "Escrita direta", descricao: "Respostas objetivas.", instrucoes: "Comece pela conclusão." },
    apps: [],
    permissoes: [],
    alvosDaSkill: [{ id: "b1", nome: "Tuca", jaTem: true }],
  },
};

function criarApi(over: Partial<ApiDosPacotes> = {}): ApiDosPacotes {
  const skills: SkillDoBotDto[] = [
    { id: "s1", agenteId: "b1", slug: "escrita-direta", versao: "1.0.0", nome: "Escrita direta", loteId: null },
    { id: "s2", agenteId: "b2", slug: "escrita-direta", versao: "1.0.0", nome: "Escrita direta", loteId: null },
  ];
  return {
    galeria: vi.fn(async () => [{ nome: "escrita-direta", slug: "escrita-direta", tipo: "skill" as const, titulo: "Escrita direta", descricao: "Respostas objetivas.", versao: "1.0.0", apps: [] }]),
    revisar: vi.fn(async () => ({ ok: true as const, revisao: revisaoSkill })),
    instalar: vi.fn(async () => ({ tipo: "skill" as const, bots: [], skills: [], loteId: null })),
    exportar: vi.fn(async () => ({ arquivo: "{}" })),
    meus: () => ({ bots: [{ id: "b1", nome: "Tuca" }, { id: "b2", nome: "Ana" }], times: [] }),
    skills: vi.fn(async (botId: string) => skills.filter((s) => s.agenteId === botId)),
    removerSkill: vi.fn(async () => undefined),
    desfazerLote: vi.fn(async () => undefined),
    ...over,
  };
}

describe("Marketplace › Bots (ADA-326)", () => {
  it("lista skills instaladas deduplicadas na seção Exportar e chama exportar(skill, id)", async () => {
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:teste");
    URL.revokeObjectURL = vi.fn();
    try {
      const api = criarApi();
      const { container } = render(<Bots api={api} aoFechar={vi.fn()} />);
      await waitFor(() => expect(container.textContent).toContain("Skills instaladas"));
      const exportarSkill = screen.getAllByRole("button", { name: "Exportar" });
      // Tuca + Ana + 1 skill deduplicada (slug escrita-direta aparece nos 2 bots)
      expect(exportarSkill).toHaveLength(3);
      fireEvent.click(exportarSkill[2]!);
      await waitFor(() => expect(api.exportar).toHaveBeenCalledWith("skill", "s1"));
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it("mostra aviso claro sem Desfazer quando skill em todos aplica em 0 bots e botão Instalar usa rx-mk-rodape", async () => {
    const api = criarApi();
    render(<Bots api={api} aoFechar={vi.fn()} />);
    const btnGaleria = await screen.findByRole("button", { name: "Instalar" });
    fireEvent.click(btnGaleria);
    await screen.findByText("Acessos que pede");
    const btnRevisao = screen.getByRole("button", { name: "Instalar" });
    expect(btnRevisao.parentElement?.className).toContain("rx-mk-rodape");
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeTruthy();
    fireEvent.click(btnRevisao);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Todos os seus bots já têm Escrita direta"));
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
  });

  it("exibe a mensagem real do erro da API em vez de fallback genérico", async () => {
    const api = criarApi({
      instalar: vi.fn(async () => { throw new Error("Você não tem permissão para fazer isso."); }),
    });
    render(<Bots api={api} aoFechar={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Instalar" }));
    await screen.findByText("Acessos que pede");
    fireEvent.click(screen.getByRole("button", { name: "Instalar" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Você não tem permissão para fazer isso."));
  });
});
