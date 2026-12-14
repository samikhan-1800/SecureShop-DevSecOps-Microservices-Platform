-- Seed catalogue (data migration). Idempotent: re-running never duplicates.
INSERT INTO "products" ("id", "sku", "name", "description", "price_cents", "category", "stock", "accent", "rating") VALUES
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000001', 'AUD-HAL-01', 'Halcyon ANC Headphones', 'Over-ear wireless headphones with adaptive noise cancelling and a 40-hour battery.', 12900, 'Audio', 42, '#d9482b', 4.7),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000002', 'AUD-PEB-01', 'Pebble Bluetooth Speaker', 'Palm-sized, splash-proof speaker with a surprisingly warm low end.', 5900, 'Audio', 120, '#e0a526', 4.4),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000003', 'AUD-DRF-01', 'Driftwood Turntable', 'Belt-drive turntable with a built-in phono stage and walnut plinth.', 21900, 'Audio', 15, '#8a5a3c', 4.6),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000004', 'WEA-TID-01', 'Tidal Fitness Band', 'Slim activity tracker with heart-rate, sleep and swim tracking.', 6900, 'Wearables', 80, '#1f6b57', 4.3),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000005', 'WEA-ORB-01', 'Orbit Smartwatch', 'Always-on display, GPS and a week of battery in a brushed steel case.', 18900, 'Wearables', 33, '#2b4c7e', 4.5),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000006', 'HOM-EMB-01', 'Ember Temperature Mug', 'Holds your coffee at exactly the temperature you like it.', 4900, 'Home', 64, '#c2410c', 4.2),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000007', 'HOM-HRT-01', 'Hearth Pour-Over Kit', 'Ceramic dripper, glass carafe and a gooseneck kettle for slow mornings.', 3400, 'Home', 90, '#92400e', 4.5),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000008', 'WRK-LUM-01', 'Lumen Desk Lamp', 'Dimmable LED lamp with adjustable colour temperature and USB-C charging.', 7900, 'Workspace', 55, '#f2c14e', 4.8),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000009', 'WRK-GRV-01', 'Grove Standing Mat', 'Contoured anti-fatigue mat for standing desks.', 3900, 'Workspace', 70, '#4d7c0f', 4.1),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000010', 'WRK-KEY-01', 'Keystone Mechanical Keyboard', 'Hot-swappable 75% keyboard with gasket mount and PBT keycaps.', 11900, 'Workspace', 28, '#3f3d56', 4.9),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000011', 'OUT-SUM-01', 'Summit Trail Backpack', '28-litre pack with a ventilated back panel and rain cover.', 8900, 'Outdoor', 40, '#0f766e', 4.6),
  ('0b8e4f1a-6c2d-4e9b-8f3a-000000000012', 'OUT-CAN-01', 'Canopy Ultralight Tent', 'Two-person, three-season tent that packs down to 1.4 kg.', 24900, 'Outdoor', 12, '#65a30d', 4.4)
ON CONFLICT ("sku") DO NOTHING;
