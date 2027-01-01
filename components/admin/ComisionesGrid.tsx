"use client";

// Comisiones por semana sobre el Data Grid de ReUI, con los mismos controles que
// la Rejilla de Tadeo. En celular se pinta como lista, con el mismo estado.
import { useMemo, useOptimistic, useState, useTransition } from "react";
import { useTable, type ColumnDef, type Row } from "@tanstack/react-table";
import { CalendarIcon, ChevronDownIcon, EllipsisIcon, ListFilterIcon, SearchIcon } from "lucide-react";
import { confirmCommissionPaid, markCommissionPaid, resetCommission } from "@/app/admin/commission-actions";
import { renglonesComision, type EstadoComision, type PedidoComision, type RenglonComision } from "@/lib/commission";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/reui/badge";
import { DataGrid, DataGridContainer, dataGridFeatures, type DataGridFeatures } from "@/components/reui/data-grid/data-grid";
import { DataGridColumnHeader } from "@/components/reui/data-grid/data-grid-column-header";
import { DataGridPagination } from "@/components/reui/data-grid/data-grid-pagination";
import { DataGridTable } from "@/components/reui/data-grid/data-grid-table";
import {
  AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from "@/components/ui/combobox";
import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuLabel, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";

type Renglon = RenglonComision;
type Tipo = "mark" | "confirm" | "reset";
type Accion = { tipo: Tipo; texto: string; pedidos: PedidoComision[] };
type Semana = { id: string; nombre: string };

const ACCIONES = { mark: markCommissionPaid, confirm: confirmCommissionPaid, reset: resetCommission };
const TODAS: Semana = { id: "todas", nombre: "Todas las semanas" };
const FILTROS: [EstadoComision | "todas", string][] = [
  ["todas", "Todas"],
  ["no_pagada", "No pagadas"],
  ["por_confirmar", "Por confirmar"],
  ["pagada", "Pagadas"],
];

const mxn = (c: number) => formatCents(c, "MXN", "es-MX");
const suma = (ps: PedidoComision[]) => mxn(ps.reduce((n, p) => n + p.cents, 0));
const pares = (n: number) => `${n} ${n === 1 ? "par" : "pares"}`;
const pedidosTxt = (n: number) => `${n} ${n === 1 ? "pedido" : "pedidos"}`;
const MX = { timeZone: "America/Mexico_City" } as const;
const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-MX", { ...MX, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
// La semana es una fecha de calendario, no un instante: se lee y se pinta en UTC.
function rango(lunes: string) {
  const ini = new Date(`${lunes}T00:00:00Z`);
  const fin = new Date(ini.getTime() + 6 * 86_400_000);
  const dia = (d: Date, year?: "numeric") => d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year, timeZone: "UTC" });
  return `${dia(ini)} – ${dia(fin, "numeric")}`;
}

const I18N = {
  labels: {
    sortAscending: "Ascendente", sortDescending: "Descendente",
    rowsPerPage: "Semanas por página",
    paginationInfo: ({ from, to, count }: { from: number; to: number; count: number }) => `${from} a ${to} de ${count} semanas`,
    previousPage: "Página anterior", nextPage: "Página siguiente", goToPage: (p: number) => `Ir a la página ${p}`,
  },
};

function Estado({ r }: { r: Renglon }) {
  const faltan = r.pedidos.filter((p) => p.estado !== "pagada");
  if (!faltan.length) return <Badge variant="success-light" size="lg">{r.tipo === "pedido" ? "Pagada" : "Pagadas"}</Badge>;
  if (r.tipo !== "pedido") return <Badge variant="warning-light" size="lg" className="nums">Faltan {suma(faltan)}</Badge>;
  const [p] = r.pedidos;
  return p.estado === "por_confirmar" ? (
    <Badge variant="warning-light" size="lg" title={p.marcadaPor ? `Marcada por ${p.marcadaPor}` : undefined}>Por confirmar</Badge>
  ) : (
    <Badge variant="outline" size="lg">No pagada</Badge>
  );
}

/** `valor` es con lo que se ordena. El grupo de pagadas no tiene, y así queda siempre al final de su semana. */
const columna = (id: string, titulo: string, size: number, valor: (r: Renglon) => string | number, pinta: (r: Row<DataGridFeatures, Renglon>) => React.ReactNode, derecha = false) =>
  ({
    id, size, sortFn: "basic", sortUndefined: "last",
    accessorFn: (r: Renglon) => (r.tipo === "pagadas" ? undefined : valor(r)),
    header: ({ column }) => <DataGridColumnHeader column={column} title={titulo} />,
    cell: ({ row }) => pinta(row),
    meta: { headerTitle: titulo, ...(derecha && { headerClassName: "text-right [&>*]:justify-end", cellClassName: "nums text-right" }) },
  }) as ColumnDef<DataGridFeatures, Renglon>;

