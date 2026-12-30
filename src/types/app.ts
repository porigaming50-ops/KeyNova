export type DurationUnit = 'minute' | 'hour' | 'day';
export type PlanColorVariant = 'gold' | 'emerald' | 'ruby';
export type ButtonAlignMode = 'left' | 'center' | 'right';

export interface VideoButtonItem {
  id: string;
  label: string;
  url: string;
  enabled: boolean;
}

export interface PublicSettingsDoc {
  siteName: string;
  subtitle: string;
  adsterraBannerEnabled: boolean;
  adsterraBannerCode: string;
  adsterraNativeEnabled: boolean;
  adsterraNativeCode: string;
  socialBarEnabled: boolean;
  socialBarCode: string;
  popunderEnabled: boolean;
  popunderCode: string;
  smartlinkEnabled: boolean;
  smartlinkUrl: string;
  topAdSpacerPx: number;
  cardsTopOffsetPx: number;
  buttonAlign: ButtonAlignMode;
  requiredAdViews: number;
  minWatchSeconds: number;
  videoButtonsEnabled: boolean;
  videoButtonSizePx: number;
  videoButtons: VideoButtonItem[];
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface PlanDoc {
  id: string;
  label: string;
  durationValue: number;
  durationUnit: DurationUnit;
  durationSeconds: number;
  colorVariant: PlanColorVariant;
  isPublished: boolean;
  sortOrder: number;
  dailyTotalLimit: number;
  dailyUserLimit: number;
  vplinkUrl: string;
  useVplink: boolean;
  normalAdsEnabled: boolean;
  minReturnSeconds: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface IssuedKeyDoc {
  id: string;
  keyValue: string;
  planId: string;
  planLabel: string;
  durationSeconds: number;
  status: 'active' | 'revoked';
  source: 'external';
  isLegacyDemo?: boolean;
  method: 'vplink' | 'rewarded_ad';
  sessionId: string;
  claimProof: string;
  clientFingerprint: string;
  dayKey: string;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface ServerSessionStartResponse {
  mode: 'vplink' | 'rewarded_ad';
  sessionId: string;
  workerSession: string;
  nonce: string;
  deviceId: string;
  planId: string;
  planLabel: string;
  durationSeconds: number;
  redirectUrl: string | null;
  requiredSeconds: number;
  requiredAdViews?: number;
  smartlinkUrl?: string;
  normalAdsEnabled?: boolean;
  provider: string;
  providerLabel: string;
  unitId: string;
  appId: string;
  requireS2sWebhook: boolean;
  startedAt: string;
  expiresAt: string;
}

export interface ServerClaimedKeyResponse {
  id: string;
  key: string;
  planId: string;
  planLabel: string;
  durationSeconds: number;
  createdAt: string;
  expiresAt: string;
  source: 'external';
  method: 'vplink' | 'rewarded_ad';
  sessionId: string;
  claimProof: string;
  clientFingerprint: string;
  dayKey: string;
  serverNow?: string;
  clientExpiresAtMs?: number;
}

export interface WorkerStatusResponse {
  hasUrl: boolean;
  hasSiteSecret: boolean;
  hasAdminToken: boolean;
  siteReady: boolean;
  adminReady: boolean;
  connected: boolean;
}

export interface WorkerKeyItem {
  hint?: string;
  key?: string;
  status?: string;
  revoked?: boolean;
  seconds?: number;
  buttonId?: string;
  deviceId?: string;
  createdAt?: string | number;
  expiresAt?: string | number;
  exp?: string | number;
  [key: string]: unknown;
}

export type AdProviderType =
  | 'verified_preview'
  | 'google_gpt'
  | 'unity_rewarded'
  | 'applovin_max'
  | 'custom_s2s';

export interface AdminAdSettings {
  provider: AdProviderType;
  providerLabel: string;
  appId: string;
  unitId: string;
  minWatchSeconds: number;
  requireS2sWebhook: boolean;
  hasWebhookSecret: boolean;
  webhookSecretHint: string;
  rateLimitMaxPerHour: number;
  rateLimitCooldownSeconds: number;
  simulateFailureOnceForTest: boolean;
}
