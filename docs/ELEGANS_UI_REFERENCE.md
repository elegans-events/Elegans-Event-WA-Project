# Élégans Events — Complete UI & Visual Specification (Figma PDF Reference)

> **Source Document:** `Elegans Event Web Application (1).pdf` (87 pages exported from Figma)  
> **Companion Architecture Plan:** `Elegans_Event_Backend_Architecture_Plan.docx` (Unified Next.js 16 App Router + Supabase Option 1)  
> **Purpose:** Permanent visual, structural, and data-contract reference converting every screen in the Figma design PDF into an actionable specification for backend & frontend alignment.

---

## 1. High-Level Application Architecture (4 Tracks, 87 PDF Pages)

The 87-page Figma PDF export is organized into **3 canvas track headers**, **28 page-title banners**, and **56 full desktop UI artboards (`1440px` wide)**:

| Track | Figma Banner | Scope | PDF Pages | UI Screen Count |
| :--- | :--- | :--- | :--- | :---: |
| **1. Public Website** | `public website` (`P01`) | Marketing site, service showcases, event gallery, and public client enquiry submission | `P04–P10`, `P13–P19` | **7** |
| **2. Shared Auth Portal** | `Login page` (`P11`) | Portal sign-in, forgot password, password reset, and expired-link state | `P20–P22` | **3** |
| **3. Business Owner Desktop** | `Business Owne Desktop` (`P02`) | Full studio administration by Ayesha Khan (`Administrator / Business Owner`) across 11 sidebar modules + Notifications | `P23–P24`, `P29–P30`, `P35–P38`, `P44–P46`, `P51–P54`, `P60`, `P64–P67`, `P71–P74`, `P76–P80`, `P82–P83`, `P85`, `P87` | **32** |
| **4. Staff Management Desktop (Event Coordinator Portal)** | `Staff Management Desktop` (`P03`) | Scoped operational workspace for Event Coordinators (e.g., Sana Ahmed) across 8 permitted modules | `P25`, `P28`, `P31–P32`, `P39–P41`, `P47–P48`, `P55`, `P58–P59`, `P63`, `P70` | **14** |

> **Why the DOCX refers to "8 horizontal workflow rows":** Track 4 (*Staff Management Desktop / Event Coordinator Portal*) contains 8 permitted modules arranged in horizontal Figma rows: **Dashboard, Calendar, Clients, Bookings, Events, My Tasks, Notifications, Settings**. Track 3 (*Business Owner Desktop*) expands this into **11 sidebar modules + Notifications** by adding **Enquiries**, **Vendors**, **Payments**, and **Staff Management**, plus full admin CRUD across Clients, Events, Bookings, and Tasks.

---

## 2. Visual Design System & Layout Grammar

### 2.1 Color Palette & Surface Hierarchy
- **Primary Dark Canvas / Sidebar (`Obsidian Espresso`):** Deep warm plum-black (`#181211` / `#1D1514`) used for the fixed left navigation rail (`~220px` wide), public website dark hero bands, footer, and selected/highlighted calendar cards.
- **Primary Light Canvas (`Warm Alabaster`):** Soft ivory cream (`#FBF8F3` / `#FAF6F0`) used across all portal content backgrounds and alternating public website editorial bands.
- **Elevated Card Surface:** Pure crisp white (`#FFFFFF`) with hairline warm-stone borders (`1px solid #EDE6DF`) and subtle elevation.
- **Primary Brand Accent (`Champagne Rose-Gold`):** Dusty rose-gold / terracotta blush (`#D4A392` / `#C99584`) used for primary buttons (`Create Event`, `Add Client`, `Save Changes`), active pills, metric highlights, and editorial word emphasis (e.g., *"Events designed to be **felt** not just seen"*).
- **Soft Tint Surface (`Blush Cream`):** `#F7EFEA` / `#FAF4EE` used for secondary icon wells, subtle callouts, notes boxes, and active sidebar row backgrounds (with warm border glow).
- **Semantic Status Colors:**
  - **Success / Confirmed / Active / Completed:** Soft mint surface (`#E8F5EE`) + emerald ink (`#1F7A4D`) + green dot indicator.
  - **Warning / In Progress / Awaiting Deposit / Pending Invite:** Soft amber surface (`#FDF4E3`) + ochre/amber ink (`#B7791F`).
  - **Danger / Overdue / Cancelled:** Soft rose surface (`#FCEAEA`) + crimson ink (`#C94A4A`).
  - **Info / New Enquiry:** Soft sky-blue surface (`#EBF4FC`) + slate-blue ink (`#2C6B9E`).
  - **Proposal Sent:** Soft lavender surface (`#F3ECFA`) + muted violet ink (`#6D48A8`).

### 2.2 Typography & Branding
- **Brand Mark:** Custom ornate floral/crown emblem above serif `ÉLÉGANS` + tracked uppercase `EVENTS` (and `ÉLÉGANS EVENTS • EVENT MANAGEMENT STUDIO`).
- **Editorial Headings (Public Website):** Large high-contrast display font pairing crisp off-white/charcoal with italic or rose-gold accent keywords; uppercase micro-eyebrows with wide letter-spacing (`WHAT WE DO`, `COMPANY OVERVIEW`).
- **Portal Typography:** Clean geometric sans-serif (`Inter`/`Plus Jakarta Sans` feel) with bold `24–28px` page titles, `11px` uppercase table headers (`#7A706C`), and tabular numerals for currency and counts.
- **Portal Footer Stamp (Bottom of Sidebar):**
  - Owner Portal: `Élégans Studio v2.4` / `Karachi · Luxury Events`
  - Staff Portal: Green status dot + `Event Coordinator Portal` / `Élégans Studio v2.4` / `Karachi · Luxury Events`

### 2.3 Navigation Chrome (Internal Desktop Portals)
- **Top Utility Bar (Consistent across authenticated screens):**
  - Left: Page Title + inline role/context pill (e.g., `Authorized Records`, `Access Control`, `Manual Records`, `Assigned Tasks`) + 1-line subtitle (or breadcrumb trail like `< Back to Clients` / `Payments / PAY-2041 / Payment Details`).
  - Right: Global search pill (`Search events, clients...`), Notification Bell icon button (with unread dot indicator), and User Profile Pill (Avatar + Name + Role subtitle, e.g., `Ayesha Khan / Business Owner`).
  - Optional top action strip on list/form screens: **Figma Prototype Preview State Switcher** (e.g., `Preview state: Normal | Loading | Error | Empty dashboard | No upcoming events`) and **Quick Record Switcher** (e.g., `Inspect booking: BK-2026-084 | BK-2026-095 | BK-2026-091`).
- **Business Owner Left Sidebar (11 Items):**
  1. `Dashboard`
  2. `Calendar`
  3. `Clients`
  4. `Enquiries`
  5. `Events`
  6. `Bookings`
  7. `Vendors`
  8. `Payments`
  9. `Tasks`
  10. `Staff Management`
  11. `Settings`
  *(Notifications accessed via top-right bell icon -> Notifications / Activity screen `P87`.)*
