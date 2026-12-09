"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Oswald } from "next/font/google";
import { CORTE_NAVIDAD } from "@/lib/navidad";

// Condensada y gruesa, como letrero de temporada. Solo se descarga en la portada.
const oswald = Oswald({ subsets: ["latin"], weight: ["600", "700"], display: "swap" });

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

// Copos fijos (posición, tamaño, retraso): deterministas para que el servidor y
// el cliente pinten lo mismo.
const COPOS = [
  [4, 3, 0], [11, 2, 2.1], [19, 4, 4.3], [27, 2, 1.2], [35, 3, 3.4], [43, 2, 0.6],
  [51, 3, 2.8], [59, 2, 4.9], [66, 4, 1.7], [74, 2, 3.9], [82, 3, 0.3], [90, 2, 2.5], [96, 3, 4.1],
] as const;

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
      className={`${oswald.className} relative ml-[calc(50%-50vw)] w-screen overflow-hidden bg-gradient-to-b from-[#0d2418] to-[#14361f] text-white`}
    >
      <style>{`@keyframes nieve{from{transform:translateY(-10px)}to{transform:translateY(190px)}}@media (prefers-reduced-motion:reduce){.copo{animation:none!important}}`}</style>
      {COPOS.map(([left, size, delay]) => (
        <span
          key={left}
          aria-hidden
          className="copo pointer-events-none absolute -top-2 rounded-full bg-white/70"
          style={{ left: `${left}%`, width: size, height: size, animation: `nieve ${7 + (left % 5)}s linear ${-delay}s infinite` }}
        />
      ))}
      {/* Ramas generadas con Higgsfield (gpt_image_2_6 + quitar fondo). La
          derecha va reflejada para que entre desde su esquina. */}
      <Image
        src="/navidad/rama-1.png"
        alt=""
        width={560}
        height={376}
        sizes="(min-width: 1024px) 240px, (min-width: 640px) 192px, 112px"
        className="pointer-events-none absolute -left-3 -top-3 h-auto w-28 sm:w-48 lg:w-60"
      />
      <Image
        src="/navidad/rama-2.png"
        alt=""
        width={560}
        height={376}
        sizes="(min-width: 1024px) 240px, (min-width: 640px) 192px, 112px"
        className="pointer-events-none absolute -right-3 -top-3 h-auto w-28 -scale-x-100 sm:w-48 lg:w-60"
      />

      <div className="relative mx-auto flex max-w-6xl flex-col items-center gap-3 px-5 pb-5 pt-7 sm:flex-row sm:justify-center sm:gap-8 sm:py-6">
        <p className="text-center text-xl font-bold uppercase leading-none tracking-wide sm:text-right sm:text-2xl">
          Haz tu pedido en
        </p>
        <div className="flex items-start gap-1.5 sm:gap-2" role="timer" aria-live="off">
          {(resta === null ? UNIDADES.map(([l]) => [l, null] as const) : partes(resta)).map(([label, n], i) => (
            <div key={label} className="flex items-start gap-1.5 sm:gap-2">
              {i > 0 && <span className="pt-1.5 text-3xl font-bold text-white/60">:</span>}
              <div className="flex flex-col items-center">
                <span className="grid h-14 w-14 place-items-center rounded-xl bg-black/45 text-[34px] font-bold tabular-nums ring-1 ring-white/15">
                  {n === null ? "--" : String(n).padStart(2, "0")}
                </span>
                <span className="mt-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/70">{label}</span>
              </div>
            </div>
          ))}
        </div>
        <p className="text-center text-xl font-bold uppercase leading-none tracking-wide sm:text-left sm:text-2xl">
          para recibir <span className="text-[#ff5a4e]">antes de Navidad</span>
        </p>
      </div>
    </section>
  );
}
