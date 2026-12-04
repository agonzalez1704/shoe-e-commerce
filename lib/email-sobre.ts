import { activeBrand } from "@/lib/brand";
import { SITE_URL } from "@/lib/site";
import { CUPON_RESENA } from "@/lib/reviews-shared";
import { slugifyColor } from "@/lib/meta-content";

// Correos de Blade "en sobre": negro, solapa con sello de cera y la foto del par
// que compró el cliente. Tablas y estilos en línea; Libre Caslon donde el cliente
// de correo la carga, Georgia en los demás (Gmail).

export type ParCorreo = {
  productId: string;
  nombre: string;
  color: string | null;
  talla: string | null;
  slug: string | null;
  imagen: string | null; // foto de la tienda, respaldo si no hay foto en negro
  cantidad: number;
};

export type DatosSobre = { orderNumber: string; nombre: string | null; pares: ParCorreo[] };

// Fotos ya recortadas sobre negro en /public/email/pares (<slug>__<color>.jpg).
// Un modelo nuevo usa su foto de la tienda hasta tener la suya aquí.
const FOTOS_NEGRO = new Set([
  "acropolis__shedron",
  "bolton__moka",
  "bolton__negro",
  "bolton__oxido-hueso",
  "dallas__negro",
  "frosinone__negro",
  "frosinone__shedron",
  "londres__cafe",
  "londres__hueso-oxido",
  "londres__negro",
  "manchester__cafe-moka",
  "manchester__negro-cuello-de-toro",
  "manhattan__blanco",
  "manhattan__chocolate",
  "manhattan__negro",
  "manhattan__shedron",
  "napoli__cafe",
  "napoli__moka",
  "napoli__negro",
  "napoli__negro-lizard",
  "napoli__oxido",
  "napoli__oxido-lizard",
  "new-jersey__cafe",
  "new-jersey__negro-cocodrilo",
  "new-jersey__negro-piton",
  "new-jersey__oxido-piton",
  "new-jersey__shedron-hueso",
  "new-york__moka",
  "new-york__negro",
  "new-york__shedron",
  "norwich__cafe-moka",
  "norwich__negro",
  "norwich__shedron-oxido",
  "pisa__moka-cafe",
  "pisa__shedron-oxido",
  "roma__moka",
  "roma__negro-rojo",
  "roma__shedron-oxido",
  "roma__shedron-oxido-cuello-de-toro",
  "thunder__moka-oxido-cuello-de-toro",
  "thunder__negro-cuello-de-toro",
  "thunder__shedron",
  "thunder__shedron-hueso-cuello-de-toro",
]);

// El sobre y sus frases (hecho a mano en León, cambio de talla) son de Blade.
export const usaSobre = activeBrand.key === "blade";

