// Developer commission: 75 MXN per pair, 100 MXN per pair from the 100th pair of
// the week onward (weekly reset). Amounts in centavos. `startCum` = pairs already
// counted earlier in the same week before this order's `pairs`.
//
// The rate is a plain constant, and /admin/comisiones recomputes every order on
// each render rather than storing the amount — so raising it here also restates
// weeks that were already marked and confirmed. That is fine while nothing has
// been settled at the old rate; once it has, this needs an effective date
// instead of a constant.
const BASE_CENTS = 7500;
const OVER_100_CENTS = 10000;

export function commissionCents(startCum: number, pairs: number): number {
  const end = startCum + pairs;
  const atBase = Math.max(0, Math.min(end, 99) - startCum); // positions 1..99
  const atOver = pairs - atBase; // positions 100+
  return atBase * BASE_CENTS + atOver * OVER_100_CENTS;
}

// Monday (week start) of an ISO timestamp, evaluated in Mexico City time, as a
// YYYY-MM-DD key. The weekly cut runs Mon–Sun local.
export function mxWeekStart(iso: string): string {
  const local = new Date(new Date(iso).toLocaleString("en-US", { timeZone: "America/Mexico_City" }));
  const dow = (local.getDay() + 6) % 7; // 0 = Monday
  local.setDate(local.getDate() - dow);
  local.setHours(0, 0, 0, 0);
  const y = local.getFullYear();
  const m = String(local.getMonth() + 1).padStart(2, "0");
  const d = String(local.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// ---- renglones del data grid de /admin/comisiones ----

// Lo marca quien paga (por_confirmar) y lo confirma quien cobra (pagada).
export type EstadoComision = "no_pagada" | "por_confirmar" | "pagada";

export type PedidoComision = {
  id: string;
  numero: string;
  semana: string; // lunes, YYYY-MM-DD
  fecha: string; // ISO del pago
  pares: number;
  cents: number;
  estado: EstadoComision;
  marcadaPor: string | null;
};

export type RenglonComision = {
  id: string;
  tipo: "semana" | "pagadas" | "pedido";
  pedidos: PedidoComision[]; // los que representa; uno solo si es pedido
  pares: number;
  cents: number;
  abierto: boolean; // como arranca, antes de que alguien lo abra o cierre
  hijos?: RenglonComision[];
};

// Una semana por renglon, con sus pedidos dentro. La semana pagada completa
// arranca cerrada; en una a medias, lo ya pagado se junta en su propio grupo
// cerrado para que solo quede a la vista lo que falta.
export function renglonesComision(pedidos: PedidoComision[]): RenglonComision[] {
  const renglon = (id: string, tipo: RenglonComision["tipo"], ps: PedidoComision[], resto?: Partial<RenglonComision>) => ({
    id,
    tipo,
    pedidos: ps,
    pares: ps.reduce((n, p) => n + p.pares, 0),
    cents: ps.reduce((n, p) => n + p.cents, 0),
    abierto: false,
    ...resto,
  });
  const hojas = (ps: PedidoComision[]) => ps.map((p) => renglon(p.id, "pedido", [p]));

  return [...new Set(pedidos.map((p) => p.semana))].map((semana) => {
    const ps = pedidos.filter((p) => p.semana === semana);
    const pagadas = ps.filter((p) => p.estado === "pagada");
    const faltan = ps.filter((p) => p.estado !== "pagada");
    const aMedias = pagadas.length > 0 && faltan.length > 0;
    return renglon(semana, "semana", ps, {
      abierto: faltan.length > 0,
      hijos: aMedias
        ? [...hojas(faltan), renglon(`${semana}:pagadas`, "pagadas", pagadas, { hijos: hojas(pagadas) })]
        : hojas(ps),
    });
  });
}

// ---- self-check ----
export function _demo() {
  const a = (x: boolean, m: string) => { if (!x) throw new Error(m); };
  a(commissionCents(0, 1) === 7500, "1 pair = 75");
  a(commissionCents(0, 99) === 99 * 7500, "99 pairs = 75 each");
  a(commissionCents(0, 100) === 99 * 7500 + 10000, "100 pairs: 99×75 + 1×100");
  a(commissionCents(99, 1) === 10000, "pair 100 alone = 100");
  a(commissionCents(98, 3) === 7500 + 2 * 10000, "straddle 99/100/101");
  a(commissionCents(150, 2) === 2 * 10000, "past 100 all = 100");
  a(commissionCents(0, 0) === 0, "no pairs, no commission");

  const p = (id: string, semana: string, estado: EstadoComision): PedidoComision =>
    ({ id, numero: id, semana, fecha: semana, pares: 2, cents: 15000, estado, marcadaPor: null });
  const [cerrada, medias, nueva] = renglonesComision([
    p("a", "2026-12-14", "pagada"), p("b", "2026-12-14", "pagada"),
    p("c", "2026-12-21", "pagada"), p("d", "2026-12-21", "por_confirmar"), p("e", "2026-12-21", "no_pagada"),
    p("f", "2026-12-28", "no_pagada"),
  ]);
  a(!cerrada.abierto && cerrada.hijos!.length === 2 && cerrada.cents === 30000, "fully paid week starts closed");
  a(medias.abierto && medias.pares === 6, "half-paid week stays open and totals everything");
  a(medias.hijos!.map((h) => h.id).join() === "d,e,2026-12-21:pagadas", "paid orders fold into their own group");
  a(!medias.hijos![2].abierto && medias.hijos![2].hijos![0].id === "c", "the paid group starts closed");
  a(nueva.abierto && nueva.hijos!.length === 1, "unpaid week has no paid group");
  return "ok";
}
