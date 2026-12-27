"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Dialog } from "@base-ui/react/dialog";
import { Truck, X } from "@phosphor-icons/react";
import Image from "next/image";
import { activeBrand } from "@/lib/brand";
import { llegaParaNavidad } from "@/lib/navidad";

// Aviso de temporada alta: en diciembre las paqueterías mueven sus tiempos sin
// avisar y no podemos prometer el rango de siempre. Sale una sola vez por
// visitante y se apaga solo al llegar HASTA. Para la próxima temporada basta
// con cambiar la fecha y la clave (así vuelve a salirle a quien ya lo vio).
const HASTA = Date.parse("2027-01-08T06:00:00Z"); // 8 ene 00:00 hora del centro: se ve todo el 7
const VISTO = "aviso-temporada-2026";
// La sesión en la que se mostró: el aviso de reseña espera a la siguiente visita
// para no apilar dos modales.
export const TEMPORADA_EN_VISITA = "aviso-temporada-en-visita";
const FUERA = ["/resena", "/checkout", "/pedido", "/cuenta"];

// Wordmark de FedEx (la paquetería que más está moviendo fechas). "Fed" toma el
// color del texto para leerse en tema claro y oscuro; "Ex" en su naranja.
function FedexLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 72 21.283" role="img" aria-label="FedEx" className={className}>
      <polygon points="59.95,7.772 62.928,11.054 65.795,7.772 71.917,7.772 65.934,14.5 71.999,21.283 65.63,21.283 62.68,17.975 59.757,21.283 53.607,21.283 59.619,14.528 53.607,7.772" fill="#ff5900" />
      <polygon points="53.607,7.772 53.607,12.337 46.798,12.337 46.798,16.526 53.607,16.526 53.607,21.283 41.794,21.283 41.794,0 53.607,0 53.607,4.744 46.798,4.744 46.798,7.772" fill="#ff5900" />
      <path d="M 36.811,0 V 8.71 H 36.756 C 35.652,7.442 34.274,7.001 32.675,7.001 c -3.276,0 -5.744,2.228 -6.61,5.172 C 25.076,8.929 22.528,6.94 18.75,6.94 c -3.068,0 -5.491,1.377 -6.755,3.621 V 7.772 H 5.653 V 4.744 h 6.921 V 0 H 0 v 21.283 h 5.653 v -8.946 h 5.635 c -0.168,0.657 -0.258,1.361 -0.258,2.104 0,4.439 3.392,7.555 7.72,7.555 3.64,0 6.039,-1.709 7.307,-4.824 h -4.845 c -0.655,0.937 -1.152,1.214 -2.462,1.214 -1.519,0 -2.829,-1.325 -2.829,-2.896 h 9.865 c 0.428,3.526 3.175,6.567 6.944,6.567 1.626,0 3.115,-0.8 4.025,-2.15 h 0.055 v 1.378 h 4.983 V 0 H 36.811 z M 16.079,12.4 c 0.314,-1.352 1.363,-2.235 2.672,-2.235 1.441,0 2.436,0.856 2.698,2.235 0.11,0 -5.37,0 -5.37,0 z m 17.707,5.643 c -1.837,0 -2.979,-1.712 -2.979,-3.499 0,-1.91 0.993,-3.747 2.979,-3.747 2.059,0 2.879,1.837 2.879,3.747 0,1.811 -0.869,3.499 -2.879,3.499 z" fill="currentColor" />
    </svg>
  );
}

export function AvisoTemporada() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [navidad, setNavidad] = useState(false);

  useEffect(() => {
    if (Date.now() >= HASTA) return;
    if (FUERA.some((r) => pathname?.startsWith(r))) return;
    try {
      if (localStorage.getItem(VISTO) || sessionStorage.getItem(TEMPORADA_EN_VISITA)) return;
      localStorage.setItem(VISTO, "1");
      sessionStorage.setItem(TEMPORADA_EN_VISITA, "1");
    } catch {
      return;
    }
    setNavidad(llegaParaNavidad());
    setOpen(true);
  }, [pathname]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/70 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed inset-x-4 bottom-4 z-50 mx-auto max-h-[calc(100svh-2rem)] max-w-md overflow-y-auto rounded-3xl border border-border bg-surface p-6 shadow-2xl transition-[opacity,translate] duration-200 data-ending-style:translate-y-4 data-ending-style:opacity-0 data-starting-style:translate-y-4 data-starting-style:opacity-0 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:data-ending-style:-translate-y-[calc(50%-1rem)] sm:data-starting-style:-translate-y-[calc(50%-1rem)]">
          <Dialog.Close
            aria-label="Cerrar"
            className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors hover:text-text"
          >
            <X size={18} weight="bold" />
          </Dialog.Close>
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="relative grid h-12 w-12 place-items-center rounded-full bg-accent-soft text-accent">
                <Truck size={24} weight="fill" />
                {/* Gorrito: Wikimedia Commons "Santa hat.svg", dominio público */}
                <Image
                  src="/navidad/gorro.png"
                  alt=""
                  width={320}
                  height={223}
                  className="pointer-events-none absolute -left-3 -top-5 h-auto w-11 -rotate-[18deg]"
                />
              </span>
              <FedexLogo className="h-6 w-auto text-text" />
            </div>
            <div className="space-y-1.5">
              <p className="nums text-[11px] tracking-[0.12em] text-accent">TEMPORADA ALTA</p>
              <Dialog.Title className="text-[22px] font-semibold leading-tight">
                Tu pedido podría tardar unos días más
              </Dialog.Title>
            </div>
            {navidad && (
              <p className="inline-flex items-center gap-2 rounded-full bg-[#0f2a1d] px-3.5 py-1.5 text-[13px] font-semibold text-white">
                <span aria-hidden>🎄</span> Aún llegan para Navidad
              </p>
            )}
            <Dialog.Description className="space-y-3 text-sm leading-relaxed text-muted">
              <span className="block">
                En estas fechas FedEx y otras paqueterías ajustan sus tiempos de entrega por el volumen de envíos, y pueden
                sumar unos días a lo habitual.
              </span>
              <span className="block">
                Nosotros seguimos fabricando y enviando tus {activeBrand.name} en tiempo. Te compartimos la guía en
                cuanto sale tu par para que lo sigas en todo momento.
              </span>
            </Dialog.Description>
            <Dialog.Close className="flex h-12 w-full items-center justify-center rounded-full bg-accent text-[15px] font-semibold text-accent-contrast">
              Entendido
            </Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
