import { useEffect, useState } from "react";
import type { ItemDaGaleria, PacoteEmRevisaoDto, SkillDoBotDto, TipoItemDaGaleria } from "../../../src/contracts/galeria.ts";
import { ICONE } from "../../lib/icones.ts";

/**
 * ADA-326: a área "Bots" do Marketplace — galeria, importar, a revisão antes de instalar, as skills instaladas e exportar.
 * Sem protótipo no Paper: só as peças que o modal já usa (linha, botão, busca); a proposta está no PR.
 */
export type MeuBot = { id: string; nome: string };
export type ApiDosPacotes = {
  galeria(termo: string): Promise<ItemDaGaleria[]>;
  revisar(corpo: { origem: "galeria" | "link" | "arquivo"; nome?: string; link?: string; conteudo?: string }): Promise<{ ok: true; revisao: PacoteEmRevisaoDto } | { ok: false; motivos: string[] }>;
  instalar(revisaoId: string, hash: string, alvo?: string): Promise<{ tipo: TipoItemDaGaleria; bots: MeuBot[]; skills: SkillDoBotDto[]; loteId: string | null }>;
  exportar(tipo: TipoItemDaGaleria, id: string): Promise<{ arquivo: string }>;
  meus(): { bots: MeuBot[]; times: MeuBot[] };
  skills(botId: string): Promise<SkillDoBotDto[]>;
  removerSkill(botId: string, skillId: string): Promise<void>;
  desfazerLote(loteId: string): Promise<void>;
};

const TIPO: Record<TipoItemDaGaleria, string> = { bot: "Bot", time: "Time", skill: "Skill" };

