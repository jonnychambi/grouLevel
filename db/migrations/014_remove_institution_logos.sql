-- Se retiran los logos de instituciones descargados automáticamente (vuelven los monogramas de color).
-- Solo se limpian los servidos desde /logos/; un logo cargado a mano (URL propia) se conserva.
update institutions set logo_url = null, raw = jsonb_set(raw, '{logo}', 'null'::jsonb)
where raw->>'logo' like '/logos/%';

update catalog_versions cv set data = jsonb_set(cv.data, '{institutions}', (
  select coalesce(jsonb_agg(case when i->>'logo' like '/logos/%' then jsonb_set(i, '{logo}', 'null'::jsonb) else i end order by ord), '[]'::jsonb)
  from jsonb_array_elements(cv.data->'institutions') with ordinality as t(i, ord)))
where cv.is_current and cv.data is not null and jsonb_typeof(cv.data->'institutions') = 'array';

drop table if exists institution_logos;