- **Event Coordinator / Staff Left Sidebar (8 Items):**
  1. `Dashboard`
  2. `Calendar`
  3. `Clients`
  4. `Events`
  5. `Bookings`
  6. `My Tasks` (with numeric unread/pending count badge, e.g., `5`)
  7. `Notifications` (with coral unread dot indicator)
  8. `Settings`

---

## 3. Track 1: Public Website (`P13–P19`)

### 3.1 Shared Public Navigation & Footer
- **Top Floating Navbar:** Left `ÉLÉGANS EVENTS` logo; Center dark pill nav with 7 links (`Home`, `About Us`, `Services`, `Weddings`, `Corporate Events`, `Special Occasions`, `Contact Us`) with rounded active state pill; Right outline pill button `Request a Quote`.
- **Shared CTA Banner:** Rounded dark espresso card (`CONTACT / ENQUIRY` -> *"Let's plan something unforgettable."* + CTA button `CONTACT US ->` + quick contact strip: `+1 (555) 724-8190`, `concierge@elegansevents.com`, `London & New York`).
- **Shared Footer:** Brand blurb + Instagram/Facebook icon buttons; `QUICK LINKS` (`Home`, `About Us`, `Contact Us`); `SERVICES` (`Weddings`, `Corporate Events`, `Special Occasions`); `CONTACT` (`+1 (555) 724-8190`, `concierge@elegansevents.com`, `Mayfair, London | Manhattan, NY`); bottom bar `© 2026 Élégans Events Ltd. All rights reserved.` + `Privacy Policy` + `Terms of Service`.

### 3.2 Public Pages Breakdown
1. **Home (`P13`, `1440×7109`):**
   - **Hero (Dark):** Eyebrow pill `Event Management Studio`; Headline *"Events designed to be **felt** not just seen"*; CTAs `EXPLORE OUR SERVICES ↗` (solid blush pill) & `CONTACT US` (outline); Right collage of arched wedding/dining photos with floating pills (`Weddings`, `Corporate`).
   - **Ticker Strip:** `✦ WEDDINGS ✦ CORPORATE EVENTS ✦ BIRTHDAYS ✦ ENGAGEMENTS ✦ GALAS ✦ CELEBRATIONS`.
   - **About Preview (Light):** Overlapping arched & rounded photo cards (`One-of-a-kind celebrations`); *"We turn **moments** into milestones"*; 3 value pillars (`CONCEPT & DESIGN`, `SEAMLESS EXECUTION`, `TRUSTED PARTNERS`) + `LEARN MORE ->`.
   - **Our Services Grid (Dark):** 6 dark bordered photo cards (`Weddings`, `Corporate Events`, `Special Occasions`, `Décor & Styling`, `Venue & Vendors`, `Event Coordination`), each with circular top-left icon badge and `View details ->` link.
   - **Weddings Feature Card (Dark):** Arched couple photo, 3 checkmarks (`Venue & floral styling`, `Flavors and bespoke design`, `Full day-of coordination`), `EXPLORE WEDDINGS ->`.
   - **Corporate Events Split (Light):** Tag pills (`Conferences`, `Brand Activations`, `Galas`, `Award Ceremonies`), `EXPLORE CORPORATE EVENTS ->`, layered summit/awards photos.
   - **Special Occasions Trio (Dark):** *"Life's milestones **elegantly marked**"*, `CELEBRATE MORE ->`, 3 tall arched cards (`Birthdays`, `Engagements`, `Anniversaries`).
   - **Event Gallery (`OUR WORK`, Light):** 2-row bento grid of 5 tagged showcase photos (`Weddings`, `Corporate`, `Florals`, `Corporate`, `Celebration`).
   - **Footer & Enquiry CTA.**

2. **About Us (`P14`, `1440×6150`):**
   - **Hero (Dark):** 3 staggered tall arched ballroom/gala photos; CTAs `EXPLORE OUR SERVICES ↗` & `CONTACT US`.
   - **Company Overview (Light):** `EVENTS WE MANAGE`, `OUR PURPOSE`, `OUR APPROACH` + dark floating stats bar (`500+ EVENTS DELIVERED`, `15+ YEARS OF EXPERIENCE`, `450+ HAPPY CLIENTS`).
   - **Our Services List (Dark):** 3 wide horizontal dark rows (`Weddings`, `Corporate Events`, `Special Occasions`) with pill photo thumbnails and circular `↗` buttons.
   - **How We Work (`01`–`04`, Light):** 4-step horizontal timeline (`01 Discover`, `02 Design`, `03 Deliver`, `04 Celebrate`) connected by horizontal lines.
   - **Filterable Event Gallery (Dark):** Filter pills (`ALL`, `WEDDINGS`, `CORPORATE`, `OCCASIONS`) over bento grid (`Villa Balbiano Lake Como`, `Mayfair London`, `Provence France`, `The Cotswolds`, `Manhattan NY`, `Hôtel de Crillon Paris`). Notice caption: *"Only the client's actual event photographs appear in this gallery."*

3. **Services (`P15`, `1440×5606`):**
   - **Hero (Dark):** 3 arched gallery cutouts; CTAs `EXPLORE OUR SERVICES ↗`, `REQUEST A QUOTE`, and quick jump pills (`Weddings ->`, `Corporate ->`, `Occasions ->`).
   - **Services Overview (Light):** 3 alternating Z-pattern split blocks (`Weddings`, `Corporate Events`, `Special Occasions`) with arched/rounded image badges, capability pills, and `VIEW DETAILS ->`.
   - **Behind Every Event (Dark):** 3 numbered cards (`1 Décor & Styling`, `2 Venues & Vendors`, `3 Event Coordination`).
   - **Visual Showcase (Light):** 3-column categorized photo stack (`Weddings`, `Corporate Events`, `Special Occasions`).

4. **Weddings (`P16`, `1440×3864`):**
   - Split dark header (`Weddings` + `CONTACT US`), editorial section (`Your wedding beautifully told`, 1–3 numbered items), and `Wedding Gallery` bento showcase + `Plan Your Wedding With Us` CTA.

5. **Corporate Events (`P17`, `1440×4305`):**
   - Split dark hero with floating `ENQUIRE: Plan your corporate event` overlay card and jump pills (`INTRODUCTION`, `GALLERY`, `ENQUIRY`), numbered intro (`1`–`3`), filterable `Corporate Event Gallery` (`ALL`, `CORPORATE EVENTS`, `EVENT SETUP`, `VENUES`).

6. **Special Occasions (`P18`, `1440×5489`):**
   - Hero (`EXPLORE OCCASIONS`), 3-step `Special Occasion Management` (`01 CONCEPT & STYLING`, `02 VENUE & VENDOR SETUP`, `03 ON-SITE COORDINATION`), 5-card `Celebration Categories` dark grid (`Birthdays`, `Anniversaries`, `Fundraisers`, `Galas`, `Themed Parties`) with `ENQUIRE FOR ... ->` links, and `Special Occasions Gallery`.

