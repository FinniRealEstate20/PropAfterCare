-- Demo-/Pilot-Seed: Makler Thomas Kühn + drei Käufer (entspricht src/lib/mockData.ts).
-- Idempotent: mehrfaches Ausführen ist unschädlich.
insert into brokers (slug, name, company, city, email, phone, google_review_url)
values ('thomas-k', 'Thomas Kühn', 'Kühn Immobilien Paderborn', 'Paderborn',
        'thomas@kuehn-immobilien-pb.de', '+49 5251 12345678',
        'https://g.page/r/kuehn-immobilien-paderborn/review')
on conflict (slug) do nothing;

insert into buyers (slug, broker_id, name, email, property_type, city, address, old_address, move_in_date)
select v.slug, b.id, v.name, v.email, v.pt::property_type, 'Paderborn', v.address, v.old_address, v.move_in::date
  from brokers b,
       (values
         ('julia-m',  'Julia',  'julia.m@example.de',  'ownUse',             'Hauptstraße 42, 33102 Paderborn-Schloß Neuhaus', 'Bahnhofstraße 12, 33102 Paderborn',      '2026-08-15'),
         ('lukas-b',  'Lukas',  'lukas.b@example.de',  'investment-self',    'Westernmauer 16, 33098 Paderborn-Stadtmitte',    'Frankfurter Weg 30, 33102 Paderborn',    '2026-09-01'),
         ('sabine-r', 'Sabine', 'sabine.r@example.de', 'investment-managed', 'Riemekestraße 88, 33106 Paderborn',              'Detmolder Straße 240, 33100 Paderborn',  '2026-07-15')
       ) as v(slug, name, email, pt, address, old_address, move_in)
 where b.slug = 'thomas-k'
on conflict (slug) do nothing;
