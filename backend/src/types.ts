import type {
  CurrencyCode,
  StaffAccountStatus,
  SystemRoleTier,
} from "@elegans/shared";
import type { Logger } from "pino";
import type { AppEnv } from "./env.js";
import type { DbConnection } from "./lib/db.js";
import type { RateLimiterStore } from "./lib/rate-limit.js";
import type { EmailSender } from "./lib/resend.js";
import type { TypedSupabaseClient } from "./lib/supabase.js";

export interface AuthenticatedStudioInfo {
  studioName: string;
  studioVersion: string;
  officeLabel: string;
  defaultCurrency: CurrencyCode;
  timezone: string;
}

export interface AuthContext {
  userId: string;
  accessToken: string;
  staffCode: string;
  email: string;
  fullName: string;
  specialtyTitle: string;
  phone: string | null;
  avatarUrl: string | null;
  roleTier: SystemRoleTier;
  status: StaffAccountStatus;
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  permissions: string[];
  lastActiveAt: string | null;
  studio: AuthenticatedStudioInfo;
}

export interface IdempotencyRecord {
  requestHash: string;
  status: "in_progress" | "completed";
  responseStatus: number | null;
  responseBody: unknown;
}

export interface IdempotencyStore {
  acquire(params: {
    key: string;
    actorScope: string;
    route: string;
    requestHash: string;
  }): Promise<
    | { outcome: "acquired" }
    | { outcome: "replay"; responseStatus: number; responseBody: unknown }
    | { outcome: "conflict" }
    | { outcome: "in_progress" }
  >;
  complete(params: {
    key: string;
    actorScope: string;
    route: string;
    responseStatus: number;
    responseBody: unknown;
  }): Promise<void>;
  abort(params: {
    key: string;
    actorScope: string;
    route: string;
  }): Promise<void>;
}

export interface AppVariables {
  requestId: string;
  userId?: string;
  userSupabase?: TypedSupabaseClient;
  auth?: AuthContext;
}

export interface AppBindings {
  Variables: AppVariables;
}

export interface AuthServiceAdapter {
  verifyAccessToken(token: string): Promise<{
    userId: string;
    email: string;
    mfaEnabled: boolean;
  } | null>;
  loadAuthContext(params: {
    userId: string;
    accessToken: string;
    mfaEnabled: boolean;
  }): Promise<AuthContext | null>;
  touchLastActive?(userId: string): Promise<void>;
  sendPasswordResetEmail?(email: string, redirectTo: string): Promise<void>;
  updateUserPassword?(userId: string, newPassword: string): Promise<void>;
  revokeGlobalSessions?(userId: string): Promise<void>;
}

export interface AppDependencies {
  env: AppEnv;
  logger: Logger;
  dbConnection?: DbConnection;
  adminSupabase?: TypedSupabaseClient;
  authService?: AuthServiceAdapter;
  emailSender?: EmailSender;
  rateLimiter?: RateLimiterStore;
  idempotencyStore?: IdempotencyStore;
  checkSupabaseHealth?: () => Promise<{
    ok: boolean;
    latencyMs: number;
    detail?: string;
  }>;
  checkDbHealth?: () => Promise<{
    ok: boolean;
    latencyMs: number;
    detail?: string;
  }>;
}
