-- 097: V TASK – kategorie magazynu dla firmy IT (było: wszystkie 23 pozycje w „Biuro i inne”)
-- Wymaga 096. Wycofanie: 097-vtask-kategorie-magazynu-ROLLBACK.sql
insert into warehouse_categories (company_id, name, sort, created_by)
select 'company-1780866281244-9rl38j7c5', v.name, v.sort, 'migracja-097' from (values
 ('Sprzęt komputerowy',1),('Akcesoria i peryferia',2),('Licencje i oprogramowanie',3),('Wyposażenie biura',4),('Materiały biurowe',5),
 ('Marketing i reklama',6),('Catering i reprezentacja',7),('Usługi (nie towar)',8),('Inne',9)) v(name, sort)
on conflict (company_id, name) do nothing;
update warehouse_items w set category = v.cat, updated_at = now()
from (values
 ('853d9465','Usługi (nie towar)'),('85158938','Usługi (nie towar)'),('e93330a7','Usługi (nie towar)'),('1dcf2cb7','Usługi (nie towar)'),('f23ab4b9','Usługi (nie towar)'),
 ('55f8061a','Marketing i reklama'),('7a40c8be','Marketing i reklama'),('19f8212c','Marketing i reklama'),('c239811c','Marketing i reklama'),('bf414742','Marketing i reklama'),('1f8101f5','Marketing i reklama'),('ca553479','Marketing i reklama'),
 ('c162764a','Catering i reprezentacja'),('112c5276','Catering i reprezentacja'),('21506d00','Catering i reprezentacja'),('c17589a6','Catering i reprezentacja'),('c9499f3f','Catering i reprezentacja'),('2a4e9f32','Catering i reprezentacja'),('9b6cda53','Catering i reprezentacja'),('c7e88b8a','Catering i reprezentacja'),('abcc62fa','Catering i reprezentacja'),
 ('a0b539e2','Materiały biurowe'),('8d3aca48','Licencje i oprogramowanie')) v(id8, cat)
where w.company_id = 'company-1780866281244-9rl38j7c5' and left(w.id::text, 8) = v.id8 and w.category = 'Biuro i inne';
