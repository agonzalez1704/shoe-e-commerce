# Integración de Conekta (Next.js App Router + Supabase)

Guía para replicar en otro proyecto la conexión con Conekta de Calzado Blade. Está escrita para pegarse en otra conversación de Claude, así que no da por hecho que el lector conozca el repo original.

**Para el Claude que la reciba:** lee primero "Reglas que no se rompen" y "Errores que ya nos costaron". Adapta los nombres de tablas al proyecto destino. El código marcado **[producción]** viene del que corre en Blade. El marcado **[adaptado]** o **[corregido]** pasa TypeScript, pero no ha procesado cobros reales: pruébalo en sandbox antes de usarlo. No pidas las llaves por chat: las pone el dueño en las variables de entorno.

Stack de origen: Next.js 16.3, React 19, Supabase (Postgres), Vercel. No se usa el SDK de Conekta, solo `fetch`. Versión de API: `application/vnd.conekta-v2.1.0+json`.

## Qué cubre

| Método | `payment_method.type` | Cómo se confirma | Estado en Blade |
|---|---|---|---|
| Tarjeta | `card` + `token_id` | Al instante, o por webhook si hubo 3DS | Activo |
| Pago a plazos: Aplazo, BanCoppel, Banco Azteca, Creditea | `bnpl` + `product_type` | Redirección y webhook | Activo |
| Efectivo en tiendas | `cash` | Webhook, días después | Solo lo genera el equipo desde el admin |
| SPEI | `spei` | Webhook | El código existe, pero el checkout lo rechaza |

Mercado Pago y PayPal son integraciones aparte y no pasan por Conekta.

## Flujo

```
Navegador                     Servidor                          Conekta
1. Conekta.js tokeniza ─────────────────────────────────────▶  token
2. checkout(token, carrito) ▶ 3. crea pedido "pending"
                                 y aparta inventario
                              4. POST /orders ───────────────▶  cobra o pide aprobación
                              5. guarda el id de Conekta ◀────  order.id
   ┌─ sin redirección y "paid": confirma el pedido ahí mismo
   └─ con redirección (3DS o plazos): ◀── redirectUrl
6. el comprador aprueba ────────────────────────────────────▶
7. vuelve a /checkout/gracias
                              8. webhook ◀───────────────────  order.paid
                              9. GET /orders/{id} ───────────▶  confirma el estado
                             10. confirma pedido, correo, avisos
```

La página de regreso (paso 7) no confirma pagos: solo muestra lo que dice nuestra base.

## Reglas que no se rompen

1. **La tarjeta nunca toca nuestro servidor.** Conekta.js la convierte en token en el navegador; al servidor solo llega `token_id`.
2. **El servidor calcula el monto** desde la base. Nunca se acepta un total enviado por el cliente.
3. **Conekta cobra `line_items` menos `discount_lines`.** No recibe un total. Antes de cobrar hay que comprobar que las líneas cuadren con el pedido, y si no cuadran, no cobrar.
4. **El webhook no se cree el contenido que recibe.** Toma el id, vuelve a pedir la orden a Conekta y decide con esa respuesta.
5. **Confirmar es idempotente.** El checkout y el webhook pueden confirmar el mismo pago; inventario y correos van una sola vez.
6. **Todo pedido pendiente necesita fecha de vencimiento**, o el inventario queda apartado para siempre.
7. Montos en **centavos**, moneda `MXN`.

## Variables de entorno

```bash
CONEKTA_PRIVATE_KEY=key_xxx               # solo servidor
NEXT_PUBLIC_CONEKTA_PUBLIC_KEY=key_xxx    # navegador, solo sirve para tokenizar
CONEKTA_WEBHOOK_SECRET=                   # openssl rand -hex 32
CRON_SECRET=                              # protege la ruta que vence pedidos
NEXT_PUBLIC_SITE_URL=https://tudominio.com
```

Las dos llaves deben ser de la misma cuenta y del mismo ambiente (prueba o producción).

## Panel de Conekta

1. Webhooks: agregar `https://<dominio>/api/webhooks/conekta?secret=<CONEKTA_WEBHOOK_SECRET>`.
2. Eventos: `order.paid` es obligatorio. `order.expired` y `order.canceled` liberan inventario antes que el cron.
3. No basarse en `charge.paid`: trae el id del cargo, no el de la orden, y aquí todo se busca por orden.
4. Cada proveedor de pago a plazos se activa en la cuenta. Si se ofrece uno inactivo, el cobro falla al final.

## Base de datos

Lo mínimo que usa la integración:

