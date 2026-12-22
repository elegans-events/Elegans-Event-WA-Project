-- Phase 1 / Baseline RBAC Roles, Permissions & Default Studio Settings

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
ON CONFLICT (singleton_key) DO NOTHING;

INSERT INTO public.roles (slug, name, role_tier, description)
VALUES
  (
    'admin',
    'Administrator / Business Owner',
    'admin',
    'Full access to studio financials, payments, staff management, settings, clients, bookings, events, vendors, and tasks.'
  ),
  (
    'coordinator',
    'Staff / Event Coordinator',
    'coordinator',
    'Operational access to assigned events, authorized clients and bookings, personal tasks, calendar, and notifications.'
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.permissions (key, description)
VALUES
  ('*', 'Full wildcard administrative access'),
  ('client:read_scoped', 'View client profiles within assigned coordination scope'),
  ('client:create', 'Create new client profiles'),
  ('client:update_all', 'Edit all client contact fields'),
  ('client:update_notes', 'Edit coordination notes on authorized clients'),
  ('client:delete', 'Soft-delete client profiles'),
  ('enquiry:read_scoped', 'View assigned enquiries'),
  ('enquiry:create', 'Create internal client enquiries'),
  ('enquiry:convert', 'Convert enquiries into contracted bookings'),
  ('booking:read_scoped', 'View authorized bookings'),
  ('booking:update_all', 'Modify booking pricing, dates, and admin lifecycle statuses'),
  ('booking:update_notes', 'Add coordination notes and update readiness checklist on authorized bookings'),
  ('booking:update_setup_status', 'Advance authorized bookings to Ready for Event Setup or In Progress'),
  ('event:read_scoped', 'View assigned events and coordinator workspace'),
  ('event:create', 'Create new events and assign staff/vendors'),
  ('event:update_permitted', 'Update permitted operational details on assigned events'),
  ('event:assign_staff', 'Assign or remove staff members on events'),
  ('vendor:read_scoped', 'View vendor contacts linked to assigned events'),
  ('vendor:manage', 'Create, update, and link vendors'),
  ('payment:read_ledger', 'View full manual payments ledger and receipts'),
  ('payment:read_summary', 'View deposit status & percentage summary on authorized bookings/clients without raw ledger access'),
  ('payment:record', 'Record manual deposits, additional payments, and refunds'),
  ('task:read_own', 'View tasks assigned to self'),
  ('task:manage_all', 'Create, edit, reassign, and delete tasks across all staff'),
  ('task:update_own_status', 'Update status and progress notes on tasks assigned to self'),
  ('staff:manage', 'Create, invite, suspend, and manage staff roles'),
  ('studio:settings_manage', 'Update studio currency, timezone, and global configuration'),
  ('export:create', 'Generate CSV and PDF exports')
ON CONFLICT (key) DO NOTHING;

-- Bind Admin role -> '*'
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.key = '*'
WHERE r.slug = 'admin'
ON CONFLICT DO NOTHING;

-- Bind Coordinator role -> default scoped permissions (excluding raw financial ledger & admin controls)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.key IN (
  'client:read_scoped',
  'client:update_notes',
  'enquiry:read_scoped',
  'booking:read_scoped',
  'booking:update_notes',
  'booking:update_setup_status',
  'event:read_scoped',
  'event:update_permitted',
  'vendor:read_scoped',
  'task:read_own',
  'task:update_own_status'
)
WHERE r.slug = 'coordinator'
ON CONFLICT DO NOTHING;
