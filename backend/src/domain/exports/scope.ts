import type { ExportModule } from "@elegans/shared";

export const ADMIN_ONLY_EXPORT_MODULES: ReadonlySet<ExportModule> =
  new Set<ExportModule>(["payments", "staff_audit", "receipt"]);

export interface CoordinatorExportScope {
  eventIds: string[];
  bookingIds: string[];
  enquiryIds: string[];
  clientIds: string[];
}