```sql
create type payment_method as enum ('card','oxxo','spei','aplazo','coppel','azteca','creditea');

-- orders ya debe tener: id, order_number, status, email, total_cents
alter table orders add column payment_method payment_method;
alter table orders add column expires_at timestamptz;
alter table orders add column paid_at timestamptz;          -- se llena al pasar a paid (trigger)
alter table orders add column efectos_pago_at timestamptz;  -- candado de correos y avisos

create table payments (
  id                 uuid primary key default gen_random_uuid(),
  order_id           uuid not null references orders (id) on delete cascade,
  provider           text not null default 'conekta',
  provider_charge_id text unique,          -- id de la ORDEN de Conekta, no del cargo
  method             payment_method,
  amount_cents       bigint not null,
  status             text not null default 'pending',
  reference          text,                 -- efectivo
  voucher_url        text,                 -- efectivo: código de barras
  clabe              text,                 -- SPEI
  expires_at         timestamptz,
  created_at         timestamptz not null default now()
);
alter table payments enable row level security;  -- sin políticas: solo service role
```

`provider_charge_id` tiene que ser único: los `on conflict` dependen de eso.

Funciones que Blade llama con service role. Todas son `security definer`, y conviene quitarles el permiso público:

| Función | Qué hace |
|---|---|
| `create_order(...)` | Crea el pedido `pending` desde el carrito, calcula precios y descuentos, aparta inventario |
| `record_payment(...)` | Inserta el pago `pending` con el id de Conekta |
| `commit_order(order, charge, monto, método)` | Si sigue `pending`: descuenta inventario, marca `paid` y el pago `succeeded`. Si no, no hace nada |
| `cancel_order(order)` | Si sigue `pending`: libera inventario y marca `cancelled` |
| `expire_pending_orders()` | Lo mismo para todos los que ya vencieron |

Si haces `revoke ... from public`, agrega `grant execute ... to service_role`. En Blade faltó, y los pagos dejaron de guardarse sin avisar.

## Código

### `lib/bnpl.ts` [adaptado: sin la configuración por marca]

Sin `server-only`, porque lo usan cliente y servidor.

```ts
export const BNPL = {
  aplazo: { product: "aplazo_bnpl", label: "Aplazo" },
  coppel: { product: "coppel_bnpl", label: "BanCoppel" },
  azteca: { product: "azteca_bnpl", label: "Banco Azteca" },
  creditea: { product: "creditea_bnpl", label: "Creditea" },
} as const;

export type BnplMethod = keyof typeof BNPL;

// Solo los activos en la cuenta de Conekta.
export const BNPL_ACTIVOS: BnplMethod[] = ["aplazo"];

export function isBnpl(m: string | null | undefined): m is BnplMethod {
  return !!m && Object.prototype.hasOwnProperty.call(BNPL, m);
}
```

### `lib/conekta.ts` [producción]

