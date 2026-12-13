import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPaidEmail, linkSeguimiento } from "@/lib/email";
import { stampOrderCfdi } from "@/lib/cfdi";
import { notifyAdmins } from "@/lib/push";
import { sendPurchaseToMeta } from "@/lib/meta-capi";
import { metaContentId } from "@/lib/meta-content";
import { methodLabel } from "@/lib/payment-method";
import { SITE_URL } from "@/lib/site";
import { formatCents } from "@/lib/money";
import { ventanaEntrega } from "@/lib/fulfillment";
import { emitirCredito } from "@/lib/credito";
import type { Database } from "@/types/database";

const mxn = (c: number) => formatCents(c, "MXN", "es-MX");

export type PaidMethod = "card" | "oxxo" | "spei" | "aplazo" | "coppel" | "azteca" | "creditea" | "mercadopago" | "paypal";

// Commit a paid order and fire the confirm-time side effects (email, Meta CAPI,
// admin push, CFDI). Shared by the checkout (card cleared at once) and the
// Conekta / MercadoPago webhooks so the money path lives in one place.
export async function markOrderPaid(opts: {
  orderId: string;
  chargeId: string;
  amountCents: number;
  method: PaidMethod;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const admin = createAdminClient();

  // commit_order no-ops on a non-pending order, so retries are safe for stock.
  const { error } = await admin.rpc("commit_order", {
    p_order_id: opts.orderId,
    p_charge_id: opts.chargeId,
    p_amount_cents: opts.amountCents,
    p_method: opts.method,
  });
  if (error) return { ok: false, error: error.message };

  // Efectos una sola vez. Dos webhooks simultaneos (o checkout + webhook)
  // confirmaban el mismo pago y ambos mandaban correo, Meta y push. Gana quien
  // sella efectos_pago_at; el UPDATE condicional es atomico en Postgres.
  const { data: gano } = await admin
    .from("orders")
    .update({ efectos_pago_at: new Date().toISOString() })
    .eq("id", opts.orderId)
    .is("efectos_pago_at", null)
    .in("status", ["paid", "fulfilled"])
    .select("id")
    .maybeSingle();
  if (!gano) return { ok: true };

  const { data: order } = await admin
    .from("orders")
    .select(
      "email, order_number, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents, needs_invoice, shipping_address, review_token, paid_at",
    )
    .eq("id", opts.orderId)
    .maybeSingle();
  if (!order) return { ok: true }; // committed; nothing left to notify

  const { data: items } = await admin
    .from("order_items")
    .select("product_name, variant_label, unit_price_cents, quantity")
    .eq("order_id", opts.orderId);

  // Mismo candado que el correo: un pago, un crédito.
  const credito = await emitirCredito(admin, opts.orderId);

  await sendPaidEmail({
    credito,
    trackUrl: linkSeguimiento(order.order_number, order.review_token),
    eta: order.paid_at ? ventanaEntrega(order.paid_at).texto : undefined,
    to: order.email,
    orderNumber: order.order_number,
    totalCents: order.total_cents,
    lines: (items ?? []).map((i) => ({
      name: `${i.product_name} (${i.variant_label})`,
      quantity: i.quantity,
      lineTotalCents: i.unit_price_cents * i.quantity,
    })),
    breakdown: {
      subtotalCents: order.subtotal_cents,
      discountCents: order.discount_cents,
      shippingCents: order.shipping_cents,
      taxCents: order.tax_cents,
    },
  });

  await reportarCompraMeta(opts.orderId);

  await notifyAdmins({
    title: `Pago recibido · ${mxn(order.total_cents)}`,
    body: `${order.order_number} — ${methodLabel(opts.method)}. Listo para producción.`,
    url: `/admin/orders/${opts.orderId}`,
    // Tag propio: con el tag del pedido, esta notificacion REEMPLAZABA a la de
    // "Pedido nuevo" en la bandeja, y un reemplazo es silencioso en iOS (no
    // soporta renotify) y a veces en Android. El pago es la noticia que mas
    // importa: que suene siempre.
    tag: `order-${opts.orderId}-pagado`,
  });

  // stamp CFDI on payment if requested (non-fatal; records failure for admin retry)
  if (order.needs_invoice) await stampOrderCfdi(opts.orderId);
  return { ok: true };
}

// Reporta la compra a Meta desde el servidor y deja constancia en capi_envios.
// La usa markOrderPaid y la reconciliacion del cron (reenvio de las que no
// llegaron). event_id = numero de pedido: Meta junta los reenvios y la copia
// del navegador en una sola compra.
// Pago aprobado en un proveedor (Conekta, Mercado Pago, PayPal): casa el pago
// con el pedido por su numero, valida el monto y lo confirma. Revive un pedido
// ya vencido: el comprador pudo pagar despues de que lo liberamos, y todo se
// fabrica sobre pedido, asi que volver a apartar no cuesta nada.
export async function confirmarPagoExterno(a: {
  orderNumber: string;
  chargeId: string;
  amountCents: number | null; // lo que el proveedor dice que cobro
  method: PaidMethod;
}): Promise<{ ok: true; orderId: string } | { ok: false; error: string }> {
  const admin = createAdminClient();
  const { data: order, error: orderErr } = await admin
    .from("orders")
    .select("id, total_cents, status, paid_at")
    .eq("order_number", a.orderNumber)
    .maybeSingle();
  if (orderErr) return { ok: false, error: orderErr.message };
  if (!order) return { ok: false, error: `sin pedido ${a.orderNumber}` };

  if (a.amountCents != null && a.amountCents !== order.total_cents) {
    return { ok: false, error: `monto ${a.amountCents} no coincide con ${order.total_cents} (${a.orderNumber})` };
  }
  // Con paid_at ya se habia pagado y alguien lo cancelo despues: un webhook
  // repetido no debe revivirlo.
  const revive = order.status === "cancelled" && !order.paid_at;
  if (revive) {
    console.error(`[${a.method}] reviviendo pedido cancelado con pago aprobado:`, a.orderNumber, a.chargeId);
    const { error } = await admin
      .from("orders")
      .update({ status: "pending", payment_method: a.method })
      .eq("id", order.id)
      .eq("status", "cancelled");
    if (error) return { ok: false, error: error.message };
  }

  const res = await markOrderPaid({ orderId: order.id, chargeId: a.chargeId, amountCents: order.total_cents, method: a.method });
  if (!res.ok) return res;
  const doble = await avisaPagoDoble(order.id, order.total_cents, a);
  if (doble) return { ok: false, error: doble };
  if (revive) {
    await notifyAdmins({
      title: "Pago de un pedido vencido",
      body: `${a.orderNumber} — pagaron después de que se canceló. Se reactivó; revisa que haya existencia.`,
      url: `/admin/orders/${order.id}`,
      tag: `order-${order.id}-revivido`,
    });
  }
  // commit_order deja provider='conekta' en payments; se corrige al real.
  if (a.method === "mercadopago" || a.method === "paypal") {
    await admin.from("payments").update({ provider: a.method }).eq("provider_charge_id", a.chargeId);
  }
  return { ok: true, orderId: order.id };
}

// commit_order marca 'succeeded' el cargo que paga el pedido. Si despues de
// confirmar el nuestro no lo esta, otro cargo ya lo habia pagado: es un segundo
// cobro. Marcarlo aqui evita repetir el aviso cuando el proveedor reintenta.
// Devuelve el error de la base, o null.
async function avisaPagoDoble(
  orderId: string,
  totalCents: number,
  a: { orderNumber: string; chargeId: string; amountCents: number | null; method: PaidMethod },
): Promise<string | null> {
  const admin = createAdminClient();
  const { data: pago, error } = await admin
    .from("payments")
    .select("status")
    .eq("provider_charge_id", a.chargeId)
    .maybeSingle();
  if (error) return error.message;
  if (pago?.status === "succeeded") return null;

  if (pago) {
    const { data: gano, error: updErr } = await admin
      .from("payments")
      .update({ status: "succeeded" })
      .eq("provider_charge_id", a.chargeId)
      .neq("status", "succeeded")
      .select("id")
      .maybeSingle();
    if (updErr) return updErr.message;
    if (!gano) return null; // otro webhook simultaneo ya aviso
  } else {
    const { error: insErr } = await admin.from("payments").insert({
      order_id: orderId,
      provider_charge_id: a.chargeId,
      method: a.method,
      amount_cents: a.amountCents ?? totalCents,
      status: "succeeded",
    });
    if (insErr?.code === "23505") return null; // idem: provider_charge_id es unico
    if (insErr) return insErr.message;
  }

  console.error("[pago doble]", a.orderNumber, a.chargeId);
  await notifyAdmins({
    title: "Posible pago doble",
    body: `${a.orderNumber} ya estaba pagado y entró otro cobro (${methodLabel(a.method)}, ${a.chargeId}). Revisa si hay que reembolsar.`,
    url: `/admin/orders/${orderId}`,
    tag: `pago-doble-${a.chargeId}`,
  });
  return null;
}

// Guarda el cobro recien creado en Conekta. Si falla no se lanza: el cargo ya
// existe y cancelar el pedido seria peor. El webhook lo casa por numero de pedido.
export async function registraPago(
  orderNumber: string,
  args: Database["public"]["Functions"]["record_payment"]["Args"],
) {
  const { error } = await createAdminClient().rpc("record_payment", args);
  if (!error) return;
  console.error("[record_payment]", orderNumber, args.p_provider_charge_id, error.message);
  await notifyAdmins({
    title: "No se guardó un cobro de Conekta",
    body: `${orderNumber} — ${args.p_provider_charge_id}. Revisa en Conekta si se pagó.`,
    url: `/admin/orders/${args.p_order_id}`,
    tag: `order-${args.p_order_id}-registro`,
  });
}

export async function reportarCompraMeta(orderId: string) {
  const admin = createAdminClient();
  const { data: o } = await admin
    .from("orders")
    .select("order_number, email, total_cents, paid_at, shipping_address, atribucion")
    .eq("id", orderId)
    .maybeSingle();
  if (!o) return;
  const { data: items } = await admin
    .from("order_items")
    .select("variants(color, products(slug))")
    .eq("order_id", orderId);

  const ship = (o.shipping_address ?? {}) as Record<string, string>;
  const atrib = (o.atribucion ?? {}) as Record<string, string>;
  const contentIds = (items ?? [])
    .map((i) => {
      const v = i.variants as unknown as { color?: string; products?: { slug?: string } } | null;
      return v?.products?.slug && v.color ? metaContentId(v.products.slug, v.color) : null;
    })
    .filter((x): x is string => !!x);

  const r = await sendPurchaseToMeta({
    eventId: o.order_number,
    orderNumber: o.order_number,
    email: o.email,
    phone: ship.phone,
    valueCents: o.total_cents,
    contentIds,
    sourceUrl: `${SITE_URL}/checkout`,
    eventTime: o.paid_at ? Math.floor(new Date(o.paid_at).getTime() / 1000) : undefined,
    fbc: atrib.fbc,
    fbp: atrib.fbp,
    ip: atrib.ip,
    userAgent: atrib.ua,
  });
  if ("skipped" in r) return;
  await admin.from("capi_envios").insert({
    order_id: orderId,
    event_id: o.order_number,
    ok: r.ok,
    respuesta: (r.detail ?? "").slice(0, 500),
  });
}
