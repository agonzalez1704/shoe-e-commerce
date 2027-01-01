import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { commissionCents, mxWeekStart, type PedidoComision } from "@/lib/commission";
import { ComisionesGrid } from "@/components/admin/ComisionesGrid";
import { requirePagePermiso } from "@/lib/permisos-guard";

// Ruta bloqueante a proposito: dinamica de punta a punta (sesion/pago); un
// shell prerenderizado no aporta aqui.
export const instant = false;

type OrderRow = {
  id: string;
  order_number: string;
  created_at: string;
  paid_at: string | null;
  dev_commission_paid_at: string | null;
  dev_commission_marked_at: string | null;
  dev_commission_marked_by: string | null;
  order_items: { quantity: number }[];
};

export default async function ComisionesPage() {
  await requirePagePermiso("comisiones_ver");
  const supabase = await createClient();
  const [{ data }, { data: isDev }] = await Promise.all([
    supabase
      .from("orders")
      .select(
        "id, order_number, created_at, paid_at, dev_commission_paid_at, dev_commission_marked_at, dev_commission_marked_by, order_items(quantity)",
      )
      .in("status", ["paid", "fulfilled"]),
    supabase.rpc("is_dev"),
  ]);

  // the commission week follows the payment date — that's when the sale counted
  const orders = ((data ?? []) as OrderRow[])
    .map((o) => ({ ...o, soldAt: o.paid_at ?? o.created_at }))
    .sort((a, b) => a.soldAt.localeCompare(b.soldAt));

  // who marked each payout (trust between the two admins)
  const markerIds = [...new Set(orders.map((o) => o.dev_commission_marked_by).filter(Boolean))] as string[];
  const markerEmail = new Map<string, string>();
  if (markerIds.length) {
    const { data: people } = await createAdminClient().from("customers").select("id, email").in("id", markerIds);
    for (const p of people ?? []) markerEmail.set(p.id, p.email);
  }

  // the tier counts every pair of the week in payment order, so the amount is
  // settled here, before the grid filters or sorts anything
  const acumulado = new Map<string, number>();
  const pedidos = orders.map((o): PedidoComision => {
    const semana = mxWeekStart(o.soldAt);
    const previos = acumulado.get(semana) ?? 0;
    const pares = o.order_items.reduce((n, i) => n + i.quantity, 0);
    acumulado.set(semana, previos + pares);
    return {
      id: o.id,
      numero: o.order_number,
      semana,
      fecha: o.soldAt,
      pares,
      cents: commissionCents(previos, pares),
      estado: o.dev_commission_paid_at ? "pagada" : o.dev_commission_marked_at ? "por_confirmar" : "no_pagada",
      marcadaPor: (o.dev_commission_marked_by && markerEmail.get(o.dev_commission_marked_by)) || null,
    };
  });

  return <ComisionesGrid pedidos={pedidos} isDev={!!isDev} />;
}
