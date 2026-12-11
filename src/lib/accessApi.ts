import { auth } from './firebase';
import type {
  AdminApiHealth,
  AdminApiItem,
  AdminDashboardPayload,
  AdminSavedScriptRecord,
  SiteFeatureAccessMode,
  SiteFeatureId,
  SiteFeaturePolicyPayload,
  UserAccessStatus,
} from '../types/access';

async function buildAuthHeaders(isMutation: boolean, walletAddress?: string | null): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (isMutation) {
    headers['Content-Type'] = 'application/json';
    headers['X-Requested-With'] = 'ETHLab';
  }
  if (walletAddress) {
    headers['X-Wallet-Address'] = walletAddress;
  }
  try {
    const fbUser = auth.currentUser;
    if (fbUser) {
      const idToken = await fbUser.getIdToken();
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }
    }
  } catch {
    // fallback to server session cookie if present
  }
  return headers;
}

async function parseJsonSafe<T>(res: Response): Promise<T & { error?: string }> {
  try {
    return (await res.json()) as T & { error?: string };
  } catch {
    return {} as T & { error?: string };
  }
}

export async function apiGetAccessStatus(walletAddress?: string | null): Promise<UserAccessStatus> {
  const qs = walletAddress ? `?wallet=${encodeURIComponent(walletAddress)}` : '';
  const headers = await buildAuthHeaders(false, walletAddress);
  const res = await fetch(`/api/access/status${qs}`, {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<UserAccessStatus>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در بررسی سطح دسترسی');
  }
  return data;
}

export async function apiRegisterConnectedWallet(payload: {
  address: string;
  walletName: string;
  brand: string;
}): Promise<UserAccessStatus> {
  const headers = await buildAuthHeaders(true, payload.address);
  const res = await fetch('/api/access/wallet-connect', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<UserAccessStatus>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در ثبت اتصال ولت');
  }
  return data;
}

export async function apiGetAdminOverview(): Promise<AdminDashboardPayload> {
  const headers = await buildAuthHeaders(false);
  const res = await fetch('/api/admin/overview', {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<AdminDashboardPayload>(res);
  if (!res.ok) {
    throw new Error(data.error || 'دسترسی به پنل مدیریت مجاز نیست.');
  }
  return data;
}

export async function apiAdminSetUserTier(payload: {
  email: string;
  tier: 'premium' | 'free' | 'auto';
  durationDays?: number;
  permanent?: boolean;
  note?: string;
}): Promise<AdminDashboardPayload> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/users/tier', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<AdminDashboardPayload>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در ذخیره سطح دسترسی کاربر.');
  }
  return data;
}

export async function apiAdminSaveTokenGate(payload: {
  enabled: boolean;
  chainId: string;
  contractAddress: string;
  minAmount: number;
  tokenSymbol?: string;
}): Promise<AdminDashboardPayload> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/token-gate', {
    method: 'PUT',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<AdminDashboardPayload>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در ذخیره تنظیمات توکن‌گیت.');
  }
  return data;
}

export async function apiAdminRecheckWallets(): Promise<AdminDashboardPayload> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/wallets/recheck', {
    method: 'POST',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<AdminDashboardPayload>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در بررسی مجدد ولت‌ها.');
  }
  return data;
}

export async function apiAdminAddAdmin(payload: {
  type: 'email' | 'wallet';
  value: string;
  label?: string;
}): Promise<AdminDashboardPayload> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/admins', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<AdminDashboardPayload>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در افزودن مدیر جدید.');
  }
  return data;
}

export async function apiAdminRemoveAdmin(
  type: 'email' | 'wallet',
  value: string
): Promise<AdminDashboardPayload> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(
    `/api/admin/admins/${encodeURIComponent(type)}/${encodeURIComponent(value)}`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers,
    }
  );
  const data = await parseJsonSafe<AdminDashboardPayload>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در حذف مدیر.');
  }
  return data;
}

