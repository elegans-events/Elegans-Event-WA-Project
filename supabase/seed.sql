-- Élégans Events Comprehensive Idempotent Seed Data (50+ realistic records matching UI design)
-- Compatible with remote Supabase Cloud SQL Editor & `supabase db reset`

SET search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- 1. Studio Settings
-- ---------------------------------------------------------------------------
INSERT INTO public.studio_settings (
  singleton_key,
  studio_name,
  studio_version,
  office_label,
  default_currency,
  timezone,
  support_email,
  concierge_email
)
VALUES (
  true,
  'Élégans Events',
  'v2.4',
  'Karachi · Luxury Events',
  'PKR',
  'Asia/Karachi',
  'support@elegansevents.pk',
  'concierge@elegansevents.pk'
)
ON CONFLICT (singleton_key) DO UPDATE SET
  studio_name = EXCLUDED.studio_name,
  studio_version = EXCLUDED.studio_version,
  office_label = EXCLUDED.office_label,
  default_currency = EXCLUDED.default_currency,
  timezone = EXCLUDED.timezone,
  support_email = EXCLUDED.support_email,
  concierge_email = EXCLUDED.concierge_email;

-- ---------------------------------------------------------------------------
-- 2. Auth Users & Staff Profiles (6 Studio Accounts)
-- Password for seeded active accounts: ElegansSeed#2026
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at,
  confirmation_token,
  recovery_token,
  email_change_token_new,
  email_change
)
VALUES
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'ayesha@elegansevents.pk', extensions.crypt('ElegansSeed#2026', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Ayesha Khan"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'sana@elegansevents.pk', extensions.crypt('ElegansSeed#2026', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Sana Ahmed"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'bilal@elegansevents.pk', extensions.crypt('ElegansSeed#2026', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Bilal Sheikh"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'hamza@elegansevents.pk', extensions.crypt('ElegansSeed#2026', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Hamza Tariq"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'mahnoor@elegansevents.pk', extensions.crypt('ElegansSeed#2026', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Mahnoor Raza"}', now(), now(), '', '', '', '')
ON CONFLICT (id) DO NOTHING;

INSERT INTO auth.identities (
  id,
  user_id,
  identity_data,
  provider,
  provider_id,
  last_sign_in_at,
  created_at,
  updated_at
)
SELECT
  u.id,
  u.id,
  jsonb_build_object('sub', u.id::text, 'email', u.email),
  'email',
  u.id::text,
  now(),
  now(),
  now()
FROM auth.users u
WHERE u.id IN (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000004',
  '00000000-0000-4000-8000-000000000005'
)
ON CONFLICT DO NOTHING;

INSERT INTO public.staff_profiles (
  id,
  staff_code,
  email,
  full_name,
  specialty_title,
  phone,
  role_tier,
  status,
  must_change_password,
  notify_booking_updates,
  notify_payment_alerts,
  notify_task_reminders
)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'STF-001', 'ayesha@elegansevents.pk', 'Ayesha Khan', 'Founder & Business Owner', '+92 300 8214490', 'admin', 'active', false, true, true, true),
  ('00000000-0000-4000-8000-000000000002', 'STF-002', 'sana@elegansevents.pk', 'Sana Ahmed', 'Senior Event Coordinator', '+92 321 4401928', 'coordinator', 'active', false, true, false, true),
  ('00000000-0000-4000-8000-000000000003', 'STF-003', 'bilal@elegansevents.pk', 'Bilal Sheikh', 'Floral & Decor Coordinator', '+92 333 2198840', 'coordinator', 'active', false, true, false, true),
  ('00000000-0000-4000-8000-000000000004', 'STF-004', 'hamza@elegansevents.pk', 'Hamza Tariq', 'Operations Director', '+92 301 9920112', 'admin', 'active', false, true, true, true),
  ('00000000-0000-4000-8000-000000000005', 'STF-005', 'mahnoor@elegansevents.pk', 'Mahnoor Raza', 'Hospitality & Guest Lead', '+92 345 8817204', 'coordinator', 'active', false, true, false, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.staff_roles (staff_id, role_id, assigned_by)
SELECT sp.id, r.id, '00000000-0000-4000-8000-000000000001'
FROM public.staff_profiles sp
JOIN public.roles r ON r.slug = sp.role_tier::text
WHERE sp.id IN (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000004',
  '00000000-0000-4000-8000-000000000005'
)
ON CONFLICT DO NOTHING;

INSERT INTO public.staff_invitations (
  id,
  email,
  full_name,
  specialty_title,
  role_tier,
  token_hash,
  invited_by,
  expires_at
)
VALUES (
  '00000000-0000-4000-8050-000000000006',
  'daniyal@elegansevents.pk',
  'Daniyal Mir',
  'Production & Lighting Coordinator',
  'coordinator',
  'seed_stf_006_pending_invite_sha256_placeholder_hash_value_000001',
  '00000000-0000-4000-8000-000000000001',
  now() + interval '7 days'
)
ON CONFLICT (token_hash) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Clients (10 Accounts)
-- ---------------------------------------------------------------------------
INSERT INTO public.clients (
  id, client_code, full_name, email, phone, address, area, notes, is_vip, created_by
)
VALUES
  ('00000000-0000-4000-8100-000000000001', 'CL-1001', 'Zainab & Tariq Mahmood', 'zainab.mahmood@example.pk', '+92 300 2219081', 'Plot 14-B, Khayaban-e-Muhafiz', 'DHA Phase 6', 'Prefers champagne florals and candlelit dining.', true, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8100-000000000002', 'CL-1002', 'Hina & Farhan Qureshi', 'hina.qureshi@example.pk', '+92 321 5510923', 'Block 4, Clifton Road', 'Clifton', 'Two-night wedding + valima production.', true, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8100-000000000003', 'CL-1003', 'Habib Metro Corp Events', 'events@habibcorp.example.pk', '+92 21 35882100', 'I.I. Chundrigar Road Tower', 'Clifton', 'Corporate annual gala and awards dinner.', true, '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8100-000000000004', 'CL-1004', 'Amna Raza', 'amna.raza@example.pk', '+92 333 7718290', 'Street 8, Bath Island', 'Bath Island', 'Intimate terrace mehndi setup.', false, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8100-000000000005', 'CL-1005', 'Saad & Mariam Javed', 'saad.javed@example.pk', '+92 302 6641120', 'KDA Scheme 1', 'Gulshan', 'Outdoor pavilion nikah reception.', false, '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8100-000000000006', 'CL-1006', 'Nadia Siddiqui', 'nadia.siddiqui@example.pk', '+92 345 1129088', 'Khayaban-e-Ittehad Lane 3', 'DHA Phase 8', '50th milestone anniversary dinner.', true, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8100-000000000007', 'CL-1007', 'Indus Philanthropy Foundation', 'gala@indusfoundation.example.org', '+92 21 35664910', 'Shahrah-e-Faisal Complex', 'PECHS', 'Charity fundraising auction evening.', true, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8100-000000000008', 'CL-1008', 'Omar & Sara Abbasi', 'omar.abbasi@example.pk', '+92 300 9182734', 'Block 2, Clifton Marine', 'Clifton', 'Seaside sunset ceremony with acoustics.', false, '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8100-000000000009', 'CL-1009', 'Zoya Lakhani', 'zoya.lakhani@example.pk', '+92 322 4901182', 'Gulistan-e-Jauhar Block 12', 'Gulshan', 'Bridal shower garden tea.', false, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8100-000000000010', 'CL-1010', 'Crescent Ventures Global', 'summit@crescentventures.example.com', '+44 20 7946 0821', 'One Canada Square', 'DHA Phase 6', 'Executive leadership retreat billed in USD.', true, '00000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Enquiries (8 Records)
-- ---------------------------------------------------------------------------
INSERT INTO public.enquiries (
  id, enquiry_code, source, client_id, contact_name, contact_email, contact_phone,
  event_type, preferred_event_date, is_date_tbd, event_information, relevant_notes,
  status, assigned_coordinator_id, created_by
)
VALUES
  ('00000000-0000-4000-8200-000000000001', 'ENQ-2026-419', 'public_web', '00000000-0000-4000-8100-000000000001', 'Zainab & Tariq Mahmood', 'zainab.mahmood@example.pk', '+92 300 2219081', 'Luxury Wedding', CURRENT_DATE + 14, false, '450-guest baraat & nikah reception at Mohatta Lawns.', 'VIP family', 'confirmed', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8200-000000000002', 'ENQ-2026-420', 'internal_portal', '00000000-0000-4000-8100-000000000002', 'Hina & Farhan Qureshi', 'hina.qureshi@example.pk', '+92 321 5510923', 'Valima Reception', CURRENT_DATE + 21, false, '380-guest formal valima with mirrored walkway.', 'Needs custom stage', 'ready_for_setup', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8200-000000000003', 'ENQ-2026-421', 'internal_portal', '00000000-0000-4000-8100-000000000003', 'Habib Metro Corp Events', 'events@habibcorp.example.pk', '+92 21 35882100', 'Corporate Gala', CURRENT_DATE + 30, false, 'Annual excellence awards gala for 300 executives.', 'Full AV + LED wall', 'in_progress', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8200-000000000004', 'ENQ-2026-422', 'public_web', '00000000-0000-4000-8100-000000000004', 'Amna Raza', 'amna.raza@example.pk', '+92 333 7718290', 'Mehndi Evening', CURRENT_DATE + 45, false, 'Marigold canopy and dhol stage for 200 guests.', NULL, 'awaiting_deposit', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8200-000000000005', 'ENQ-2026-423', 'internal_portal', '00000000-0000-4000-8100-000000000010', 'Crescent Ventures Global', 'summit@crescentventures.example.com', '+44 20 7946 0821', 'Executive Summit', CURRENT_DATE + 55, false, 'International investor summit in Karachi.', 'USD billing', 'confirmed', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8200-000000000006', 'ENQ-2026-424', 'public_web', NULL, 'Sadia & Kamran Noor', 'sadia.noor@example.pk', '+92 300 5588123', 'Nikah Ceremony', CURRENT_DATE + 75, false, 'Looking for minimalist white orchid floral mandap.', 'Public website lead', 'new_enquiry', '00000000-0000-4000-8000-000000000002', NULL),
  ('00000000-0000-4000-8200-000000000007', 'ENQ-2026-425', 'public_web', NULL, 'Rohan & Meera Kapoor', 'rohan.kapoor@example.com', '+92 331 9928371', 'Milestone Birthday', NULL, true, '50th birthday black-tie dinner, date flexible next quarter.', 'Follow up this week', 'awaiting_response', NULL, NULL),
  ('00000000-0000-4000-8200-000000000008', 'ENQ-2026-426', 'internal_portal', '00000000-0000-4000-8100-000000000006', 'Nadia Siddiqui', 'nadia.siddiqui@example.pk', '+92 345 1129088', 'Anniversary Gala', CURRENT_DATE + 65, false, 'Proposal sent for pearl & gold ballroom decor.', NULL, 'proposal_sent', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 5. Bookings (8 Records spanning active, completed, refunded, and archived stages)
-- ---------------------------------------------------------------------------
INSERT INTO public.bookings (
  id, booking_code, reference_id, contract_code, enquiry_id, client_id, assigned_coordinator_id,
  title, event_type, booking_package, event_date, venue, area, estimated_guests,
  catering_partner, floor_lead_summary, setup_details, notes, readiness_checklist,
  status, currency, agreed_amount, payment_term, balance_due_date, created_by
)
VALUES
  ('00000000-0000-4000-8300-000000000001', 'BK-2026-084', 'ELG-084-2026', 'CNT-2026-084', '00000000-0000-4000-8200-000000000001', '00000000-0000-4000-8100-000000000001', '00000000-0000-4000-8000-000000000002', 'Mahmood Royal Nikah & Baraat', 'Luxury Wedding', 'Imperial Floral & Production', CURRENT_DATE + 14, 'Mohatta Palace Lawns', 'Clifton', 450, 'Pearl Continental Catering', 'Sana Ahmed', 'Dual floral arches and 40 crystal chandeliers.', 'High-priority bridal entrance cue.', '[{"id":"chk-1","label":"Confirm generator backup","done":true},{"id":"chk-2","label":"Sign venue floorplan","done":true}]'::jsonb, 'confirmed', 'PKR', 2500000.00, '50% deposit, 50% T-7 days', CURRENT_DATE + 7, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8300-000000000002', 'BK-2026-085', 'ELG-085-2026', 'CNT-2026-085', '00000000-0000-4000-8200-000000000002', '00000000-0000-4000-8100-000000000002', '00000000-0000-4000-8000-000000000002', 'Qureshi Grand Valima', 'Valima Reception', 'Signature Mirror Pavilion', CURRENT_DATE + 21, 'Beach Luxury Grand Marquee', 'Clifton', 380, 'LalQila Fine Dining', 'Sana Ahmed', 'Mirrored catwalk stage with suspended roses.', 'Lighting rehearsal at 14:00 PKT.', '[{"id":"chk-3","label":"Inspect mirrored panels","done":false}]'::jsonb, 'ready_for_setup', 'PKR', 1800000.00, '50% deposit on signing', CURRENT_DATE + 10, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8300-000000000003', 'BK-2026-086', 'ELG-086-2026', 'CNT-2026-086', '00000000-0000-4000-8200-000000000003', '00000000-0000-4000-8100-000000000003', '00000000-0000-4000-8000-000000000003', 'Habib Corporate Excellence Gala', 'Corporate Gala', 'Corporate Bespoke AV', CURRENT_DATE + 30, 'Movenpick Ballroom', 'Clifton', 300, 'Movenpick Banquet', 'Bilal Sheikh', '16x9m curved LED backdrop and stage podium.', 'Audio tech check 3h prior.', '[]'::jsonb, 'in_progress', 'PKR', 1400000.00, 'Net 15 Corporate', CURRENT_DATE + 15, '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8300-000000000004', 'BK-2026-087', 'ELG-087-2026', NULL, '00000000-0000-4000-8200-000000000004', '00000000-0000-4000-8100-000000000004', '00000000-0000-4000-8000-000000000003', 'Amna Raza Terrace Mehndi', 'Mehndi Evening', 'Heritage Marigold', CURRENT_DATE + 45, 'Creek Club Lawn', 'DHA Phase 8', 200, 'Zaytoon Catering', 'Bilal Sheikh', 'Marigold tassels and brass lanterns.', 'Awaiting bank deposit clearance.', '[]'::jsonb, 'awaiting_deposit', 'PKR', 950000.00, '40% deposit due', CURRENT_DATE + 5, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8300-000000000005', 'BK-2026-088', 'ELG-088-2026', 'CNT-2026-088', '00000000-0000-4000-8200-000000000005', '00000000-0000-4000-8100-000000000010', '00000000-0000-4000-8000-000000000002', 'Crescent Global Investor Summit', 'Executive Summit', 'Global Summit USD', CURRENT_DATE + 55, 'Pearl Continental Grand Hall', 'Clifton', 180, 'PC Executive Kitchen', 'Sana Ahmed', 'Press room + keynote staging.', 'USD denominated multi-currency booking.', '[]'::jsonb, 'confirmed', 'USD', 28000.00, '50% upfront USD wire', CURRENT_DATE + 20, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8300-000000000006', 'BK-2026-089', 'ELG-089-2026', 'CNT-2026-089', NULL, '00000000-0000-4000-8100-000000000007', '00000000-0000-4000-8000-000000000005', 'Indus Philanthropy Autumn Gala', 'Fundraiser Gala', 'Prestige Auction Setup', CURRENT_DATE - 20, 'Avari Towers Ballroom', 'PECHS', 320, 'Avari Catering', 'Mahnoor Raza', 'Completed charity dinner.', 'Settled in full.', '[]'::jsonb, 'completed', 'PKR', 1600000.00, 'Paid in full', CURRENT_DATE - 25, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8300-000000000007', 'BK-2026-090', 'ELG-090-2026', NULL, NULL, '00000000-0000-4000-8100-000000000008', '00000000-0000-4000-8000-000000000003', 'Abbasi Seaside Acoustic Ceremony', 'Nikah Ceremony', 'Coastal Pavilion', CURRENT_DATE - 10, 'French Beach Villa', 'Clifton', 120, 'Private Chef', 'Bilal Sheikh', 'Cancelled by client; partial refund issued.', 'Refund settled.', '[]'::jsonb, 'refunded', 'PKR', 800000.00, 'Cancelled', CURRENT_DATE - 15, '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8300-000000000008', 'BK-2026-091', 'ELG-091-2026', NULL, NULL, '00000000-0000-4000-8100-000000000009', '00000000-0000-4000-8000-000000000002', 'Lakhani Garden Bridal High Tea', 'Bridal Shower', 'Garden Botanical', CURRENT_DATE - 45, 'Lakhani Residence', 'Gulshan', 85, 'Del Frio Catering', 'Sana Ahmed', 'Archived seasonal record.', 'Demonstrates P63 restricted archive link.', '[]'::jsonb, 'archived', 'PKR', 550000.00, 'Settled & Archived', CURRENT_DATE - 50, '00000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

UPDATE public.enquiries SET converted_booking_id = '00000000-0000-4000-8300-000000000001' WHERE id = '00000000-0000-4000-8200-000000000001' AND converted_booking_id IS NULL;
UPDATE public.enquiries SET converted_booking_id = '00000000-0000-4000-8300-000000000002' WHERE id = '00000000-0000-4000-8200-000000000002' AND converted_booking_id IS NULL;
UPDATE public.enquiries SET converted_booking_id = '00000000-0000-4000-8300-000000000003' WHERE id = '00000000-0000-4000-8200-000000000003' AND converted_booking_id IS NULL;
UPDATE public.enquiries SET converted_booking_id = '00000000-0000-4000-8300-000000000004' WHERE id = '00000000-0000-4000-8200-000000000004' AND converted_booking_id IS NULL;
UPDATE public.enquiries SET converted_booking_id = '00000000-0000-4000-8300-000000000005' WHERE id = '00000000-0000-4000-8200-000000000005' AND converted_booking_id IS NULL;

-- ---------------------------------------------------------------------------
-- 6. Events (8 Production Events) + Non-Overlapping Staff Assignments
-- ---------------------------------------------------------------------------
INSERT INTO public.events (
  id, event_code, booking_id, client_id, title, event_type, event_date,
  start_time, end_time, teardown_time, venue, area, guest_count, vip_count,
  description, status, created_by
)
VALUES
  ('00000000-0000-4000-8400-000000000001', 'EVT-2026-084', '00000000-0000-4000-8300-000000000001', '00000000-0000-4000-8100-000000000001', 'Mahmood Bridal Mehndi Night', 'Mehndi', CURRENT_DATE + 13, (CURRENT_DATE + 13 + time '18:00') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 13 + time '23:30') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 14 + time '02:00') AT TIME ZONE 'Asia/Karachi', 'Mohatta Courtyard', 'Clifton', 280, 24, 'Vibrant marigold & candlelit courtyard evening.', 'confirmed', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8400-000000000002', 'EVT-2026-085', '00000000-0000-4000-8300-000000000001', '00000000-0000-4000-8100-000000000001', 'Mahmood Grand Nikah & Baraat', 'Luxury Wedding', CURRENT_DATE + 14, (CURRENT_DATE + 14 + time '19:00') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 14 + time '23:59') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 15 + time '02:30') AT TIME ZONE 'Asia/Karachi', 'Mohatta Palace Lawns', 'Clifton', 450, 40, 'Main wedding production with string quartet.', 'confirmed', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8400-000000000003', 'EVT-2026-086', '00000000-0000-4000-8300-000000000002', '00000000-0000-4000-8100-000000000002', 'Qureshi Signature Valima', 'Valima Reception', CURRENT_DATE + 21, (CURRENT_DATE + 21 + time '19:30') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 21 + time '23:59') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 22 + time '02:00') AT TIME ZONE 'Asia/Karachi', 'Beach Luxury Grand Marquee', 'Clifton', 380, 30, 'Mirrored walkway & white orchid florals.', 'confirmed', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8400-000000000004', 'EVT-2026-087', '00000000-0000-4000-8300-000000000003', '00000000-0000-4000-8100-000000000003', 'Habib Corporate Awards Dinner', 'Corporate Gala', CURRENT_DATE + 30, (CURRENT_DATE + 30 + time '18:00') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 30 + time '22:30') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 31 + time '00:30') AT TIME ZONE 'Asia/Karachi', 'Movenpick Ballroom', 'Clifton', 300, 35, 'Annual corporate awards night.', 'in_progress', '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8400-000000000005', 'EVT-2026-088', '00000000-0000-4000-8300-000000000004', '00000000-0000-4000-8100-000000000004', 'Amna Raza Creek Mehndi', 'Mehndi Evening', CURRENT_DATE + 45, (CURRENT_DATE + 45 + time '18:30') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 45 + time '23:00') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 46 + time '01:00') AT TIME ZONE 'Asia/Karachi', 'Creek Club Lawn', 'DHA Phase 8', 200, 12, 'Terrace dhol setup.', 'in_planning', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8400-000000000006', 'EVT-2026-089', '00000000-0000-4000-8300-000000000005', '00000000-0000-4000-8100-000000000010', 'Crescent Ventures Day 1 Keynote', 'Executive Summit', CURRENT_DATE + 55, (CURRENT_DATE + 55 + time '09:00') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 55 + time '17:30') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 55 + time '19:30') AT TIME ZONE 'Asia/Karachi', 'Pearl Continental Grand Hall', 'Clifton', 180, 28, 'Keynote & investor roundtable.', 'confirmed', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8400-000000000007', 'EVT-2026-090', '00000000-0000-4000-8300-000000000005', '00000000-0000-4000-8100-000000000010', 'Crescent Ventures Gala Dinner', 'Corporate Gala', CURRENT_DATE + 56, (CURRENT_DATE + 56 + time '19:00') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 56 + time '23:00') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE + 57 + time '01:00') AT TIME ZONE 'Asia/Karachi', 'Pearl Continental Rooftop', 'Clifton', 140, 28, 'Closing gala dinner.', 'in_planning', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8400-000000000008', 'EVT-2026-091', '00000000-0000-4000-8300-000000000006', '00000000-0000-4000-8100-000000000007', 'Indus Philanthropy Autumn Auction', 'Fundraiser Gala', CURRENT_DATE - 20, (CURRENT_DATE - 20 + time '19:00') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE - 20 + time '23:30') AT TIME ZONE 'Asia/Karachi', (CURRENT_DATE - 19 + time '01:00') AT TIME ZONE 'Asia/Karachi', 'Avari Towers Ballroom', 'PECHS', 320, 45, 'Successful charity gala auction.', 'completed', '00000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.staff_assignments (
  id, event_id, staff_id, assignment_role, access_tier, shift_start, shift_end, check_in_status, assigned_by
)
SELECT
  gen_random_uuid(),
  e.id,
  a.staff_id,
  a.assignment_role,
  a.access_tier::public.assignment_access_tier,
  e.start_time,
  e.end_time,
  CASE WHEN e.status = 'completed' THEN 'completed' ELSE 'scheduled' END,
  '00000000-0000-4000-8000-000000000001'