7. **Contact Us (`P19`, `1440×2582`) — Primary Public Backend Touchpoint:**
   - **Hero (Dark):** `ÉLÉGANS EVENTS • CLIENT CONCIERGE`, CTAs `SUBMIT AN ENQUIRY ↓` and `CALL OUR TEAM`.
   - **Two-Column Contact & Public Event Enquiry Section (Light):**
     - **Left Column (`DIRECT CONTACT DETAILS`):** Clickable cards for `BUSINESS PHONE NUMBER` (`+44 (0) 20 7946 0821`), `EMAIL ADDRESS` (`info@elegansevents.com`), `BUSINESS ADDRESS` (`London, United Kingdom — Serving clients across the UK & destination venues`), and `CONNECT ON SOCIAL MEDIA` (`Instagram`, `Facebook`).
     - **Right Column (`PUBLIC EVENT ENQUIRY — Send Us Your Event Details`, Dark Card):**
       - `FULL NAME *` (text input)
       - `EMAIL ADDRESS *` (email input)
       - `PHONE NUMBER *` (tel input)
       - `EVENT TYPE *` (select dropdown: Weddings, Corporate Events, Special Occasions, etc.)
       - `EVENT DATE (optional)` (`mm/dd/yyyy` date input)
       - `MESSAGE / EVENT DETAILS *` (textarea)
       - `SUBMIT ENQUIRY ✈` button (Blush pill) -> **Backend needs a public, rate-limited `POST` endpoint / Server Action that creates a new `New Enquiry` record and notifies admins!**
   - **Location Information Card:** *"Where We Operate — London, United Kingdom"*.

---

## 4. Track 2: Shared Authentication & Password Recovery (`P20–P22`)

All three auth screens share a **50/50 split layout**: left side dark obsidian gradient with `ÉLÉGANS EVENTS` crest + *"Every event planned with elegance."* + `Business Owner Portal` (or portal label); right side warm alabaster centered form.

1. **Login Page (`P20`, `1440×1024`):**
   - **Fields:** `Email address` (`name@company.com`), `Password` (masked with eye toggle), `Remember me` checkbox, `Forgot password?` link, `Log in` primary blush button.
   - **Footer helper text in Figma:** `Demo: owner@elegansevents.com / Elegans@123`.
2. **Forgot Password (`P21`, `1440×1024`):**
   - **Fields:** `Email address` (`name@company.com`), `Send reset link` button, `<- Back to Login` link, `Need help? Contact support@elegansevents.com`.
3. **Reset Password (`P22`, `1440×1024`):**
   - **Top-right preview pill:** `• PREVIEW EXPIRED LINK` (indicates UI must render an explicit expired/invalid token error state!).
   - **Left eyebrow:** `HAUTE COUTURE EVENT ATELIER`.
   - **Fields:** `New password`, `Confirm new password` (both with visibility toggle).
   - **Live Password Policy Checklist:**
     - `8+ characters`
     - `At least one uppercase letter`
     - `At least one number or special character`
     - `Passwords match`
   - **Actions:** `Update password` button, `<- Back to Login`, footer `SECURED WITH 256-BIT ENCRYPTION`.

---

## 5. Track 3: Business Owner Desktop (`P24–P87`, 32 Screens)

### 5.1 Admin Dashboard (`P24`, `1440×1449`)
- **Header:** *"Welcome back, Ayesha — Here is what is happening across your business today."*
- **Preview State Bar:** `Normal | Loading | Error | Empty dashboard | No upcoming events`.
- **6 KPI Metric Cards (2×3 grid):**
  1. `Total Clients` (`128`, `+6 this month`)
  2. `Total Enquiries` (`42`, `9 awaiting reply`)
  3. `Upcoming Events` (`17`, `Next 30 days`)
  4. `Confirmed Bookings` (`23`, `4 this week`)
  5. `Pending Payments` (`$ 1,240,000`, `11 payments due`)
  6. `Outstanding Balances` (`$ 3,860,000`, `From 14 clients`)
- **Upcoming Events & Schedules Table (2/3 width) + `View all`:**
  - Columns: `EVENT`, `DATE & TIME`, `VENUE`, `STATUS` (`Confirmed`, `In planning`, `Awaiting deposit`).
- **Recent Activity Feed (1/3 width):**
  - Chronological events: client added, booking status changed, event updated, new enquiry received, payment recorded (`Rs 250,000`).
- **Tasks Requiring Attention Table (Full width) + `View all`:**
  - Columns: `TASK`, `ASSIGNED STAFF`, `DUE DATE`, `PRIORITY` (`High`, `Medium`, `Low`), `STATUS` (`In progress`, `Not started`, `Overdue`).

### 5.2 Calendar Module (Business Owner: `P29`, `P30`)
- **Weekly Calendar (`P29`, `1440×1226`):**
  - Top bar: `Dec 14 – Dec 20, 2026`, `Week 51 · Scheduled Events & Operational Tasks`, `Today` button, `< 14 Dec – 20 Dec >` navigator, Legend (`Events`, `Tasks`).
  - 7-day grid (`SUN`–`SAT`) × Time Slots (`09:00 AM`, `11:00 AM`, `02:00 PM`, `06:30 PM`, `08:00 PM`). Task cards show assignee + status (`In Progress`, `Pending`, `Overdue`); Event cards show time + venue + status (`In Planning`, `Confirmed` with dark obsidian highlight card).
  - Bottom summary panels: `Scheduled Events Information` (`2 Events This Week`) and `Weekly Task Deadlines` (`3 Deadlines`).
- **Daily Calendar (`P30`, `1440×1030`):**
  - Top bar: `Saturday, 19 December 2026`, `1 Scheduled Event · 2 Scheduled Tasks`, `Today`, `< Previous Day | 19 Dec 2026 | Next Day >`.
  - Left 2/3 (`Daily Schedule Timeline`): Hourly rows (`09:00 AM`, `12:00 PM`, `04:00 PM`, `06:30 PM`, `09:00 PM`) showing tasks with Assignee, Due time, Priority pill (`Medium`, `High`), and selected Event block in dark obsidian (`Walima – Siddiqui Family`, `06:30 PM – 11:30 PM`, `Confirmed`). Empty slots say *"No events or tasks scheduled in this slot"*.
  - Right 1/3 Inspector Cards:
    - `Event Details Preview` (`SELECTED` badge, dark obsidian card: Event Name, Status, Start Time, End Time, Venue, `Open Event Details` button).
    - `Task Details Preview` (`SELECTED` badge: Task Title, Assigned Staff, Due Time/Date, Priority, `Open Task Details` button).

### 5.3 Clients Module (Business Owner: `P35–P38`)
- **Clients Directory (`P35`, `1440×1676`):**
  - Top CTA: `+ Add Client`. Preview states: `Normal | Loading | Error | Empty dashboard | No upcoming events`.
  - 3 KPI Cards: `Total Clients` (`128`), `Active Booking Clients` (`23`), `Repeat / VIP Clients` (`19`).
  - Filter Bar: Search (`Search by client name, email, or phone...`), Field scope dropdown (`All Fields`), Booking filter (`Bookings: All Clients`), Area filter (`All Area...`), Reset button.
  - Table (`Client Directory`, badge `8 clients`, `Sorted by Recently Added`):
    - Columns: `CLIENT NAME` (avatar + name + latest linked event/status), `EMAIL ADDRESS`, `PHONE NUMBER`, `ADDRESS`, `RELATED BOOKINGS` pill (`2 Book...`, `0 Book...`).
    - Pagination footer: `Showing 1–8 of 8 clients` + `Previous | 1 | 2 | Next`.
