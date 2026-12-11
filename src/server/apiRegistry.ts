import fs from 'fs';
import path from 'path';
import type { AdminApiCategory, AdminApiItem, AdminApiHealth } from '../types/access.ts';

export type ManagedApiId =
  | 'oanda'
  | 'yahoo_forex'
  | 'twelvedata'
  | 'binance_vision'
  | 'mexc'
  | 'dexscreener'
  | 'geckoterminal'
  | 'dexpaprika'
  | 'tradingstrategy'
  | 'thegraph'
  | 'telegram'
  | 'firebase';

interface ManagedApiDefinition {
  id: ManagedApiId;
  name: string;
  category: AdminApiCategory;
  endpointHost: string;
  description: string;
  authMode: 'none' | 'optional_env' | 'config_file';
  envVars: string[];
  defaultTimeoutMs: number;
  defaultCacheTtlSec: number;
  probeUrl: () => string | null;
  probeHeaders?: () => Record<string, string>;
}

interface PersistedApiOverride {
  enabled: boolean;
  timeoutMs: number;
  cacheTtlSec: number;
  note: string;
  updatedAtMs: number;
}

interface PersistedApiConfigFile {
  version: 1;
  overrides: Partial<Record<ManagedApiId, PersistedApiOverride>>;
}

const YAHOO_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const API_DEFINITIONS: ManagedApiDefinition[] = [
  {
    id: 'oanda',
    name: 'OANDA v20 (Forex & Gold)',
    category: 'forex',
    endpointHost: 'api-fxpractice.oanda.com',
    description: 'دیتای لایو استریم و تاریخچه عمیق ۵٬۰۰۰ کندلی فارکس و طلا (اکانت دمو یا واقعی)',
    authMode: 'optional_env',
    envVars: ['OANDA_API_TOKEN', 'OANDA_ACCOUNT_ID', 'OANDA_ENV'],
    defaultTimeoutMs: 12000,
    defaultCacheTtlSec: 120,
    probeUrl: () => {
      const token = (process.env.OANDA_API_TOKEN || '').trim();
      if (!token) return null;
      const env = (process.env.OANDA_ENV || 'practice').trim().toLowerCase() === 'live' ? 'live' : 'practice';
      const base = env === 'live' ? 'https://api-fxtrade.oanda.com' : 'https://api-fxpractice.oanda.com';
      return `${base}/v3/instruments/EUR_USD/candles?granularity=M15&count=2&price=M`;
    },
    probeHeaders: () => ({
      Authorization: `Bearer ${(process.env.OANDA_API_TOKEN || '').trim()}`,
      'Accept-Datetime-Format': 'UNIX',
    }),
  },
  {
    id: 'yahoo_forex',
    name: 'Yahoo Finance v8 (Forex & Gold Free)',
    category: 'forex',
    endpointHost: 'query1.finance.yahoo.com',
    description: 'فید رایگان بدون کلید برای جفت‌ارزهای فارکس، انس جهانی طلا (GC=F)، نقره و نفت',
    authMode: 'none',
    envVars: [],
    defaultTimeoutMs: 10000,
    defaultCacheTtlSec: 120,
    probeUrl: () => 'https://query1.finance.yahoo.com/v8/finance/chart/EURUSD=X?interval=15m&range=1d',
    probeHeaders: () => ({ 'User-Agent': YAHOO_UA, Accept: 'application/json' }),
  },
  {
    id: 'twelvedata',
    name: 'Twelve Data (Forex Backup)',
    category: 'forex',
    endpointHost: 'api.twelvedata.com',
    description: 'منبع پشتیبان کندل‌های فارکس و کالا در صورت تنظیم کلید در سرور',
    authMode: 'optional_env',
    envVars: ['TWELVEDATA_API_KEY'],
    defaultTimeoutMs: 12000,
    defaultCacheTtlSec: 180,
    probeUrl: () => {
      const key = (process.env.TWELVEDATA_API_KEY || '').trim();
      if (!key) return null;
      return `https://api.twelvedata.com/time_series?symbol=EUR/USD&interval=15min&outputsize=2&apikey=${encodeURIComponent(key)}`;
    },
  },
  {
    id: 'binance_vision',
    name: 'Binance Vision (CEX Spot & Archive)',
    category: 'cex',
    endpointHost: 'data-api.binance.vision',
    description: 'کندل‌های لحظه‌ای و آرشیو عمیق چندساله تا ۳٬۰۰۰٬۰۰۰ کندل ارزهای دیجیتال',
    authMode: 'none',
    envVars: [],
    defaultTimeoutMs: 8000,
    defaultCacheTtlSec: 60,
    probeUrl: () => 'https://data-api.binance.vision/api/v3/ping',
  },
  {
    id: 'mexc',
    name: 'MEXC Spot API',
    category: 'cex',
    endpointHost: 'api.mexc.com',
    description: 'قیمت زنده، تیکر ۲۴ ساعته و لیست کامل جفت‌ارزهای صرافی MEXC',
    authMode: 'none',
    envVars: [],
    defaultTimeoutMs: 6000,
    defaultCacheTtlSec: 60,
    probeUrl: () => 'https://api.mexc.com/api/v3/ping',
  },
  {
    id: 'dexscreener',
    name: 'DexScreener API',
    category: 'dex',
    endpointHost: 'api.dexscreener.com',
    description: 'جستجوی استخرهای DEX، نقدینگی، حجم ۵ دقیقه و تیکر لحظه‌ای توکن‌های آن‌چین',
    authMode: 'none',
    envVars: [],
    defaultTimeoutMs: 8000,
    defaultCacheTtlSec: 45,
    probeUrl: () => 'https://api.dexscreener.com/latest/dex/search?q=WETH',
  },
  {
    id: 'geckoterminal',
    name: 'GeckoTerminal API',
    category: 'dex',
    endpointHost: 'api.geckoterminal.com',
    description: 'کندل‌های OHLCV، فی تایر و اطلاعات استخرهای صرافی غیرمتمرکز روی شبکه‌های مختلف',
    authMode: 'none',
    envVars: [],
    defaultTimeoutMs: 8000,
    defaultCacheTtlSec: 60,
    probeUrl: () => 'https://api.geckoterminal.com/api/v2/networks?page=1',
  },
  {
    id: 'dexpaprika',
    name: 'DexPaprika Multi-Chain Index',
    category: 'dex',
    endpointHost: 'api.dexpaprika.com',
    description: 'ایندکس صفحه‌بندی‌شده تا ۱٬۰۰۰ استخر در هر شبکه بلاکچین برای اسکرینر بازار',
    authMode: 'none',
    envVars: [],
    defaultTimeoutMs: 9000,
    defaultCacheTtlSec: 90,
    probeUrl: () => 'https://api.dexpaprika.com/networks',
  },
  {
    id: 'tradingstrategy',
    name: 'TradingStrategy.ai (EVM DEX)',
    category: 'dex',
    endpointHost: 'tradingstrategy.ai',
    description: 'تاریخچه رایگان و چندساله کندل استخرهای Uniswap و PancakeSwap روی EVM',
    authMode: 'none',
    envVars: [],
    defaultTimeoutMs: 10000,
    defaultCacheTtlSec: 300,
    probeUrl: () => 'https://tradingstrategy.ai/api/chains',
  },
  {
    id: 'thegraph',
    name: 'The Graph / Pinax Token API',
    category: 'dex',
    endpointHost: 'api.pinax.network',
    description: 'تاریخچه دقیق OHLCV آن‌چین شبکه‌های EVM (در صورت تنظیم کلید در سرور)',
    authMode: 'optional_env',
    envVars: ['THEGRAPH_TOKEN_API_KEY'],
    defaultTimeoutMs: 10000,
    defaultCacheTtlSec: 300,
    probeUrl: () => {
      const key = (process.env.THEGRAPH_TOKEN_API_KEY || '').trim();
      if (!key) return null;
      return 'https://auth.thegraph.market/v1/auth/issue';
    },
  },
  {
    id: 'telegram',
    name: 'Telegram Bot API (Alerts)',
    category: 'alerts',
    endpointHost: 'api.telegram.org',
    description: 'ارسال خودکار هشدارهای قیمت، والیوم، اسیلاتور و پاین اسکریپت ۲۴/۷ به تلگرام',
    authMode: 'optional_env',
    envVars: ['TELEGRAM_BOT_TOKEN'],
    defaultTimeoutMs: 7000,
    defaultCacheTtlSec: 0,
    probeUrl: () => {
      const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      if (!token) return 'https://api.telegram.org';
      return `https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`;
    },
  },
  {
    id: 'firebase',
    name: 'Firebase Auth & Firestore',
    category: 'auth',
    endpointHost: 'firestore.googleapis.com',
    description: 'ورود با حساب گوگل و همگام‌سازی ابری اسکریپت‌ها و تنظیمات کاربران',
    authMode: 'config_file',
    envVars: [],
    defaultTimeoutMs: 8000,
    defaultCacheTtlSec: 0,
    probeUrl: () => 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
  },
];

