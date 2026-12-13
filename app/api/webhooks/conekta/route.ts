import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getConektaOrder } from "@/lib/conekta";
import { sendExpiredEmail } from "@/lib/email";
import { notifyAdmins } from "@/lib/push";
import { confirmarPagoExterno, type PaidMethod } from "@/lib/order-fulfillment";
import { esIntentoVigente } from "@/lib/provider-return";
import { formatCents } from "@/lib/money";
import { SITE_URL } from "@/lib/site";

// Conekta -> us. OXXO/SPEI confirm here asynchronously; card double-fires (idempotent).
// Two-layer trust: shared secret in the URL + re-fetch the order from Conekta to
// confirm payment_status before committing stock. Never trust the payload alone.
export async function POST(req: NextRequest) {
  const secret = req.nextUrl.searchParams.get("secret");
  if (!secret || secret !== process.env.CONEKTA_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let event: { type?: string; data?: { object?: { id?: string } } };
  try {
    event = await req.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }

  const conektaOrderId = event.data?.object?.id;
  if (!conektaOrderId) {
    return NextResponse.json({ ok: true }); // nothing to act on
  }
  // We don't filter on event.type: the payment lookup + Conekta re-fetch below
  // are the gate. Order events match our recorded order id; charge/other events
  // simply miss the lookup or aren't 'paid', so they no-op.

  const admin = createAdminClient();

  // map Conekta order -> our order via the recorded payment
  const { data: payment, error: paymentErr } = await admin
    .from("payments")
    .select("order_id, method")
    .eq("provider_charge_id", conektaOrderId)
    .maybeSingle();
  if (paymentErr) return NextResponse.json({ error: paymentErr.message }, { status: 500 });
  // Sin pago guardado solo interesan las ordenes: en charge.* el id es del cargo
  // y pedirlo como orden a Conekta daria 404.
  if (!payment && !event.type?.startsWith("order.")) return NextResponse.json({ ok: true });

  // anti-spoof: confirm with Conekta directly
  const co = await getConektaOrder(conektaOrderId);
  const pagado = co.payment_status === "paid";

  // Si record_payment fallo, la orden trae nuestro numero de pedido.
  const numero = co.metadata?.order_number;
  const pedidos = admin.from("orders").select("id, order_number, status, email, total_cents, payment_method");
  const { data: o, error: orderErr } = payment
    ? await pedidos.eq("id", payment.order_id).maybeSingle()
    : numero
      ? await pedidos.eq("order_number", numero).maybeSingle()
      : { data: null, error: null };
  if (orderErr) return NextResponse.json({ error: orderErr.message }, { status: 500 });
  if (!o) {
    if (pagado) {
      console.error("[conekta webhook] paid Conekta order with no local order:", conektaOrderId);
      await notifyAdmins({
        title: "Pago de Conekta sin pedido",
        body: `${conektaOrderId}${numero ? ` (${numero})` : ""} — se cobró y no encontramos el pedido.`,
        url: "/admin/orders",
        tag: `conekta-${conektaOrderId}`,
      });
    }
    return NextResponse.json({ ok: true });
  }

  // voucher expired / charge declined / voided -> release the order so the
  // reserved stock comes back, and tell the buyer. Idempotent: cancel_order
  // only touches a still-pending order.
  if (/expired|declined|voided|canceled|cancelled/i.test(co.payment_status ?? "")) {
    if (o.status !== "pending") return NextResponse.json({ ok: true });

    const { data: ultimo, error: ultimoErr } = await admin
      .from("payments")
      .select("provider_charge_id, method")
      .eq("order_id", o.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (ultimoErr) return NextResponse.json({ error: ultimoErr.message }, { status: 500 });

    if (!esIntentoVigente(conektaOrderId, ultimo, o.payment_method)) {
      // Hay otro intento vivo; si tampoco se paga, el cron lo vence.
      return NextResponse.json({ ok: true });
    }

    const { error } = await admin.rpc("cancel_order", { p_order_id: o.id });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await sendExpiredEmail({ to: o.email, orderNumber: o.order_number, shopUrl: `${SITE_URL}/products` });
    await notifyAdmins({
      title: "Pago vencido",
      body: `${o.order_number} — la referencia venció sin pago. Stock liberado.`,
      url: `/admin/orders/${o.id}`,
      tag: `order-${o.id}`,
    });
    return NextResponse.json({ ok: true });
  }

  const method = payment?.method ?? o.payment_method;
  if (!pagado || !method) return NextResponse.json({ ok: true });

  // El monto lo armo nuestro servidor, asi que una diferencia es un error
  // nuestro: se confirma la compra del cliente y se avisa antes de fabricar.
  if (co.amount !== o.total_cents) {
    console.error("[conekta webhook] amount mismatch:", o.order_number, co.amount, o.total_cents);
    await notifyAdmins({
      title: "Monto cobrado distinto al pedido",
      body: `${o.order_number} — Conekta: ${formatCents(co.amount, "MXN", "es-MX")}, pedido: ${formatCents(o.total_cents, "MXN", "es-MX")}. Revisa antes de producir.`,
      url: `/admin/orders/${o.id}`,
      tag: `order-${o.id}-monto`,
    });
  }

  const res = await confirmarPagoExterno({
    orderNumber: o.order_number,
    chargeId: conektaOrderId,
    amountCents: null, // ya comparado arriba
    method: method as PaidMethod, // payments.method es text en la base
  });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 500 });

  return NextResponse.json({ ok: true });
}
