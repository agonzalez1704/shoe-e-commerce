"use client";

import { useEffect, useState } from "react";
import { CORTE_NAVIDAD } from "@/lib/navidad";

const UNIDADES = [
  ["Días", 86_400_000],
  ["Horas", 3_600_000],
  ["Min", 60_000],
  ["Seg", 1_000],
] as const;

function partes(resta: number) {
  return UNIDADES.map(([label, ms], i) => {
    const mayor = i === 0 ? Infinity : UNIDADES[i - 1][1];
    return [label, Math.floor((resta % mayor) / ms)] as const;
  });
}

// Cuenta regresiva al corte de Navidad. La hora sale del reloj del cliente: el
// servidor (y el shell prerenderizado) pinta la misma caja con guiones, así no
// hay desajuste de hidratación ni brinco de layout. Pasado el corte desaparece.
export function CuentaNavidad() {
  const [ahora, setAhora] = useState<number | null>(null);

  useEffect(() => {
    setAhora(Date.now());
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const resta = ahora === null ? null : CORTE_NAVIDAD - ahora;
  if (resta !== null && resta <= 0) return null;

  return (
    <section
      aria-label="Cuenta regresiva para recibir antes de Navidad"
      className="relative ml-[calc(50%-50vw)] w-screen overflow-hidden bg-[#0f2a1d] text-white"
    >
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 px-5 py-5 sm:flex-row sm:justify-center sm:gap-8">
        <p className="text-center text-[13px] font-semibold uppercase tracking-[0.14em] text-white/85 sm:text-right">
          Haz tu pedido en
        </p>
        <div className="flex items-start gap-1.5 sm:gap-2" role="timer" aria-live="off">
          {(resta === null ? UNIDADES.map(([l]) => [l, null] as const) : partes(resta)).map(([label, n], i) => (
            <div key={label} className="flex items-start gap-1.5 sm:gap-2">
              {i > 0 && <span className="nums pt-2 text-2xl font-semibold text-white/50">:</span>}
              <div className="flex flex-col items-center">
                <span className="nums grid h-12 w-14 place-items-center rounded-xl bg-black/35 text-[26px] font-semibold ring-1 ring-white/10">
                  {n === null ? "--" : String(n).padStart(2, "0")}
                </span>
                <span className="mt-1 text-[10px] uppercase tracking-[0.12em] text-white/60">{label}</span>
              </div>
            </div>
          ))}
        </div>
        <p className="text-center text-[13px] font-semibold uppercase tracking-[0.14em] sm:text-left">
          para recibir <span className="text-[#ff6b5e]">antes de Navidad</span>
        </p>
      </div>
    </section>
  );
}
