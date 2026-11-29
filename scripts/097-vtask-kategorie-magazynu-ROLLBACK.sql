-- Wycofanie 097: pozycje magazynu V TASK wracają do „Biuro i inne” (stan sprzed 097, wszystkie miały tę kategorię), lista kategorii firmy jest usuwana.
update warehouse_items set category = 'Biuro i inne', updated_at = now()
where company_id = 'company-1780866281244-9rl38j7c5' and left(id::text, 8) in ('853d9465','85158938','e93330a7','1dcf2cb7','f23ab4b9','55f8061a','7a40c8be','19f8212c','c239811c','bf414742','1f8101f5','ca553479','c162764a','112c5276','21506d00','c17589a6','c9499f3f','2a4e9f32','9b6cda53','c7e88b8a','abcc62fa','a0b539e2','8d3aca48');
delete from warehouse_categories where company_id = 'company-1780866281244-9rl38j7c5';
