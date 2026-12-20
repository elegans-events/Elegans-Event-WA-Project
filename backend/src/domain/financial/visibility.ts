import {
  type CurrencyCode,
  type Database,
  hasPermission,
  isRoleAdmin,
  PERMISSIONS,
  type SystemRoleTier,
} from "@elegans/shared";

export type FinancialVisibility = "full_ledger" | "status_summary" | "hidden";

export type FinancialSummaryRow =
  Database["public"]["Views"]["booking_financial_summary"]["Row"];

export interface FinancialActor {
  roleTier: SystemRoleTier;
  permissions: readonly string[];
}

export interface FinancialProjection {
  financialVisibility: FinancialVisibility;
  financialOverview: {
    currency: CurrencyCode;
    agreedAmount: string;
    totalPaid: string;
    outstandingBalance: string;
    paidPercentage: number;
  } | null;
  paymentSummary: {
    depositStatus: "not_paid" | "deposit_received" | "settled";
    paidPercentage: number;
    balanceDueDate: string | null;
  } | null;
}

/** Determines whether an actor sees the full payment ledger, status summary, or nothing. */
export function resolveFinancialVisibility(
  actor: FinancialActor,
): FinancialVisibility {
  if (
    isRoleAdmin(actor.roleTier) ||
    hasPermission(actor.permissions, PERMISSIONS.PAYMENT_READ_LEDGER)
  ) {
    return "full_ledger";
  }
  if (hasPermission(actor.permissions, PERMISSIONS.PAYMENT_READ_SUMMARY)) {
    return "status_summary";
  }
  return "hidden";
}

/** Projects a booking's financial summary according to the actor's visibility tier. */
export function projectFinancialView(params: {
  actor: FinancialActor;
  summary: FinancialSummaryRow | null;
  fallbackCurrency?: CurrencyCode;
  fallbackAgreedAmount?: string;
  fallbackBalanceDueDate?: string | null;
}): FinancialProjection {
  const visibility = resolveFinancialVisibility(params.actor);
  if (visibility === "hidden") {
    return {
      financialVisibility: "hidden",
      financialOverview: null,
      paymentSummary: null,
    };
  }

  const agreedNum = Number(
    params.summary?.agreed_amount ?? params.fallbackAgreedAmount ?? "0",
  );
  const netPaidNum = Number(params.summary?.net_paid ?? "0");
  const remainingNum = Number(
    params.summary?.remaining_balance ?? Math.max(0, agreedNum - netPaidNum),
  );
  const paidPercentage = Number(
    params.summary?.paid_percentage ??
      (agreedNum > 0
        ? Math.min(100, Math.round((netPaidNum / agreedNum) * 10000) / 100)
        : 0),
  );
  const balanceDueDate =
    params.summary?.balance_due_date ?? params.fallbackBalanceDueDate ?? null;

  if (visibility === "full_ledger") {
    return {
      financialVisibility: "full_ledger",
      financialOverview: {
        currency: params.summary?.currency ?? params.fallbackCurrency ?? "USD",
        agreedAmount: agreedNum.toFixed(2),
        totalPaid: netPaidNum.toFixed(2),
        outstandingBalance: remainingNum.toFixed(2),
        paidPercentage,
      },
      paymentSummary: null,
    };
  }

  let depositStatus: "not_paid" | "deposit_received" | "settled" = "not_paid";
  if (agreedNum > 0 && remainingNum <= 0) {
    depositStatus = "settled";
  } else if (netPaidNum > 0) {
    depositStatus = "deposit_received";
  }

  return {
    financialVisibility: "status_summary",
    financialOverview: null,
    paymentSummary: {
      depositStatus,
      paidPercentage,
      balanceDueDate,
    },
  };
}
