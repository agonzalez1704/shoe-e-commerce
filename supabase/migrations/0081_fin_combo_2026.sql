-- El combo 2 x $1,999 termina el 31 dic 2026 (pedido del dueño, 2026-12-27; así
-- lo anuncia el reel). A las 0:00 del 1 ene, hora de León (= 06:00 UTC), el grupo
-- se deshace igual que al sacar cada par desde /admin/combos: cobro, carrito y
-- tienda ya tratan "sin combo" como precio normal. Los pedidos ya creados
-- conservan su total. Para revivirlo: "Nuevo combo" en /admin/combos; qué colores
-- entran (variants.fuera_de_combo) no se toca.
-- Los textos fijos de la portada llevan la misma hora en lib/brand.ts (FIN_COMBO).
create or replace function public.fin_combo_2026()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update products
    set combo_group = null, combo_min_qty = null, combo_price_cents = null,
        combo_price_mixto_cents = null, combo_price_exotico_cents = null
    where combo_group = 'trio';
  -- una sola vez: el cron '0 6 1 1 *' se repetiría el próximo año
  perform cron.unschedule('fin-combo-2026');
end;
$$;

-- Supabase da execute a anon por defecto: sin esto cualquiera apaga el combo por RPC.
revoke all on function public.fin_combo_2026() from public, anon, authenticated;

select cron.schedule(
  'fin-combo-2026',
  '0 6 1 1 *',
  $$ select public.fin_combo_2026(); $$
);