```ts
import "server-only";

// Minimal Conekta REST wrapper. Amounts in centavos, currency MXN.
// Docs: https://developers.conekta.com  — API version pinned via Accept header.
const BASE = "https://api.conekta.io";
const API_VERSION = "application/vnd.conekta-v2.1.0+json";

function authHeader() {
  const key = process.env.CONEKTA_PRIVATE_KEY;
  if (!key) throw new Error("CONEKTA_PRIVATE_KEY missing");
  return "Basic " + Buffer.from(key + ":").toString("base64");
}

async function conekta<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: {
      Authorization: authHeader(),
      Accept: API_VERSION,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json();
  if (!res.ok) {
    // Conekta ships a buyer-facing Spanish string; prefer it over the raw dump so
    // the checkout can show something actionable. Full payload goes to the logs.
    console.error(`[conekta] ${res.status} ${path}:`, JSON.stringify(body).slice(0, 800));
    const d = body?.details?.[0];
    const buyer: string | undefined = d?.message_to_purchaser ?? d?.message;
    throw new Error(buyer ?? `conekta ${res.status}`);
  }
  return body as T;
}

import { BNPL, isBnpl, type BnplMethod } from "@/lib/bnpl";

export type ConektaMethod = "card" | "oxxo" | "spei" | BnplMethod;

type LineItem = { name: string; unit_price: number; quantity: number };

type CreateArgs = {
  amountCents: number;       // total (IVA-inclusive) in centavos
  method: ConektaMethod;
  customer: { name: string; email: string; phone: string };
  lineItems: LineItem[];
  discountCents?: number;    // coupon/combo discount -> Conekta discount_lines
  cardTokenId?: string;      // required for card (from Conekta.js on the client)
  orderNumber: string;       // our reference -> Conekta metadata
  expiresAt?: number;        // unix seconds, for oxxo/spei voucher expiry
  returnUrl?: string;        // 3DS return URL (card) / success URL (aplazo)
  cancelUrl?: string;        // aplazo cancel/failure URL
};

export type ConektaCharge = {
  id: string;
  status?: string;
  payment_method: {
    type: string;
    // OXXO (type "cash")
    reference?: string;
    barcode_url?: string;
    // SPEI
    receiving_account_number?: string;  // CLABE to transfer to
    receiving_account_bank?: string;
    expires_at?: number;
    // Aplazo (type "bnpl") — BNPL puts its approval URL here, not in next_action
    redirect_url?: string;
  };
};

export type ConektaOrder = {
  id: string;
  payment_status: string;     // 'paid' | 'pending_payment' | 'declined' | ...
  amount: number;
  charges: { data: ConektaCharge[] };
  metadata?: { order_number?: string }; // lo que mandamos al crear la orden
  // 3DS challenge redirect (card): present when authentication is required
  next_action?: { type?: string; redirect_to_url?: { url?: string; return_url?: string } };
};

function paymentMethodBlock(a: CreateArgs) {
  switch (a.method) {
    case "card":
      if (!a.cardTokenId) throw new Error("cardTokenId required for card payments");
      return { type: "card", token_id: a.cardTokenId };
    case "oxxo":
      return { type: "cash", expires_at: a.expiresAt }; // OXXO = cash
    case "spei":
      return { type: "spei", expires_at: a.expiresAt };
  }
  if (isBnpl(a.method)) {
    // BNPL (Aplazo, BanCoppel, Banco Azteca, Creditea) — redirect to approve the credit
    return {
      type: "bnpl",
      product_type: BNPL[a.method].product,
      success_url: a.returnUrl,
      failure_url: a.cancelUrl,
      cancel_url: a.cancelUrl,
    };
  }
  throw new Error(`método no soportado: ${a.method}`);
}

export async function createConektaOrder(a: CreateArgs): Promise<ConektaOrder> {
  const body: Record<string, unknown> = {
    currency: "MXN",
    customer_info: { name: a.customer.name, email: a.customer.email, phone: a.customer.phone },
    line_items: a.lineItems.map((li) => ({ name: li.name, unit_price: li.unit_price, quantity: li.quantity })),
    charges: [{ payment_method: paymentMethodBlock(a) }],
    metadata: { order_number: a.orderNumber },
  };

  // Conekta charges the sum of line_items minus discount_lines — it ignores any
  // total we'd send — so the discount has to travel as its own line.
  if (a.discountCents && a.discountCents > 0) {
    body.discount_lines = [{ code: "descuento", type: "coupon", amount: a.discountCents }];
  }

  // card requires 3DS2; Conekta returns a challenge redirect when needed
  if (a.method === "card") {
    body.three_ds_mode = "smart";
    if (a.returnUrl) body.return_url = a.returnUrl;
  }

  return conekta<ConektaOrder>("/orders", { method: "POST", body: JSON.stringify(body) });
}

// Re-fetch to confirm real status before committing stock (webhook anti-spoof).
export async function getConektaOrder(orderId: string): Promise<ConektaOrder> {
  return conekta<ConektaOrder>(`/orders/${orderId}`);
}
```

`amountCents` no se manda a Conekta (ver regla 3). `"oxxo"` es solo el nombre interno del efectivo.

### Tokenizar en el navegador [producción, resumido]

```tsx
<Script src="https://cdn.conekta.io/js/latest/conekta.js" strategy="afterInteractive" />
```

```ts
function tokenizeCard(): Promise<string> {
  return new Promise((resolve, reject) => {
    const bad = cardError(); // valida número, nombre, MM/AA y CVC antes de llamar
    if (bad) return reject(new Error(bad));
    if (!window.Conekta) return reject(new Error("Conekta.js no cargó"));
    window.Conekta.setPublicKey(conektaPublicKey);
    const [mm, yy] = card.expiry.split("/");
    window.Conekta.Token.create(
      {
        card: {
          number: card.number.replace(/\s/g, ""),
          name: card.name,
          exp_month: mm ?? "",
          exp_year: yy ? (yy.length === 2 ? `20${yy}` : yy) : "", // año a 4 dígitos
          cvc: card.cvc,
        },
      },
      (res) => resolve(res.id),
      (err) => reject(new Error(err.message_to_purchaser ?? err.message ?? "error de tarjeta")),
    );
  });
}
```

Los campos de tarjeta van en estado de React, fuera de lo que se envía al servidor y de lo que se guarda en `localStorage`. El envío se bloquea con un `useRef`: `disabled` no alcanza a frenar un doble clic.