export async function apiRequestWalletAdminChallenge(
  address: string
): Promise<{ message: string; nonce: string }> {
  const headers = await buildAuthHeaders(true, address);
  const res = await fetch('/api/access/wallet-admin/challenge', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ address }),
  });
  const data = await parseJsonSafe<{ message?: string; nonce?: string }>(res);
  if (!res.ok || !data.message || !data.nonce) {
    throw new Error(data.error || 'خطا در دریافت چالش ورود مدیر با ولت.');
  }
  return { message: data.message, nonce: data.nonce };
}

export async function apiVerifyWalletAdminSignature(
  address: string,
  signature: string
): Promise<UserAccessStatus> {
  const headers = await buildAuthHeaders(true, address);
  const res = await fetch('/api/access/wallet-admin/verify', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ address, signature }),
  });
  const data = await parseJsonSafe<UserAccessStatus>(res);
  if (!res.ok) {
    throw new Error(data.error || 'تایید امضای مدیر با ولت ناموفق بود.');
  }
  return data;
}

export async function apiLogoutWalletAdmin(): Promise<void> {
  try {
    const headers = await buildAuthHeaders(true);
    await fetch('/api/access/wallet-admin/logout', {
      method: 'POST',
      credentials: 'include',
      headers,
    });
  } catch {
    // ignore
  }
}

export async function apiAdminDeleteUser(email: string): Promise<AdminDashboardPayload> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(`/api/admin/users/${encodeURIComponent(email)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<AdminDashboardPayload>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در حذف کاربر.');
  }
  return data;
}

export async function apiAdminGetScripts(): Promise<AdminSavedScriptRecord[]> {
  const headers = await buildAuthHeaders(false);
  const res = await fetch('/api/admin/scripts', {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<{ scripts?: AdminSavedScriptRecord[] }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در دریافت لیست اسکریپت‌های ذخیره‌شده.');
  }
  return Array.isArray(data.scripts) ? data.scripts : [];
}

export async function apiAdminDeleteScript(
  ownerId: string,
  scriptId: string
): Promise<AdminSavedScriptRecord[]> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(
    `/api/admin/scripts/${encodeURIComponent(ownerId)}/${encodeURIComponent(scriptId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers,
    }
  );
  const data = await parseJsonSafe<{ scripts?: AdminSavedScriptRecord[] }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در حذف اسکریپت.');
  }
  return Array.isArray(data.scripts) ? data.scripts : [];
}

