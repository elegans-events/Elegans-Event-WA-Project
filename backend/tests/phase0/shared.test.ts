import {
  ADMIN_BOOKING_TRANSITIONS,
  BOOKING_LIFECYCLE_STATUSES,
  checkPasswordPolicy,
  COORDINATOR_PERMITTED_BOOKING_TRANSITIONS,
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  hasPermission,
  isRoleAdmin,
  PasswordPolicySchema,
  PERMISSIONS,
} from "@elegans/shared";
import { describe, expect, it } from "vitest";

describe("@elegans/shared contracts", () => {
  it("enforces Figma P22/P83 password policy strictly", () => {
    expect(checkPasswordPolicy("Elegans@123").valid).toBe(true);
    expect(checkPasswordPolicy("short1A").valid).toBe(false);
    expect(checkPasswordPolicy("lowercase123").valid).toBe(false);
    expect(checkPasswordPolicy("NoNumbersOrSymbols").valid).toBe(false);
    expect(PasswordPolicySchema.safeParse("Elegans@123").success).toBe(true);
    expect(PasswordPolicySchema.safeParse("weak").success).toBe(false);
  });

  it("enforces coordinator booking transitions do not allow admin-only terminal states", () => {
    for (const status of BOOKING_LIFECYCLE_STATUSES) {
      expect(ADMIN_BOOKING_TRANSITIONS[status]).toBeDefined();
    }

    const coordinatorConfirmedNext =
      COORDINATOR_PERMITTED_BOOKING_TRANSITIONS.confirmed ?? [];
    expect(coordinatorConfirmedNext).toContain("ready_for_setup");
    expect(coordinatorConfirmedNext).toContain("in_progress");
    expect(coordinatorConfirmedNext).not.toContain("cancelled");
    expect(coordinatorConfirmedNext).not.toContain("refunded");
    expect(coordinatorConfirmedNext).not.toContain("archived");
  });

  it("evaluates role & permission helpers accurately", () => {
    expect(isRoleAdmin("admin")).toBe(true);
    expect(isRoleAdmin("coordinator")).toBe(false);

    expect(
      hasPermission(DEFAULT_ADMIN_PERMISSIONS, PERMISSIONS.PAYMENT_RECORD),
    ).toBe(true);
    expect(
      hasPermission(DEFAULT_COORDINATOR_PERMISSIONS, PERMISSIONS.PAYMENT_RECORD),
    ).toBe(false);
    expect(
      hasPermission(
        DEFAULT_COORDINATOR_PERMISSIONS,
        PERMISSIONS.TASK_UPDATE_OWN_STATUS,
      ),
    ).toBe(true);
  });
});