- **Add New Client (`P36`, `1440×1024`):**
  - Preview states: `Default form | Validation errors | Error message | Success message`.
  - Form (`Client Information`, `New Record` pill): `Full Name`, `Email Address`, `Phone Number`, `Address`, `Notes (Optional)` (0/400 char counter). Actions: `Cancel`, `Save Client`.
  - Right Sidebar: `LIVE RECORD PREVIEW` (`Draft` pill updating live with inputs) + `Connected Module Linking` explainer (`Enquiries`, `Events`, `Bookings & Payments`).
- **Edit Client (`P37`, `1440×1024`):**
  - Record switcher pill: `Editing record: Raza & Hina | Nexa Group | Siddiqui Family`.
  - Pre-filled form identical to Add Client + audit footer (`Last updated on 18 Nov 2026 by Ayesha Khan`) + `Cancel`, `✓ Save Changes`.
  - Right Sidebar: `CLIENT RECORD SUMMARY` (`Synced` green badge, `Client Since`, `Client Notes`) + `Linked Bookings` (`2 bookings` auto-synced list).
- **Client Profile / Details (`P38`, `1440×1878`):** *(Note: Figma title header says `Edit Client #CL-1001 Active Client`, content is Client Profile/Detail View with `Viewing profile:` switcher + `Linked Pipeline: Enquiry -> Booking -> Event -> Payments`)*
  - `CLIENT INFORMATION` card: Full Name, Email, Phone, Address, Client Notes, `Client Since`, `Update Contact Info` link.
  - `FINANCIAL OVERVIEW — Payment Information` (`View Full Payment Breakdown >`): 3 KPI cards (`Agreed Amount $1,850,000`, `Total Paid $1,250,000` 67.5%, `Outstanding Balance $600,000` due date).
  - `Payment History` table (`3 transactions`): `Receipt ID` (`RCP-771`), `Linked Booking`, `Payment Date`, `Method`, `Amount Paid`, `Action` (`View Receipt`).
  - `Related Enquiries` (`LEAD ORIGIN`, `2 enquiries`): Enquiry ID, date, description, related booking, booking status.
  - `Related Bookings` (`CONTRACTED RECORDS`, `2 bookings`): Booking Name / Ref, Event Type, Booking Status, `Open Booking` button.
  - `Related Events` (`EXECUTION SCHEDULE`, `2 scheduled events`): Event Name + Event ID + Guest Count, Event Date, Venue, Linked Booking, Event Status, `OpenEvent` button.

### 5.4 Enquiries & Bookings Module (Business Owner: `P44–P46`, `P60`)
- **Enquiries & Bookings Register (`P44`, `1440×1468`):**
  - Top CTA: `+ Create Enquiry`.
  - **8-Stage Lifecycle Filter Tabs:** `All (8)`, `New Enquiry`, `Awaiting Response`, `Proposal Sent`, `Awaiting Deposit`, `Confirmed`, `In Progress`, `Completed`, `Cancelled`.
  - 4 KPI Cards: `Total Enquiries & Bookings` (`8`), `Open Enquiries & Proposals` (`3`), `Confirmed & Active Bookings` (`2`), `Awaiting Deposit` (`1`).
  - Filter Bar: Search (`client name, email, or phone...`), `All Fields`, `Bookings: All Clients`, `All Area...`, Reset.
  - Table: `Client Name` (avatar + name + `BK-...` or `ENQ-...` + title), `Event Type`, `Enquiry Booking Date`, `Event Date` (or `Date TBD`), `Booking Status` pill, `Actions` (`View Details`, `Edit Booking`). Pagination (`Previous | 1 | 2 | Next`).
- **Create Enquiry (`P45`, `1440×1296`):**
  - Card 1 (`Select Existing Client`): Dropdown `Select Existing Client *` (`Raza & Hina (CL-1001)`) -> expands read-only Client Info summary card (`Client Name`, `Phone Number`, `Email Address`, `Address`).
  - Card 2 (`Event & Enquiry Details`): `Event Type` select, `Event Date (where applicable)` + `Not applicable / TBD` checkbox, `Event Information` textarea, `Relevant Notes` (0/400), `Initial Booking Lifecycle Status` dropdown (defaults to `New Enquiry`). Actions: `Cancel`, `✓ Save Enquiry`.
  - Right Sidebar: `LINKED RECORD PREVIEW` (`New Enquiry` pill) + `Booking Lifecycle Stages` reference card listing all 8 statuses.
- **Booking / Enquiry Details (`P46`, `1440×1548` — `BK-2026-084`):**
  - Header: `BK-2026-084`, Title (`Mehndi Night – Raza & Hina`), `Confirmed` pill, Linked Client (`#CL-1001`), Event Date, `Edit Booking` CTA, and quick-inspect pill bar (`BK-2026-084 | BK-2026-095 | BK-2026-091`).
  - 3 Financial Summary Cards: `Agreed Amount` (`$750,000`), `Deposit Information` (`$500,000 Paid`), `Outstanding Balance` (`$250,000`).
  - Left Column:
    - `Linked Client Details` (`View Client Profile` link).
    - `Event Schedule & Scope` (`From ENQ-408` badge: `Event Type`, `Event Date`, `Venue`, `EVENT DETAILS`).
    - `Relevant Notes & Booking Information` (`+ Add Note to Log`: `Relevant Notes`, `BOOKING INFORMATION`).
  - Right Column:
    - `BOOKING STATUS — Manage Progress Stage`: `Current Status`, `Available Status Options` dropdown, `Update Note (Optional)`, `Update Status` button.
    - `ACTIVITY / HISTORY — Booking Timeline` (`4 entries`): Chronological audit trail showing `Payment installment recorded`, `Status changed to Confirmed`, `Status changed to Proposal Sent`, `Booking created from enquiry ENQ-408` with actor & timestamp.
- **Edit Booking (`P60`, `1440×1365` — `Bookings / #BK-2026-084 / Edit Booking`):**
  - Top right: `<- Back to Booking Details`.
  - `Booking Form`: `LINKED CLIENT` select, `EVENT TYPE` select, `EVENT DATE` datepicker, `BOOKING STATUS` select, `Venue / Location`, `Event Timing` (`7:00 PM - 12:30 AM`), `Estimated Guests`, `Booking & Setup Details` textarea, `NOTES` textarea. Footer: `Last updated by Ayesha Khan · Today at 1:15 PM`, `Cancel`, `✓ Save Changes`.
  - Right Sidebar: `BOOKING RECORD` live summary card, `Package Valuation` (`$850,000`, `Advance Paid: $500,000`, `Balance: $350,000`), `BOOKING ACTIVITY LOG`.

### 5.5 Events Module (Business Owner: `P51–P54`)
- **Events Directory (`P51`, `1440×1244`):**
  - Top CTA: `+ Create Event`. Breadcrumb: `Section 5 / Events Overview`.
  - 4 KPI Cards: `Total Events` (`6`), `Confirmed` (`3`), `In Planning` (`2`), `Completed` (`1`).
  - Search & Filters: `Search by Event Name`, `Search by Client`, `Filter by Event Type` (`All Event Types`), `Filter by Date`, `Reset Filters`.
  - Table (`All Business Events`): `EVENT NAME` (title + `EVT-101`), `CLIENT NAME`, `EVENT TYPE`, `EVENT DATE`, `VENUE`, `EVENT STATUS` (`Confirmed`, `In planning`, `Completed`), `ACTIONS` (`View Event`, `Edit Event`).
