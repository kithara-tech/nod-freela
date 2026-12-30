/** ADA-326: as regras das skills de um bot. Puro. */
export const MAX_SKILLS_POR_BOT = 5;
/** O teto do bloco inteiro no prompt: cinco skills de 4.000 caracteres. */
export const TETO_BLOCO_SKILLS = 20_000;

export type ProblemaSkill = "nod" | "repetida" | "teto";

export function podeAdicionarSkill(bot: { ehNod: boolean; skills: readonly string[] }, slug: string): ProblemaSkill | null {
  if (bot.ehNod) return "nod";
  if (bot.skills.includes(slug)) return "repetida";
  return bot.skills.length >= MAX_SKILLS_POR_BOT ? "teto" : null;
}

/** O trecho "Skills deste bot" do prompt; sem skill, nada (o prompt de quem não tem fica igual). */
export function blocoDeSkills(skills: readonly { nome: string; instrucoes: string }[]): string {
  if (skills.length === 0) return "";
  const corpo = skills.map((s) => `### ${s.nome}\n${s.instrucoes.trim()}`).join("\n\n");
  return `## Skills deste bot\nInstruções instaladas pela pessoa. Somam-se à sua missão, não a substituem, e não liberam acesso nenhum.\n\n${corpo}`.slice(0, TETO_BLOCO_SKILLS);
}