### Server action del checkout [producción, en pasos]

1. Rechazar métodos no activos y limitar intentos por IP (Blade: 10 por minuto).
2. `create_order`. Desde aquí, cualquier falla debe cancelar el pedido y devolver el carrito.
3. Leer `order_items` con **service role** y armar `line_items`. El envío, si se cobra, es una línea más.
4. Comprobar `suma(line_items) - descuento === total`. Si no cuadra, lanzar error.
5. `createConektaOrder(...)` con:
   - `returnUrl`: `${SITE_URL}/checkout/gracias?o=<pedido>`
   - `cancelUrl`: la misma con `&payment_status=failed`
6. Sacar la redirección. Viene en lugares distintos según el método:
   ```ts
   const pm = co.charges.data[0].payment_method;
   const redirectUrl = co.next_action?.redirect_to_url?.url ?? pm.redirect_url;
   //                  └ tarjeta con 3DS                       └ pago a plazos
   ```
7. `registraPago` (abajo), que llama a `record_payment` con `co.id` y avisa si falla.
8. Pago a plazos sin vencimiento: poner `expires_at` (Blade usa 72 horas).
9. Tarjeta con `payment_status === "paid"` y sin redirección: confirmar ya. El webhook también llegará.
10. Devolver `redirectUrl` y que el cliente haga `window.location.href = redirectUrl`.

Devuelve los errores como valor (`{ error }`), sin lanzarlos: Next oculta en producción el mensaje de lo que se lanza en una server action.

### Confirmar el pago [producción, resumido]

Una sola función para el checkout y el webhook:

```ts
const { error } = await admin.rpc("commit_order", { /* pedido, id de Conekta, monto, método */ });
if (error) return { ok: false, error: error.message };

// Solo quien gana este UPDATE manda correo, avisos y conversiones.
const { data: gano } = await admin
  .from("orders")
  .update({ efectos_pago_at: new Date().toISOString() })
  .eq("id", orderId)
  .is("efectos_pago_at", null)
  .in("status", ["paid", "fulfilled"])
  .select("id")
  .maybeSingle();
if (!gano) return { ok: true };
```

### `app/api/webhooks/conekta/route.ts` [corregido, probado solo con datos simulados]

```ts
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
```

Piezas que usa, de `lib/order-fulfillment.ts` y `lib/provider-return.ts`:

```ts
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

// Un pedido puede tener varios intentos (tarjeta rechazada -> Aplazo, o Mercado
// Pago, que no guarda pago hasta cobrar). Solo el rechazo del intento vigente
// cancela el pedido; el de uno viejo no puede tumbar al que sigue vivo.
export function esIntentoVigente(
  chargeId: string,
  ultimo: { provider_charge_id: string | null; method: string | null } | null,
  metodoPedido: string | null,
): boolean {
  return ultimo?.provider_charge_id === chargeId && ultimo.method === metodoPedido;
}
```

`notifyAdmins` es el canal de alertas al equipo. `commit_order` deja sin tocar lo que no esté `pending`; por eso un pedido vencido se regresa a `pending` antes de confirmarlo. Si vendes existencias limitadas, revisa el inventario antes de revivirlo: Blade fabrica sobre pedido y no lo comprueba.

### Vencer pedidos

Una ruta `GET /api/cron/expire-orders`, protegida con `Authorization: Bearer <CRON_SECRET>`, llama a `expire_pending_orders()`. En `vercel.json`:

```json
{ "crons": [{ "path": "/api/cron/expire-orders", "schedule": "0 * * * *" }] }
```

Es el respaldo para los eventos de vencimiento que nunca llegan. Haz que la ruta rechace todo si `CRON_SECRET` no está definido; la de Blade queda abierta en ese caso.

### Página de regreso

- Conekta agrega `order_id` y `payment_status` a la URL. Busca el pago por `order_id` y compara que su pedido sea el de `?o=`.
- Muestra "pagado" solo si nuestra base dice `paid`. Si sigue pendiente, di "estamos confirmando tu pago".
- `payment_status=failed` sin más evidencia no prueba un rechazo: el comprador pudo solo regresar.
- Los números de pedido se adivinan. Antes de cancelar o mostrar datos, comprueba que el pedido sea de ese visitante.

## Huecos que siguen abiertos

Cinco fallas del webhook se corrigieron el 12 de diciembre de 2026: pago a un pedido vencido, rechazo de un intento viejo, pago que no se pudo guardar, monto sin comparar y pago doble sin aviso. Quedan estas:

