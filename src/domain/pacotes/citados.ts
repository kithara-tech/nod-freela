/**
 * ADA-326: os apps do catálogo que um texto cita pelo slug, como palavra inteira e sem diferenciar maiúsculas. Slug de
 * até 2 letras fica de fora: casaria com palavra comum.
 */
export function appsCitados(textos: readonly string[], catalogo: readonly string[]): string[] {
  const tudo = textos.join("\n").toLowerCase();
  return [...new Set(catalogo)].filter((slug) => {
    if (slug.length < 3 || !/^[a-z0-9_-]+$/.test(slug)) return false;
    return new RegExp(`(^|[^\\p{L}\\p{N}_-])${slug}($|[^\\p{L}\\p{N}_-])`, "u").test(tudo);
  }).sort();
}
