export const SITE = {
  name: "Elegans Events",
  phone: "+44 (0)20 7946 0821",
  phoneHref: "tel:+442079460821",
  email: "info@elegansevents.com",
  location: "London, United Kingdom",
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
  { title: "Weddings", img: "svc-weddings", href: "/weddings", text: "Full planning, bespoke décor, and ceremony-to-reception coordination for celebrations that feel effortless." },
  { title: "Corporate Events", img: "svc-corporate", href: "/corporate-events", text: "Conferences, launches, and brand activations delivered with precision and polish." },
  { title: "Special Occasions", img: "svc-special", href: "/special-occasions", text: "Birthdays, anniversaries, and private milestones marked with care and style." },
  { title: "Décor & Styling", img: "svc-decor", href: "/services", text: "Florals, lighting, and tablescapes designed to turn any room into a scene." },
  { title: "Venues & Vendors", img: "svc-venue", href: "/services", text: "Trusted venues and a vetted network of caterers, florists, and entertainers." },
  { title: "Event Coordination", img: "svc-coord", href: "/services", text: "On-the-day management so you can enjoy every moment of your event." },
];

export type GalleryItem = { img: string; title: string; label: string; cat: string };

export const GALLERY: GalleryItem[] = [
  { img: "gal-ceremony", title: "A Midsummer Garden Ceremony", label: "Wedding", cat: "Weddings" },
  { img: "gal-leaders", title: "Executive Leaders Summit", label: "Corporate", cat: "Corporate" },
  { img: "gal-chateau", title: "Château Twilight Gala", label: "Occasions", cat: "Occasions" },
  { img: "gal-nuptials", title: "Garden Nuptials", label: "Wedding", cat: "Weddings" },
  { img: "gal-rooftop", title: "Rooftop Brand Launch", label: "Corporate", cat: "Corporate" },
];

export const GALA = { img: "gala-wide", title: "An Enchanted Parisian Grand Gala", label: "Occasions" };

export const HOME_GALLERY = ["hg-1", "hg-2", "hg-3", "hg-4", "hg-5"];

export const PROCESS = [
  { title: "Discover", text: "We listen first: your vision, guest list, budget, and the feeling you want in the room." },
  { title: "Design", text: "Concepts, mood boards, layouts, and styling shaped into a plan you can see before it happens." },
  { title: "Deliver", text: "Our team coordinates vendors, timelines, and every detail through to the final moment." },
  { title: "Celebrate", text: "You arrive as a guest while we handle the rest, from first toast to last goodbye." },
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
