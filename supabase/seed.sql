-- Élégans Events seed
-- This file intentionally contains no demo clients, bookings, staff, or sample financial records.

SET search_path = public;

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
  'United States · Luxury Events',
  'USD',
  'America/New_York',
  'support@elegansevents.com',
  'concierge@elegansevents.com'
)
ON CONFLICT (singleton_key) DO UPDATE SET
  studio_name = EXCLUDED.studio_name,
  studio_version = EXCLUDED.studio_version,
  office_label = EXCLUDED.office_label,
  default_currency = EXCLUDED.default_currency,
  timezone = EXCLUDED.timezone,
  support_email = EXCLUDED.support_email,
  concierge_email = EXCLUDED.concierge_email;
