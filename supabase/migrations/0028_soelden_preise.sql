-- Sölden-Edition teurer (300 → 800). Fester Wert, damit die Migration mehrfach laufen darf.
update public.shop_items set price = 800 where id like '%:soelden';