- **Create Event (`P52`, `1440×1839`):**
  - Sticky/top bar: `Event Creation Wizard · All linked data will sync automatically`, `Cancel`, `✓ Save Event` (and bottom `Cancel & Return`, `Save & Link Event`).
  - `Event Information` (`Required Fields`): `Event Name`, `Event Type`, `Linked Client` select, `Linked Booking` select (`BK-2026-089 (Confirmed - $12,500)`), `Event Date`, `Start Time`, `End Time`, `Guest Count`, `Venue / Location`, `Event Description & Requirements`.
  - `Staff Assignment` (`Lead & Co-ordinators`): Dropdown `Select Staff Members to Add` + `+ Add` button -> `ASSIGNED STAFF LIST` (avatar, name, role title, trash remove icon).
  - `Related Vendors` (`External Partners`): Dropdown `Select & Link Vendor` + `Link` button -> `LINKED VENDOR PARTNERS` (name, service category, vendor event status pill: `Confirmed`, `Pending Quote`).
  - `Related Tasks Information` (`Default milestone tasks created for this event type` + `+ Add Custom Task` button): Editable table with `TASK DESCRIPTION`, `ASSIGNEE`, `DUE DATE`, `PRIORITY` (`High`, `Medium`, `Low`), `×` remove action.
  - `Related Payment Information` (`Auto-linked from Booking BK-2026-089`): Read-only/linked summary cards (`TOTAL AGREED AMOUNT $12,500`, `ADVANCE DEPOSIT RECEIVED $4,000`, `REMAINING BALANCE $8,500`), `Payment Term / Schedule` (`30% Advance, 70% Post Event`), `Balance Due Date`, `Invoice Status` (`Partial Deposit Collected`).
- **Edit Event (`P53`, `1440×1889`):**
  - Header: `Edit Event EV-2026-089`, `Editing Event Details Last updated: 19 Nov 2026, 04:15 PM`, `Confirmed Event` green badge.
  - Same sections pre-filled, with `Staff Assignment` (`2 Assigned Members`, `Update Staff Assignment` dropdown + `Assign Staff` button, showing status tags like `Active On-Site`, `Logistics Lead`), `Related Tasks` (`+ Add Task`, includes `STATUS`), `Related Vendors` (`+ Link Vendor`), and `PAYMENT INFORMATION SUMMARY` (`TOTAL CONTRACT VALUE`, `RECEIVED AMOUNT`, `OUTSTANDING BALANCE`).
- **Event Overview (`P54`, `1440×1660`):**
  - Header: `EV-2026-089`, `Confirmed Event`, `Walima`, Title, Date, `Print Details` button, `Edit Event` button.
  - Left 2/3: `Event Information` (`Start Time`, `End Time`, `Guest Count`, `Venue & Address`, `Event Description & Requirements`), `Related Tasks` (`3 Active Tasks`), `Related Vendors` (`2 Partners` with phone/email/status), `Payment Information & Records` (3 totals + itemized `PAYMENT RECORDS` showing paid receipts `#REC-2026-041` and upcoming pending invoices `#INV-2026-089`).
  - Right 1/3: `Client Information` (`Open Client Profile` button), `Booking Information` (`BK-2026-089` + `Confirmed`), `Assigned Staff` (`2 Members`).

### 5.6 Vendors Module (Business Owner: `P64–P67`)
- **Vendor Directory (`P64`, `1440×1024`):**
  - Top bar: `Vendor Directory`, `Showing 5 registered event vendors`, `Reset`, `+ Add Vendor`. *(Note: Figma subtitle mistakenly repeats Calendar copy.)*
  - Filters: `Search Vendor Name`, `Search Contact Person`, `Filter by Service Category` (`All Service Categories`).
  - Table: `VENDOR / BUSINESS NAME`, `CONTACT PERSON`, `PHONE NUMBER`, `EMAIL`, `SERVICE CATEGORY` color-coded outline pill (`Catering & Food`, `Floral & Decor`, `Lighting & Sound`, `Photography & Video`, `Venue & Marquee`), `ADDRESS`, `View` button.
- **Vendor Details (`P65`, `1440×1177`):**
  - Header card: Category pill (`Catering & Food`), Status pill (`Active Partner`), Business Name (`Royal Caterers`), `Vendor ID: VND-2026-014 · Preferred Banquet & Wedding Caterer`, `Edit Vendor` button.
  - Left column: `Contact Information` (Contact Person, Phone Number, Email, Address — *Figma duplicates Contact Person field visually*), `Service Information` (`Service Category`, `Specialties`).
  - Right column: `Vendor-related Notes` (editable textarea + `Save Notes` button), `Associated Events` (`2 Associated Events`) with `Associate Vendor with an Event` dropdown + `Associate Event` button + linked event cards (`View Event`).
- **Add Vendor (`P66`, `1440×1024`):**
  - Form (`Vendor Information`, `Required Fields`): `Vendor / Business Name`, `Contact Person *`, `Phone Number`, `Email`, `Service Category` select, `Address`, `Notes`. Actions: `Cancel`, `Save Vendor`.
- **Edit Vendor (`P67`, `1440×1225`):**
  - Pre-filled form (`Editing record VND-2026-014`) + `Cancel`, `Save Changes`.
  - Bottom panel: `Linked Records Reflection Preview` (`Open Vendor Directory`) showing live preview of Directory Entry & Associated Events (`2 LINKED`).

### 5.7 Payments Module (Business Owner: `P71–P74`)
> **Note:** Payments are explicitly marked `Manual Records` / `MANUAL LEDGER` — no online payment gateway checkout is shown in the UI; the Business Owner records deposits and milestone installments manually.
- **Payments Overview (`P71`, `1440×1303`):**
  - 3 KPI Cards: `Total Agreed Amount` (`$124,500` across 23 confirmed event bookings), `Total Amount Paid` (`$85,900`, `69% of total contract value`), `Outstanding Balance` (`$38,600`, `From 14 clients · 11 payments due`).
  - `Payment information breakdown` card (`69% Collected · 31% Pending` progress bar): 3 inner cards — `Deposits` (`$52,300 Received`), `Additional Payments` (`$33,600 Received`), `Pending Balances` (`$38,600 Awaiting`).
  - `Recent payment records` table with segmented toggle (`All Records | Deposits | Additional Payments`): `CLIENT NAME` (+ payment type sublabel), `EVENT NAME`, `AMOUNT`, `PAYMENT DATE`, `PAYMENT METHOD` pill (`Bank Transfer`, `Cheque`, `Cash`, `Online Deposit`). Footer: `Currency: United States Dollar (USD / $)`.
