export const SITE = {
  name: "Élégans Events",
  // Shown in the footer and the "Let's plan" panels
  phone: "+1 (555) 724-8190",
  phoneHref: "tel:+15557248190",
  email: "concierge@elegansevents.com",
  location: "London & New York",
  footerLocation: "Mayfair, London | Manhattan, NY",
  // Shown on the Contact Us page
  contactPhone: "+44 (0) 20 7946 0821",
  contactPhoneHref: "tel:+442079460821",
  contactEmail: "info@elegansevents.com",
  contactAddress: "London, United Kingdom",
  description:
    "Bespoke corporate events, weddings, and special occasions, planned with a client-first approach and a passion for perfection.",
};

export const NAV = [
  { label: "Home", href: "/" },
  { label: "About Us", href: "/about" },
  { label: "Services", href: "/services" },
  { label: "Weddings", href: "/weddings" },
  { label: "Corporate Events", href: "/corporate-events" },
  { label: "Special Occasions", href: "/special-occasions" },
  { label: "Contact Us", href: "/contact" },
];

export const MARQUEE = ["Weddings", "Corporate Events", "Birthdays", "Engagements", "Galas", "Celebrations"];

export const SERVICES = [
  { title: "Weddings", img: "svc-weddings", href: "/weddings", text: "Full planning, bespoke décor, and serene coordination for ceremonies and grand receptions." },
  { title: "Corporate Events", img: "svc-corporate", href: "/corporate-events", text: "Galas, executive summits, and brand activations run with razor-sharp polish and discretion." },
  { title: "Special Occasions", img: "svc-special", href: "/special-occasions", text: "Milestone birthdays, intimate engagements, and anniversaries styled to make lasting impressions." },
  { title: "Décor & Styling", img: "svc-decor", href: "/services", text: "Architectural florals, ambient lighting design, and stage styling tailored to your distinct aesthetic." },
  { title: "Venue & Vendors", img: "svc-venue", href: "/services", text: "Curated world-class estates, Michelin caterers, and vendors, contracted and overseen seamlessly." },
  { title: "Event Coordination", img: "svc-coord", href: "/services", text: "Masterful on-the-day coordination allowing you to remain completely present with your honored guests." },
];

export type GalleryItem = { img: string; title: string; place: string; label: string; cat: string; baked?: boolean };

export const GALLERY: GalleryItem[] = [
  { img: "gal-ceremony", title: "A Midsummer Garden Ceremony", place: "Villa Balbiano, Lake Como", label: "Weddings", cat: "Weddings" },
  { img: "gal-leaders", title: "Executive Leaders Summit", place: "Mayfair, London", label: "Corporate", cat: "Corporate", baked: true },
  { img: "gal-chateau", title: "Château Twilight Gala", place: "Provence, France", label: "Occasions", cat: "Occasions", baked: true },
  { img: "gal-nuptials", title: "Glasshouse Nuptials", place: "The Cotswolds", label: "Weddings", cat: "Weddings", baked: true },
  { img: "gal-rooftop", title: "Haute Joaillerie Launch", place: "Manhattan, NY", label: "Corporate", cat: "Corporate", baked: true },
];

export const GALA = { img: "gala-wide", title: "An Enchanted Parisian Grand Gala", place: "Hôtel de Crillon, Paris", label: "Occasions" };

export const GALLERY_NOTE = "Only the client's actual event photographs appear in this gallery.";

export const HOME_GALLERY = [
  { img: "hg-1", label: "Weddings" },
  { img: "hg-2", label: "Corporate" },
  { img: "hg-3", label: "Florals" },
  { img: "hg-4", label: "Corporate" },
  { img: "hg-5", label: "Celebration" },
];

export const PROCESS = [
  { title: "Discover", text: "We listen first: your artistic vision, guest dynamics, and sensory priorities." },
  { title: "Design", text: "Concept, bespoke palette, spatial styling, and architectural moodboarding tailored to your story." },
  { title: "Deliver", text: "Calm, millisecond day-of coordination ensuring you remain entirely present and stress-free." },
  { title: "Celebrate", text: "A seamless flow of enchantment, unforgettable cuisine, and cherished lasting memories." },
];

export const STATS = [
  { value: "500+", label: "Events delivered" },
  { value: "15+", label: "Years of experience" },
  { value: "450+", label: "Happy clients" },
];

export const FOOTER_LINKS = {
  quick: [
    { label: "Home", href: "/" },
    { label: "About Us", href: "/about" },
    { label: "Contact Us", href: "/contact" },
  ],
  services: [
    { label: "Weddings", href: "/weddings" },
    { label: "Corporate Events", href: "/corporate-events" },
    { label: "Special Occasions", href: "/special-occasions" },
  ],
};
