import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import { primerNombre, type ParCorreo } from "@/lib/email-sobre";

// Lo que los correos en sobre necesitan del pedido: nombre y pares con su foto.
export async function paresDelPedido(
  admin: ReturnType<typeof createAdminClient>,
  orderId: string,
): Promise<{ nombre: string | null; pares: ParCorreo[] }> {
  const { data } = await admin
    .from("orders")
    .select(
      "shipping_address, order_items(product_name, quantity, variants(product_id, color, size_value, products(name, slug, product_images(url, position, color))))",
    )
    .eq("id", orderId)
    .maybeSingle();
  if (!data) return { nombre: null, pares: [] };

  const ship = (data.shipping_address ?? {}) as Record<string, string>;
  type Item = {
    product_name: string;
    quantity: number;
    variants: {
      product_id: string; color: string | null; size_value: string | number | null;
      products: { name: string; slug: string; product_images: { url: string; position: number; color: string | null }[] } | null;
    } | null;
  };
  const pares: ParCorreo[] = [];
  for (const i of (data.order_items ?? []) as unknown as Item[]) {
    const v = i.variants;
    if (!v) continue;
    const imgs = [...(v.products?.product_images ?? [])].sort((a, b) => a.position - b.position);
    pares.push({
      productId: v.product_id,
      nombre: v.products?.name ?? i.product_name,
      color: v.color,
      talla: v.size_value != null ? String(v.size_value) : null,
      slug: v.products?.slug ?? null,
      imagen: (imgs.find((f) => f.color?.toLowerCase() === v.color?.toLowerCase()) ?? imgs[0])?.url ?? null,
      cantidad: i.quantity,
    });
  }
  return { nombre: primerNombre(ship.name), pares };
}