- **Payment Records Ledger (`P72`, `1440×1024`):**
  - Header: `Payments / Payment Records MANUAL LEDGER` + `+ Record Payment` button.
  - Filters: `Search by Client`, `Search by Event`, `Filter by Payment Date`, `Filter by Payment Method` (`All Methods`), `Reset all filters`.
  - Ledger table (`Filtered Total: $28,000` pill): `CLIENT NAME` (with ID `PAY-2041`), `EVENT NAME`, `PAYMENT AMOUNT`, `PAYMENT DATE`, `PAYMENT METHOD`, `NOTES`.
- **Payment Details (`P73`, `1440×1024`):**
  - Record switcher: `Inspect record: PAY-2041 · Raza & Hina | PAY-2040 · Siddiqui Family | PAY-2039 · Nexa Group`.
  - Summary banner: `PAY-2041`, `Additional Payment`, `Bank Transfer`, `$2,500 Paid on 23 Nov 2026`, `< Back to Payments`, `Edit Payment Record` button.
  - Left (`Payment Details` — `Manual Entry` pill): `AMOUNT`, `PAYMENT DATE`, `PAYMENT METHOD` (`Ref: TRF-88412`), `NOTES`, footer `Recorded by Ayesha Khan (Business Owner) · Last updated on 23 Nov 2026`.
  - Right: `Client Information` (`Client ID CLT-108`, Contact), `Event Information` (`EVT-304`, Venue, Event Date).
- **Record Payment (`P74`, `1440×1024`):**
  - `Step 1 — Client / Event Selection`: `Select Client` dropdown, `Select Relevant Event` dropdown -> auto-populates inline summary (`Event Package Agreed: $22,000`, `Paid So Far: $11,500`, `Remaining Balance: $10,500`).
  - `Step 2 — Payment Information`: `Payment Type` segmented control (`Deposit` | `Additional Payment`), `Amount ($)`, `Payment Date`, `Payment Method` dropdown (`Bank Transfer`, etc.), `Notes`. Actions: `Cancel`, `✓ Save Payment`.
  - Right Sidebar: `System Balance Summary (USD)` live preview (`Total Paid`, `Outstanding Balance`) + `Payment history` (`4 entries` recent list).

### 5.8 Tasks Module (Business Owner: `P76–P80`)
- **Tasks Overview (`P76`, `1440×1367`):**
  - Top CTA: `+ Create Task`.
  - 5 KPI Cards: `TOTAL TASKS` (`10`), `PENDING TASKS` (`3`), `IN PROGRESS TASKS` (`2`), `COMPLETED TASKS` (`3`), `OVERDUE TASKS` (`2`).
  - 3 Categorized Action Tables: `Overdue Tasks` (`2 Overdue`), `Tasks Due Soon` (`3 Due Soon` — within 48h), `Upcoming Tasks` (`5 Upcoming`). Columns: `TASK TITLE`, `ASSIGNED STAFF`, `DUE DATE`, `PRIORITY`, `STATUS`, `DETAILS` (`Open Task` button).
- **Task List (`P77`, `1440×1206`):**
  - Top actions: `Reset`, `+ Create Task`.
  - Quick filter chips: `All Tasks 8`, `Overdue 2`, `Due Soon 4`, `Completed 2`.
  - Search & Dropdowns: `SEARCH BY TASK TITLE`, `ASSIGNED STAFF` (`All Staff`), `STATUS` (`All Statuses`), `PRIORITY` (`All Priorities`), `Filter by Due Date` + `Clear Date`.
  - Table: `TASK TITLE` (+ urgency sublabel), `RELATED EVENT`, `ASSIGNED STAFF`, `DUE DATE`, `PRIORITY`, `STATUS`, `ACTIONS` (`View Task`, `Edit Task`).
- **Create Task (`P78`, `1440×1024`):**
  - `Task Details & Assignment` (`Required Fields`): `Task Title`, `Description`, `Related Event` select, `Assigned Staff Member` select, `Due Date`, `Priority` (`Low` | `Medium` | `High`), `Status` (`Pending` | `In Progress` | `Completed` | `Overdue`).
  - Bottom Context Card: `LINKED EVENT CONTEXT` + `ASSIGNED BY: AYESHA KHAN (OWNER)` preview of selected assignee. Actions: `Cancel`, `Save Task`.
- **Edit Task (`P79`, `1440×1024`):**
  - Preset switcher: `Editing task preset: Confirm florist for Walima | Send quotation to Faisal Traders | Finalize seating plan`.
  - Pre-filled form (`ID: TSK-1042`, Description `187 / 500`, Task Status pills: `Not started | In progress | Completed | Overdue`), footer `Last updated on 24 Nov 2026 at 11:20 AM`, `Cancel`, `✓ Save Changes`.
  - Right Sidebar: `Live Task Summary` (`Preview`) + `Task history` timeline.
- **Task Details (`P80`, `1440×1142`):** *(Header says `Edit Task`, body is Task Details + quick status/priority panel)*
  - Viewing switcher, Title card with `Edit Task` CTA, `Task Information` (Description, Related Event, Due Date), `Assignment Information` (Assigned Staff Member + `Workload status: 3 active tasks` + Related Event Information), Right Sidebar `Priority & Status` (`Live` quick-toggles) + `Task activity` log.

### 5.9 Staff Management & Access Control (`P82–P83`)
- **Staff Management Directory (`P82`, `1440×1274`):**
  - Header: `Staff Management` + `Access Control` pill.
  - 4 KPI Cards: `Total Team Members` (`6`), `Administrators` (`2`), `Event Coordinators` (`4`), `Active Accounts` (`5`, `1 pending invite`).
  - Filter & Action Bar: Search (`Search staff member by name, em...`), Role tabs (`All Roles | Administrator / Business Owner | Staff / Event Coordinator`), `+ Add Staff` CTA.
  - Table (`Staff Directory & Role Assignments`):
    - `STAFF NAME`: Avatar, Name, Staff ID (`STF-001`..`STF-006`), Specialty/Role subtitle (e.g., `Executive & Creative Direction`, `Bridal & Walima Production`).
    - `EMAIL ADDRESS`: Email + Phone number.
    - `ASSIGNED ROLE`: Crown pill `Administrator / Business Owner` or Calendar pill `Staff / Event Coordinator`.
    - `ACCOUNT INFORMATION`: Status (`• Active` + relative online time e.g. `Online now`, `14 mins ago`, OR `• Pending Invite` + `Invite sent 2d ago`), `Joined <date>`, `<N> Events`.
    - `View` button.
  - Footer Bar: `Defined System Roles: Administrator / Business Owner (Full Access) | Staff / Event Coordinator (Events & Tasks Access)` + `2FA & Audit Logging Enabled`.
- **Add Staff (`P83`, `1440×1084`):**
  - `Staff Information Form` (`Step 1 of 1 · Account Provisioning`):
    - `PERSONAL & CONTACT DETAILS`: `Staff Name`, `Email Address`.
    - `PASSWORD / ACCOUNT SETUP INFORMATION`: Mode toggle **`Set Initial Password`** vs **`Send Invite Link`**!
      - In `Set Initial Password` mode: `Password` (with `Auto-generate` button + eye toggle), `Confirm Password`, live `Password Strength` meter (`8+ characters`, `1 uppercase letter`, `1 number`), checkbox `Require staff member to update password on first sign-in`.
    - `ASSIGNED ROLE *` (Radio Cards):
      - `Administrator (Full Access)` — full access to financials, payments, settings, and staff account management.
      - `Staff (Event Coordinator)` — operational access to manage assigned events, client enquiries, bookings, and daily vendor tasks.
    - Actions: `Cancel`, `Create Account`.
  - Right Sidebar: `LIVE ACCOUNT PREVIEW` (`Instant Activation` green badge + `Included Module Permissions` checklist with check/minus indicators) + Dark `STUDIO ACCESS POLICY` card.

