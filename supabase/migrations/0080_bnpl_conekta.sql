-- ============================================================
-- Más pago a plazos por Conekta (payment_method type "bnpl"):
-- BanCoppel (coppel_bnpl), Banco Azteca (azteca_bnpl), Creditea (creditea_bnpl).
-- Mismo flujo que Aplazo (0021): redirect a aprobar el crédito, el webhook confirma.
-- Migración propia: un valor nuevo de enum no se usa en la misma transacción.
-- ============================================================
alter type payment_method add value if not exists 'coppel';
alter type payment_method add value if not exists 'azteca';
alter type payment_method add value if not exists 'creditea';
