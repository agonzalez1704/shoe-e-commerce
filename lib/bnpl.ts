// Pago a plazos por Conekta: todos van con payment_method type "bnpl" y solo
// cambia el product_type. El comprador sale del sitio a aprobar su crédito y el
// webhook confirma, igual que Aplazo. Sin "server-only": lo usan el checkout
// (cliente) y las acciones del servidor.
import { activeBrand } from "@/lib/brand";

export const BNPL = {
  aplazo: { product: "aplazo_bnpl", label: "Aplazo", hint: "Págalo en quincenas", logo: "/pay/aplazo.png", h: 16 },
  coppel: { product: "coppel_bnpl", label: "BanCoppel", hint: "Paga a plazos con Coppel", logo: "/pay/bancoppel.svg", h: 14 },
  azteca: { product: "azteca_bnpl", label: "Banco Azteca", hint: "Préstamo Banco Azteca", logo: "/pay/azteca.svg", h: 11 },
  creditea: { product: "creditea_bnpl", label: "Creditea", hint: "Paga en plazos", logo: "/pay/creditea.svg", h: 14 },
} as const;

export type BnplMethod = keyof typeof BNPL;

export function isBnpl(m: string | null | undefined): m is BnplMethod {
  return !!m && Object.prototype.hasOwnProperty.call(BNPL, m);
}

// Los que esta marca tiene activos en su cuenta de Conekta. Ofrecer uno que no
// esté activo hace que el cobro falle al final, así que va por marca.
export function bnplDeLaMarca(): BnplMethod[] {
  const c = activeBrand.copy;
  if (c?.bnpl) return c.bnpl;
  return c?.installments ? ["aplazo"] : [];
}