### 5.10 Business Owner Settings & Notifications (`P85`, `P87`)
- **Account & Profile Settings (`P85`, `1440×1024`):**
  - Left Identity Card: Dark header (`★ Administrator / Business Owner`), Avatar, `ID · STF-001`, Name, Email, `Studio Workspace`, `Account Role`, `Member Since`, `Last Password Update`.
  - `Session & Sign Out`: `Current Browser Session: Active` + `Logout` button.
  - `Profile Information`: Editable `Account Name`, `Email Address`, read-only `Assigned System Role` & `Studio Organization`, `Logout`, `Discard Changes`, `✓ Save Changes`.
  - `Password & Security Settings`: Mode toggle `Change Password` vs `Password Reset Link`; inputs `Current Password`, `New Password`, `Confirm New Password`, `Update Password` button.
- **Notifications / Activity (`P87`, `1440×1133`):**
  - Header: `Notifications / Activity` + `4 unread` pill.
  - View State Switcher: `All Activity | Unread Notifications | No Notifications | Loading | Error`.
  - Notification cards (`Showing 6 activity notifications`): Avatar initials (`CL`, `BO`, `TA`, `EV`, `PA`), Type title + `Unread`/`Read` pill, description, timestamp + record ID (`CLT-119`, `BKG-512`, `TSK-1042`, `EVT-307`, `PAY-2041`), `Mark Read` / `Mark Unread` button, `Open` button.
  - Footer: `4 unread notifications` | `Role: Business Owner · Full record access`.

---

## 6. Track 4: Staff Management Desktop / Event Coordinator Portal (`P25–P70`, 14 Screens)

All screens in Track 4 share the **8-item Event Coordinator Sidebar** (`Dashboard`, `Calendar`, `Clients`, `Events`, `Bookings`, `My Tasks [5]`, `Notifications [•]`, `Settings`) and green footer badge `Event Coordinator Portal`. Every data table and detail view enforces **Coordinator Scope Isolation & Financial Redaction**.

1. **Staff / Event Coordinator Dashboard (`P25`, `1440×1518`):**
   - Header: `Welcome back, Sana` + `★ Event Coordinator` pill.
   - `Quick Navigation · Permitted Staff Modules` bar (`Clients`, `Bookings`, `Events`, `Calendar`, `My Tasks`, `Notifications`).
   - 4 Task KPI Cards: `Assigned Tasks` (`8`), `Pending Tasks` (`2`), `In Progress Tasks` (`3`), `Completed Tasks` (`3`).
   - `Upcoming Assigned Events` (`4 Assigned`): shows `EVENT NAME` + coordinator's assignment role (`Lead Event Coordinator`, `Stage & Hospitality Coordinator`, `Decor & Styling Coordinator`), `EVENT TYPE`, `DATE & TIME`, `VENUE`.
   - `Recent activity` (`Live` pill) + `Tasks requiring attention` with filter tabs (`Attention (5) | In Progress | Pending | Completed`) where rows link to task updates.
2. **Staff Daily Calendar (`P28`, `1440×1367`):**
   - Hourly timeline `09:00 AM`–`10:00 PM` with `NOW` marker (`05:00 PM`), date picker `11/25/2026`, `Month | Week | Day` switcher, `Events (1) | Tasks (2)` toggles, right-side `Assigned Events` & `Relevant Tasks` cards.
3. **Staff Monthly Calendar (`P31`, `1440×1575`):**
   - Full month grid (`December 2026`, `MONDAY`–`SUNDAY`) with event & task chips + bottom lists `Assigned Events This Month` and `Scheduled Tasks This Month`.
4. **Staff Weekly Calendar (`P32`, `1440×1575`):**
   - `Week 48 · 2026` (`23 Nov – 29 Nov 2026`) with top `TASKS` row + hourly grid (`09:00 AM`–`11:00 PM`) + right-side `Event Details Preview` (`EVT-079`) and `Task Details Preview`.
5. **Staff Clients — Authorized Records (`P39`, `1440×1199`):**
   - Search by Name, Email, Phone; Preview states (`Normal | Loading | Error | Empty State`).
   - `Permitted Client Directory` (`Showing 6 of 6 authorized clients`) with `View` and `Details` buttons.
   - Footer policy notice: *"Showing only clients within your assigned coordination scope. Financial balances hidden per Coordinator role policy."*
6. **Staff Client Profile — Authorized View (`P40`, `1440×1270`):**
   - Top bar includes Figma QA toggle: `Permission preview: [✓] Edit Notes Authorized  [✓] Payment Info Permitted`.
   - Left: `Client Information` with `Edit Permitted Info` button and `Coordination Notes (Editable)` box; `Payment Information (View Only — Read-only status summary)` showing `Booking Payment Status: Deposit Received`, `Cleared (50% Advance)`, `Balance Due Date: 12 Dec 2026` (no raw ledger editing/invoicing!).
   - Right: `Related Enquiries`, `Related Bookings`, `Related Events`.
7. **Staff Bookings — Enquiries & Authorized Bookings (`P41`, `1440×1363`):**
   - Status indicator filter pills (`All (8)` through `Cancelled (1)`), Search by Client / Booking, Filter by Booking Status, `View Booking` buttons.
   - Footer policy: *"Showing only bookings & enquiries within your assigned coordinator scope. Invoice amounts & payment ledgers restricted to Business Owner."*
8. **Staff Events — Authorized Events Schedule (`P47`, `1440×1850`):**
   - Access Scope tabs: `All Authorized (6) | Directly Assigned (4) | Permitted Co-Lead (2)`.
   - KPI / Policy Cards: `MY ASSIGNED EVENTS` (`6`), `UPCOMING THIS MONTH` (`4`), `ACCESS CONTROL POLICY: Permitted Records Only — Unassigned events are restricted`.
   - Table shows `Assigned Lead` vs `Permitted Co-Lead` badges + `View Event` / `Open Event Details` actions.
9. **Staff Event Workspace (`P48`, `1440×1768` — `Events / EVT-2026-084 Coordinator Workspace`):**
   - Quick Actions: `View Client`, `View Booking`, `Open Assigned Tasks`, `Update Permitted Info`.
   - Center: `Event Information` (`Edit permitted details ->`), `Related Tasks` (`Open Assigned Tasks ->`), `Related Vendors (Coordination Access — read-only vendor contact cards)`.
   - Right: `Client Information`, `Booking Information`, `Assigned Staff` (showing `Lead` / `Floor Ops` role badges), `Payment Information (Read-Only)` showing `Agreed Package Total Rs 850,000`, `Deposit Received Rs 425,000`, `Outstanding Balance Rs 425,000` with lock notice: *"Payment recording, invoice adjustments, and refunds are disabled in Staff Coordinator view."*
