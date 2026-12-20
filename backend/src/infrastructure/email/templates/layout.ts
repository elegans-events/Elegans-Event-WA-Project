import type { SystemRoleTier } from "@elegans/shared";

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatRoleLabel(roleTier: SystemRoleTier): string {
  return roleTier === "admin"
    ? "Administrator / Business Owner"
    : "Staff / Event Coordinator";
}

/** Shared branded HTML card wrapper for Élégans Events transactional emails. */
export function renderBrandedCard(params: {
  eyebrow: string;
  heading: string;
  bodyHtml: string;
}): string {
  return `
    <div style="font-family: Georgia, serif; background:#FBF8F3; padding:32px; color:#181211;">
      <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:1px solid #EDE6DF; border-radius:12px; overflow:hidden;">
        <div style="background:#181211; color:#FBF8F3; padding:24px 32px;">
          <div style="font-size:11px; letter-spacing:2px; color:#D4A392; text-transform:uppercase;">${escapeHtml(params.eyebrow)}</div>
          <h1 style="margin:8px 0 0; font-size:22px; font-weight:600;">${escapeHtml(params.heading)}</h1>
        </div>
        <div style="padding:28px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height:1.6; color:#332A27;">
          ${params.bodyHtml}
        </div>
      </div>
    </div>
  `;
}
