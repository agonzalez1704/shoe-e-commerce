// Un color con otra suela se vende como su propio color: "shedron/hueso" y
// "shedron/hueso suela runner". Asi carrito, combos, fotos, pedidos y catalogo
// de Meta lo distinguen sin columnas nuevas; la ficha lo muestra como selector.
const RUNNER = " suela runner";

export const esRunner = (color: string) => color.toLowerCase().endsWith(RUNNER);
export const sinSuela = (color: string) => (esRunner(color) ? color.slice(0, -RUNNER.length) : color);

// El color que abre la muestra `base`: conserva la suela elegida si existe en ese color.
export function conSuela(base: string, runner: boolean, colores: string[]): string {
  const deBase = colores.filter((c) => sinSuela(c) === base);
  return deBase.find((c) => esRunner(c) === runner) ?? deBase[0] ?? base;
}

// Los dos destinos del selector de suela, o null si el modelo no tiene Runner.
// Si el color actual no la tiene, Runner lleva al color que si.
export function opcionesSuela(color: string, colores: string[]): { clasica: string; runner: string } | null {
  const runner = colores.find((c) => esRunner(c) && sinSuela(c) === sinSuela(color)) ?? colores.find(esRunner);
  if (!runner) return null;
  return { clasica: conSuela(sinSuela(color), false, colores), runner };
}

// self-check: npx tsx -e 'import("./lib/suela.ts").then(m=>console.log(m._demo()))'
export function _demo(): string {
  const a = (ok: boolean, m: string) => { if (!ok) throw new Error(m); };
  const cs = ["café", "shedron/hueso", "shedron/hueso suela runner"];
  a(sinSuela(cs[2]) === cs[1] && sinSuela("café") === "café", "sinSuela");
  a(conSuela("shedron/hueso", true, cs) === cs[2], "cambia a runner");
  a(conSuela("shedron/hueso", false, cs) === cs[1], "regresa a clasica");
  a(conSuela("café", true, cs) === "café", "sin runner se queda en clasica");
  a(opcionesSuela("café", cs)?.runner === cs[2] && opcionesSuela("café", cs)?.clasica === "café", "cafe ofrece runner");
  a(opcionesSuela(cs[2], cs)?.clasica === cs[1], "runner ofrece su clasica");
  a(opcionesSuela("café", ["café"]) === null, "sin runner no hay selector");
  return "ok";
}