FROM public.events e
JOIN (
  VALUES
    ('EVT-2026-084', '00000000-0000-4000-8000-000000000002'::uuid, 'Event Director', 'assigned_lead'),
    ('EVT-2026-085', '00000000-0000-4000-8000-000000000002'::uuid, 'Lead Producer', 'assigned_lead'),
    ('EVT-2026-085', '00000000-0000-4000-8000-000000000003'::uuid, 'Floral Director', 'co_lead'),
    ('EVT-2026-086', '00000000-0000-4000-8000-000000000002'::uuid, 'Lead Coordinator', 'assigned_lead'),
    ('EVT-2026-087', '00000000-0000-4000-8000-000000000003'::uuid, 'Stage & AV Lead', 'assigned_lead'),
    ('EVT-2026-088', '00000000-0000-4000-8000-000000000003'::uuid, 'Lead Coordinator', 'assigned_lead'),
    ('EVT-2026-089', '00000000-0000-4000-8000-000000000002'::uuid, 'Summit Lead', 'assigned_lead'),
    ('EVT-2026-089', '00000000-0000-4000-8000-000000000005'::uuid, 'VIP Hospitality', 'support'),
    ('EVT-2026-090', '00000000-0000-4000-8000-000000000005'::uuid, 'Gala Host Lead', 'assigned_lead'),
    ('EVT-2026-091', '00000000-0000-4000-8000-000000000005'::uuid, 'Lead Coordinator', 'assigned_lead')
) AS a(event_code, staff_id, assignment_role, access_tier)
  ON a.event_code = e.event_code