const abreMenu = (e: React.MouseEvent<HTMLElement>) => {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left, clientY: r.bottom }));
};

export function ComisionesGrid({ pedidos: delServidor, isDev }: { pedidos: PedidoComision[]; isDev: boolean }) {
  const [pedidos, pintaYa] = useOptimistic(delServidor, (ps, { ids, tipo }: { ids: Set<string>; tipo: Tipo }) =>
    ps.map((p) => {
      if (!ids.has(p.id)) return p;
      if (tipo === "reset") return { ...p, estado: "no_pagada" as const, marcadaPor: null };
      return { ...p, estado: tipo === "confirm" || isDev ? ("pagada" as const) : ("por_confirmar" as const) };
    }),
  );
  const [guardando, empieza] = useTransition();
  const [error, setError] = useState("");
  const [texto, setTexto] = useState("");
  const [filtro, setFiltro] = useState<string>("todas");
  const [semana, setSemana] = useState(TODAS.id);
  const [elegidos, setElegidos] = useState<ReadonlySet<string>>(new Set());
  const [movidos, setMovidos] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<Renglon | null>(null);
  const [duda, setDuda] = useState<Accion | null>(null);

  const semanas = useMemo(
    () => [TODAS, ...[...new Set(pedidos.map((p) => p.semana))].sort().reverse().map((id) => ({ id, nombre: rango(id) }))],
    [pedidos],
  );
  const busca = texto.trim().toLowerCase();
  const vistos = useMemo(
    () => pedidos.filter((p) =>
      (filtro === "todas" || p.estado === filtro) && (semana === TODAS.id || p.semana === semana) && p.numero.toLowerCase().includes(busca)),
    [pedidos, filtro, semana, busca],
  );
  const filas = useMemo(() => renglonesComision(vistos), [vistos]);

  // Quien busca un pedido o elige una semana quiere verla abierta. La llave lleva
  // el estado inicial: al pagarse la semana cambia, y se cierra aunque la hubieran abierto.
  const forzado = !!busca || semana !== TODAS.id;
  const llave = (r: Renglon) => `${r.id}|${r.abierto}|${forzado}`;
  const abiertos = Object.fromEntries(
    filas.flatMap((s) => [s, ...(s.hijos ?? [])]).filter((r) => r.hijos && (movidos[llave(r)] ?? (r.abierto || forzado))).map((r) => [r.id, true]),
  );

  // Solo cuenta lo que se ve: un filtro no deja pedidos elegidos a escondidas.
  const seleccion = vistos.filter((p) => elegidos.has(p.id));

  const accionesDe = (ps: PedidoComision[]): Accion[] => {
    const de = (e: EstadoComision) => ps.filter((p) => p.estado === e);
    const todas: Accion[] = [
      { tipo: "mark", texto: isDev ? "Marcar pagada" : "Ya pagué", pedidos: de("no_pagada") },
      ...(isDev
        ? [
            { tipo: "confirm" as const, texto: "Confirmar", pedidos: de("por_confirmar") },
            { tipo: "reset" as const, texto: "Revertir", pedidos: ps.filter((p) => p.estado !== "no_pagada") },
          ]
        : []),
    ];
    return todas.filter((a) => a.pedidos.length);
  };
  const hacer = ({ tipo, pedidos: ps }: Accion) =>
    empieza(async () => {
      const ids = ps.map((p) => p.id);
      setError("");
      setElegidos(new Set());
      pintaYa({ ids: new Set(ids), tipo });
      try {
        await ACCIONES[tipo](ids);
      } catch {
        setError("No se guardó el cambio. Revisa tu conexión e inténtalo de nuevo.");
      }
    });
  // Revertir borra quién y cuándo pagó: se pregunta antes.
  const pedir = (a: Accion) => (a.tipo === "reset" ? setDuda(a) : hacer(a));

  const palomita = (r: Renglon) => {
    const n = r.pedidos.filter((p) => elegidos.has(p.id)).length;
    return (
      <Checkbox
        checked={n === r.pedidos.length}
        indeterminate={n > 0 && n < r.pedidos.length}
        aria-label={r.tipo === "pedido" ? `Seleccionar ${r.pedidos[0].numero}` : `Seleccionar ${r.tipo === "semana" ? "la semana" : "las pagadas de la semana"} ${rango(r.pedidos[0].semana)}`}
        onCheckedChange={(si) => {
          const s = new Set(elegidos);
          for (const p of r.pedidos) if (si) s.add(p.id); else s.delete(p.id);
          setElegidos(s);
        }}
      />
    );
  };
  const titulo = (row: Row<DataGridFeatures, Renglon>) => {
    const r = row.original;
    if (!r.hijos) return <span className={cn("nums block truncate", row.depth > 1 ? "pl-10" : "pl-6")}>{r.pedidos[0].numero}</span>;
    return (
      <button type="button" aria-expanded={row.getIsExpanded()} onClick={() => row.toggleExpanded()} className={cn("flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50", r.tipo === "pagadas" && "text-muted-foreground md:pl-6")}>
        <ChevronDownIcon aria-hidden className={cn("size-4 shrink-0 transition-transform motion-reduce:transition-none", !row.getIsExpanded() && "-rotate-90")} />
        <span className="min-w-0">
          <span className="block truncate">{r.tipo === "semana" ? rango(r.id) : `Ya pagadas (${r.pedidos.length})`}</span>
        </span>
      </button>
    );
  };
  const botones = (r: Renglon) => {
    const acciones = accionesDe(r.pedidos);
    const principal = acciones.find((a) => a.tipo !== "reset");
    if (!acciones.length) return null;
    return (
      <span className={cn("flex items-center justify-end gap-1", r.hijos && principal && "max-md:basis-full")}>
        {principal && (
          <Button size="sm" variant={r.tipo === "semana" ? "default" : "outline"} className="max-md:h-11 max-md:px-3" disabled={guardando} onClick={() => pedir(principal)}>
            {principal.texto}{r.tipo === "semana" && ` (${principal.pedidos.length})`}
          </Button>
        )}
        {(acciones.length > 1 || !principal) && (
          <Button size="icon-sm" variant="ghost" className="max-md:size-11" aria-label="Más acciones" aria-haspopup="menu" disabled={guardando} onClick={abreMenu}><EllipsisIcon /></Button>
        )}
      </span>
    );
  };

  const columnas: ColumnDef<DataGridFeatures, Renglon>[] = [
    {
      id: "select", size: 44, enableSorting: false,
      header: () => {
        const n = seleccion.length;
        return <Checkbox aria-label="Seleccionar todo lo filtrado" disabled={!vistos.length} checked={n > 0 && n === vistos.length} indeterminate={n > 0 && n < vistos.length} onCheckedChange={(si) => setElegidos(new Set(si ? vistos.map((p) => p.id) : []))} />;
      },
      cell: ({ row }) => palomita(row.original),
    },
    columna("fecha", "Semana y pedido", 230, (r) => (r.tipo === "semana" ? r.id : r.pedidos[0].fecha), titulo),
    columna("pagado", "Pagado el", 150, (r) => (r.tipo === "semana" ? r.id : r.pedidos[0].fecha), ({ original: r }) => <span className="block truncate text-muted-foreground">{r.tipo === "pedido" ? fechaHora(r.pedidos[0].fecha) : pedidosTxt(r.pedidos.length)}</span>),
    columna("pares", "Pares", 80, (r) => r.pares, ({ original: r }) => r.pares, true),
    columna("comision", "Comisión", 120, (r) => r.cents, ({ original: r }) => mxn(r.cents), true),
    { id: "estado", size: 150, enableSorting: false, header: () => <span className="font-normal">Estado</span>, cell: ({ row }) => <Estado r={row.original} /> },
    { id: "acciones", size: 190, enableSorting: false, header: () => <span className="sr-only">Acciones</span>, cell: ({ row }) => botones(row.original) },
  ];

  const table = useTable({
    features: dataGridFeatures, columns: columnas, data: filas,
    getRowId: (r) => r.id, getSubRows: (r) => r.hijos,
    autoResetPageIndex: false, autoResetExpanded: false, paginateExpandedRows: false,
    initialState: { sorting: [{ id: "fecha", desc: true }], pagination: { pageIndex: 0, pageSize: 10 } },
    state: { expanded: abiertos },
    onExpandedChange: (u) => {
      const ya = (typeof u === "function" ? u(abiertos) : u) as Record<string, boolean>;
      const r = filas.flatMap((s) => [s, ...(s.hijos ?? [])]).find((x) => x.hijos && !!ya[x.id] !== !!abiertos[x.id]);
      if (r) setMovidos((m) => ({ ...m, [llave(r)]: !!ya[r.id] }));
    },
  });
  const filtrar = (f: () => void) => { f(); table.setPageIndex(0); };

  const pendientes = pedidos.filter((p) => p.estado !== "pagada");
  const cuantos = (e: string) => (e === "todas" ? pedidos.length : pedidos.filter((p) => p.estado === e).length);
  const vacio = pedidos.length ? "Ninguna comisión con estos filtros." : "Aún no hay pedidos pagados.";

  return (
    <div className="py-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Comisiones del desarrollador</h1>
          <p className="mt-1 text-sm text-muted">
            $75 por par, $100 por par a partir del par 100 de la semana. Corte Lun–Dom por{" "}
            <span className="font-medium text-text">fecha de pago</span>.
          </p>
          <p className="mt-1 text-xs text-muted">
            {isDev
              ? "Puedes marcar un pago como recibido, o confirmar los que ya marcó el otro admin."
              : "Marca lo que ya pagaste; el desarrollador confirma cuando lo recibe."}
          </p>
        </div>
        <div className="rounded-2xl border border-accent/30 bg-accent-soft px-5 py-3 text-right">
          <p className="text-xs uppercase tracking-wide text-muted">Sin confirmar</p>
          <p className="nums text-2xl font-semibold text-accent">{suma(pendientes)}</p>
        </div>
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}

      <DataGrid table={table} recordCount={filas.length} i18n={I18N} emptyMessage={vacio} tableLayout={{ headerBackground: false, width: "fixed" }} tableClassNames={{ bodyRow: "not-data-depth:bg-foreground/5 not-data-depth:font-medium" }}>
        <ContextMenu>
          <ContextMenuTrigger
            render={<div />}
            className="select-auto"
            onContextMenu={(e) => {
              const id = (e.target as Element).closest("[data-row-id]")?.getAttribute("data-row-id");
              const r = id && table.getRowModel().rows.find((x) => x.id === id)?.original;
              if (!r || guardando || !accionesDe(r.pedidos).length) { e.preventBaseUIHandler(); return; }
              setMenu(r);
            }}
          >
            <DataGridContainer className="overflow-hidden rounded-xl border bg-surface">
              {/* Al palomear, esta franja cambia a las acciones del grupo sin mover la lista. */}
              <div role="toolbar" aria-label="Filtros y acciones" className="flex min-h-14 flex-wrap items-center gap-2 border-b px-4 py-2.5">
                {seleccion.length ? (
                  <>
                    <span role="status" className="mr-auto text-sm">
                      <span className="font-semibold">{seleccion.length} {seleccion.length === 1 ? "seleccionado" : "seleccionados"}</span>
                      <span className="nums text-muted-foreground"> · {suma(seleccion)}</span>
                    </span>
                    <Button variant="outline" className="h-9 px-3 max-md:h-11" onClick={() => setElegidos(new Set())}>Quitar selección</Button>
                    {accionesDe(seleccion).map((a) => (
                      <Button key={a.tipo} variant={a.tipo === "reset" ? "destructive" : "default"} className="h-9 px-3 max-md:h-11" disabled={guardando} onClick={() => pedir(a)}>
                        {a.texto} ({a.pedidos.length})
                      </Button>
                    ))}
                  </>
                ) : (
                  <>
                    <label className="relative w-full md:w-60">
                      <span className="sr-only">Buscar pedido</span>
                      <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input type="search" className="h-9 pl-9 max-md:h-11" placeholder="Buscar pedido" value={texto} onChange={(e) => filtrar(() => setTexto(e.target.value))} />
                    </label>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="outline" className="h-9 gap-2 px-3 max-md:h-11" aria-label={`Estado: ${FILTROS.find(([id]) => id === filtro)![1]}`} />}>
                        <ListFilterIcon />{filtro === "todas" ? "Estado" : FILTROS.find(([id]) => id === filtro)![1]}
                      </DropdownMenuTrigger>
                      <DropdownMenuContent className="min-w-52">
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>Estado</DropdownMenuLabel>
                          <DropdownMenuRadioGroup value={filtro} onValueChange={(v) => filtrar(() => setFiltro(v))}>
                            {FILTROS.map(([id, nombre]) => <DropdownMenuRadioItem key={id} value={id} closeOnClick className="max-md:min-h-11">{nombre} ({cuantos(id)})</DropdownMenuRadioItem>)}
                          </DropdownMenuRadioGroup>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Combobox items={semanas} value={semanas.find((s) => s.id === semana) ?? TODAS} autoHighlight itemToStringLabel={(s: Semana) => s.nombre} isItemEqualToValue={(a: Semana, b: Semana) => a.id === b.id} onValueChange={(s: Semana | null) => { if (s) filtrar(() => setSemana(s.id)); }}>
                      <ComboboxTrigger render={<Button variant="outline" className="h-9 gap-2 px-3 max-md:h-11" aria-label={`Semana: ${semanas.find((s) => s.id === semana)?.nombre}`} />} className="[&>svg:last-child]:hidden">
                        <CalendarIcon />{semana === TODAS.id ? "Semana" : rango(semana)}
                      </ComboboxTrigger>
                      <ComboboxContent className="w-72" aria-label="Semana">
                        <ComboboxInput showTrigger={false} placeholder="Buscar semana" aria-label="Buscar semana" />
                        <ComboboxEmpty>Nada coincide.</ComboboxEmpty>
                        <ComboboxList>{(s: Semana) => <ComboboxItem key={s.id} value={s} className="min-h-9 max-md:min-h-11">{s.nombre}</ComboboxItem>}</ComboboxList>
                      </ComboboxContent>
                    </Combobox>
                    <span role="status" className="text-sm text-muted-foreground md:ml-auto">
                      {pedidosTxt(vistos.length)} · <span className="nums">{suma(vistos)}</span>
                    </span>
                  </>
                )}
              </div>

              <div className="hidden overflow-x-auto md:block"><div className="min-w-[60rem]"><DataGridTable /></div></div>

              <ul className="divide-y divide-border md:hidden">
                {!filas.length && <li className="px-4 py-6 text-center text-sm text-muted">{vacio}</li>}
                {table.getRowModel().rows.map((row) => {
                  const r = row.original;
                  return (
                    <li key={r.id} data-row-id={r.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-2.5", r.tipo === "semana" && "bg-foreground/5")}>
                      {palomita(r)}
                      <div className="min-w-0 flex-1 text-sm font-medium">
                        {r.hijos ? titulo(row) : <p className="nums truncate">{r.pedidos[0].numero}</p>}
                        <p className="mt-0.5 mb-1 text-xs font-normal text-muted">
                          {r.tipo === "pedido" && `${fechaHora(r.pedidos[0].fecha)} · `}{pares(r.pares)} · <span className="nums">{mxn(r.cents)}</span>
                        </p>
                        <Estado r={r} />
                      </div>
                      {botones(r)}
                    </li>
                  );
                })}
              </ul>

              {filas.length > 10 && <div className="border-t px-4 py-3"><DataGridPagination sizes={[10, 25, 50]} /></div>}
            </DataGridContainer>
          </ContextMenuTrigger>
          <ContextMenuContent className="w-auto min-w-48">
            {menu && (
              <ContextMenuGroup>
                <ContextMenuLabel>{menu.tipo === "pedido" ? menu.pedidos[0].numero : rango(menu.pedidos[0].semana)}</ContextMenuLabel>
                {accionesDe(menu.pedidos).map((a) => (
                  <ContextMenuItem key={a.tipo} variant={a.tipo === "reset" ? "destructive" : "default"} className="max-md:min-h-11" onClick={() => pedir(a)}>
                    {a.texto}{menu.tipo !== "pedido" && ` (${a.pedidos.length})`}
                  </ContextMenuItem>
                ))}
              </ContextMenuGroup>
            )}
          </ContextMenuContent>
        </ContextMenu>
      </DataGrid>

      <AlertDialog open={!!duda} onOpenChange={(ab) => { if (!ab) setDuda(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Revertir {duda && pedidosTxt(duda.pedidos.length)}?</AlertDialogTitle>
            <AlertDialogDescription>
              {duda && suma(duda.pedidos)} volverá a quedar como no pagado, y se borra quién lo marcó y cuándo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter variant="bare">
            <AlertDialogClose render={<Button variant="outline" className="h-9 px-3 max-md:h-11" />}>Cancelar</AlertDialogClose>
            <Button variant="destructive" className="h-9 px-3 max-md:h-11" onClick={() => { if (duda) hacer(duda); setDuda(null); }}>Revertir</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
