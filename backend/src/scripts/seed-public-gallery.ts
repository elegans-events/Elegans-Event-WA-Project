import type { Database, GalleryCategory } from "@elegans/shared";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");

dotenv.config({ path: path.join(repoRoot, "backend/.env") });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in backend/.env",
  );
}

const admin = createClient<Database>(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

interface SeedGalleryEntry {
  fileName: string;
  storagePath: string;
  title: string;
  locationLabel: string;
  category: GalleryCategory;
  subTag: string;
  isFeatured: boolean;
  displayOrder: number;
}

const GALLERY_SEED: SeedGalleryEntry[] = [
  // Portfolio Gallery (used by /about, /weddings, /corporate-events)
  {
    fileName: "gal-ceremony.jpg",
    storagePath: "gallery/weddings/gal-ceremony.jpg",
    title: "A Midsummer Garden Ceremony",
    locationLabel: "Villa Balbiano, Lake Como",
    category: "weddings",
    subTag: "portfolio",
    isFeatured: true,
    displayOrder: 1,
  },
  {
    fileName: "gal-leaders.jpg",
    storagePath: "gallery/corporate/gal-leaders.jpg",
    title: "Executive Leaders Summit",
    locationLabel: "Mayfair, London",
    category: "corporate",
    subTag: "portfolio",
    isFeatured: true,
    displayOrder: 2,
  },
  {
    fileName: "gal-chateau.jpg",
    storagePath: "gallery/occasions/gal-chateau.jpg",
    title: "Château Twilight Gala",
    locationLabel: "Provence, France",
    category: "occasions",
    subTag: "portfolio",
    isFeatured: true,
    displayOrder: 3,
  },
  {
    fileName: "gal-nuptials.jpg",
    storagePath: "gallery/weddings/gal-nuptials.jpg",
    title: "Glasshouse Nuptials",
    locationLabel: "The Cotswolds",
    category: "weddings",
    subTag: "portfolio",
    isFeatured: true,
    displayOrder: 4,
  },
  {
    fileName: "gal-rooftop.jpg",
    storagePath: "gallery/corporate/gal-rooftop.jpg",
    title: "Haute Joaillerie Launch",
    locationLabel: "Manhattan, NY",
    category: "corporate",
    subTag: "portfolio",
    isFeatured: true,
    displayOrder: 5,
  },
  {
    fileName: "gala-wide.jpg",
    storagePath: "gallery/occasions/gala-wide.jpg",
    title: "An Enchanted Parisian Grand Gala",
    locationLabel: "Hôtel de Crillon, Paris",
    category: "occasions",
    subTag: "portfolio-gala",
    isFeatured: true,
    displayOrder: 6,
  },

  // Home Event Gallery grid (/)
  {
    fileName: "hg-1.jpg",
    storagePath: "gallery/weddings/hg-1.jpg",
    title: "Weddings",
    locationLabel: "Élégans Signature Collection",
    category: "weddings",
    subTag: "home-grid",
    isFeatured: false,
    displayOrder: 10,
  },
  {
    fileName: "hg-2.jpg",
    storagePath: "gallery/corporate/hg-2.jpg",
    title: "Corporate",
    locationLabel: "Executive Productions",
    category: "corporate",
    subTag: "home-grid",
    isFeatured: false,
    displayOrder: 11,
  },
  {
    fileName: "hg-3.jpg",
    storagePath: "gallery/weddings/hg-3.jpg",
    title: "Florals",
    locationLabel: "Bespoke Tablescapes",
    category: "weddings",
    subTag: "home-grid",
    isFeatured: false,
    displayOrder: 12,
  },
  {
    fileName: "hg-4.jpg",
    storagePath: "gallery/corporate/hg-4.jpg",
    title: "Corporate",
    locationLabel: "Gala Evenings",
    category: "corporate",
    subTag: "home-grid",
    isFeatured: false,
    displayOrder: 13,
  },
  {
    fileName: "hg-5.jpg",
    storagePath: "gallery/occasions/hg-5.jpg",
    title: "Celebration",
    locationLabel: "Private Milestones",
    category: "occasions",
    subTag: "home-grid",
    isFeatured: false,
    displayOrder: 14,
  },

  // Special Occasions styled gallery (/special-occasions)
  {
    fileName: "sg-1.jpg",
    storagePath: "gallery/birthdays/sg-1.jpg",
    title: "Candlelit Milestone Birthday Dinner",
    locationLabel: "Private Estate Reception",
    category: "birthdays",
    subTag: "special-occasions",
    isFeatured: false,
    displayOrder: 20,
  },
  {
    fileName: "sg-2.jpg",
    storagePath: "gallery/anniversaries/sg-2.jpg",
    title: "Intimate Gathering",
    locationLabel: "Silver & Gold Anniversary",
    category: "anniversaries",
    subTag: "special-occasions",
    isFeatured: false,
    displayOrder: 21,
  },
  {
    fileName: "sg-3.jpg",
    storagePath: "gallery/themed_parties/sg-3.jpg",
    title: "Bespoke Decor",
    locationLabel: "Midnight Velvet Soirée",
    category: "themed_parties",
    subTag: "special-occasions",
    isFeatured: false,
    displayOrder: 22,
  },
  {
    fileName: "sg-4.jpg",
    storagePath: "gallery/occasions/sg-4.jpg",
    title: "Euphoria Twilight Celebration",
    locationLabel: "Luxury Hospitality",
    category: "occasions",
    subTag: "special-occasions",
    isFeatured: false,
    displayOrder: 23,
  },
  {
    fileName: "sg-5.jpg",
    storagePath: "gallery/fundraisers/sg-5.jpg",
    title: "Glasshouse Nuptials",
    locationLabel: "The Cotswolds",
    category: "fundraisers",
    subTag: "special-occasions",
    isFeatured: false,
    displayOrder: 24,
  },
  {
    fileName: "so-wide.jpg",
    storagePath: "gallery/galas/so-wide.jpg",
    title: "An Enchanted Evening Gala",
    locationLabel: "Grand Ballroom Production",
    category: "galas",
    subTag: "special-gala",
    isFeatured: false,
    displayOrder: 25,
  },

  // Services showcase (/services)
  {
    fileName: "work-1.jpg",
    storagePath: "gallery/weddings/work-1.jpg",
    title: "Wedding Production I",
    locationLabel: "Élégans Atelier",
    category: "weddings",
    subTag: "services-work",
    isFeatured: false,
    displayOrder: 30,
  },
  {
    fileName: "work-2.jpg",
    storagePath: "gallery/corporate/work-2.jpg",
    title: "Corporate Showcase II",
    locationLabel: "Élégans Atelier",
    category: "corporate",
    subTag: "services-work",
    isFeatured: false,
    displayOrder: 31,
  },
  {
    fileName: "work-3.jpg",
    storagePath: "gallery/occasions/work-3.jpg",
    title: "Private Celebration III",
    locationLabel: "Élégans Atelier",
    category: "occasions",
    subTag: "services-work",
    isFeatured: false,
    displayOrder: 32,
  },
  {
    fileName: "work-4.jpg",
    storagePath: "gallery/weddings/work-4.jpg",
    title: "Floral Architecture IV",
    locationLabel: "Élégans Atelier",
    category: "weddings",
    subTag: "services-work",
    isFeatured: false,
    displayOrder: 33,
  },
  {
    fileName: "work-5.jpg",
    storagePath: "gallery/corporate/work-5.jpg",
    title: "Executive Gala V",
    locationLabel: "Élégans Atelier",
    category: "corporate",
    subTag: "services-work",
    isFeatured: false,
    displayOrder: 34,
  },
  {
    fileName: "work-6.jpg",
    storagePath: "gallery/occasions/work-6.jpg",
    title: "Evening Reception VI",
    locationLabel: "Élégans Atelier",
    category: "occasions",
    subTag: "services-work",
    isFeatured: false,
    displayOrder: 35,
  },
];

function mimeFor(fileName: string) {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

async function main() {
  const imagesDir = path.join(repoRoot, "frontend/public/images");
  const allFiles = fs.readdirSync(imagesDir).sort();
  const seededNames = new Set(GALLERY_SEED.map((g) => g.fileName));

  // 1. Ensure gallery_items rows and storage objects exist
  const { data: existingRows, error: existingErr } = await admin
    .from("gallery_items")
    .select("id, storage_path");
  if (existingErr) throw existingErr;

  const existingByPath = new Map(
    (existingRows ?? []).map((r) => [r.storage_path, r.id]),
  );

  let uploadedCount = 0;
  let insertedCount = 0;

  for (const item of GALLERY_SEED) {
    const filePath = path.join(imagesDir, item.fileName);
    if (!fs.existsSync(filePath)) {
      console.warn(`Skipping missing file: ${item.fileName}`);
      continue;
    }
    const buf = fs.readFileSync(filePath);
    const { error: upErr } = await admin.storage
      .from("public-gallery")
      .upload(item.storagePath, buf, {
        contentType: mimeFor(item.fileName),
        upsert: true,
      });
    if (upErr) throw upErr;
    uploadedCount += 1;

    if (!existingByPath.has(item.storagePath)) {
      const { error: insErr } = await admin.from("gallery_items").insert({
        title: item.title,
        location_label: item.locationLabel,
        category: item.category,
        sub_tag: item.subTag,
        storage_path: item.storagePath,
        is_featured: item.isFeatured,
        is_published: true,
        display_order: item.displayOrder,
      });
      if (insErr) throw insErr;
      insertedCount += 1;
    }
  }

  // 2. Upload remaining verified static images from frontend/public/images to storage (site/ prefix)
  //Note: public-gallery bucket allows image/jpeg, image/png, image/webp up to 8MB
  for (const fileName of allFiles) {
    if (seededNames.has(fileName)) continue;
    const ext = path.extname(fileName).toLowerCase();
    if (![".jpg", ".jpeg", ".png", ".webp"].includes(ext)) continue;
    const filePath = path.join(imagesDir, fileName);
    const buf = fs.readFileSync(filePath);
    const storagePath = `site/${fileName}`;
    const { error: upErr } = await admin.storage
      .from("public-gallery")
      .upload(storagePath, buf, {
        contentType: mimeFor(fileName),
        upsert: true,
      });
    if (upErr) throw upErr;
    uploadedCount += 1;
  }

  console.log(
    `Public gallery seed complete: uploaded=${uploadedCount} storage objects, inserted=${insertedCount} new gallery_items rows.`,
  );
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