ON CONFLICT (event_id, staff_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 7. Vendors (6 Partners) & Event Vendor Links
-- ---------------------------------------------------------------------------
INSERT INTO public.vendors (
  id, vendor_code, business_name, contact_person, phone, email, service_category, address, specialties, status, created_by
)
VALUES
  ('00000000-0000-4000-8500-000000000001', 'VND-2026-014', 'LalQila Hospitality & Banquets', 'Tariq Mansoor', '+92 300 2233445', 'banquets@lalqila.example.pk', 'catering_food', 'Shahrah-e-Faisal, Karachi', 'Mughlai & live buffet stations', 'active', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8500-000000000002', 'VND-2026-015', 'Blooms & Co Atelier', 'Mehwish Ali', '+92 321 9988771', 'studio@bloomsatelier.example.pk', 'floral_decor', 'Clifton Block 5, Karachi', 'Imported Phalaenopsis orchids & bespoke arches', 'active', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8500-000000000003', 'VND-2026-016', 'Lumina Stage & Sound', 'Fawad Qadri', '+92 333 4455662', 'ops@luminasound.example.pk', 'lighting_sound', 'DHA Phase 2 Extension', 'Line-array audio, DMX uplighting, LED walls', 'active', '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8500-000000000004', 'VND-2026-017', 'Noor Cinema Studios', 'Arsalan Haq', '+92 345 7788990', 'bookings@noorcinema.example.pk', 'photography_video', 'Zamzama Boulevard, DHA Phase 5', 'Editorial films & drone coverage', 'active', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8500-000000000005', 'VND-2026-018', 'Grand Marquee Engineering', 'Salman Chughtai', '+92 301 3344559', 'dispatch@grandmarquee.example.pk', 'venue_marquee', 'Korangi Industrial Park', 'Glass-roof marquees & climate HVAC', 'active', '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8500-000000000006', 'VND-2026-019', 'Karachi Valet & Concierge', 'Asadullah Baig', '+92 300 6677881', 'dispatch@karachivalet.example.pk', 'other', 'Bath Island, Karachi', 'VIP protocol & valet fleet', 'active', '00000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.event_vendors (event_id, vendor_id, status, notes, linked_by)
SELECT e.id, v.id, l.status::public.event_vendor_status, l.notes, '00000000-0000-4000-8000-000000000001'
FROM (
  VALUES
    ('EVT-2026-084', 'VND-2026-015', 'confirmed', 'Marigold canopy approved'),
    ('EVT-2026-085', 'VND-2026-015', 'confirmed', 'White rose & chandelier rigging'),
    ('EVT-2026-085', 'VND-2026-016', 'confirmed', 'Warm amber chandeliers and stage wash'),
    ('EVT-2026-085', 'VND-2026-014', 'confirmed', '450-plate VIP banquet'),
    ('EVT-2026-085', 'VND-2026-017', 'confirmed', '3 cinema crews'),
    ('EVT-2026-086', 'VND-2026-018', 'confirmed', 'Glass marquee booked'),
    ('EVT-2026-087', 'VND-2026-016', 'confirmed', 'LED curved backdrop'),
    ('EVT-2026-089', 'VND-2026-016', 'pending_quote', 'Investor keynote audio rig')
) AS l(event_code, vendor_code, status, notes)
JOIN public.events e ON e.event_code = l.event_code
JOIN public.vendors v ON v.vendor_code = l.vendor_code
ON CONFLICT (event_id, vendor_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 8. Immutable Manual Payments (12 Records)
-- ---------------------------------------------------------------------------
INSERT INTO public.payments (
  id, payment_code, receipt_code, booking_id, event_id, client_id,
  payment_type, currency, amount, payment_date, payment_method, reference_number, notes, recorded_by
)
VALUES
  ('00000000-0000-4000-8600-000000000001', 'PAY-2041', 'RCP-901', '00000000-0000-4000-8300-000000000001', '00000000-0000-4000-8400-000000000002', '00000000-0000-4000-8100-000000000001', 'deposit', 'PKR', 1250000.00, CURRENT_DATE - 30, 'bank_transfer', 'HBL-88401', '50% contract deposit', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8600-000000000002', 'PAY-2042', 'RCP-902', '00000000-0000-4000-8300-000000000001', '00000000-0000-4000-8400-000000000002', '00000000-0000-4000-8100-000000000001', 'additional_payment', 'PKR', 500000.00, CURRENT_DATE - 10, 'online_deposit', 'IBFT-99210', 'Floral upgrade installment', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8600-000000000003', 'PAY-2043', 'RCP-903', '00000000-0000-4000-8300-000000000002', '00000000-0000-4000-8400-000000000003', '00000000-0000-4000-8100-000000000002', 'deposit', 'PKR', 900000.00, CURRENT_DATE - 24, 'cheque', 'MCB-CHQ-712', 'Cleared Valima deposit', '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8600-000000000004', 'PAY-2044', 'RCP-904', '00000000-0000-4000-8300-000000000002', '00000000-0000-4000-8400-000000000003', '00000000-0000-4000-8100-000000000002', 'additional_payment', 'PKR', 450000.00, CURRENT_DATE - 6, 'bank_transfer', 'MCB-IBFT-815', 'Second tranche', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8600-000000000005', 'PAY-2045', 'RCP-905', '00000000-0000-4000-8300-000000000003', '00000000-0000-4000-8400-000000000004', '00000000-0000-4000-8100-000000000003', 'deposit', 'PKR', 700000.00, CURRENT_DATE - 18, 'bank_transfer', 'HMBL-CORP-11', 'Corporate PO 50%', '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8600-000000000006', 'PAY-2046', 'RCP-906', '00000000-0000-4000-8300-000000000003', '00000000-0000-4000-8400-000000000004', '00000000-0000-4000-8100-000000000003', 'additional_payment', 'PKR', 350000.00, CURRENT_DATE - 4, 'online_deposit', 'HMBL-CORP-29', 'AV stage milestone', '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8600-000000000007', 'PAY-2047', 'RCP-907', '00000000-0000-4000-8300-000000000005', '00000000-0000-4000-8400-000000000006', '00000000-0000-4000-8100-000000000010', 'deposit', 'USD', 14000.00, CURRENT_DATE - 14, 'bank_transfer', 'SWIFT-CRES-01', '50% international wire', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8600-000000000008', 'PAY-2048', 'RCP-908', '00000000-0000-4000-8300-000000000006', '00000000-0000-4000-8400-000000000008', '00000000-0000-4000-8100-000000000007', 'deposit', 'PKR', 800000.00, CURRENT_DATE - 40, 'bank_transfer', 'UBL-INDUS-01', 'Foundation initial deposit', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8600-000000000009', 'PAY-2049', 'RCP-909', '00000000-0000-4000-8300-000000000006', '00000000-0000-4000-8400-000000000008', '00000000-0000-4000-8100-000000000007', 'additional_payment', 'PKR', 800000.00, CURRENT_DATE - 22, 'cheque', 'UBL-INDUS-02', 'Final settlement', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8600-000000000010', 'PAY-2050', 'RCP-910', '00000000-0000-4000-8300-000000000007', NULL, '00000000-0000-4000-8100-000000000008', 'deposit', 'PKR', 400000.00, CURRENT_DATE - 35, 'cash', 'CASH-041', 'Retainer deposit', '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8600-000000000011', 'PAY-2051', 'RCP-911', '00000000-0000-4000-8300-000000000007', NULL, '00000000-0000-4000-8100-000000000008', 'refund', 'PKR', 300000.00, CURRENT_DATE - 12, 'bank_transfer', 'REF-ABB-01', 'Agreed cancellation refund', '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8600-000000000012', 'PAY-2052', 'RCP-912', '00000000-0000-4000-8300-000000000008', NULL, '00000000-0000-4000-8100-000000000009', 'deposit', 'PKR', 550000.00, CURRENT_DATE - 55, 'online_deposit', 'LAK-FULL-01', 'Full settlement prior to archival', '00000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 9. Tasks (12 Operational Tasks)
-- ---------------------------------------------------------------------------
INSERT INTO public.tasks (
  id, task_code, event_id, assigned_to, assigned_by, title, description,
  checklist, due_at, priority, status, completed_at
)
VALUES
  ('00000000-0000-4000-8700-000000000001', 'TSK-1042', '00000000-0000-4000-8400-000000000002', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Finalize bridal floral arch dimensions', 'Verify arch span and ceiling rigging weight with Blooms Atelier.', '[{"id":"tc-1","label":"Confirm 28ft span","done":true},{"id":"tc-2","label":"Sign rigging memo","done":false}]'::jsonb, now() - interval '12 hours', 'high', 'in_progress', NULL),
  ('00000000-0000-4000-8700-000000000002', 'TSK-1043', '00000000-0000-4000-8400-000000000002', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Approve table centerpiece mockups', 'Review gold candelabra height with client.', '[]'::jsonb, now() + interval '18 hours', 'high', 'pending', NULL),
  ('00000000-0000-4000-8700-000000000003', 'TSK-1044', '00000000-0000-4000-8400-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Coordinate dhol and folk performers', 'Confirm arrival window and green room hospitality.', '[]'::jsonb, now() + interval '36 hours', 'medium', 'pending', NULL),
  ('00000000-0000-4000-8700-000000000004', 'TSK-1045', '00000000-0000-4000-8400-000000000003', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000004', 'Confirm mirrored catwalk safety edging', 'Inspect chamfered glass edges at Beach Luxury marquee.', '[]'::jsonb, now() + interval '5 days', 'high', 'pending', NULL),
  ('00000000-0000-4000-8700-000000000005', 'TSK-1046', '00000000-0000-4000-8400-000000000004', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004', 'Lock keynote LED wall resolution specs', 'Send 16:9 slide template to Habib Corp.', '[]'::jsonb, now() - interval '6 hours', 'high', 'pending', NULL),
  ('00000000-0000-4000-8700-000000000006', 'TSK-1047', '00000000-0000-4000-8400-000000000004', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004', 'Test wireless lapel microphones', 'Check interference on ballroom UHF channels.', '[]'::jsonb, now() + interval '2 days', 'medium', 'in_progress', NULL),
  ('00000000-0000-4000-8700-000000000007', 'TSK-1048', '00000000-0000-4000-8400-000000000005', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'Confirm Creek Club turf protection mats', 'Coordinate flooring drop-off before marquee build.', '[]'::jsonb, now() + interval '10 days', 'low', 'pending', NULL),
  ('00000000-0000-4000-8700-000000000008', 'TSK-1049', '00000000-0000-4000-8400-000000000006', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'Prepare VIP airport transfer schedule', 'Coordinate chauffeur pickups for 28 keynote speakers.', '[]'::jsonb, now() + interval '14 days', 'high', 'pending', NULL),
  ('00000000-0000-4000-8700-000000000009', 'TSK-1050', '00000000-0000-4000-8400-000000000007', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'Approve halal fine-dining tasting menu', 'Sign off dietary allergen labels for rooftop gala.', '[]'::jsonb, now() + interval '20 days', 'medium', 'in_progress', NULL),
  ('00000000-0000-4000-8700-000000000010', 'TSK-1051', '00000000-0000-4000-8400-000000000008', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'Collect post-event auction pledge sheets', 'Deliver signed sheets to finance lead.', '[]'::jsonb, now() - interval '18 days', 'high', 'completed', now() - interval '19 days'),
  ('00000000-0000-4000-8700-000000000011', 'TSK-1052', '00000000-0000-4000-8400-000000000002', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Sign Mohatta Lawns heritage clearance', 'Received stamped venue NOC.', '[]'::jsonb, now() - interval '5 days', 'high', 'completed', now() - interval '6 days'),
  ('00000000-0000-4000-8700-000000000012', 'TSK-1053', '00000000-0000-4000-8400-000000000006', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Confirm simultaneous translation booths', 'Verify 2 Arabic/English interpreter headsets.', '[]'::jsonb, now() + interval '12 days', 'medium', 'pending', NULL)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 10. Notifications (10 Records, including 1 Archived Booking Notification for P63)
-- ---------------------------------------------------------------------------
INSERT INTO public.notifications (
  id, recipient_id, actor_id, category, title, body, target_type, target_id, target_code, is_read
)
VALUES
  ('00000000-0000-4000-8800-000000000001', '00000000-0000-4000-8000-000000000001', NULL, 'new_enquiry', 'New Website Enquiry: ENQ-2026-424', 'Sadia & Kamran Noor enquired about Nikah Ceremony.', 'enquiry', '00000000-0000-4000-8200-000000000006', 'ENQ-2026-424', false),
  ('00000000-0000-4000-8800-000000000002', '00000000-0000-4000-8000-000000000001', NULL, 'new_enquiry', 'New Website Enquiry: ENQ-2026-425', 'Rohan & Meera Kapoor enquired about Milestone Birthday.', 'enquiry', '00000000-0000-4000-8200-000000000007', 'ENQ-2026-425', false),
  ('00000000-0000-4000-8800-000000000003', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', 'payment_recorded', 'Payment Logged: PAY-2045', 'PKR 700000.00 recorded on BK-2026-086.', 'payment', '00000000-0000-4000-8600-000000000005', 'PAY-2045', false),
  ('00000000-0000-4000-8800-000000000004', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'task_assigned', 'New Task Assigned: TSK-1042', 'Finalize bridal floral arch dimensions under Mahmood Grand Nikah & Baraat.', 'task', '00000000-0000-4000-8700-000000000001', 'TSK-1042', false),
  ('00000000-0000-4000-8800-000000000005', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'event_updated', 'Assigned to Event: Mahmood Grand Nikah & Baraat', 'You were assigned as Lead Producer on EVT-2026-085.', 'event', '00000000-0000-4000-8400-000000000002', 'EVT-2026-085', false),
  ('00000000-0000-4000-8800-000000000006', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'booking_status_changed', 'Booking Archived: BK-2026-091', 'Lakhani Garden Bridal High Tea moved to archive.', 'booking', '00000000-0000-4000-8300-000000000008', 'BK-2026-091', false),
  ('00000000-0000-4000-8800-000000000007', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004', 'task_assigned', 'New Task Assigned: TSK-1046', 'Lock keynote LED wall resolution specs.', 'task', '00000000-0000-4000-8700-000000000005', 'TSK-1046', false),
  ('00000000-0000-4000-8800-000000000008', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004', 'booking_updated', 'Booking Assigned: BK-2026-086', 'Assigned Habib Corporate Excellence Gala.', 'booking', '00000000-0000-4000-8300-000000000003', 'BK-2026-086', true),
  ('00000000-0000-4000-8800-000000000009', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'task_assigned', 'New Task Assigned: TSK-1049', 'Prepare VIP airport transfer schedule.', 'task', '00000000-0000-4000-8700-000000000008', 'TSK-1049', false),
  ('00000000-0000-4000-8800-000000000010', '00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'staff_invited', 'Invite Pending: Daniyal Mir', 'STF-006 invitation email dispatched.', 'staff', NULL, 'STF-006', true)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 11. Public Curated Portfolio Gallery (6 Items)
-- ---------------------------------------------------------------------------
INSERT INTO public.gallery_items (
  id, title, location_label, category, sub_tag, storage_path, is_featured, is_published, display_order, created_by
)
VALUES
  ('00000000-0000-4000-8900-000000000001', 'Candlelit Mohatta Nikah Pavilion', 'Karachi · Clifton', 'weddings', 'Imperial Floral', 'gallery/weddings/mohatta-nikah.jpg', true, true, 1, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8900-000000000002', 'Mirrored Orchid Valima Runway', 'Karachi · Beach Luxury', 'weddings', 'Mirror Stage', 'gallery/weddings/mirrored-valima.jpg', true, true, 2, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8900-000000000003', 'Habib Executive Awards Stage', 'Karachi · Movenpick', 'corporate', 'Keynote & AV', 'gallery/corporate/habib-gala.jpg', true, true, 3, '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8900-000000000004', 'Indus Autumn Philanthropy Ball', 'Karachi · Avari Towers', 'fundraisers', 'Black-Tie Auction', 'gallery/fundraisers/indus-gala.jpg', false, true, 4, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8900-000000000005', 'Pearl & Gold 50th Anniversary', 'Karachi · DHA Phase 8', 'anniversaries', 'Private Estate', 'gallery/anniversaries/pearl-anniversary.jpg', false, true, 5, '00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8900-000000000006', 'Marigold Heritage Mehndi Tent', 'Karachi · Creek Club', 'occasions', 'Heritage Canopy', 'gallery/occasions/marigold-mehndi.jpg', false, true, 6, '00000000-0000-4000-8000-000000000004')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 12. Advance Sequences Past Seeded Human-Readable Codes
-- ---------------------------------------------------------------------------
SELECT setval('public.seq_staff_code', GREATEST(100, (SELECT nextval('public.seq_staff_code'))));
SELECT setval('public.seq_client_code', GREATEST(1020, (SELECT nextval('public.seq_client_code'))));
SELECT setval('public.seq_enquiry_code', GREATEST(430, (SELECT nextval('public.seq_enquiry_code'))));
SELECT setval('public.seq_booking_code', GREATEST(100, (SELECT nextval('public.seq_booking_code'))));
SELECT setval('public.seq_event_code', GREATEST(100, (SELECT nextval('public.seq_event_code'))));
SELECT setval('public.seq_vendor_code', GREATEST(100, (SELECT nextval('public.seq_vendor_code'))));
SELECT setval('public.seq_payment_code', GREATEST(2100, (SELECT nextval('public.seq_payment_code'))));
SELECT setval('public.seq_receipt_code', GREATEST(950, (SELECT nextval('public.seq_receipt_code'))));
SELECT setval('public.seq_task_code', GREATEST(1100, (SELECT nextval('public.seq_task_code'))));
SELECT setval('public.seq_export_code', GREATEST(110, (SELECT nextval('public.seq_export_code'))));