const API_DEF_MAP = new Map<ManagedApiId, ManagedApiDefinition>(
  API_DEFINITIONS.map((d) => [d.id, d])
);

const healthMap = new Map<ManagedApiId, AdminApiHealth>();
let activeCacheDir = path.resolve(process.cwd(), '.cache');
let cachedOverrides: Partial<Record<ManagedApiId, PersistedApiOverride>> | null = null;

function getConfigFilePath(cacheDir: string): string {
  return path.resolve(cacheDir, 'admin-api-config.json');
}

function loadOverrides(cacheDir: string): Partial<Record<ManagedApiId, PersistedApiOverride>> {
  activeCacheDir = cacheDir;
  if (cachedOverrides) return cachedOverrides;
  const filePath = getConfigFilePath(cacheDir);
  try {
    if (fs.existsSync(filePath)) {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<PersistedApiConfigFile>;
      if (raw && raw.overrides && typeof raw.overrides === 'object') {
        cachedOverrides = raw.overrides;
        return cachedOverrides;
      }
    }
  } catch {
    // ignore corrupt config
  }
  cachedOverrides = {};
  return cachedOverrides;
}

function saveOverrides(cacheDir: string, overrides: Partial<Record<ManagedApiId, PersistedApiOverride>>): void {
  activeCacheDir = cacheDir;
  cachedOverrides = overrides;
  fs.mkdirSync(cacheDir, { recursive: true });
  const filePath = getConfigFilePath(cacheDir);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload: PersistedApiConfigFile = { version: 1, overrides };
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function initApiRegistry(cacheDir: string): void {
  loadOverrides(cacheDir);
}

export function isValidManagedApiId(id: string): id is ManagedApiId {
  return API_DEF_MAP.has(id as ManagedApiId);
}

export function isApiEnabled(id: ManagedApiId): boolean {
  const overrides = loadOverrides(activeCacheDir);
  const ov = overrides[id];
  return ov ? ov.enabled !== false : true;
}

export function getApiTimeoutMs(id: ManagedApiId): number {
  const def = API_DEF_MAP.get(id);
  const overrides = loadOverrides(activeCacheDir);
  const ov = overrides[id];
  if (ov && Number.isFinite(ov.timeoutMs) && ov.timeoutMs >= 1500 && ov.timeoutMs <= 60000) {
    return ov.timeoutMs;
  }
  return def?.defaultTimeoutMs ?? 10000;
}

function computeSecretConfigured(def: ManagedApiDefinition): { configured: boolean; statusText: string } {
  if (def.authMode === 'none') {
    return { configured: true, statusText: 'رایگان بدون نیاز به کلید' };
  }
  if (def.authMode === 'config_file') {
    const fbPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const exists = fs.existsSync(fbPath);
    return {
      configured: exists,
      statusText: exists ? 'پیکربندی شده (Firebase Config)' : 'پیکربندی نشده',
    };
  }
  const primaryVar = def.envVars[0];
  const primarySet = Boolean(primaryVar && (process.env[primaryVar] || '').trim().length > 0);
  if (def.id === 'oanda') {
    const hasAcc = Boolean((process.env.OANDA_ACCOUNT_ID || '').trim().length > 0);
    const env = (process.env.OANDA_ENV || 'practice').trim().toLowerCase() === 'live' ? 'Live' : 'Demo';
    if (primarySet && hasAcc) {
      return { configured: true, statusText: `متصل (${env} + استریم لایو)` };
    }
    if (primarySet) {
      return { configured: true, statusText: `توکن تنظیم شده (${env})` };
    }
    return { configured: false, statusText: 'تنظیم نشده در سرور (اختیاری)' };
  }
  return {
    configured: primarySet,
    statusText: primarySet ? 'تنظیم شده در سرور (ENV)' : 'تنظیم نشده در سرور (اختیاری)',
  };
}

export function listManagedApis(cacheDir: string): AdminApiItem[] {
  const overrides = loadOverrides(cacheDir);
  return API_DEFINITIONS.map((def) => {
    const ov = overrides[def.id];
    const secretState = computeSecretConfigured(def);
    return {
      id: def.id,
      name: def.name,
      category: def.category,
      endpointHost: def.endpointHost,
      description: def.description,
      authMode: def.authMode,
      envVars: def.envVars,
      secretConfigured: secretState.configured,
      secretStatusText: secretState.statusText,
      enabled: ov ? ov.enabled !== false : true,
      timeoutMs: ov?.timeoutMs ?? def.defaultTimeoutMs,
      cacheTtlSec: ov?.cacheTtlSec ?? def.defaultCacheTtlSec,
      note: ov?.note ?? '',
      updatedAtMs: ov?.updatedAtMs ?? null,
      health: healthMap.get(def.id) ?? null,
    };
  });
}

export function updateManagedApi(
  cacheDir: string,
  id: ManagedApiId,
  patch: { enabled?: boolean; timeoutMs?: number; cacheTtlSec?: number; note?: string }
): AdminApiItem[] {
  const def = API_DEF_MAP.get(id);
  if (!def) throw new Error('شناسه API نامعتبر است.');

  const overrides = { ...loadOverrides(cacheDir) };
  const prev = overrides[id];

  const enabled = typeof patch.enabled === 'boolean' ? patch.enabled : (prev?.enabled ?? true);
  const rawTimeout = typeof patch.timeoutMs === 'number' ? patch.timeoutMs : (prev?.timeoutMs ?? def.defaultTimeoutMs);
  const timeoutMs = Math.min(60000, Math.max(1500, Math.round(Number.isFinite(rawTimeout) ? rawTimeout : def.defaultTimeoutMs)));

  const rawTtl = typeof patch.cacheTtlSec === 'number' ? patch.cacheTtlSec : (prev?.cacheTtlSec ?? def.defaultCacheTtlSec);
  const cacheTtlSec = Math.min(3600, Math.max(0, Math.round(Number.isFinite(rawTtl) ? rawTtl : def.defaultCacheTtlSec)));

  const note = typeof patch.note === 'string' ? patch.note.trim().slice(0, 180) : (prev?.note ?? '');

  overrides[id] = {
    enabled,
    timeoutMs,
    cacheTtlSec,
    note,
    updatedAtMs: Date.now(),
  };

  saveOverrides(cacheDir, overrides);
  return listManagedApis(cacheDir);
}

export async function testManagedApi(cacheDir: string, id: ManagedApiId): Promise<AdminApiHealth> {
  const def = API_DEF_MAP.get(id);
  if (!def) {
    throw new Error('شناسه API نامعتبر است.');
  }

  const overrides = loadOverrides(cacheDir);
  const timeoutMs = overrides[id]?.timeoutMs ?? def.defaultTimeoutMs;
  const url = def.probeUrl();
  const checkedAtMs = Date.now();

  if (!url) {
    const res: AdminApiHealth = {
      status: 'unconfigured',
      statusCode: null,
      latencyMs: null,
      checkedAtMs,
      message: `متغیر ${def.envVars[0] || 'ENV'} در سرور تنظیم نشده است.`,
    };
    healthMap.set(id, res);
    return res;
  }

  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 10000));

  try {
    const headers = def.probeHeaders ? def.probeHeaders() : { Accept: 'application/json' };
    const response = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    const latencyMs = Date.now() - t0;

    // For unauthenticated Telegram root ping, 200/302/404 still confirms network reachability
    const isReachable =
      response.ok || (id === 'telegram' && !process.env.TELEGRAM_BOT_TOKEN && response.status < 500);

    const health: AdminApiHealth = {
      status: isReachable ? 'online' : 'error',
      statusCode: response.status,
      latencyMs,
      checkedAtMs: Date.now(),
      message: isReachable
        ? `پاسخ موفق در ${latencyMs} میلی‌ثانیه`
        : `پاسخ خطا از سرور مقصد (HTTP ${response.status})`,
    };
    healthMap.set(id, health);
    return health;
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const health: AdminApiHealth = {
      status: 'offline',
      statusCode: null,
      latencyMs,
      checkedAtMs: Date.now(),
      message: err instanceof Error && err.name === 'AbortError'
        ? 'زمان انتظار به پایان رسید (Timeout)'
        : 'اتصال به سرور مقصد برقرار نشد',
    };
    healthMap.set(id, health);
    return health;
  } finally {
    clearTimeout(timer);
  }
}

export async function testAllManagedApis(cacheDir: string): Promise<AdminApiItem[]> {
  await Promise.all(API_DEFINITIONS.map((def) => testManagedApi(cacheDir, def.id).catch(() => null)));
  return listManagedApis(cacheDir);
}
