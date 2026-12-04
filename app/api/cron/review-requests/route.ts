import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendReviewEmail } from "@/lib/email";
import { paresDelPedido } from "@/lib/pares-pedido";
import { SITE_URL } from "@/lib/site";

export const maxDuration = 60;

const MINUTOS_TRAS_ENTREGA = 10; // + corrida cada 5 min = llega a los 10-15 min
const DIAS_MAX = 7; // tope de reintentos; una entrega más vieja ya no se pide
const BATCH = 25;

// Pide la reseña 10-15 minutos después de la entrega, una vez por pedido. Corre
// cada 5 minutos (vercel.json). Exige que la etapa SIGA en entregado: si el admin
// la corrige antes de que salga, no se manda (delivered_at no se borra al
// regresar la etapa). Bearer CRON_SECRET gated.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const ahora = Date.now();

  const { data: orders, error } = await admin
    .from("orders")
    .select("id, email, order_number, review_token, reviews(id)")
    .is("review_request_sent_at", null)
    .in("status", ["paid", "fulfilled"])
    .eq("fulfillment_stage", "delivered")
    .lt("delivered_at", new Date(ahora - MINUTOS_TRAS_ENTREGA * 60_000).toISOString())
    .gt("delivered_at", new Date(ahora - DIAS_MAX * 86400_000).toISOString())
    .order("delivered_at")
    .limit(BATCH);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let sent = 0, omitidos = 0, pendientes = 0;
  for (const o of orders ?? []) {
    // Se marca antes de mandar: dos corridas encimadas no deben avisar dos veces.
    const { data: gano } = await admin
      .from("orders")
      .update({ review_request_sent_at: new Date().toISOString() })
      .eq("id", o.id)
      .eq("fulfillment_stage", "delivered")
      .is("review_request_sent_at", null)
      .select("id")
      .maybeSingle();
    if (!gano) continue;

    // Ya reseñó por su cuenta: queda marcado y no se le pide otra vez.
    if ((o.reviews as unknown as { id: string }[] | null)?.length) {
      omitidos++;
      continue;
    }

    const res = await sendReviewEmail({
      to: o.email,
      orderNumber: o.order_number,
      reviewUrl: `${SITE_URL}/resena/${o.review_token}`,
      ...(await paresDelPedido(admin, o.id)),
    });
    if (res === "reintentar") {
      await admin.from("orders").update({ review_request_sent_at: null }).eq("id", o.id);
      pendientes++;
    } else if (res === "enviado") {
      sent++;
    }
  }

  return NextResponse.json({ sent, omitidos, pendientes });
}