10. **Staff Booking Details (`P55`, `1440×1725` — `Bookings / #BK-2026-084 Authorized Staff View`):**
    - Includes `Booking Notes & Information` (`Booking Package`, `Setup Window`, `Catering Partner`, `Floor Lead`, `+ Add / Edit Staff Note`), `Booking Status — Permitted Status Update` (`Save Permitted Status`, with note that `Cancelled`, `Refunded`, or `Archived` require Administrator authorization), `Payment Information` (`Read-only authorized summary`), `COORDINATOR READINESS` checklist (`Venue layout approved`, `Florist vendor assigned`, `Final guest seating chart`), and `Activity & History` (`Available Next Update: Ready for Event Setup — Permitted for Staff`).
11. **Staff My Tasks (`P58`, `1440×1333`):**
    - KPIs: `Total Assigned (6)`, `Overdue (1)`, `Due Soon (2)`, `Completed (1)`.
    - Filters: Search by title, Status, Priority, Due Date, chips (`All Tasks | Overdue | Due Soon | Completed`).
    - Table: `View Task` and `Open Task Details ↗` buttons.
12. **Staff Task Details (`P59`, `1440×1330` — `My Tasks / TSK-304 Assigned Staff Task`):**
    - Task Description with sub-checklist items (`✓ Verify gate pass for 2 floral trucks`, `✓ Confirm cold-storage staging area`), `Task Information`, `Status & Progress Log`, Right sidebar `Status` (`Allowed Status Update` dropdown + `Optional Progress Note` + `Update Task Status` button), `Assignment Information`, `Priority` (read-only: *"Priority level is set by the Event Lead / Administrator"*).
13. **Staff Notifications / Activity (`P63`, `1440×1406`):**
    - Header: `Notifications / Activity · 3 Unread`, `Mark All as Read` button, Filters (`All Activity (6) | Unread Notifications (3) | Read Notifications (3)`), Preview states (`Active Feed | Loading | Empty State | Error`).
    - Notable security edge case on card #6: `Booking Status Changed: #BK-2026-099 (Restricted Archive Record)` shows locked icon on `Open Related Booking` when outside active coordinator assignment!
14. **Staff Account Settings (`P70`, `1440×1190`):**
    - `Profile Details` (`Account Active` pill, `Assigned Role` locked with `Admin Protected` notice: *"Staff members cannot modify their own role or system permissions"*), `System Info` (`Account Status Verified`, `Member Since`, `Last Password Change`, `Current Active Session` with IP & Location, `2-Factor Authentication: Enabled`), `Email Notifications` checkboxes (`Booking Updates`, `Payment Alerts`, `Task Reminders`), `Password & Security`, `Need Role Elevation?` support card, `Logout Session` button.

---

## 7. Figma Inconsistencies, Gaps & Clarifications Needed for Backend Build

During the deep audit of the 87-page PDF against `Elegans_Event_Backend_Architecture_Plan.docx`, the following technical discrepancies and ambiguities were identified:

1. **Architecture & Scope Split:**
   - The DOCX focuses only on **Staff Management** (`staff_profiles`, `roles`, `permissions`, `staff_invitations`, `events`, `staff_assignments`, `audit_logs`) inside a unified Next.js 16 + Supabase repo.
   - The Figma PDF designs **the entire multi-module ERP + Public Marketing Site** (`Public Website` + `Auth` + `Business Owner 11 modules` + `Staff 8 modules`), including `clients`, `enquiries/bookings`, `vendors`, `payments (manual ledger)`, `tasks`, `notifications`, and `settings`.
   - Meanwhile, the workspace currently has an empty `backend/` directory next to `.gitignore`.
2. **Currency & Locale Mixing:**
   - Public website shows **London, UK & Manhattan, NY** (`+44`, `+1`, `concierge@elegansevents.com`).
   - Portal screens show **Karachi, Pakistan** (`+92`, `Karachi Luxury Events`), with mixed currencies: `$` / `USD` on Payments (`P71–P74`), Admin Dashboard KPIs (`P24`), Client Financial Overview (`P38`), Create/Edit Event (`P52–P54`), Edit Booking (`P60`) vs `Rs` / `PKR` on Recent Activity (`P24`), Booking Timeline (`P46`), Staff Event Workspace (`P48`), Staff Booking View (`P55`), and Notifications (`P87`).
3. **Coordinator Financial Visibility Contradiction:**
   - `P39` & `P41` footers state *"Financial balances hidden per Coordinator role policy"* / *"Invoice amounts & payment ledgers restricted to Business Owner"*.
   - `P40` shows only `Deposit Received (50% Advance)` & `Balance Due Date` without monetary figures (guarded by a `Payment Info Permitted` preview toggle).
   - `P48` & `P55` display exact monetary figures (`Rs 850,000` agreed, `Rs 425,000` deposit/balance) in read-only mode.
4. **Booking Lifecycle vs. Event Statuses & ID Prefixes:**
   - Enquiries/Bookings use 8 primary statuses (`New Enquiry`, `Awaiting Response`, `Proposal Sent`, `Awaiting Deposit`, `Confirmed`, `In Progress`, `Completed`, `Cancelled`), while Staff Booking View (`P55`) adds `Ready for Event Setup` (staff-permitted) and `Refunded` / `Archived` (admin-only).
   - Task statuses mix `Pending` vs `Not started` (`P24`/`P79` vs `P58`/`P76`) and list `Overdue` as both a status pill and a computed date condition (`due_date < now && status != Completed`).
   - Human-readable reference IDs vary across screens (`CL-1001` / `CL-104` / `CLT-108`, `EVT-2026-084` / `EV-2026-089` / `EVT-101`, `TSK-304` / `TSK-1042`).
5. **Staff Onboarding Flow vs. DOCX:**
   - `Add Staff` (`P83`) supports **two modes**: `Set Initial Password` (with `Require staff member to update password on first sign-in`) AND `Send Invite Link` (`Pending Invite` state in `P82`). The DOCX mentions Resend invite links + `staff_invitations`, and `P70` shows `2-Factor Authentication: Enabled` and email notification preferences (`Booking Updates`, `Payment Alerts`, `Task Reminders`).
6. **Figma Copy-Paste Artifacts (Do Not Carry Into Production):**
   - Several Staff Portal screens (`P25`, `P28`, `P31`, `P32`, `P39–P41`, `P47–P48`, `P55`, `P58–P59`, `P63`, `P70`) still display `Ayesha Khan / Business Owner` in the top-right user pill despite showing Sana Ahmed / Coordinator content.
   - `P41` highlights `Clients` in the sidebar on the Bookings screen; `P87` highlights `Clients` in the sidebar on Notifications and omits Calendar/Vendors/Staff Management.
   - `P38` and `P80` headers say `Edit Client` / `Edit Task` on Detail/View screens.
   - `P64` Vendors subtitle copies Calendar copy (`Detailed hourly event schedule...`).
   - `P65` Vendor Details displays `Contact Person` twice and shows `Specialties`, which has no input field on `Add Vendor` (`P66`) or `Edit Vendor` (`P67`).