const C = { fondo: "#0b0a0a", texto: "#f1ebe4", suave: "#b3aaa2", tenue: "#8d847d", linea: "#332e2b", rojo: "#e0343f" };
const SERIF = "'Libre Caslon Text',Georgia,'Times New Roman',serif";
const P = "margin:0 0 18px";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// "JUAN carlos pérez" → "Juan"
export function primerNombre(completo?: string | null): string | null {
  const n = completo?.trim().split(/\s+/)[0];
  if (!n || !/^\p{L}[\p{L}'’-]+$/u.test(n)) return null;
  return n.charAt(0).toLocaleUpperCase("es-MX") + n.slice(1).toLocaleLowerCase("es-MX");
}

const nombrePar = (p: ParCorreo) => [p.nombre, p.color?.toLocaleLowerCase("es-MX")].filter(Boolean).join(" ");
const conTalla = (p: ParCorreo) => `${nombrePar(p)}${p.talla ? ` del ${p.talla}` : ""}`;
const lista = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`);
const totalPares = (pares: ParCorreo[]) => pares.reduce((n, p) => n + p.cantidad, 0);

function fotoPar(p: ParCorreo): string | null {
  const id = p.slug && p.color ? `${p.slug}__${slugifyColor(p.color)}` : "";
  return FOTOS_NEGRO.has(id) ? `${SITE_URL}/email/pares/${id}.jpg` : p.imagen;
}

// Mismo modelo y color en dos tallas = una sola foto.
function fotos(pares: ParCorreo[]): string {
  const vistas = new Set<string>();
  return pares
    .map((p) => {
      const src = fotoPar(p);
      if (!src || vistas.has(src)) return "";
      vistas.add(src);
      return `<tr><td><img src="${esc(src)}" width="600" alt="${esc(nombrePar(p))}" style="display:block;width:100%;height:auto;border:0"></td></tr>`;
    })
    .join("");
}

function sobre(o: { preheader: string; titulo: string; fotos: string; cuerpo: string; orderNumber: string }) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<link href="https://fonts.googleapis.com/css2?family=Libre+Caslon+Text:wght@400;700&display=swap" rel="stylesheet">
<style>@media(max-width:480px){.c{padding-left:26px!important;padding-right:26px!important}h1{font-size:30px!important}}</style></head>
<body style="margin:0;padding:0;background:${C.fondo}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${o.preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.fondo}" style="background:${C.fondo};font-family:${SERIF};color:${C.texto}"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td><img src="${SITE_URL}/email/solapa.jpg" width="600" alt="${esc(activeBrand.name)}" style="display:block;width:100%;height:auto;border:0"></td></tr>
<tr><td class="c" align="center" style="padding:4px 40px 0"><h1 style="margin:0;font-family:${SERIF};font-size:38px;line-height:1.2;font-weight:400;color:${C.texto}">${o.titulo}</h1></td></tr>
${o.fotos}
${o.cuerpo}
<tr><td class="c" style="padding:0 60px 44px;font-family:${SERIF};font-size:13px;line-height:1.6;color:${C.tenue}">Pedido ${esc(o.orderNumber)}. <a href="${SITE_URL}" style="color:${C.tenue}">${SITE_URL.replace(/^https?:\/\//, "")}</a></td></tr>
</table></td></tr></table></body></html>`;
}

const bloque = (html: string) =>
  `<tr><td class="c" style="padding:6px 60px 0;font-family:${SERIF};font-size:17px;line-height:1.7;color:${C.texto}">${html}</td></tr>`;

const firma = `<p style="margin:30px 0 40px;color:${C.texto};font-size:17px">Gracias por confiar en nosotros.<br>El equipo de ${esc(activeBrand.name)}<br>León, Guanajuato</p>`;

// Una fila de estrellas por modelo: cada una abre la reseña con esa calificación.
function estrellas(pares: ParCorreo[], url: string): string {
  const productos = [...new Map(pares.map((p) => [p.productId, p])).values()];
  return productos
    .map((p) => {
      const celdas = [1, 2, 3, 4, 5]
        .map(
          (n) =>
            `<td align="center" style="padding:0 5px"><a href="${url}?estrellas=${n}&amp;p=${p.productId}" aria-label="${n} de 5" style="display:block;font-size:40px;line-height:48px;color:${C.rojo};text-decoration:none;font-family:Arial,sans-serif">&#9734;</a></td>`,
        )
        .join("");
      const rotulo = productos.length > 1
        ? `<tr><td align="center" style="padding:14px 20px 0;font-family:${SERIF};font-size:16px;color:${C.texto}">${esc(nombrePar(p))}</td></tr>`
        : "";
      return `${rotulo}<tr><td align="center" style="padding:${rotulo ? 2 : 18}px 20px 6px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${celdas}</tr></table></td></tr>`;
    })
    .join("");
}

export function reviewEmailHtml(a: DatosSobre & { reviewUrl: string }): { subject: string; html: string } {
  const uno = totalPares(a.pares) === 1;
  const wa = activeBrand.legal.whatsapp;
  const titulo = a.nombre ? `${a.nombre},<br>¿cómo te quedaron?` : "¿Cómo te quedaron?";
  const cuerpo =
    bloque(
      `<p style="${P}">Tus ${esc(lista(a.pares.map(conTalla)))} ya están contigo. Los hicimos a mano en León, sobre pedido. ${
        uno ? "Este par no existía hasta que tú lo pediste." : "No existían hasta que tú los pediste."
      }</p>
<p style="${P}">Póntelos un rato en casa, camina con ellos y dinos la verdad. Si algo te gustó, se lo contamos a quienes los hicieron. Si algo no, queremos saberlo para corregirlo.</p>`,
    ) +
    estrellas(a.pares, a.reviewUrl) +
    `<tr><td align="center" style="padding:0 24px 40px;font-family:${SERIF};font-size:15px"><a href="${a.reviewUrl}" style="color:${C.suave};text-decoration:none">Toca las estrellas para calificarlos.</a></td></tr>
<tr><td class="c" style="padding:0 60px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid ${C.linea};padding:32px 0 0;font-family:${SERIF};font-size:16px;line-height:1.7;color:${C.suave}">
<p style="${P}"><strong style="color:${C.texto}">¿No es tu talla?</strong> El envío del primer cambio va por nuestra cuenta. Tienes 30 días; solo guárdalos sin usar y en su caja.${
      wa ? ` <a href="https://wa.me/${wa}?text=${encodeURIComponent(`Hola, necesito ayuda con la talla de mi pedido ${a.orderNumber}.`)}" style="color:${C.texto}">Escríbenos por WhatsApp</a> y lo vemos contigo.` : ""
    }</p>
<p style="${P}"><strong style="color:${C.texto}">¿Nos regalas una foto?</strong> Después de tu reseña, súbela a Instagram o Facebook y etiquétanos. Te damos ${CUPON_RESENA.porcentaje}% o una cartera en tu siguiente compra, sea cual sea tu calificación.</p>
${firma}</td></tr></table></td></tr>`;
  return {
    subject: a.nombre ? `${a.nombre}, ¿cómo te quedaron?` : "¿Cómo te quedaron?",
    html: sobre({ preheader: "Póntelos un rato y dinos la verdad.", titulo, fotos: fotos(a.pares), cuerpo, orderNumber: a.orderNumber }),
  };
}

export function deliveredEmailHtml(a: DatosSobre): { subject: string; html: string } {
  const titulo = a.nombre ? `${a.nombre},<br>ya llegaron.` : "Ya llegaron.";
  const cuerpo = bloque(
    `<p style="${P}">Tus ${esc(lista(a.pares.map(conTalla)))} ya fueron entregados. Esperamos que abras la caja con las mismas ganas con las que los hicimos.</p>
<p style="${P}">En unos minutos te escribimos para saber cómo te quedaron.</p>${firma}`,
  );
  return {
    subject: `Tu pedido ${a.orderNumber} ya llegó`,
    html: sobre({ preheader: "Tu pedido fue entregado.", titulo, fotos: fotos(a.pares), cuerpo, orderNumber: a.orderNumber }),
  };
}
