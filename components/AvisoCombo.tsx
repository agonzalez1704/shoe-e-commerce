"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog } from "@base-ui/react/dialog";
import { X } from "@phosphor-icons/react";
import { TEMPORADA_EN_VISITA } from "@/components/AvisoTemporada";
import { activeBrand } from "@/lib/brand";

// Últimos días del combo: sale una vez al día por visitante y se apaga solo en
// brand.comboHasta, la misma hora en que la base deja de cobrarlo (0081).
const HASTA = Date.parse(activeBrand.comboHasta ?? "");
const VISTO = "aviso-combo-dia";
// Donde ya se está armando, pagando o viendo el pedido.
const FUERA = ["/combo", "/cart", "/checkout", "/pedido", "/cuenta", "/resena", "/admin"];

export function AvisoCombo() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!(Date.now() < HASTA)) return; // sin fecha es NaN: tampoco sale
    if (FUERA.some((r) => pathname?.startsWith(r))) return;
    try {
      const hoy = new Date().toDateString();
      if (localStorage.getItem(VISTO) === hoy) return;
      localStorage.setItem(VISTO, hoy);
      // Los avisos de temporada y de reseña ya respetan esta marca: un modal por visita.
      sessionStorage.setItem(TEMPORADA_EN_VISITA, "1");
    } catch {
      return;
    }
    setOpen(true);
  }, [pathname]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/70 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed inset-x-4 bottom-4 z-50 mx-auto max-h-[calc(100svh-2rem)] max-w-md overflow-y-auto rounded-3xl border border-border bg-surface shadow-2xl transition-[opacity,translate] duration-200 data-ending-style:translate-y-4 data-ending-style:opacity-0 data-starting-style:translate-y-4 data-starting-style:opacity-0 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:data-ending-style:-translate-y-[calc(50%-1rem)] sm:data-starting-style:-translate-y-[calc(50%-1rem)]">
          <div className="relative">
            <Image
              src="/blade-combo-ultimos-dias.webp"
              alt="¡Últimos días! Combo: 2 pares por $1,999"
              width={900}
              height={1146}
              sizes="(max-width: 480px) 100vw, 448px"
              className="block h-auto w-full"
            />
            <Dialog.Close
              aria-label="Cerrar"
              className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white"
            >
              <X size={18} weight="bold" />
            </Dialog.Close>
          </div>
          <div className="space-y-4 p-5 text-center">
            <div className="space-y-1.5">
              <Dialog.Title className="whitespace-nowrap text-[clamp(18px,6vw,27px)] font-bold uppercase leading-none tracking-tight text-accent">
                Termina el 31 de diciembre
              </Dialog.Title>
              <Dialog.Description className="text-sm text-muted">
                Tú eliges los dos pares · Envío gratis
              </Dialog.Description>
            </div>
            <Link
              href="/combo"
              onClick={() => setOpen(false)}
              className="flex h-12 w-full items-center justify-center rounded-full bg-accent text-[15px] font-semibold text-accent-contrast"
            >
              Arma tu combo
            </Link>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
