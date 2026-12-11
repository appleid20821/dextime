export type EffectiveTier = 'free' | 'trial' | 'premium';

export type AccessGrantReason =
  | 'admin'
  | 'manual_premium'
  | 'token_gate'
  | 'trial'
  | 'free';

export interface PublicTokenGateInfo {
  enabled: boolean;
  chainId: string;
  chainLabel: string;
  contractAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  minAmount: number;
  checkIntervalMinutes: number;
  lastHourlyCheckAtMs: number | null;
}

export type SiteFeatureId =
  | 'deep_history_3m'
  | 'range_backtest'
  | 'dex_trending'
  | 'unlimited_scripts'
  | 'pine_editor'
  | 'indicators'
  | 'strategy_settings'
  | 'bar_replay'
  | 'price_alerts'
  | 'volume_alerts'
  | 'forex_markets'
  | 'wallet_nft'
  | 'chat_room';

export type SiteFeatureAccessMode = 'free' | 'vip';

export type SiteFeatureCategory = 'backtest' | 'chart' | 'markets' | 'alerts' | 'community';

export interface SiteFeatureGateItem {
  id: SiteFeatureId;
  label: string;
  description: string;
  category: SiteFeatureCategory;
  defaultAccess: SiteFeatureAccessMode;
  manualAccess: SiteFeatureAccessMode;
  timedAccess: SiteFeatureAccessMode | null;
  timedEndsAtMs: number | null;
  effectiveAccess: SiteFeatureAccessMode;
  updatedAtMs: number | null;
}

export interface SiteFeaturePolicyPayload {
  chatMenuEnabled: boolean;
  features: SiteFeatureGateItem[];
}

export interface UserAccessStatus {
  email: string | null;
  walletAddress: string | null;
  isAdmin: boolean;
  isOwnerAdmin: boolean;
  adminVia: 'owner' | 'email' | 'wallet' | null;
  walletCanVerifyAdmin: boolean;
  effectiveTier: EffectiveTier;
  hasPremium: boolean;
  reason: AccessGrantReason;
  trialStartedAtMs: number | null;
  trialEndsAtMs: number | null;
  trialDaysRemaining: number;
  manualTier: 'auto' | 'free' | 'premium';
  manualPremiumEndsAtMs: number | null;
  walletTokenBalance: number | null;
  walletMeetsTokenGate: boolean;
  walletLastCheckedAtMs: number | null;
  tokenGate: PublicTokenGateInfo;
  chatMenuEnabled: boolean;
  featureGates: Record<SiteFeatureId, SiteFeatureAccessMode>;
}

export interface AdminUserRecord {
  email: string;
  displayName: string;
  source: 'server' | 'firebase' | 'admin';
  firstSeenAtMs: number;
  lastSeenAtMs: number;
  trialEndsAtMs: number;
  trialDaysRemaining: number;
  manualTier: 'auto' | 'free' | 'premium';
  manualPremiumEndsAtMs: number | null;
  effectiveTier: EffectiveTier;
  reason: AccessGrantReason;
  linkedWallets: string[];
  walletMeetsTokenGate: boolean;
  note: string;
}

export interface AdminWalletRecord {
  address: string;
  walletName: string;
  brand: string;
  linkedEmail: string | null;
  connectedAtMs: number;
  lastSeenAtMs: number;
  tokenBalance: number | null;
  tokenBalanceRaw: string | null;
  meetsTokenGate: boolean;
  lastCheckedAtMs: number | null;
  lastCheckError: string | null;
}

export interface TokenGateChainOption {
  id: string;
  label: string;
}

export interface AdminEntryRecord {
  type: 'email' | 'wallet';
  value: string;
  label: string;
  addedBy: string;
  addedAtMs: number;
}

export interface AdminDashboardPayload {
  adminEmail: string;
  currentAdminActor: string;
  admins: {
    ownerEmail: string;
    emails: AdminEntryRecord[];
    wallets: AdminEntryRecord[];
  };
  users: AdminUserRecord[];
  wallets: AdminWalletRecord[];
  tokenGate: PublicTokenGateInfo;
  supportedChains: TokenGateChainOption[];
  nextHourlyCheckAtMs: number;
  sitePolicy: SiteFeaturePolicyPayload;
  stats: {
    totalUsers: number;
    premiumUsers: number;
    trialUsers: number;
    freeUsers: number;
    totalWallets: number;
    qualifiedWallets: number;
    totalAdmins: number;
  };
}

export type AdminApiCategory = 'forex' | 'cex' | 'dex' | 'alerts' | 'auth';

export interface AdminApiHealth {
  status: 'online' | 'offline' | 'error' | 'unconfigured';
  statusCode: number | null;
  latencyMs: number | null;
  checkedAtMs: number;
  message: string;
}

export interface AdminApiItem {
  id: string;
  name: string;
  category: AdminApiCategory;
  endpointHost: string;
  description: string;
  authMode: 'none' | 'optional_env' | 'config_file';
  envVars: string[];
  secretConfigured: boolean;
  secretStatusText: string;
  enabled: boolean;
  timeoutMs: number;
  cacheTtlSec: number;
  note: string;
  updatedAtMs: number | null;
  health: AdminApiHealth | null;
}

export interface AdminSavedScriptRecord {
  id: string;
  name: string;
  description: string;
  code: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  source: 'server' | 'cloud';
  createdAtMs: number;
  updatedAtMs: number;
}

export interface BackupScheduleConfig {
  frequency: 'disabled' | '1h' | '6h' | '24h' | '7d';
  lastBackupAtMs: number | null;
  autoDriveSync: boolean;
}

export interface BackupArchiveMeta {
  id: string;
  filename: string;
  timestamp: number;
  label: string;
  sizeBytes: number;
}