export async function apiAdminGetApis(): Promise<AdminApiItem[]> {
  const headers = await buildAuthHeaders(false);
  const res = await fetch('/api/admin/apis', {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<{ apis?: AdminApiItem[] }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در دریافت لیست APIهای متصل.');
  }
  return Array.isArray(data.apis) ? data.apis : [];
}

export async function apiAdminUpdateApi(
  id: string,
  patch: { enabled?: boolean; timeoutMs?: number; cacheTtlSec?: number; note?: string }
): Promise<AdminApiItem[]> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(`/api/admin/apis/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'include',
    headers,
    body: JSON.stringify(patch),
  });
  const data = await parseJsonSafe<{ apis?: AdminApiItem[] }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در ذخیره تنظیمات API.');
  }
  return Array.isArray(data.apis) ? data.apis : [];
}

export async function apiAdminTestApi(
  id: string
): Promise<{ health: AdminApiHealth; apis: AdminApiItem[] }> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(`/api/admin/apis/${encodeURIComponent(id)}/test`, {
    method: 'POST',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<{ health?: AdminApiHealth; apis?: AdminApiItem[] }>(res);
  if (!res.ok || !data.health) {
    throw new Error(data.error || 'خطا در تست اتصال API.');
  }
  return { health: data.health, apis: Array.isArray(data.apis) ? data.apis : [] };
}

export async function apiAdminTestAllApis(): Promise<AdminApiItem[]> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/apis/test-all', {
    method: 'POST',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<{ apis?: AdminApiItem[] }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در تست همه APIها.');
  }
  return Array.isArray(data.apis) ? data.apis : [];
}

export async function apiAdminClearApiCache(): Promise<{
  clearedMemoryEntries: number;
  clearedDiskFiles: number;
}> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/apis/clear-cache', {
    method: 'POST',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<{ clearedMemoryEntries?: number; clearedDiskFiles?: number }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در پاکسازی کش سرور.');
  }
  return {
    clearedMemoryEntries: data.clearedMemoryEntries ?? 0,
    clearedDiskFiles: data.clearedDiskFiles ?? 0,
  };
}

export async function apiAdminUpdateFeatureGate(
  featureId: SiteFeatureId,
  payload:
    | { mode: 'manual'; access: SiteFeatureAccessMode }
    | { mode: 'timed'; access: SiteFeatureAccessMode; durationMinutes: number }
    | { mode: 'clear_timed' }
): Promise<SiteFeaturePolicyPayload> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(`/api/admin/feature-gates/${encodeURIComponent(featureId)}`, {
    method: 'PUT',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<{ sitePolicy?: SiteFeaturePolicyPayload }>(res);
  if (!res.ok || !data.sitePolicy) {
    throw new Error(data.error || 'خطا در به‌روزرسانی سطح دسترسی بخش.');
  }
  return data.sitePolicy;
}

export async function apiAdminBulkFeatureGates(payload: {
  action: 'all_free' | 'all_vip' | 'timed_all_free' | 'timed_all_vip' | 'reset_defaults';
  durationMinutes?: number;
}): Promise<SiteFeaturePolicyPayload> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/feature-gates/bulk', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<{ sitePolicy?: SiteFeaturePolicyPayload }>(res);
  if (!res.ok || !data.sitePolicy) {
    throw new Error(data.error || 'خطا در اعمال تغییرات گروهی.');
  }
  return data.sitePolicy;
}

export async function apiAdminSetChatMenuEnabled(enabled: boolean): Promise<SiteFeaturePolicyPayload> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/site-settings/chat-menu', {
    method: 'PUT',
    credentials: 'include',
    headers,
    body: JSON.stringify({ enabled }),
  });
  const data = await parseJsonSafe<{ sitePolicy?: SiteFeaturePolicyPayload }>(res);
  if (!res.ok || !data.sitePolicy) {
    throw new Error(data.error || 'خطا در تغییر وضعیت منوی چت روم.');
  }
  return data.sitePolicy;
}

export async function apiAdminGetBackups(): Promise<{ settings: any; backups: any[] }> {
  const headers = await buildAuthHeaders(false);
  const res = await fetch('/api/admin/backups', {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<any>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در دریافت لیست بکاپ‌ها.');
  }
  return { settings: data.settings, backups: data.backups || [] };
}

export async function apiAdminCreateBackup(label?: string): Promise<{ settings: any; backups: any[]; backup: any }> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/backups/create', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ label }),
  });
  const data = await parseJsonSafe<any>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در ایجاد بکاپ سرور.');
  }
  return { settings: data.settings, backups: data.backups || [], backup: data.backup };
}

export async function apiAdminRestoreBackup(backupId?: string, payload?: any): Promise<void> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/backups/restore', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ backupId, payload }),
  });
  const data = await parseJsonSafe<any>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در بازنشانی بکاپ.');
  }
}

export async function apiAdminUpdateBackupSettings(frequency: string, autoDriveSync?: boolean): Promise<{ settings: any; backups: any[] }> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch('/api/admin/backups/settings', {
    method: 'PUT',
    credentials: 'include',
    headers,
    body: JSON.stringify({ frequency, autoDriveSync }),
  });
  const data = await parseJsonSafe<any>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در به‌روزرسانی تنظیمات پشتیبان‌گیری.');
  }
  return { settings: data.settings, backups: data.backups || [] };
}

export async function apiAdminDeleteServerBackup(backupId: string): Promise<any[]> {
  const headers = await buildAuthHeaders(true);
  const res = await fetch(`/api/admin/backups/${encodeURIComponent(backupId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers,
  });
  const data = await parseJsonSafe<any>(res);
  if (!res.ok) {
    throw new Error(data.error || 'خطا در حذف فایل بکاپ سرور.');
  }
  return data.backups || [];
}

export async function buildPremiumFetchHeaders(walletAddress?: string | null): Promise<Record<string, string>> {
  return buildAuthHeaders(true, walletAddress);
}