function baixar(arquivo: string): void {
  const url = URL.createObjectURL(new Blob([arquivo], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "nod-pacote.json";
  a.click();
  URL.revokeObjectURL(url);
}

function Linha({ nome, detalhe, rotulo, aoClicar, ocupado = false }: { nome: string; detalhe: string; rotulo: string; aoClicar: () => void; ocupado?: boolean }) {
  return (
    <div className="rx-mk-linha">
      <div className="rx-mk-linha-texto">
        <h4 className="rx-mk-linha-nome">{nome}</h4>
        <p className="rx-mk-linha-detalhe"><span>{detalhe}</span></p>
      </div>
      <button type="button" className="rx-mk-bt rx-mk-baixo" disabled={ocupado} onClick={aoClicar}>{rotulo}</button>
    </div>
  );
}

export function Bots({ api, aoFechar }: { api: ApiDosPacotes; aoFechar: () => void }) {
  const [itens, setItens] = useState<ItemDaGaleria[]>([]);
  const [busca, setBusca] = useState("");
  const [link, setLink] = useState("");
  const [revisao, setRevisao] = useState<PacoteEmRevisaoDto | null>(null);
  const [alvo, setAlvo] = useState("todos");
  const [erro, setErro] = useState<string | null>(null);
  const [recibo, setRecibo] = useState<{ frase: string; loteId: string | null } | null>(null);
  const [skills, setSkills] = useState<(SkillDoBotDto & { bot: string })[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [versao, setVersao] = useState(0);
  const meus = api.meus();

  useEffect(() => {
    let vale = true;
    api.galeria(busca).then((i) => { if (vale) setItens(i); }).catch(() => { if (vale) setErro("Não deu para abrir a galeria."); });
    return () => { vale = false; };
  }, [api, busca]);

  useEffect(() => {
    let vale = true;
    Promise.all(api.meus().bots.map(async (b) => (await api.skills(b.id)).map((s) => ({ ...s, bot: b.nome }))))
      .then((l) => { if (vale) setSkills(l.flat()); }).catch(() => {});
    return () => { vale = false; };
  }, [api, versao]);

  const fazer = async (acao: () => Promise<void>, falhou: string): Promise<void> => {
    setOcupado(true);
    setErro(null);
    try { await acao(); } catch (e) { setErro(e instanceof Error && e.message.trim() ? e.message : falhou); } finally { setOcupado(false); }
  };
  const revisar = (corpo: Parameters<ApiDosPacotes["revisar"]>[0]) => fazer(async () => {
    setRecibo(null);
    const r = await api.revisar(corpo);
    if (!r.ok) setErro(`Não dá para instalar: ${r.motivos.join("; ")}.`);
    else setRevisao(r.revisao);
  }, "Não deu para ler o pacote.");
  const instalar = (r: PacoteEmRevisaoDto) => fazer(async () => {
    const saida = await api.instalar(r.id, r.hash, r.revisao.tipo === "skill" ? alvo : undefined);
    setRevisao(null);
    setVersao((v) => v + 1);
    setRecibo({
      frase: saida.tipo === "skill"
        ? (saida.skills.length === 0
          ? `Todos os seus bots já têm ${r.revisao.nome} (ou atingiram o limite de skills).`
          : `${r.revisao.nome} aplicada em ${saida.skills.length} ${saida.skills.length === 1 ? "bot" : "bots"}.`)
        : `${saida.bots.map((b) => b.nome).join(", ")} ${saida.bots.length === 1 ? "instalado" : "instalados"}. As rotinas vieram pausadas e nenhum acesso foi liberado.`,
      loteId: saida.tipo === "skill" && saida.skills.length === 0 ? null : saida.loteId,
    });
  }, "Não deu para instalar. Revise o pacote de novo.");

  const topo = (
    <header className="rx-mk-topo">
      {revisao
        ? <div className="rx-mk-trilha"><button type="button" className="rx-mk-trilha-voltar" onClick={() => { setRevisao(null); setErro(null); }}><span aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONE.voltar }} />Bots</button><span className="rx-mk-trilha-barra">/</span><h2 className="rx-mk-trilha-aqui" id="rx-mk-titulo">{revisao.revisao.nome}</h2></div>
        : <h2 className="rx-mk-titulo" id="rx-mk-titulo">Bots</h2>}
      <button type="button" className="rx-mk-fechar" aria-label="Fechar" onClick={aoFechar} dangerouslySetInnerHTML={{ __html: ICONE.fechar }} />
    </header>
  );
  const aviso = erro ? <p className="rx-mk-linha-detalhe" role="alert">{erro}</p> : null;

  if (revisao) {
    const r = revisao.revisao;
    return (
      <div className="rx-mk-conteudo">
        {topo}
        <p className="rx-mk-linha-detalhe">{TIPO[r.tipo]} · v{r.versao} · de {r.autor} · origem {revisao.referencia}</p>
        <p>{r.descricao}</p>
        {r.bots.map((b) => (
          <section key={b.nome}>
            <h3 className="rx-mk-linha-nome">{b.nome}{b.titulo ? ` · ${b.titulo}` : ""}</h3>
            <p>{b.instrucoes}</p>
            {b.rotinas.map((rot) => <p key={rot.pedido} className="rx-mk-linha-detalhe">Rotina (pausada){rot.quando ? `, ${rot.quando}` : ""}: {rot.pedido}</p>)}
          </section>
        ))}
        {r.skill ? (
          <section>
            <h3 className="rx-mk-linha-nome">Instruções que o bot passa a seguir</h3>
            <p>{r.skill.instrucoes}</p>
            <label className="rx-mk-linha-detalhe">Aplicar em{" "}
              <select value={alvo} onChange={(e) => setAlvo(e.target.value)}>
                <option value="todos">todos os meus bots</option>
                {r.alvosDaSkill.map((b) => <option key={b.id} value={b.id} disabled={b.jaTem}>{b.nome}{b.jaTem ? " (já tem)" : ""}</option>)}
              </select>
            </label>
          </section>
        ) : null}
        <section>
          <h3 className="rx-mk-linha-nome">Acessos que pede</h3>
          {r.permissoes.length === 0 ? <p className="rx-mk-linha-detalhe">Nenhum.</p> : r.permissoes.map((p) => <p key={p.frase} className="rx-mk-linha-detalhe">{p.frase}{p.motivo ? ` — ${p.motivo}` : ""}</p>)}
          <p className="rx-mk-linha-detalhe">Instalar não libera nenhum acesso.</p>
        </section>
        {aviso}
        <div className="rx-mk-rodape">
          <button type="button" className="rx-mk-bt" disabled={ocupado} onClick={() => { setRevisao(null); setErro(null); }}>Cancelar</button>
          <button type="button" className="rx-mk-bt rx-mk-pri" disabled={ocupado} aria-busy={ocupado || undefined} onClick={() => void instalar(revisao)}>{ocupado ? "Instalando…" : "Instalar"}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="rx-mk-conteudo">
      {topo}
      {recibo ? (
        <div className="rx-mk-linha" role="status">
          <div className="rx-mk-linha-texto"><p className="rx-mk-linha-nome">{recibo.frase}</p></div>
          {recibo.loteId ? <button type="button" className="rx-mk-bt rx-mk-baixo" disabled={ocupado} onClick={() => { const lote = recibo.loteId!; void fazer(async () => { await api.desfazerLote(lote); setRecibo(null); setVersao((v) => v + 1); }, "Não deu para desfazer."); }}>Desfazer</button> : null}
        </div>
      ) : null}
      <div className="rx-mk-busca"><input type="search" aria-label="Buscar na galeria" placeholder="Buscar na galeria" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
      {itens.length === 0 ? <p className="rx-mk-linha-detalhe">Nada na galeria com esse termo.</p> : itens.map((i) => (
        <Linha key={i.nome} nome={i.titulo} detalhe={`${TIPO[i.tipo]} · ${i.descricao}`} rotulo="Instalar" ocupado={ocupado} aoClicar={() => void revisar({ origem: "galeria", nome: i.nome })} />
      ))}

      <h3 className="rx-mk-linha-nome">Importar</h3>
      <form className="rx-mk-linha" onSubmit={(e) => { e.preventDefault(); if (link.trim()) void revisar({ origem: "link", link: link.trim() }); }}>
        <div className="rx-mk-busca rx-mk-busca-bots"><input type="search" aria-label="Link do GitHub" placeholder="dono/repo, arquivo ou gist do GitHub" value={link} onChange={(e) => setLink(e.target.value)} /></div>
        <button type="submit" className="rx-mk-bt rx-mk-baixo" disabled={ocupado || !link.trim()}>Revisar</button>
      </form>
      <p className="rx-mk-linha-detalhe">ou <label className="ssh-arquivo">escolha um arquivo nod-pacote.json
        <input type="file" hidden accept="application/json,.json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void f.text().then((conteudo) => revisar({ origem: "arquivo", nome: f.name, conteudo })); }} />
      </label></p>
      {aviso}

      {skills.length > 0 ? <h3 className="rx-mk-linha-nome">Skills instaladas</h3> : null}
      {skills.map((s) => (
        <Linha key={s.id} nome={s.nome} detalhe={`em ${s.bot}`} rotulo="Remover" ocupado={ocupado} aoClicar={() => void fazer(async () => { await api.removerSkill(s.agenteId, s.id); setVersao((v) => v + 1); }, "Não deu para remover a skill.")} />
      ))}

      <h3 className="rx-mk-linha-nome">Exportar</h3>
      <p className="rx-mk-linha-detalhe">O arquivo não leva memória, conversas, acessos, credenciais nem contas de IA.</p>
      {[
        ...meus.bots.map((b) => ({ ...b, tipo: "bot" as const })),
        ...meus.times.map((t) => ({ ...t, tipo: "time" as const })),
        ...skills.filter((s, idx, arr) => arr.findIndex((x) => x.slug === s.slug) === idx).map((s) => ({ id: s.id, nome: s.nome, tipo: "skill" as const })),
      ].map((x) => (
        <Linha key={`${x.tipo}:${x.id}`} nome={x.nome} detalhe={TIPO[x.tipo]} rotulo="Exportar" ocupado={ocupado} aoClicar={() => void fazer(async () => baixar((await api.exportar(x.tipo, x.id)).arquivo), "Não deu para exportar.")} />
      ))}
    </div>
  );
}
