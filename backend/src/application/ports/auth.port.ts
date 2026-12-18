import type {
  CurrencyCode,
  StaffAccountStatus,
  SystemRoleTier,
} from "@elegans/shared";
import type { RequestMeta } from "../common/request-meta.js";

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

export interface InviteRecord {
  id: string;
  email: string;
  fullName: string;
  specialtyTitle: string;
  roleTier: SystemRoleTier;
  staffProfileId: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}

export interface AuthOpsAdapter {
  findInviteByHash(tokenHash: string): Promise<InviteRecord | null>;
  completeFirstLogin(params: {
    userId: string;
    newPassword: string;
    requestMeta: RequestMeta;
  }): Promise<void>;
  acceptInvite(params: {
    invite: InviteRecord;
    newPassword: string;
    phone?: string;
    requestMeta: RequestMeta;
  }): Promise<{ userId: string }>;
  sendPasswordReset(email: string, redirectTo: string): Promise<void>;
  revokeSessions(params: {
    userId: string;
    requestMeta: RequestMeta;
  }): Promise<void>;
}
