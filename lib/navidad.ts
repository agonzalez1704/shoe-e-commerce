// Corte para recibir antes de Navidad. Con la promesa de 6 a 9 días hábiles,
// un pedido pagado hasta el domingo 13 cuenta desde el lunes 14 y en el peor
// caso (9 días) llega el jueves 24. Después de esta hora ya no se promete:
// se apagan el countdown de la portada y la línea del aviso de temporada.
export const CORTE_NAVIDAD = Date.parse("2026-12-14T06:00:00Z"); // 13 dic 23:59 hora del centro

export const llegaParaNavidad = (ahora = Date.now()) => ahora < CORTE_NAVIDAD;