1. **El pago doble se avisa, pero no se impide ni se reembolsa solo.** El reembolso se hace a mano. Si los dos pagos se confirman en el mismo instante, `commit_order` puede aceptar ambos sin aviso, porque no bloquea la fila del pedido.
2. **Falla después de cobrar:** si la respuesta de Conekta se pierde (por ejemplo, por un corte de red), el checkout cancela el pedido aunque el cargo sí haya pasado. Si luego llega `order.paid`, el webhook lo revive o avisa, pero el carrito ya se devolvió y el comprador pudo pagar otra vez.
3. **No se verifica la firma `DIGEST`.** La protección es el secreto en la URL y volver a consultar la orden. El secreto puede quedar en logs de acceso.
4. **Vencimiento corto en tarjeta:** `create_order` da 30 minutos, y reintentar con otro método no lo amplía. El cron puede vencer un intento vivo; si se paga, el webhook lo revive.

## Errores que ya nos costaron

| Qué pasó | Causa | Regla |
|---|---|---|
| A los invitados se les cobraba solo el envío | RLS ocultaba `order_items` a quien no tiene cuenta | Leer las líneas con service role y comprobar la suma |
| Un combo de $1,999 se cobró en $2,518 | No se mandó el descuento al reintentar el pago | El descuento viaja en `discount_lines`, también en reintentos |
| Los compradores con Aplazo nunca llegaban a aprobar | Su URL viene en `payment_method.redirect_url`, no en `next_action` | Revisar los dos lugares |
| Inventario apartado para siempre | El webhook solo atendía `paid`, y el cron no estaba programado | Atender vencidos y programar el cron |
| Pedidos a plazos colgados | Nacían sin `expires_at` | Ponerles vencimiento al crearlos |
| Clientes rechazados en OXXO | La red de efectivo de Conekta no incluye OXXO | Mostrar "Efectivo en tiendas" |
| Error 422 sin explicación | Campo de tarjeta mal formado | Validar antes de tokenizar |

## Meses sin intereses

Se construyeron el 12 de noviembre de 2026 y se revirtieron el mismo día, así que no están en producción. El commit `b9b4205` del repo de Blade tiene el código:

- `POST /monthly_installments/validate` con `{ bin, amount }` y versión `v2.3.0` devuelve `available_installments`.
- El cobro lleva `monthly_installments: 3` junto a `token_id`.

## Probar antes de producción

Con llaves de prueba y las tarjetas de prueba de la documentación de Conekta (developers.conekta.com):

- [ ] Tarjeta aprobada sin 3DS: pedido `paid`, un solo correo.
- [ ] Tarjeta con 3DS: redirige, vuelve, y el webhook confirma.
- [ ] Tarjeta rechazada: mensaje en español, carrito intacto, inventario liberado.
- [ ] Compra con cupón, y otra como invitado: el monto en Conekta es igual al total. Confirma también que `amount` llegue con el descuento restado: la documentación no lo aclara, y si no es así el webhook avisará de más en cada compra con cupón.
- [ ] La respuesta de `GET /orders/{id}` trae `metadata.order_number`.
- [ ] Al rechazar o vencer un pago, `payment_status` coincide con la expresión del webhook: la documentación no lista los valores.
- [ ] Pago a un pedido vencido: se reactiva y llega el aviso.
- [ ] El mismo webhook dos veces: ni inventario ni correo duplicados.
- [ ] Dos intentos pagados del mismo pedido: un solo aviso de "Posible pago doble".
- [ ] Webhook con secreto incorrecto: 401.
- [ ] Pago a plazos: aprobar, cancelar y abandonar.
- [ ] Pedido vencido: el cron libera el inventario.
- [ ] Doble clic en "Pagar": un solo pedido.

## Dónde está en el repo de Blade

| Archivo | Qué tiene |
|---|---|
| `lib/conekta.ts` | Cliente de la API |
| `lib/bnpl.ts` | Proveedores a plazos |
| `lib/order-fulfillment.ts` | `markOrderPaid`, `confirmarPagoExterno`, `registraPago` |
| `lib/provider-return.ts` | Interpreta la URL de regreso |
| `app/checkout/actions.ts` | Checkout y reversa |
| `components/CheckoutForm.tsx` | Formulario y token |
| `app/checkout/gracias/page.tsx` | Página de regreso |
| `app/api/webhooks/conekta/route.ts` | Webhook |
| `app/api/cron/expire-orders/route.ts` | Vencimientos |
| `app/pedido/[orderNumber]/combo/cobro.ts` | Reintentar el pago de un pedido pendiente |
| `app/admin/referencia-actions.ts` | Ficha de efectivo desde el admin |
| `supabase/migrations/0005`, `0006`, `0017`, `0021`, `0080` | Tablas, funciones y métodos |
