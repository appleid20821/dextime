import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { runPineBacktestFromBuffer } from './src/lib/pineEngine.ts';
import type { BacktestSettings, MarketPair, MarketType } from './src/types/market.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '1mb' }));

const PORT = Number(process.env.PORT) || 3000;

const MEXC_BASE = 'https://api.mexc.com';
const BINANCE_VISION_API = 'https://data-api.binance.vision';
const BINANCE_VISION_ZIP = 'https://data.binance.vision/data/spot/monthly/klines';
const DEXSCREENER_API = 'https://api.dexscreener.com';
const GECKOTERMINAL_API = 'https://api.geckoterminal.com/api/v2';
const DEXPAPRIKA_API = 'https://api.dexpaprika.com';

const DEFAULT_SYMBOL = 'ETHUSDT';
const CRYPTO_GENESIS_MS = Date.UTC(2017, 7, 17, 0, 0, 0);
const MAX_CHART_CANDLES = 300_000;
const FLOATS_PER_CANDLE = 6; // timeSec, open, high, low, close, volume

const CACHE_DIR = path.resolve(__dirname, '.cache');
const MONTHS_CACHE_DIR = path.resolve(CACHE_DIR, 'months');
if (!fs.existsSync(MONTHS_CACHE_DIR)) {
  fs.mkdirSync(MONTHS_CACHE_DIR, { recursive: true });
}

const SYMBOL_REGEX = /^[A-Z0-9]{2,24}$/;
const CHAIN_REGEX = /^[a-z0-9-]{2,32}$/;
const ADDRESS_REGEX = /^[a-zA-Z0-9_-]{10,128}$/;

const DEX_CHAIN_TO_GECKO: Record<string, { geckoNetwork: string; label: string }> = {
  ethereum: { geckoNetwork: 'eth', label: 'Ethereum' },
  solana: { geckoNetwork: 'solana', label: 'Solana' },
  bsc: { geckoNetwork: 'bsc', label: 'BNB Chain' },
  base: { geckoNetwork: 'base', label: 'Base' },
  arbitrum: { geckoNetwork: 'arbitrum', label: 'Arbitrum' },
  polygon: { geckoNetwork: 'polygon_pos', label: 'Polygon' },
  avalanche: { geckoNetwork: 'avax', label: 'Avalanche' },
  optimism: { geckoNetwork: 'optimism', label: 'Optimism' },
  fantom: { geckoNetwork: 'ftm', label: 'Fantom' },
  ton: { geckoNetwork: 'ton', label: 'TON' },
  sui: { geckoNetwork: 'sui-network', label: 'Sui' },
  linea: { geckoNetwork: 'linea', label: 'Linea' },
  blast: { geckoNetwork: 'blast', label: 'Blast' },
  scroll: { geckoNetwork: 'scroll', label: 'Scroll' },
  mantle: { geckoNetwork: 'mantle', label: 'Mantle' },
  zksync: { geckoNetwork: 'zksync', label: 'zkSync' },
  cronos: { geckoNetwork: 'cro', label: 'Cronos' },
  sei: { geckoNetwork: 'sei-evm', label: 'Sei' },
  celo: { geckoNetwork: 'celo', label: 'Celo' },
  gnosis: { geckoNetwork: 'xdai', label: 'Gnosis' },
  sonic: { geckoNetwork: 'sonic', label: 'Sonic' },
  berachain: { geckoNetwork: 'berachain', label: 'Berachain' },
  hyperevm: { geckoNetwork: 'hyperevm', label: 'HyperEVM' },
  pulsechain: { geckoNetwork: 'pulsechain', label: 'PulseChain' },
  tron: { geckoNetwork: 'tron', label: 'Tron' },
  aptos: { geckoNetwork: 'aptos', label: 'Aptos' },
  robinhood: { geckoNetwork: 'robinhood', label: 'Robinhood' },
  elysium: { geckoNetwork: 'elysium', label: 'Elysium' },
};

const KNOWN_QUOTE_ASSETS = ['USDT', 'USDC', 'FDUSD', 'BUSD', 'BTC', 'ETH', 'BNB', 'EUR', 'TRY', 'SOL'];

const POPULAR_CEX_SYMBOLS = [
  'ETHUSDT',
  'BTCUSDT',
  'SOLUSDT',
  'BNBUSDT',
  'XRPUSDT',
  'DOGEUSDT',
  'PEPEUSDT',
  'SUIUSDT',
  'TONUSDT',
  'AVAXUSDT',
  'LINKUSDT',
  'ARBUSDT',
  'ADAUSDT',
  'TRXUSDT',
  'WIFUSDT',
  'SHIBUSDT',
];

const PERSIAN_QUERY_ALIASES: Record<string, string> = {
  'اتریوم': 'ETH',
  'اتر': 'ETH',
  'بیت کوین': 'BTC',
  'بیتکوین': 'BTC',
  'سولانا': 'SOL',
  'بی ان بی': 'BNB',
  'بایننس': 'BNB',
  'تتر': 'USDT',
  'پپه': 'PEPE',
  'دوج': 'DOGE',
  'دوج کوین': 'DOGE',
  'شیبا': 'SHIB',
  'پالیگان': 'polygon',
  'متیک': 'POL',
  'آربیتروم': 'arbitrum',
  'اربیتروم': 'arbitrum',
  'بیس': 'base',
  'آوالانچ': 'avalanche',
  'ترون': 'tron',
  'ریپل': 'XRP',
  'کاردانو': 'ADA',
  'سویی': 'SUI',
  'تون': 'TON',
  'یونی': 'UNI',
  'لینک': 'LINK',
  'چین لینک': 'LINK',
  'اپتیمیزم': 'optimism',
  'فانتوم': 'fantom',
  'سونیک': 'sonic',
  'رابینهود': 'robinhood',
  'رابین هود': 'robinhood',
  'رابین‌هود': 'robinhood',
  'الیسیوم': 'elysium',
  'السیوم': 'elysium',
  'الیزیوم': 'elysium',
};

interface ChainSearchProfile {
  network: string;
  strictChainFilter?: boolean;
  primaryTokenAddress?: string;
  wrappedTokens: { chainId: string; address: string }[];
  extraDexQueries: string[];
  geckoDexIds?: string[];
}

const ETH_PROFILE: ChainSearchProfile = {
  network: 'ethereum',
  primaryTokenAddress: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
  wrappedTokens: [
    { chainId: 'ethereum', address: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2' },
    { chainId: 'base', address: '0x4200000000000000000000000000000000000006' },
    { chainId: 'arbitrum', address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1' },
    { chainId: 'optimism', address: '0x4200000000000000000000000000000000000006' },
    { chainId: 'bsc', address: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8' },
    { chainId: 'robinhood', address: '0x0bd7d308f8e1639fab988df18a8011f41eacad73' },
  ],
  extraDexQueries: ['WETH', 'WETH USDC', 'WETH USDT'],
};

const SOL_PROFILE: ChainSearchProfile = {
  network: 'solana',
  primaryTokenAddress: 'So11111111111111111111111111111111111111112',
  wrappedTokens: [
    { chainId: 'solana', address: 'So11111111111111111111111111111111111111112' },
  ],
  extraDexQueries: ['SOL USDC', 'WSOL'],
};

const BNB_PROFILE: ChainSearchProfile = {
  network: 'bsc',
  primaryTokenAddress: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  wrappedTokens: [
    { chainId: 'bsc', address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' },
  ],
  extraDexQueries: ['WBNB', 'WBNB USDT'],
};

const BASE_PROFILE: ChainSearchProfile = {
  network: 'base',
  strictChainFilter: true,
  primaryTokenAddress: '0x4200000000000000000000000000000000000006',
  wrappedTokens: [
    { chainId: 'base', address: '0x4200000000000000000000000000000000000006' },
  ],
  extraDexQueries: ['base WETH'],
};

const ROBINHOOD_PROFILE: ChainSearchProfile = {
  network: 'robinhood',
  strictChainFilter: true,
  primaryTokenAddress: '0x0bd7d308f8e1639fab988df18a8011f41eacad73',
  wrappedTokens: [
    { chainId: 'robinhood', address: '0x0bd7d308f8e1639fab988df18a8011f41eacad73' },
    { chainId: 'robinhood', address: '0x5fc5360d0400a0fd4f2af552add042d716f1d168' },
  ],
  extraDexQueries: ['USDG'],
};

const ELYSIUM_PROFILE: ChainSearchProfile = {
  network: 'elysium',
  strictChainFilter: true,
  wrappedTokens: [
    { chainId: 'elysium', address: '0xba876237b0f021a6c6d852d6c26e107997cc5e81' },
    { chainId: 'elysium', address: '0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65' },
    { chainId: 'elysium', address: '0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0' },
    { chainId: 'elysium', address: '0x063f7cc5339f92a5fd7baf3d22233044fda1f327' },
  ],
  extraDexQueries: ['WHYPE', 'KNTQ', 'MONTRA'],
  geckoDexIds: ['uniswap-v4-elysium', 'uniswap-v3-elysium', 'aero-slipstream-elysium', 'montra'],
};

const ARB_PROFILE: ChainSearchProfile = {
  network: 'arbitrum',
  primaryTokenAddress: '0x82af49447d8a07e3bd95bd0d56f35241523fbab1',
  wrappedTokens: [
    { chainId: 'arbitrum', address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1' },
    { chainId: 'arbitrum', address: '0x912CE59144191C1204E64559FE8253a0e49E6548' },
  ],
  extraDexQueries: ['ARB USDC'],
};

const POLYGON_PROFILE: ChainSearchProfile = {
  network: 'polygon',
  primaryTokenAddress: '0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270',
  wrappedTokens: [
    { chainId: 'polygon', address: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270' },
  ],
  extraDexQueries: ['WPOL', 'WMATIC'],
};

const AVAX_PROFILE: ChainSearchProfile = {
  network: 'avalanche',
  primaryTokenAddress: '0xb31f66aa3c1e785363f0875a1b74e27b85fd66c7',
  wrappedTokens: [
    { chainId: 'avalanche', address: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7' },
  ],
  extraDexQueries: ['WAVAX'],
};

const CHAIN_SEARCH_PROFILES: Record<string, ChainSearchProfile> = {
  eth: ETH_PROFILE,
  ethereum: ETH_PROFILE,
  weth: ETH_PROFILE,
  ether: ETH_PROFILE,
  sol: SOL_PROFILE,
  solana: SOL_PROFILE,
  wsol: SOL_PROFILE,
  bnb: BNB_PROFILE,
  bsc: BNB_PROFILE,
  wbnb: BNB_PROFILE,
  base: BASE_PROFILE,
  arb: ARB_PROFILE,
  arbitrum: ARB_PROFILE,
  pol: POLYGON_PROFILE,
  matic: POLYGON_PROFILE,
  polygon: POLYGON_PROFILE,
  avax: AVAX_PROFILE,
  avalanche: AVAX_PROFILE,
  op: { network: 'optimism', wrappedTokens: [], extraDexQueries: [] },
  optimism: { network: 'optimism', wrappedTokens: [], extraDexQueries: [] },
  sui: { network: 'sui', wrappedTokens: [], extraDexQueries: [] },
  ton: { network: 'ton', wrappedTokens: [], extraDexQueries: [] },
  linea: { network: 'linea', wrappedTokens: [], extraDexQueries: [] },
  scroll: { network: 'scroll', wrappedTokens: [], extraDexQueries: [] },
  zksync: { network: 'zksync', wrappedTokens: [], extraDexQueries: [] },
  sonic: { network: 'sonic', wrappedTokens: [], extraDexQueries: [] },
  mantle: { network: 'mantle', wrappedTokens: [], extraDexQueries: [] },
  tron: { network: 'tron', wrappedTokens: [], extraDexQueries: [] },
  trx: { network: 'tron', wrappedTokens: [], extraDexQueries: [] },
  apt: { network: 'aptos', wrappedTokens: [], extraDexQueries: [] },
  aptos: { network: 'aptos', wrappedTokens: [], extraDexQueries: [] },
  fantom: { network: 'fantom', wrappedTokens: [], extraDexQueries: [] },
  ftm: { network: 'fantom', wrappedTokens: [], extraDexQueries: [] },
  berachain: { network: 'berachain', strictChainFilter: true, wrappedTokens: [], extraDexQueries: [] },
  cronos: { network: 'cronos', strictChainFilter: true, wrappedTokens: [], extraDexQueries: [] },
  cro: { network: 'cronos', wrappedTokens: [], extraDexQueries: [] },
  robinhood: ROBINHOOD_PROFILE,
  robinhoodchain: ROBINHOOD_PROFILE,
  elysium: ELYSIUM_PROFILE,
};

const DEXPAPRIKA_SUPPORTED_NETWORKS = new Set<string>([
  'ethereum',
  'solana',
  'bsc',
  'base',
  'arbitrum',
  'polygon',
  'avalanche',
  'optimism',
  'fantom',
  'ton',
  'sui',
  'linea',
  'scroll',
  'mantle',
  'zksync',
  'cronos',
  'sei',
  'celo',
  'sonic',
  'berachain',
  'hyperevm',
  'tron',
  'aptos',
  'robinhood',
]);

const CURSOR_REGEX = /^volmax:\d+(?:\.\d{1,6})?$/;

function normalizeUserSearchQuery(raw: string): string {
  const trimmed = raw.trim().slice(0, 128);
  const direct = PERSIAN_QUERY_ALIASES[trimmed];
  if (direct) return direct;
  const compact = trimmed.replace(/\s+/g, ' ');
  return PERSIAN_QUERY_ALIASES[compact] ?? trimmed;
}

const KNOWN_COIN_NAMES: Record<string, string> = {
  BTC: 'Bitcoin',
  ETH: 'Ethereum',
  SOL: 'Solana',
  BNB: 'BNB',
  XRP: 'XRP',
  DOGE: 'Dogecoin',
  PEPE: 'Pepe',
  SUI: 'Sui',
  TON: 'Toncoin',
  AVAX: 'Avalanche',
  LINK: 'Chainlink',
  ARB: 'Arbitrum',
  ADA: 'Cardano',
  TRX: 'TRON',
  WIF: 'dogwifhat',
  SHIB: 'Shiba Inu',
  DOT: 'Polkadot',
  UNI: 'Uniswap',
  OP: 'Optimism',
  NEAR: 'NEAR Protocol',
  APT: 'Aptos',
  LTC: 'Litecoin',
  BCH: 'Bitcoin Cash',
  AAVE: 'Aave',
  INJ: 'Injective',
  BONK: 'Bonk',
  FLOKI: 'FLOKI',
  TAO: 'Bittensor',
  RENDER: 'Render',
  FET: 'Artificial Superintelligence',
  KAS: 'Kaspa',
  HBAR: 'Hedera',
  XLM: 'Stellar',
  ATOM: 'Cosmos',
  FIL: 'Filecoin',
  POL: 'Polygon',
  MATIC: 'Polygon',
};

interface IntervalMeta {
  mexc: string;
  binance: string;
  ms: number;
  geckoTf: 'minute' | 'hour' | 'day';
  geckoAgg: number;
  resampleSec?: number;
}

const INTERVAL_CONFIG: Record<string, IntervalMeta> = {
  '1m': { mexc: '1m', binance: '1m', ms: 60_000, geckoTf: 'minute', geckoAgg: 1 },
  '5m': { mexc: '5m', binance: '5m', ms: 5 * 60_000, geckoTf: 'minute', geckoAgg: 5 },
  '15m': { mexc: '15m', binance: '15m', ms: 15 * 60_000, geckoTf: 'minute', geckoAgg: 15 },
  '30m': { mexc: '30m', binance: '30m', ms: 30 * 60_000, geckoTf: 'minute', geckoAgg: 15, resampleSec: 1800 },
  '1h': { mexc: '60m', binance: '1h', ms: 60 * 60_000, geckoTf: 'hour', geckoAgg: 1 },
  '4h': { mexc: '4h', binance: '4h', ms: 4 * 60 * 60_000, geckoTf: 'hour', geckoAgg: 4 },
  '1d': { mexc: '1d', binance: '1d', ms: 24 * 60 * 60_000, geckoTf: 'day', geckoAgg: 1 },
  '1w': { mexc: '1W', binance: '1w', ms: 7 * 24 * 60 * 60_000, geckoTf: 'day', geckoAgg: 1, resampleSec: 604800 },
};

export interface Candle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface TickerPayload {
  symbol: string;
  exchange: string;
  lastPrice: number;
  priceChange: number;
  priceChangePercent: number;
  highPrice: number;
  lowPrice: number;
  volume: number;
  quoteVolume: number;
  openPrice: number;
  liquidityUsd?: number;
  baseAddress?: string;
  quoteAddress?: string;
  pairAddress?: string;
  updatedAt: number;
}

interface RawTicker24h {
  symbol: string;
  lastPrice: string;
  priceChange: string;
  priceChangePercent: string;
  highPrice: string;
  lowPrice: string;
  volume: string;
  quoteVolume: string;
  openPrice: string;
}

interface CexCatalogEntry {
  symbol: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseName?: string;
  cexSources: ('binance' | 'mexc')[];
  lastPrice: number;
  priceChangePercent: number;
  quoteVolume: number;
}

interface CachedDataset {
  cacheKey: string;
  interval: string;
  source: string;
  updatedAt: number;
  buffer: Float64Array;
  count: number;
}

interface MarketRequest {
  marketType: MarketType;
  symbol: string;
  chainId?: string;
  pairAddress?: string;
}

const memoryDatasets = new Map<string, CachedDataset>();
let cexCatalogCache: { updatedAt: number; entries: CexCatalogEntry[]; bySymbol: Map<string, CexCatalogEntry> } | null =
  null;
let cexCatalogInFlight: Promise<Map<string, CexCatalogEntry>> | null = null;

function safeCachePath(baseDir: string, fileName: string): string {
  const sanitized = fileName.replace(/[^a-zA-Z0-9_.-]/g, '_');
  const resolved = path.resolve(baseDir, sanitized);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid cache file path');
  }
  return resolved;
}

function parseMarketQuery(query: Record<string, unknown>): MarketRequest {
  const rawType = typeof query.marketType === 'string' ? query.marketType.trim().toLowerCase() : 'cex';
  if (rawType === 'dex') {
    const chainId = typeof query.chainId === 'string' ? query.chainId.trim().toLowerCase() : '';
    const pairAddress = typeof query.pairAddress === 'string' ? query.pairAddress.trim() : '';
    if (!CHAIN_REGEX.test(chainId) || !(chainId in DEX_CHAIN_TO_GECKO)) {
      throw new Error('شبکه بلاکچین انتخاب‌شده پشتیبانی نمی‌شود.');
    }
    if (!ADDRESS_REGEX.test(pairAddress)) {
      throw new Error('آدرس جفت‌ارز (Pool Address) نامعتبر است.');
    }
    return {
      marketType: 'dex',
      symbol: `${chainId}:${pairAddress}`,
      chainId,
      pairAddress,
    };
  }

  const rawInput =
    typeof query.symbol === 'string' && query.symbol.trim()
      ? query.symbol.trim().toUpperCase()
      : DEFAULT_SYMBOL;
  if (!/^[A-Z0-9/_-]{2,26}$/.test(rawInput)) {
    throw new Error('نماد جفت‌ارز نامعتبر است.');
  }
  const rawSymbol = rawInput.replace(/[/_-]/g, '');
  if (!SYMBOL_REGEX.test(rawSymbol)) {
    throw new Error('نماد جفت‌ارز نامعتبر است.');
  }
  return {
    marketType: 'cex',
    symbol: rawSymbol,
  };
}

function makeDatasetCacheKey(market: MarketRequest, interval: string): string {
  if (market.marketType === 'dex' && market.chainId && market.pairAddress) {
    const hash = crypto.createHash('sha256').update(market.pairAddress).digest('hex').slice(0, 20);
    return `dex_${market.chainId}_${hash}_${interval}`;
  }
  return `cex_${market.symbol.toLowerCase()}_${interval}`;
}

function getCacheFilePath(cacheKey: string): string {
  return safeCachePath(CACHE_DIR, `${cacheKey}.f64`);
}

function loadDiskCache(cacheKey: string, interval: string, defaultSource: string): CachedDataset | null {
  const existing = memoryDatasets.get(cacheKey);
  if (existing) return existing;

  const filePath = getCacheFilePath(cacheKey);
  if (!fs.existsSync(filePath)) return null;

  try {
    const raw = fs.readFileSync(filePath);
    if (raw.byteLength < FLOATS_PER_CANDLE * 8 || raw.byteLength % (FLOATS_PER_CANDLE * 8) !== 0) {
      return null;
    }
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    const buffer = new Float64Array(copy.buffer);
    const count = buffer.length / FLOATS_PER_CANDLE;
    const stat = fs.statSync(filePath);
    const ds: CachedDataset = {
      cacheKey,
      interval,
      source: defaultSource,
      updatedAt: stat.mtimeMs,
      buffer,
      count,
    };
    memoryDatasets.set(cacheKey, ds);
    return ds;
  } catch {
    return null;
  }
}

function saveDiskCache(cacheKey: string, interval: string, candles: Candle[], source: string): CachedDataset {
  const buffer = new Float64Array(candles.length * FLOATS_PER_CANDLE);
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const off = i * FLOATS_PER_CANDLE;
    buffer[off] = c.time;
    buffer[off + 1] = c.open;
    buffer[off + 2] = c.high;
    buffer[off + 3] = c.low;
    buffer[off + 4] = c.close;
    buffer[off + 5] = c.volume;
  }

  const filePath = getCacheFilePath(cacheKey);
  const nodeBuf = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  fs.writeFileSync(filePath, nodeBuf);

  const ds: CachedDataset = {
    cacheKey,
    interval,
    source,
    updatedAt: Date.now(),
    buffer,
    count: candles.length,
  };
  memoryDatasets.set(cacheKey, ds);
  return ds;
}

function bufferToCandleMap(buf: Float64Array): Map<number, Candle> {
  const map = new Map<number, Candle>();
  const count = buf.length / FLOATS_PER_CANDLE;
  for (let i = 0; i < count; i++) {
    const off = i * FLOATS_PER_CANDLE;
    const time = buf[off];
    map.set(time, {
      time,
      open: buf[off + 1],
      high: buf[off + 2],
      low: buf[off + 3],
      close: buf[off + 4],
      volume: buf[off + 5],
    });
  }
  return map;
}

async function fetchJsonWithRetry<T>(
  url: string,
  timeoutMs = 9000,
  retries = 3,
  extraHeaders?: Record<string, string>
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'ETHLab-ChartClient/2.0',
          ...extraHeaders,
        },
      });
      if (response.status === 429) {
        const retryAfterSec = Number(response.headers.get('retry-after')) || 0;
        const waitMs = Math.min(4000, Math.max(600 * (attempt + 1), retryAfterSec * 1000));
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        throw new Error('HTTP 429 (Rate limit exceeded)');
      }
      if (response.status >= 500) {
        throw new Error(`HTTP ${response.status}`);
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return (await response.json()) as T;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Network request failed');
}

function normalizeTimestampToSec(rawTs: number): number {
  if (rawTs > 1e14) return Math.floor(rawTs / 1_000_000);
  if (rawTs > 1e11) return Math.floor(rawTs / 1_000);
  return Math.floor(rawTs);
}

function parseKlineRow(row: unknown[]): Candle {
  return {
    time: normalizeTimestampToSec(Number(row[0])),
    open: Number(row[1]),
    high: Number(row[2]),
    low: Number(row[3]),
    close: Number(row[4]),
    volume: Number(row[5]),
  };
}

function splitCexSymbol(symbol: string): { baseSymbol: string; quoteSymbol: string } | null {
  for (const quote of KNOWN_QUOTE_ASSETS) {
    if (symbol.endsWith(quote) && symbol.length > quote.length) {
      return {
        baseSymbol: symbol.slice(0, symbol.length - quote.length),
        quoteSymbol: quote,
      };
    }
  }
  return null;
}

// ---------------- Unified CEX Catalog (Binance Vision + MEXC) ----------------

async function getCexCatalog(forceFresh = false): Promise<Map<string, CexCatalogEntry>> {
  const now = Date.now();
  const maxAge = forceFresh ? 45_000 : 5 * 60_000;
  if (cexCatalogCache && now - cexCatalogCache.updatedAt < maxAge) {
    return cexCatalogCache.bySymbol;
  }
  if (cexCatalogInFlight) return cexCatalogInFlight;

  cexCatalogInFlight = (async () => {
    const bySymbol = new Map<string, CexCatalogEntry>();

    const [binanceRes, mexcRes] = await Promise.allSettled([
      fetchJsonWithRetry<RawTicker24h[]>(`${BINANCE_VISION_API}/api/v3/ticker/24hr`, 10_000, 1),
      fetchJsonWithRetry<RawTicker24h[]>(`${MEXC_BASE}/api/v3/ticker/24hr`, 10_000, 1),
    ]);

    if (binanceRes.status === 'fulfilled' && Array.isArray(binanceRes.value)) {
      for (const item of binanceRes.value) {
        if (!item.symbol || !SYMBOL_REGEX.test(item.symbol)) continue;
        const lastPrice = Number(item.lastPrice);
        const quoteVolume = Number(item.quoteVolume);
        if (!Number.isFinite(lastPrice) || lastPrice <= 0) continue;
        const parts = splitCexSymbol(item.symbol);
        if (!parts) continue;
        bySymbol.set(item.symbol, {
          symbol: item.symbol,
          baseSymbol: parts.baseSymbol,
          quoteSymbol: parts.quoteSymbol,
          baseName: KNOWN_COIN_NAMES[parts.baseSymbol],
          cexSources: ['binance'],
          lastPrice,
          priceChangePercent: Number(item.priceChangePercent) || 0,
          quoteVolume: Number.isFinite(quoteVolume) ? quoteVolume : 0,
        });
      }
    }

    if (mexcRes.status === 'fulfilled' && Array.isArray(mexcRes.value)) {
      for (const item of mexcRes.value) {
        if (!item.symbol || !SYMBOL_REGEX.test(item.symbol)) continue;
        const lastPrice = Number(item.lastPrice);
        const quoteVolume = Number(item.quoteVolume);
        if (!Number.isFinite(lastPrice) || lastPrice <= 0) continue;
        const parts = splitCexSymbol(item.symbol);
        if (!parts) continue;

        const existing = bySymbol.get(item.symbol);
        if (existing) {
          if (!existing.cexSources.includes('mexc')) {
            existing.cexSources.push('mexc');
          }
          if (existing.quoteVolume === 0 && Number.isFinite(quoteVolume)) {
            existing.quoteVolume = quoteVolume;
          }
        } else {
          bySymbol.set(item.symbol, {
            symbol: item.symbol,
            baseSymbol: parts.baseSymbol,
            quoteSymbol: parts.quoteSymbol,
            baseName: KNOWN_COIN_NAMES[parts.baseSymbol],
            cexSources: ['mexc'],
            lastPrice,
            // MEXC returns decimal ratio (e.g. 0.0132 = 1.32%)
            priceChangePercent: (Number(item.priceChangePercent) || 0) * 100,
            quoteVolume: Number.isFinite(quoteVolume) ? quoteVolume : 0,
          });
        }
      }
    }

    if (bySymbol.size > 0) {
      cexCatalogCache = {
        updatedAt: Date.now(),
        entries: Array.from(bySymbol.values()),
        bySymbol,
      };
    }
    return cexCatalogCache?.bySymbol ?? bySymbol;
  })().finally(() => {
    cexCatalogInFlight = null;
  });

  return cexCatalogInFlight;
}

function catalogEntryToMarketPair(entry: CexCatalogEntry): MarketPair {
  return {
    id: `cex:${entry.symbol}`,
    marketType: 'cex',
    displayPair: `${entry.baseSymbol} / ${entry.quoteSymbol}`,
    baseSymbol: entry.baseSymbol,
    quoteSymbol: entry.quoteSymbol,
    baseName: entry.baseName,
    symbol: entry.symbol,
    cexSources: entry.cexSources,
    priceUsd: entry.quoteSymbol === 'USDT' || entry.quoteSymbol === 'USDC' || entry.quoteSymbol === 'FDUSD'
      ? entry.lastPrice
      : entry.lastPrice,
    priceChange24h: entry.priceChangePercent,
    volume24hUsd: entry.quoteVolume,
  };
}

const GECKO_NETWORK_TO_CHAIN: Record<string, string> = Object.fromEntries(
  Object.entries(DEX_CHAIN_TO_GECKO).map(([chainId, meta]) => [meta.geckoNetwork, chainId])
);

interface DexScreenerPair {
  chainId?: string;
  dexId?: string;
  pairAddress?: string;
  labels?: string[];
  pairCreatedAt?: number;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  priceNative?: string;
  txns?: { m5?: { buys?: number; sells?: number } };
  volume?: { m5?: number; h1?: number; h6?: number; h24?: number };
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  liquidity?: { usd?: number };
}

interface GeckoPoolItem {
  id: string;
  attributes?: {
    address?: string;
    name?: string;
    pool_created_at?: string;
    base_token_price_usd?: string;
    reserve_in_usd?: string;
    volume_usd?: { m5?: string; m15?: string; m30?: string; h1?: string; h6?: string; h24?: string };
    price_change_percentage?: { m5?: string; h1?: string; h6?: string; h24?: string };
    transactions?: { m5?: { buys?: number; sells?: number } };
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

interface GeckoIncludedItem {
  id: string;
  type: string;
  attributes?: {
    address?: string;
    name?: string;
    symbol?: string;
  };
}

interface GeckoPoolResponse {
  data?: GeckoPoolItem[];
  included?: GeckoIncludedItem[];
}

function formatDexName(dexId: string, labels?: string[]): string {
  const pretty = dexId
    .split(/[-_]/g)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  const version = labels?.find((l) => /^v\d/i.test(l));
  return version && !pretty.toLowerCase().includes(version.toLowerCase()) ? `${pretty} ${version}` : pretty;
}

function inferProtocolFeeTier(
  dexId: string,
  labels?: string[]
): { pct: number | null; source: 'protocol' | 'unknown' } {
  const id = (dexId || '').toLowerCase();
  const labelStr = (labels ?? []).join(' ').toLowerCase();

  // Fixed-fee V2 / CPMM protocols
  if (id.includes('uniswap') && (id.includes('v2') || labelStr.includes('v2'))) {
    return { pct: 0.3, source: 'protocol' };
  }
  if (id.includes('sushiswap') && !id.includes('v3') && !labelStr.includes('v3')) {
    return { pct: 0.3, source: 'protocol' };
  }
  if (id.includes('quickswap') && (id.includes('v2') || labelStr.includes('v2'))) {
    return { pct: 0.3, source: 'protocol' };
  }
  if (id.includes('pancakeswap') && (id.includes('v2') || labelStr.includes('v2'))) {
    return { pct: 0.25, source: 'protocol' };
  }
  if (id === 'raydium' && !labelStr.includes('clmm')) {
    return { pct: 0.25, source: 'protocol' };
  }
  if (id.includes('raydium-cpmm') || id.includes('pumpswap') || id.includes('pump-fun')) {
    return { pct: 0.25, source: 'protocol' };
  }
  if ((id.includes('aerodrome') || id.includes('velodrome')) && !id.includes('slipstream')) {
    if (labelStr.includes('stable')) return { pct: 0.05, source: 'protocol' };
    return { pct: 0.3, source: 'protocol' };
  }
  if (id.includes('spookyswap') || id.includes('pangolin') || id.includes('camelot-v2')) {
    return { pct: 0.3, source: 'protocol' };
  }
  return { pct: null, source: 'unknown' };
}

function parseFeeTierFromPoolName(
  poolName: string,
  dexId: string
): { pct: number | null; source: 'exact' | 'protocol' | 'unknown' } {
  const match = poolName.match(/(\d+(?:\.\d+)?)\s*%/);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 20) {
      return { pct: parsed, source: 'exact' };
    }
  }
  return inferProtocolFeeTier(dexId);
}

function computePoolFees(
  vol: number | undefined,
  feeTierPct: number | null | undefined
): number | null {
  if (feeTierPct === null || feeTierPct === undefined || !Number.isFinite(feeTierPct)) return null;
  if (vol === undefined || !Number.isFinite(vol)) return null;
  return vol * (feeTierPct / 100);
}

function parseOptionalFinite(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function calcRateChangePct(currRate: number, prevRate: number): number | null {
  if (!Number.isFinite(currRate) || !Number.isFinite(prevRate)) return null;
  if (prevRate <= 0) {
    return currRate > 0 ? 999 : 0;
  }
  const pct = ((currRate - prevRate) / prevRate) * 100;
  if (!Number.isFinite(pct)) return null;
  return Math.max(-100, Math.min(9999, Math.round(pct * 10) / 10));
}

// Rolling in-memory 5m volume snapshots per pool (kept up to 75 minutes) for DexScreener-only fallback deltas
interface PoolFeeSnapshot {
  ts: number;
  vol5m: number;
}
const poolFeeSnapshotMap = new Map<string, PoolFeeSnapshot[]>();
const SNAPSHOT_MAX_AGE_MS = 75 * 60_000;
const SNAPSHOT_MAX_POOLS = 2500;

function recordPoolSnapshot(poolKey: string, vol5m: number | undefined): void {
  if (vol5m === undefined || !Number.isFinite(vol5m)) return;
  const now = Date.now();
  let list = poolFeeSnapshotMap.get(poolKey);
  if (!list) {
    if (poolFeeSnapshotMap.size >= SNAPSHOT_MAX_POOLS) {
      const oldestKey = poolFeeSnapshotMap.keys().next().value;
      if (oldestKey) poolFeeSnapshotMap.delete(oldestKey);
    }
    list = [];
    poolFeeSnapshotMap.set(poolKey, list);
  }
  // Avoid storing duplicates closer than 45s apart
  const last = list[list.length - 1];
  if (!last || now - last.ts >= 45_000) {
    list.push({ ts: now, vol5m });
  }
  // Prune entries older than 75 minutes
  while (list.length > 0 && now - list[0].ts > SNAPSHOT_MAX_AGE_MS) {
    list.shift();
  }
}

function getSnapshotDeltaPct(
  poolKey: string,
  currentVol5m: number | undefined,
  targetAgeMs: number,
  toleranceMs: number
): number | null {
  if (currentVol5m === undefined || !Number.isFinite(currentVol5m)) return null;
  const list = poolFeeSnapshotMap.get(poolKey);
  if (!list || list.length === 0) return null;
  const now = Date.now();
  let best: PoolFeeSnapshot | null = null;
  let bestDiff = Infinity;
  for (const snap of list) {
    const age = now - snap.ts;
    const diff = Math.abs(age - targetAgeMs);
    if (diff <= toleranceMs && diff < bestDiff) {
      bestDiff = diff;
      best = snap;
    }
  }
  if (!best) return null;
  return calcRateChangePct(currentVol5m, best.vol5m);
}

function computeFeeChangeMetrics(
  poolKey: string,
  vols: {
    m5?: number;
    m15?: number;
    m30?: number;
    h1?: number;
    h6?: number;
  }
): {
  feeChange10mPct: number | null;
  feeChange30mPct: number | null;
  feeChange1hPct: number | null;
} {
  recordPoolSnapshot(poolKey, vols.m5);

  // 10m fee change: exact (m5 vs prior 10m from m15) -> rolling 10m snapshot -> short-term rate (m5/5 vs prior 55m/55)
  let feeChange10mPct: number | null = null;
  if (vols.m5 !== undefined && vols.m15 !== undefined) {
    const currPerMin = vols.m5 / 5;
    const prev10mPerMin = Math.max(0, vols.m15 - vols.m5) / 10;
    feeChange10mPct = calcRateChangePct(currPerMin, prev10mPerMin);
  } else {
    feeChange10mPct = getSnapshotDeltaPct(poolKey, vols.m5, 10 * 60_000, 3 * 60_000);
    if (feeChange10mPct === null && vols.m5 !== undefined && vols.h1 !== undefined) {
      const currPerMin = vols.m5 / 5;
      const prev55mPerMin = Math.max(0, vols.h1 - vols.m5) / 55;
      feeChange10mPct = calcRateChangePct(currPerMin, prev55mPerMin);
    }
  }

  // 30m fee change: exact (m30 vs prior 30m from h1) -> rolling 30m snapshot -> 30m blended rate vs prior 5h baseline
  let feeChange30mPct: number | null = null;
  if (vols.m30 !== undefined && vols.h1 !== undefined) {
    const prev30m = Math.max(0, vols.h1 - vols.m30);
    feeChange30mPct = calcRateChangePct(vols.m30, prev30m);
  } else {
    feeChange30mPct = getSnapshotDeltaPct(poolKey, vols.m5, 30 * 60_000, 6 * 60_000);
    if (feeChange30mPct === null && vols.h1 !== undefined && vols.h6 !== undefined) {
      const m5 = vols.m5 ?? 0;
      const est30mPerMin = (m5 + Math.max(0, vols.h1 - m5) * (25 / 55)) / 30;
      const prev5hPerMin = Math.max(0, vols.h6 - vols.h1) / 300;
      feeChange30mPct = calcRateChangePct(est30mPerMin, prev5hPerMin);
    }
  }

  // 1h fee change: exact (h1 vs average hourly fees over prior 5h from h6) -> rolling 1h snapshot
  let feeChange1hPct: number | null = null;
  if (vols.h1 !== undefined && vols.h6 !== undefined) {
    const prev5hAvgPerHour = Math.max(0, vols.h6 - vols.h1) / 5;
    feeChange1hPct = calcRateChangePct(vols.h1, prev5hAvgPerHour);
  } else {
    feeChange1hPct = getSnapshotDeltaPct(poolKey, vols.m5, 60 * 60_000, 10 * 60_000);
  }

  return { feeChange10mPct, feeChange30mPct, feeChange1hPct };
}

function dexPairToMarketPair(p: DexScreenerPair): MarketPair | null {
  const chainId = (p.chainId ?? '').toLowerCase();
  const chainMeta = DEX_CHAIN_TO_GECKO[chainId];
  if (!chainMeta || !p.pairAddress || !ADDRESS_REGEX.test(p.pairAddress)) return null;

  const baseSym = (p.baseToken?.symbol ?? '').trim() || 'TOKEN';
  const quoteSym = (p.quoteToken?.symbol ?? '').trim() || 'USD';
  // Drop spam tokens with absurdly long garbage symbols (e.g. 10KB spam tickers)
  if (baseSym.length > 32 || quoteSym.length > 32) return null;
  const priceUsd = Number(p.priceUsd);
  const vol24h = parseOptionalFinite(p.volume?.h24) ?? 0;
  const vol6h = parseOptionalFinite(p.volume?.h6);
  const vol1h = parseOptionalFinite(p.volume?.h1);
  const vol5m = parseOptionalFinite(p.volume?.m5) ?? 0;
  const liqUsd = Number(p.liquidity?.usd ?? 0);
  const change24h = Number(p.priceChange?.h24 ?? 0);
  const change5m = Number(p.priceChange?.m5);
  const tx5m = (Number(p.txns?.m5?.buys ?? 0) || 0) + (Number(p.txns?.m5?.sells ?? 0) || 0);
  const createdMs = typeof p.pairCreatedAt === 'number' && p.pairCreatedAt > 0 ? p.pairCreatedAt : undefined;

  const fee = inferProtocolFeeTier(p.dexId ?? '', p.labels);
  const poolKey = `${chainId}:${p.pairAddress.toLowerCase()}`;
  const feeChanges = computeFeeChangeMetrics(poolKey, {
    m5: vol5m,
    h1: vol1h,
    h6: vol6h,
  });

  return {
    id: `dex:${chainId}:${p.pairAddress}`,
    marketType: 'dex',
    displayPair: `${baseSym} / ${quoteSym}`,
    baseSymbol: baseSym,
    quoteSymbol: quoteSym,
    baseName: p.baseToken?.name || baseSym,
    chainId,
    chainLabel: chainMeta.label,
    dexId: p.dexId ?? 'dex',
    dexLabel: formatDexName(p.dexId ?? 'DEX', p.labels),
    pairAddress: p.pairAddress,
    baseAddress: p.baseToken?.address,
    quoteAddress: p.quoteToken?.address,
    priceUsd: Number.isFinite(priceUsd) ? priceUsd : undefined,
    priceChange5m: Number.isFinite(change5m) ? change5m : undefined,
    priceChange24h: Number.isFinite(change24h) ? change24h : undefined,
    volume24hUsd: vol24h,
    volume6hUsd: vol6h,
    volume1hUsd: vol1h,
    volume5mUsd: vol5m,
    liquidityUsd: Number.isFinite(liqUsd) ? liqUsd : 0,
    pairCreatedAt: createdMs,
    feeTierPct: fee.pct,
    feeTierSource: fee.source,
    fees5mUsd: computePoolFees(vol5m, fee.pct),
    fees30mUsd: null,
    fees1hUsd: computePoolFees(vol1h, fee.pct),
    fees24hUsd: computePoolFees(vol24h, fee.pct),
    feeChange10mPct: feeChanges.feeChange10mPct,
    feeChange30mPct: feeChanges.feeChange30mPct,
    feeChange1hPct: feeChanges.feeChange1hPct,
    txns5m: tx5m,
  };
}

function geckoPoolToMarketPair(
  item: GeckoPoolItem,
  includedMap: Map<string, GeckoIncludedItem>
): MarketPair | null {
  const attrs = item.attributes;
  const pairAddress = attrs?.address?.trim();
  if (!pairAddress || !ADDRESS_REGEX.test(pairAddress)) return null;

  // Extract gecko network cleanly by stripping `_${address}` suffix from item.id
  const suffix = `_${pairAddress}`;
  const geckoNet = item.id.endsWith(suffix)
    ? item.id.slice(0, item.id.length - suffix.length)
    : item.id.split('_')[0];
  const chainId = GECKO_NETWORK_TO_CHAIN[geckoNet];
  if (!chainId) return null;
  const chainMeta = DEX_CHAIN_TO_GECKO[chainId];

  const baseId = item.relationships?.base_token?.data?.id ?? '';
  const quoteId = item.relationships?.quote_token?.data?.id ?? '';
  const dexId = item.relationships?.dex?.data?.id ?? 'dex';

  const baseInc = includedMap.get(baseId);
  const quoteInc = includedMap.get(quoteId);
  const dexInc = includedMap.get(dexId);

  const rawPoolName = attrs?.name ?? '';
  const cleanNameParts = rawPoolName.replace(/\s+\d+(?:\.\d+)?%.*$/, '').split('/').map((s) => s.trim());
  const baseSym = baseInc?.attributes?.symbol || cleanNameParts[0] || 'TOKEN';
  const quoteSym = quoteInc?.attributes?.symbol || cleanNameParts[1] || 'USD';
  const baseName = baseInc?.attributes?.name || baseSym;
  const baseAddress = baseInc?.attributes?.address || (baseId.startsWith(`${geckoNet}_`) ? baseId.slice(geckoNet.length + 1) : undefined);
  const quoteAddress = quoteInc?.attributes?.address || (quoteId.startsWith(`${geckoNet}_`) ? quoteId.slice(geckoNet.length + 1) : undefined);

  const priceUsd = Number(attrs?.base_token_price_usd);
  const vol24h = parseOptionalFinite(attrs?.volume_usd?.h24) ?? 0;
  const vol6h = parseOptionalFinite(attrs?.volume_usd?.h6);
  const vol1h = parseOptionalFinite(attrs?.volume_usd?.h1);
  const vol30m = parseOptionalFinite(attrs?.volume_usd?.m30);
  const vol15m = parseOptionalFinite(attrs?.volume_usd?.m15);
  const vol5m = parseOptionalFinite(attrs?.volume_usd?.m5) ?? 0;
  const liqUsd = Number(attrs?.reserve_in_usd ?? 0);
  const change24h = Number(attrs?.price_change_percentage?.h24);
  const change5m = Number(attrs?.price_change_percentage?.m5);
  const tx5m = (Number(attrs?.transactions?.m5?.buys ?? 0) || 0) + (Number(attrs?.transactions?.m5?.sells ?? 0) || 0);
  const createdMs = attrs?.pool_created_at ? Date.parse(attrs.pool_created_at) : NaN;

  const fee = parseFeeTierFromPoolName(rawPoolName, dexId);
  const poolKey = `${chainId}:${pairAddress.toLowerCase()}`;
  const feeChanges = computeFeeChangeMetrics(poolKey, {
    m5: vol5m,
    m15: vol15m,
    m30: vol30m,
    h1: vol1h,
    h6: vol6h,
  });

  return {
    id: `dex:${chainId}:${pairAddress}`,
    marketType: 'dex',
    displayPair: `${baseSym} / ${quoteSym}`,
    baseSymbol: baseSym,
    quoteSymbol: quoteSym,
    baseName,
    chainId,
    chainLabel: chainMeta.label,
    dexId,
    dexLabel: dexInc?.attributes?.name || formatDexName(dexId),
    pairAddress,
    baseAddress,
    quoteAddress,
    priceUsd: Number.isFinite(priceUsd) ? priceUsd : undefined,
    priceChange5m: Number.isFinite(change5m) ? change5m : undefined,
    priceChange24h: Number.isFinite(change24h) ? change24h : undefined,
    volume24hUsd: vol24h,
    volume6hUsd: vol6h,
    volume1hUsd: vol1h,
    volume30mUsd: vol30m,
    volume15mUsd: vol15m,
    volume5mUsd: vol5m,
    liquidityUsd: Number.isFinite(liqUsd) ? liqUsd : 0,
    pairCreatedAt: Number.isFinite(createdMs) && createdMs > 0 ? createdMs : undefined,
    feeTierPct: fee.pct,
    feeTierSource: fee.source,
    fees5mUsd: computePoolFees(vol5m, fee.pct),
    fees30mUsd: computePoolFees(vol30m, fee.pct),
    fees1hUsd: computePoolFees(vol1h, fee.pct),
    fees24hUsd: computePoolFees(vol24h, fee.pct),
    feeChange10mPct: feeChanges.feeChange10mPct,
    feeChange30mPct: feeChanges.feeChange30mPct,
    feeChange1hPct: feeChanges.feeChange1hPct,
    txns5m: tx5m,
  };
}

function mergeDexPoolRecords(primary: MarketPair, secondary: MarketPair): MarketPair {
  // Prefer exact fee tier over protocol inference over unknown
  const rankFee = (s?: MarketPair['feeTierSource']) => (s === 'exact' ? 3 : s === 'protocol' ? 2 : 1);
  const useSecondaryFee = rankFee(secondary.feeTierSource) > rankFee(primary.feeTierSource);
  const feeTierPct = useSecondaryFee ? secondary.feeTierPct : primary.feeTierPct;
  const feeTierSource = useSecondaryFee ? secondary.feeTierSource : primary.feeTierSource;

  const vol5m =
    primary.volume5mUsd !== undefined && secondary.volume5mUsd !== undefined
      ? Math.max(primary.volume5mUsd, secondary.volume5mUsd)
      : primary.volume5mUsd ?? secondary.volume5mUsd;
  const vol15m = primary.volume15mUsd ?? secondary.volume15mUsd;
  const vol30m = primary.volume30mUsd ?? secondary.volume30mUsd;
  const vol1h =
    primary.volume1hUsd !== undefined && secondary.volume1hUsd !== undefined
      ? Math.max(primary.volume1hUsd, secondary.volume1hUsd)
      : primary.volume1hUsd ?? secondary.volume1hUsd;
  const vol6h =
    primary.volume6hUsd !== undefined && secondary.volume6hUsd !== undefined
      ? Math.max(primary.volume6hUsd, secondary.volume6hUsd)
      : primary.volume6hUsd ?? secondary.volume6hUsd;
  const vol24h = Math.max(primary.volume24hUsd ?? 0, secondary.volume24hUsd ?? 0);
  const liqUsd = Math.max(primary.liquidityUsd ?? 0, secondary.liquidityUsd ?? 0);
  const txns5m =
    primary.txns5m !== undefined && secondary.txns5m !== undefined
      ? Math.max(primary.txns5m, secondary.txns5m)
      : primary.txns5m ?? secondary.txns5m;
  const pairCreatedAt = primary.pairCreatedAt ?? secondary.pairCreatedAt;

  // Preserve internally consistent provider-level fee change percentages
  // (GeckoTerminal provides m15/m30 so secondary often carries exact 10m/30m ratios)
  const feeChange10mPct =
    secondary.volume15mUsd !== undefined
      ? secondary.feeChange10mPct ?? primary.feeChange10mPct ?? null
      : primary.feeChange10mPct ?? secondary.feeChange10mPct ?? null;
  const feeChange30mPct =
    secondary.volume30mUsd !== undefined
      ? secondary.feeChange30mPct ?? primary.feeChange30mPct ?? null
      : primary.feeChange30mPct ?? secondary.feeChange30mPct ?? null;
  const feeChange1hPct = primary.feeChange1hPct ?? secondary.feeChange1hPct ?? null;

  const primaryMissingSym = primary.baseSymbol === 'TOKEN' || primary.quoteSymbol === 'USD';
  const secondaryHasSym = secondary.baseSymbol !== 'TOKEN' && secondary.quoteSymbol !== 'USD';
  const useSecondaryIdentity = primaryMissingSym && secondaryHasSym;

  const baseSymbol = useSecondaryIdentity ? secondary.baseSymbol : primary.baseSymbol;
  const quoteSymbol = useSecondaryIdentity ? secondary.quoteSymbol : primary.quoteSymbol;
  const displayPair = useSecondaryIdentity ? secondary.displayPair : primary.displayPair;
  const baseName = useSecondaryIdentity
    ? secondary.baseName
    : primary.baseName && primary.baseName !== primary.baseSymbol
    ? primary.baseName
    : secondary.baseName;

  return {
    ...primary,
    displayPair,
    baseSymbol,
    quoteSymbol,
    baseName,
    baseAddress: useSecondaryIdentity
      ? secondary.baseAddress || primary.baseAddress
      : primary.baseAddress || secondary.baseAddress,
    quoteAddress: useSecondaryIdentity
      ? secondary.quoteAddress || primary.quoteAddress
      : primary.quoteAddress || secondary.quoteAddress,
    dexLabel: secondary.dexLabel && secondary.dexLabel.length > (primary.dexLabel?.length ?? 0)
      ? secondary.dexLabel
      : primary.dexLabel,
    priceUsd: primary.priceUsd ?? secondary.priceUsd,
    priceChange5m: primary.priceChange5m ?? secondary.priceChange5m,
    priceChange24h: primary.priceChange24h ?? secondary.priceChange24h,
    volume5mUsd: vol5m,
    volume15mUsd: vol15m,
    volume30mUsd: vol30m,
    volume1hUsd: vol1h,
    volume6hUsd: vol6h,
    volume24hUsd: vol24h,
    volume7dUsd:
      primary.volume7dUsd !== undefined && secondary.volume7dUsd !== undefined
        ? Math.max(primary.volume7dUsd, secondary.volume7dUsd)
        : primary.volume7dUsd ?? secondary.volume7dUsd,
    volume30dUsd:
      primary.volume30dUsd !== undefined && secondary.volume30dUsd !== undefined
        ? Math.max(primary.volume30dUsd, secondary.volume30dUsd)
        : primary.volume30dUsd ?? secondary.volume30dUsd,
    txns24h:
      primary.txns24h !== undefined && secondary.txns24h !== undefined
        ? Math.max(primary.txns24h, secondary.txns24h)
        : primary.txns24h ?? secondary.txns24h,
    liquidityUsd: liqUsd,
    txns5m,
    pairCreatedAt,
    feeTierPct,
    feeTierSource,
    fees5mUsd: computePoolFees(vol5m, feeTierPct),
    fees30mUsd: computePoolFees(vol30m, feeTierPct),
    fees1hUsd: computePoolFees(vol1h, feeTierPct),
    fees24hUsd: computePoolFees(vol24h, feeTierPct),
    feeChange10mPct,
    feeChange30mPct,
    feeChange1hPct,
  };
}

const geckoSearchCache = new Map<string, { updatedAt: number; pools: MarketPair[] }>();
let trendingDexCache: { updatedAt: number; pools: MarketPair[] } | null = null;

async function fetchGeckoPools(url: string): Promise<MarketPair[]> {
  try {
    const payload = await fetchJsonWithRetry<GeckoPoolResponse>(url, 7000, 1, {
      Accept: 'application/json;version=20230302',
    });
    const incMap = new Map<string, GeckoIncludedItem>();
    if (Array.isArray(payload.included)) {
      for (const inc of payload.included) incMap.set(inc.id, inc);
    }
    const out: MarketPair[] = [];
    if (Array.isArray(payload.data)) {
      for (const item of payload.data) {
        const mapped = geckoPoolToMarketPair(item, incMap);
        if (mapped) out.push(mapped);
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function getTrendingDexPools(forceFresh = false): Promise<MarketPair[]> {
  const now = Date.now();
  const ttl = forceFresh ? 15_000 : 60_000;
  if (trendingDexCache && now - trendingDexCache.updatedAt < ttl) {
    return trendingDexCache.pools;
  }
  const pools = await fetchGeckoPools(
    `${GECKOTERMINAL_API}/networks/trending_pools?include=base_token,quote_token,dex&page=1`
  );
  if (pools.length > 0) {
    trendingDexCache = { updatedAt: now, pools };
  }
  return trendingDexCache?.pools ?? pools;
}

async function searchGeckoPoolsCached(query: string, forceFresh = false): Promise<MarketPair[]> {
  const key = query.toLowerCase();
  const now = Date.now();
  const ttl = forceFresh ? 15_000 : 30_000;
  const cached = geckoSearchCache.get(key);
  if (cached && now - cached.updatedAt < ttl) {
    return cached.pools;
  }
  const pools = await fetchGeckoPools(
    `${GECKOTERMINAL_API}/search/pools?query=${encodeURIComponent(query)}&include=base_token,quote_token,dex&page=1`
  );
  if (pools.length > 0) {
    if (geckoSearchCache.size > 60) {
      const oldestKey = geckoSearchCache.keys().next().value;
      if (oldestKey) geckoSearchCache.delete(oldestKey);
    }
    geckoSearchCache.set(key, { updatedAt: now, pools });
  }
  return pools;
}

const geckoNetworkPoolsCache = new Map<string, { updatedAt: number; pools: MarketPair[] }>();

async function fetchGeckoNetworkPoolsCached(
  chainId: string,
  geckoDexIds: string[] = [],
  forceFresh = false
): Promise<MarketPair[]> {
  const chainMeta = DEX_CHAIN_TO_GECKO[chainId];
  if (!chainMeta) return [];

  const now = Date.now();
  const ttl = forceFresh ? 15_000 : 45_000;
  const cached = geckoNetworkPoolsCache.get(chainId);
  if (cached && now - cached.updatedAt < ttl) {
    return cached.pools;
  }

  const net = encodeURIComponent(chainMeta.geckoNetwork);
  const urls = [
    `${GECKOTERMINAL_API}/networks/${net}/trending_pools?include=base_token,quote_token,dex&page=1`,
    `${GECKOTERMINAL_API}/networks/${net}/pools?include=base_token,quote_token,dex&page=1`,
  ];
  // For chains without DexPaprika coverage (e.g. Elysium), also query top DEX endpoints gently
  if (!DEXPAPRIKA_SUPPORTED_NETWORKS.has(chainId)) {
    for (const dexId of geckoDexIds.slice(0, 3)) {
      urls.push(
        `${GECKOTERMINAL_API}/networks/${net}/dexes/${encodeURIComponent(dexId)}/pools?include=base_token,quote_token,dex&page=1`
      );
    }
  }

  const uniq = new Map<string, MarketPair>();
  // Run in small batches of 2 to respect GeckoTerminal public rate limits
  for (let i = 0; i < urls.length; i += 2) {
    const slice = urls.slice(i, i + 2);
    const batches = await Promise.all(slice.map((u) => fetchGeckoPools(u)));
    for (const list of batches) {
      for (const p of list) {
        const key = `${p.chainId}:${(p.pairAddress ?? '').toLowerCase()}`;
        const existing = uniq.get(key);
        uniq.set(key, existing ? mergeDexPoolRecords(existing, p) : p);
      }
    }
  }

  const out = Array.from(uniq.values());
  if (out.length > 0) {
    if (geckoNetworkPoolsCache.size > 30) {
      const oldestKey = geckoNetworkPoolsCache.keys().next().value;
      if (oldestKey) geckoNetworkPoolsCache.delete(oldestKey);
    }
    geckoNetworkPoolsCache.set(chainId, { updatedAt: now, pools: out });
  }
  return out;
}

function isContractAddressQuery(q: string): boolean {
  if (/^0x[a-fA-F0-9]{30,66}$/.test(q)) return true;
  if (/^[1-9A-HJ-NP-Za-km-z]{32,48}$/.test(q) && !/^[A-Z0-9]+$/.test(q)) return true;
  return false;
}

// ---------------- DexPaprika Paginated Discovery & Batch Enrichment ----------------

interface DexPaprikaTokenInfo {
  id?: string;
  symbol?: string;
  name?: string;
}

interface DexPaprikaPoolItem {
  id?: string;
  dex_id?: string;
  dex_name?: string;
  chain?: string;
  volume_usd_24h?: number;
  volume_usd_7d?: number;
  volume_usd_30d?: number;
  created_at?: string;
  transactions_24h?: number;
  price_usd?: number;
  price_change_percentage_5m?: number;
  price_change_percentage_1h?: number;
  price_change_percentage_6h?: number;
  price_change_percentage_24h?: number;
  fee?: number | null;
  liquidity_usd?: number;
  tokens?: DexPaprikaTokenInfo[];
}

interface DexPaprikaSearchResponse {
  results?: DexPaprikaPoolItem[];
  has_next_page?: boolean;
  next_cursor?: string | null;
}

const STABLE_QUOTE_SYMBOLS = new Set([
  'USDT',
  'USDC',
  'DAI',
  'USDS',
  'USDE',
  'FDUSD',
  'BUSD',
  'PYUSD',
  'TUSD',
  'FRAX',
  'CRVUSD',
  'GHO',
]);

function dexPaprikaPoolToMarketPair(item: DexPaprikaPoolItem, fallbackNetwork: string): MarketPair | null {
  const pairAddress = (item.id ?? '').trim();
  const chainId = (item.chain ?? fallbackNetwork).toLowerCase();
  const chainMeta = DEX_CHAIN_TO_GECKO[chainId];
  if (!chainMeta || !pairAddress || !ADDRESS_REGEX.test(pairAddress)) return null;

  const t0 = item.tokens?.[0];
  const t1 = item.tokens?.[1];
  let baseTok = t0;
  let quoteTok = t1;
  const s0 = (t0?.symbol ?? '').toUpperCase();
  const s1 = (t1?.symbol ?? '').toUpperCase();
  if (STABLE_QUOTE_SYMBOLS.has(s0) && !STABLE_QUOTE_SYMBOLS.has(s1) && s1.length > 0) {
    baseTok = t1;
    quoteTok = t0;
  }

  const baseSym = (baseTok?.symbol ?? '').trim() || 'TOKEN';
  const quoteSym = (quoteTok?.symbol ?? '').trim() || 'USD';
  if (baseSym.length > 32 || quoteSym.length > 32) return null;
  const baseName = (baseTok?.name ?? '').trim() || baseSym;
  const priceUsd = Number(item.price_usd);
  const vol24h = parseOptionalFinite(item.volume_usd_24h) ?? 0;
  const vol7d = parseOptionalFinite(item.volume_usd_7d);
  const vol30d = parseOptionalFinite(item.volume_usd_30d);
  const txns24h = parseOptionalFinite(item.transactions_24h);
  const liqUsd = parseOptionalFinite(item.liquidity_usd) ?? 0;
  const change24h = Number(item.price_change_percentage_24h);
  const change5m = Number(item.price_change_percentage_5m);
  const createdMs = item.created_at ? Date.parse(item.created_at) : NaN;

  let feePct: number | null = null;
  let feeSource: 'exact' | 'protocol' | 'unknown' = 'unknown';
  if (typeof item.fee === 'number' && Number.isFinite(item.fee) && item.fee > 0 && item.fee <= 20) {
    feePct = item.fee;
    feeSource = 'exact';
  } else {
    const inferred = inferProtocolFeeTier(item.dex_id ?? item.dex_name ?? '');
    feePct = inferred.pct;
    feeSource = inferred.source;
  }

  return {
    id: `dex:${chainId}:${pairAddress}`,
    marketType: 'dex',
    displayPair: `${baseSym} / ${quoteSym}`,
    baseSymbol: baseSym,
    quoteSymbol: quoteSym,
    baseName,
    chainId,
    chainLabel: chainMeta.label,
    dexId: item.dex_id ?? 'dex',
    dexLabel: item.dex_name || formatDexName(item.dex_id ?? 'DEX'),
    pairAddress,
    baseAddress: baseTok?.id,
    quoteAddress: quoteTok?.id,
    priceUsd: Number.isFinite(priceUsd) ? priceUsd : undefined,
    priceChange5m: Number.isFinite(change5m) ? change5m : undefined,
    priceChange24h: Number.isFinite(change24h) ? change24h : undefined,
    volume30dUsd: vol30d,
    volume7dUsd: vol7d,
    volume24hUsd: vol24h,
    txns24h,
    liquidityUsd: liqUsd,
    pairCreatedAt: Number.isFinite(createdMs) && createdMs > 0 ? createdMs : undefined,
    feeTierPct: feePct,
    feeTierSource: feeSource,
    fees5mUsd: null,
    fees30mUsd: null,
    fees1hUsd: null,
    fees24hUsd: computePoolFees(vol24h, feePct),
    feeChange10mPct: null,
    feeChange30mPct: null,
    feeChange1hPct: null,
  };
}

interface DexPaprikaPageResult {
  pools: MarketPair[];
  hasNextPage: boolean;
  nextCursor: string | null;
}

const dexPaprikaPageCache = new Map<string, { updatedAt: number; data: DexPaprikaPageResult }>();

async function fetchDexPaprikaPools(options: {
  network: string;
  tokenAddress?: string;
  cursor?: string;
  volumeMin?: number;
  volumeMax?: number;
  createdAfter?: string;
  orderBy?: 'volume_usd_24h' | 'volume_usd_7d' | 'volume_usd_30d' | 'txns_24h' | 'liquidity_usd' | 'created_at';
  detailed?: boolean;
  limit?: number;
  forceFresh?: boolean;
}): Promise<DexPaprikaPageResult> {
  const {
    network,
    tokenAddress,
    cursor,
    volumeMin,
    volumeMax,
    createdAfter,
    orderBy,
    detailed = true,
    forceFresh = false,
  } = options;
  const limit = Math.min(Math.max(options.limit ?? 100, 10), 100);
  if (!DEXPAPRIKA_SUPPORTED_NETWORKS.has(network)) {
    return { pools: [], hasNextPage: false, nextCursor: null };
  }
  if (tokenAddress && !ADDRESS_REGEX.test(tokenAddress)) {
    return { pools: [], hasNextPage: false, nextCursor: null };
  }
  if (cursor && !CURSOR_REGEX.test(cursor)) {
    return { pools: [], hasNextPage: false, nextCursor: null };
  }

  const cacheKey = `${network}:${tokenAddress ?? ''}:${cursor ?? ''}:${volumeMin ?? ''}:${volumeMax ?? ''}:${createdAfter ?? ''}:${orderBy ?? ''}:${detailed ? '1' : '0'}:${limit}`;
  const now = Date.now();
  const ttl = forceFresh ? 15_000 : 45_000;
  const cached = dexPaprikaPageCache.get(cacheKey);
  if (cached && now - cached.updatedAt < ttl) {
    return cached.data;
  }

  const params = new URLSearchParams({ limit: String(limit) });
  if (detailed) params.set('detailed', 'true');
  if (tokenAddress) params.set('token_address', tokenAddress);
  if (orderBy) params.set('order_by', orderBy);
  if (createdAfter) params.set('created_after', createdAfter);
  if (volumeMin !== undefined && Number.isFinite(volumeMin) && volumeMin > 0) {
    params.set('volume_usd_24h_min', String(volumeMin));
  }
  if (volumeMax !== undefined && Number.isFinite(volumeMax) && volumeMax > 0) {
    params.set('volume_usd_24h_max', String(volumeMax));
  }
  if (cursor && cursor.startsWith('volmax:')) {
    const volMaxNum = Number(cursor.slice('volmax:'.length));
    if (Number.isFinite(volMaxNum) && volMaxNum > 0) {
      params.set('volume_usd_24h_max', String(volMaxNum));
    }
  }

  try {
    const url = `${DEXPAPRIKA_API}/networks/${encodeURIComponent(network)}/pools/search?${params.toString()}`;
    const payload = await fetchJsonWithRetry<DexPaprikaSearchResponse>(url, 9000, 1);
    const out: MarketPair[] = [];
    let minVol = Infinity;
    if (Array.isArray(payload.results)) {
      for (const item of payload.results) {
        const v = Number(item.volume_usd_24h);
        if (Number.isFinite(v) && v >= 0 && v < minVol) minVol = v;
        const mapped = dexPaprikaPoolToMarketPair(item, network);
        if (mapped) out.push(mapped);
      }
    }

    // Keyset pagination by descending 24h volume (works keyless across thousands of pools)
    let nextCursor: string | null = null;
    if (
      Array.isArray(payload.results) &&
      payload.results.length >= limit &&
      Number.isFinite(minVol) &&
      minVol > 10
    ) {
      const nextMax = Math.max(0.01, minVol * 0.99999);
      nextCursor = `volmax:${nextMax.toFixed(4)}`;
    }

    const data: DexPaprikaPageResult = {
      pools: out,
      hasNextPage: Boolean(nextCursor),
      nextCursor,
    };
    if (out.length > 0) {
      if (dexPaprikaPageCache.size > 160) {
        const oldestKey = dexPaprikaPageCache.keys().next().value;
        if (oldestKey) dexPaprikaPageCache.delete(oldestKey);
      }
      dexPaprikaPageCache.set(cacheKey, { updatedAt: now, data });
    }
    return data;
  } catch {
    return { pools: [], hasNextPage: false, nextCursor: null };
  }
}

const VOLUME_BRACKETS_1000: { min?: number; max?: number }[] = [
  { min: 1_500_000 },
  { min: 450_000, max: 1_500_000 },
  { min: 160_000, max: 450_000 },
  { min: 65_000, max: 160_000 },
  { min: 28_000, max: 65_000 },
  { min: 12_000, max: 28_000 },
  { min: 5_500, max: 12_000 },
  { min: 2_500, max: 5_500 },
  { min: 1_000, max: 2_500 },
  { min: 350, max: 1_000 },
  { min: 100, max: 350 },
  { min: 15, max: 100 },
];

async function fetchDexPaprika1000Pools(
  network: string,
  forceFresh = false
): Promise<{ pools: MarketPair[]; nextCursor: string | null }> {
  if (!DEXPAPRIKA_SUPPORTED_NETWORKS.has(network)) {
    return { pools: [], nextCursor: null };
  }
  // Fire 12 parallel lightweight volume brackets (~1.0s total) for ~1,000–1,200 real pools on the network
  const pages = await Promise.all(
    VOLUME_BRACKETS_1000.map((b) =>
      fetchDexPaprikaPools({
        network,
        volumeMin: b.min,
        volumeMax: b.max,
        detailed: false,
        limit: 100,
        forceFresh,
      })
    )
  );

  const uniq = new Map<string, MarketPair>();
  let lowestVol = Infinity;
  for (const page of pages) {
    for (const p of page.pools) {
      const k = (p.pairAddress ?? '').toLowerCase();
      if (!uniq.has(k)) uniq.set(k, p);
      const v = p.volume24hUsd ?? 0;
      if (v > 0 && v < lowestVol) lowestVol = v;
    }
  }

  const nextCursor =
    Number.isFinite(lowestVol) && lowestVol > 10
      ? `volmax:${Math.max(0.01, lowestVol * 0.99999).toFixed(4)}`
      : null;

  return { pools: Array.from(uniq.values()), nextCursor };
}

// ---------------- On-Chain EVM RPC Batch fee() Reader (Zero Rate Limit) ----------------

const EVM_PUBLIC_RPC: Record<string, string> = {
  ethereum: 'https://ethereum-rpc.publicnode.com',
  base: 'https://base-rpc.publicnode.com',
  arbitrum: 'https://arbitrum-one-rpc.publicnode.com',
  bsc: 'https://bsc-rpc.publicnode.com',
  optimism: 'https://optimism-rpc.publicnode.com',
  polygon: 'https://polygon-bor-rpc.publicnode.com',
  avalanche: 'https://avalanche-c-chain-rpc.publicnode.com',
  fantom: 'https://fantom-rpc.publicnode.com',
  linea: 'https://linea-rpc.publicnode.com',
  scroll: 'https://scroll-rpc.publicnode.com',
  mantle: 'https://mantle-rpc.publicnode.com',
  sonic: 'https://sonic-rpc.publicnode.com',
  robinhood: 'https://rpc.mainnet.chain.robinhood.com',
  elysium: 'https://rpc.elysium.kinetiq.xyz',
};

// Pool fee tiers are immutable on-chain -> cache permanently in memory (bounded to 8,000 entries)
const onChainFeeCache = new Map<string, number | null>();
const EVM_ADDR_40_REGEX = /^0x[a-fA-F0-9]{40}$/;

async function enrichOnChainFeesEvm(
  mergedMap: Map<string, MarketPair>,
  chainId: string
): Promise<void> {
  const rpcUrl = EVM_PUBLIC_RPC[chainId];
  if (!rpcUrl) return;

  const needRpc: { key: string; address: string }[] = [];
  for (const [key, pool] of mergedMap.entries()) {
    if (pool.chainId !== chainId || !pool.pairAddress) continue;
    if (pool.feeTierPct !== null && pool.feeTierPct !== undefined && pool.feeTierSource === 'exact') {
      continue;
    }
    if (!EVM_ADDR_40_REGEX.test(pool.pairAddress)) continue;

    const cached = onChainFeeCache.get(key);
    if (cached !== undefined) {
      if (cached !== null) {
        applyExactFeeTier(mergedMap, key, cached);
      }
      continue;
    }
    needRpc.push({ key, address: pool.pairAddress });
  }

  if (needRpc.length === 0) return;

  // Send JSON-RPC batch eth_call for fee() (selector 0xddca3f43) in chunks of 80 with concurrency 6
  const CHUNK_SIZE = 80;
  const chunks: { key: string; address: string }[][] = [];
  for (let i = 0; i < needRpc.length; i += CHUNK_SIZE) {
    chunks.push(needRpc.slice(i, i + CHUNK_SIZE));
  }

  let cursor = 0;
  const worker = async () => {
    while (cursor < chunks.length) {
      const chunk = chunks[cursor++];
      const body = chunk.map((item, idx) => ({
        jsonrpc: '2.0',
        id: idx,
        method: 'eth_call',
        params: [{ to: item.address, data: '0xddca3f43' }, 'latest'],
      }));
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) continue;
        const results = (await res.json()) as { id?: number; result?: string }[];
        if (!Array.isArray(results)) continue;

        for (const item of results) {
          const idx = typeof item.id === 'number' ? item.id : -1;
          const target = chunk[idx];
          if (!target) continue;

          let parsedPct: number | null = null;
          if (typeof item.result === 'string' && item.result.startsWith('0x') && item.result.length >= 66) {
            const big = BigInt(item.result.slice(0, 66));
            if (big > 0n && big <= 200_000n) {
              // Uniswap V3 / Pancake V3 / Sushi V3 / Aerodrome Slipstream / Algebra (1e6 = 100%)
              parsedPct = Number(big) / 10_000;
            } else if (big >= 100_000n && big <= 200_000_000n) {
              // Curve pool fee() (1e10 = 100%, e.g. 4000000 = 0.04%)
              const candidate = Number(big) / 1e8;
              if (candidate >= 0.001 && candidate <= 2) parsedPct = candidate;
            }
          }

          if (onChainFeeCache.size > 8000) {
            const firstKey = onChainFeeCache.keys().next().value;
            if (firstKey) onChainFeeCache.delete(firstKey);
          }
          onChainFeeCache.set(target.key, parsedPct);
          if (parsedPct !== null) {
            applyExactFeeTier(mergedMap, target.key, parsedPct);
          }
        }
      } catch {
        // tolerate transient RPC batch timeout
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(6, chunks.length) }, () => worker()));
}

function applyExactFeeTier(mergedMap: Map<string, MarketPair>, key: string, feePct: number): void {
  const pool = mergedMap.get(key);
  if (!pool) return;
  mergedMap.set(key, {
    ...pool,
    feeTierPct: feePct,
    feeTierSource: 'exact',
    fees5mUsd: computePoolFees(pool.volume5mUsd, feePct),
    fees30mUsd: computePoolFees(pool.volume30mUsd, feePct),
    fees1hUsd: computePoolFees(pool.volume1hUsd, feePct),
    fees24hUsd: computePoolFees(pool.volume24hUsd, feePct),
  });
}

async function fetchDexScreenerTokenPairs(chainId: string, tokenAddress: string): Promise<MarketPair[]> {
  if (!DEX_CHAIN_TO_GECKO[chainId] || !ADDRESS_REGEX.test(tokenAddress)) return [];
  try {
    const url = `${DEXSCREENER_API}/token-pairs/v1/${encodeURIComponent(chainId)}/${encodeURIComponent(tokenAddress)}`;
    const payload = await fetchJsonWithRetry<DexScreenerPair[] | { pairs?: DexScreenerPair[] }>(url, 7000, 1);
    const list = Array.isArray(payload) ? payload : Array.isArray(payload?.pairs) ? payload.pairs : [];
    const out: MarketPair[] = [];
    for (const dp of list) {
      const mapped = dexPairToMarketPair(dp);
      if (mapped) out.push(mapped);
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchDexScreenerPairsBatch(chainId: string, addresses: string[]): Promise<MarketPair[]> {
  if (!DEX_CHAIN_TO_GECKO[chainId] || addresses.length === 0) return [];
  const clean = addresses.filter((a) => ADDRESS_REGEX.test(a)).slice(0, 30);
  if (clean.length === 0) return [];
  try {
    const url = `${DEXSCREENER_API}/latest/dex/pairs/${encodeURIComponent(chainId)}/${clean.map(encodeURIComponent).join(',')}`;
    const payload = await fetchJsonWithRetry<{ pairs?: DexScreenerPair[] }>(url, 7000, 1);
    const list = Array.isArray(payload?.pairs) ? payload.pairs : [];
    const out: MarketPair[] = [];
    for (const dp of list) {
      const mapped = dexPairToMarketPair(dp);
      if (mapped) out.push(mapped);
    }
    return out;
  } catch {
    return [];
  }
}

async function enrichDexPoolsMap(
  mergedMap: Map<string, MarketPair>,
  primaryChainId: string,
  maxGeckoBatches = 3,
  maxDexScreenerBatches = 35
): Promise<void> {
  const chainMeta = DEX_CHAIN_TO_GECKO[primaryChainId];
  if (!chainMeta) return;

  // Pick all pools on primaryChainId missing short-window volumes, symbols, or fee telemetry (sorted by 24h volume)
  const candidates = Array.from(mergedMap.values())
    .filter(
      (p) =>
        p.chainId === primaryChainId &&
        p.pairAddress &&
        (p.baseSymbol === 'TOKEN' ||
          p.volume5mUsd === undefined ||
          p.feeChange10mPct === null ||
          p.feeChange10mPct === undefined ||
          p.feeTierPct === null ||
          p.feeTierPct === undefined)
    )
    .sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0));

  if (candidates.length === 0) return;

  // Both 42-char EVM/Solana AND 66-char Uniswap V4 pool IDs work in DexScreener & GeckoTerminal multi!
  const allAddrs = candidates.map((p) => p.pairAddress!);
  const dsChunks: string[][] = [];
  for (let i = 0; i < maxDexScreenerBatches; i++) {
    const chunk = allAddrs.slice(i * 30, (i + 1) * 30);
    if (chunk.length === 0) break;
    dsChunks.push(chunk);
  }

  // 1. Run DexScreener batch pairs with concurrency 10 (up to 1,050 pools in ~1.2s!)
  const runDexScreenerAll = async () => {
    let idx = 0;
    const out: MarketPair[] = [];
    const worker = async () => {
      while (idx < dsChunks.length) {
        const chunk = dsChunks[idx++];
        const batch = await fetchDexScreenerPairsBatch(primaryChainId, chunk);
        for (const p of batch) out.push(p);
      }
    };
    await Promise.all(Array.from({ length: Math.min(10, dsChunks.length) }, () => worker()));
    return out;
  };

  // 2. Run GeckoTerminal multi-pool batches (top 90–120 pools -> exact m15/m30 + V3/V4 fee tiers)
  const runGeckoBatches = async () => {
    const out: MarketPair[] = [];
    for (let i = 0; i < maxGeckoBatches; i++) {
      const chunk = allAddrs.slice(i * 30, (i + 1) * 30);
      if (chunk.length === 0) break;
      const multiUrl = `${GECKOTERMINAL_API}/networks/${encodeURIComponent(chainMeta.geckoNetwork)}/pools/multi/${chunk.map(encodeURIComponent).join(',')}?include=base_token,quote_token,dex`;
      const batch = await fetchGeckoPools(multiUrl);
      for (const p of batch) out.push(p);
    }
    return out;
  };

  // Run DexScreener + GeckoTerminal in parallel, merge results, then resolve remaining exact fees on-chain via RPC!
  const [dsEnriched, geckoEnriched] = await Promise.all([runDexScreenerAll(), runGeckoBatches()]);

  for (const ep of dsEnriched) {
    const normKey = `${ep.chainId}:${(ep.pairAddress ?? '').toLowerCase()}`;
    const existing = mergedMap.get(normKey);
    if (existing) mergedMap.set(normKey, mergeDexPoolRecords(existing, ep));
  }
  for (const ep of geckoEnriched) {
    const normKey = `${ep.chainId}:${(ep.pairAddress ?? '').toLowerCase()}`;
    const existing = mergedMap.get(normKey);
    if (existing) mergedMap.set(normKey, mergeDexPoolRecords(existing, ep));
  }

  // 3. On-chain EVM RPC batch fee() call -> fills exact feeTierPct & recomputes 5m/1h/24h fees across ALL pools!
  await enrichOnChainFeesEvm(mergedMap, primaryChainId);
}

// ---------------- Pure-Node ZIP Extractor & Monthly Bulk Archive Loader ----------------

function extractSingleFileFromZip(buf: Buffer): Buffer {
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Invalid ZIP header');
  }

  let compMethod = buf.readUInt16LE(8);
  let compSize = buf.readUInt32LE(18);
  const nameLen = buf.readUInt16LE(26);
  const extraLen = buf.readUInt16LE(28);
  const dataOffset = 30 + nameLen + extraLen;

  if (compSize === 0) {
    const searchStart = Math.max(0, buf.length - 65557);
    let eocdPos = -1;
    for (let i = buf.length - 22; i >= searchStart; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocdPos = i;
        break;
      }
    }
    if (eocdPos !== -1) {
      const cdOffset = buf.readUInt32LE(eocdPos + 16);
      if (cdOffset + 46 <= buf.length && buf.readUInt32LE(cdOffset) === 0x02014b50) {
        compMethod = buf.readUInt16LE(cdOffset + 10);
        compSize = buf.readUInt32LE(cdOffset + 20);
      }
    }
  }

  const compressed =
    compSize > 0 && dataOffset + compSize <= buf.length
      ? buf.subarray(dataOffset, dataOffset + compSize)
      : buf.subarray(dataOffset);

  if (compMethod === 0) return compressed;
  if (compMethod === 8) return zlib.inflateRawSync(compressed);
  throw new Error(`Unsupported ZIP compression method ${compMethod}`);
}

function parseCsvToFloat64(csvBuffer: Buffer): Float64Array {
  const text = csvBuffer.toString('utf8');
  const lines = text.split('\n');
  const out = new Float64Array(lines.length * FLOATS_PER_CANDLE);
  let written = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length < 15) continue;
    const c1 = line.indexOf(',');
    if (c1 === -1) continue;
    const c2 = line.indexOf(',', c1 + 1);
    const c3 = line.indexOf(',', c2 + 1);
    const c4 = line.indexOf(',', c3 + 1);
    const c5 = line.indexOf(',', c4 + 1);
    const c6 = line.indexOf(',', c5 + 1);
    if (c6 === -1) continue;

    const rawTs = Number(line.slice(0, c1));
    if (!Number.isFinite(rawTs)) continue;

    const o = Number(line.slice(c1 + 1, c2));
    const h = Number(line.slice(c2 + 1, c3));
    const l = Number(line.slice(c3 + 1, c4));
    const cl = Number(line.slice(c4 + 1, c5));
    const v = Number(line.slice(c5 + 1, c6));
    if (!Number.isFinite(cl)) continue;

    const off = written * FLOATS_PER_CANDLE;
    out[off] = normalizeTimestampToSec(rawTs);
    out[off + 1] = o;
    out[off + 2] = h;
    out[off + 3] = l;
    out[off + 4] = cl;
    out[off + 5] = v;
    written++;
  }

  return out.subarray(0, written * FLOATS_PER_CANDLE);
}

interface MonthSpec {
  year: number;
  month: number;
  ym: string;
  startMs: number;
  endMs: number;
  isCompletePastMonth: boolean;
}

function listMonthsInRange(startMs: number, endMs: number): MonthSpec[] {
  const now = new Date();
  const curY = now.getUTCFullYear();
  const curM = now.getUTCMonth() + 1;

  const s = new Date(startMs);
  let y = s.getUTCFullYear();
  let m = s.getUTCMonth() + 1;

  const e = new Date(endMs);
  const endY = e.getUTCFullYear();
  const endM = e.getUTCMonth() + 1;

  const list: MonthSpec[] = [];
  while (y < endY || (y === endY && m <= endM)) {
    const mStart = Date.UTC(y, m - 1, 1, 0, 0, 0);
    const mEnd = Date.UTC(y, m, 1, 0, 0, 0) - 1;
    const isCompletePastMonth = y < curY || (y === curY && m < curM);
    list.push({
      year: y,
      month: m,
      ym: `${y}-${String(m).padStart(2, '0')}`,
      startMs: mStart,
      endMs: mEnd,
      isCompletePastMonth,
    });
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return list;
}

function getMonthCacheFile(symbol: string, interval: string, ym: string): string {
  return safeCachePath(MONTHS_CACHE_DIR, `${symbol}_${interval}_${ym}.f64`);
}

function readFloat64File(filePath: string): Float64Array | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath);
    if (raw.byteLength < FLOATS_PER_CANDLE * 8 || raw.byteLength % (FLOATS_PER_CANDLE * 8) !== 0) {
      return null;
    }
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    return new Float64Array(copy.buffer);
  } catch {
    return null;
  }
}

function writeFloat64File(filePath: string, arr: Float64Array): void {
  const nodeBuf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  fs.writeFileSync(filePath, nodeBuf);
}

async function fetchRangeViaRest(
  symbol: string,
  cfg: IntervalMeta,
  rangeStartMs: number,
  rangeEndMs: number,
  isAborted: () => boolean
): Promise<Float64Array> {
  const batchLimit = 1000;
  const spanMs = batchLimit * cfg.ms;
  const windows: { startMs: number; endMs: number }[] = [];

  let cursor = rangeStartMs;
  while (cursor <= rangeEndMs) {
    const wEnd = Math.min(rangeEndMs, cursor + spanMs - 1);
    windows.push({ startMs: Math.floor(cursor), endMs: Math.floor(wEnd) });
    cursor = wEnd + 1;
  }

  const collected = new Map<number, Candle>();
  let nextIdx = 0;
  const worker = async () => {
    while (nextIdx < windows.length && !isAborted()) {
      const w = windows[nextIdx++];
      const url = `${BINANCE_VISION_API}/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${cfg.binance}&startTime=${w.startMs}&endTime=${w.endMs}&limit=${batchLimit}`;
      try {
        const rows = await fetchJsonWithRetry<unknown[][]>(url, 10_000, 3);
        if (Array.isArray(rows)) {
          for (const r of rows) {
            const c = parseKlineRow(r);
            if (Number.isFinite(c.time) && Number.isFinite(c.close)) {
              collected.set(c.time, c);
            }
          }
        }
      } catch {
        // tolerate transient chunk error
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(8, Math.max(1, windows.length)) }, () => worker()));

  const sorted = Array.from(collected.values()).sort((a, b) => a.time - b.time);
  const out = new Float64Array(sorted.length * FLOATS_PER_CANDLE);
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    const off = i * FLOATS_PER_CANDLE;
    out[off] = c.time;
    out[off + 1] = c.open;
    out[off + 2] = c.high;
    out[off + 3] = c.low;
    out[off + 4] = c.close;
    out[off + 5] = c.volume;
  }
  return out;
}

async function loadMonthBuffer(
  symbol: string,
  intervalKey: string,
  cfg: IntervalMeta,
  spec: MonthSpec,
  reqStartMs: number,
  reqEndMs: number,
  isAborted: () => boolean
): Promise<Float64Array> {
  const cacheFile = getMonthCacheFile(symbol, intervalKey, spec.ym);

  if (spec.isCompletePastMonth) {
    const cached = readFloat64File(cacheFile);
    if (cached && cached.length > 0) return cached;

    const zipUrl = `${BINANCE_VISION_ZIP}/${encodeURIComponent(symbol)}/${cfg.binance}/${encodeURIComponent(symbol)}-${cfg.binance}-${spec.ym}.zip`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      const res = await fetch(zipUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'ETHLab-ArchiveLoader/1.0' },
      });
      clearTimeout(timer);

      if (res.ok) {
        const zipBuf = Buffer.from(await res.arrayBuffer());
        const csvBuf = extractSingleFileFromZip(zipBuf);
        const f64 = parseCsvToFloat64(csvBuf);
        if (f64.length > 0) {
          writeFloat64File(cacheFile, f64);
          return f64;
        }
      } else if (res.status === 404) {
        // Older than 65 days & 404 means this coin was not yet listed in that month
        const ageDays = (Date.now() - spec.endMs) / 86_400_000;
        if (ageDays > 65) {
          return new Float64Array(0);
        }
      }
    } catch {
      // fall through to REST fallback below
    }
  }

  const effectiveStart = Math.max(spec.startMs, reqStartMs, CRYPTO_GENESIS_MS);
  const effectiveEnd = Math.min(spec.endMs, reqEndMs, Date.now());
  if (effectiveStart > effectiveEnd || isAborted()) {
    return new Float64Array(0);
  }

  const restF64 = await fetchRangeViaRest(symbol, cfg, effectiveStart, effectiveEnd, isAborted);

  if (spec.isCompletePastMonth && effectiveStart <= spec.startMs && effectiveEnd >= spec.endMs && restF64.length > 0) {
    writeFloat64File(cacheFile, restF64);
  }

  return restF64;
}

async function loadCustomDateRangeBuffer(
  symbol: string,
  intervalKey: string,
  startMs: number,
  endMs: number,
  isAborted: () => boolean,
  onProgress: (info: {
    completedMonths: number;
    totalMonths: number;
    currentMonth: string;
    candlesLoaded: number;
    pct: number;
  }) => void
): Promise<Float64Array> {
  const cfg = INTERVAL_CONFIG[intervalKey] ?? INTERVAL_CONFIG['1m'];
  const clampedStart = Math.max(CRYPTO_GENESIS_MS, startMs);
  const clampedEnd = Math.min(Date.now(), endMs);
  const months = listMonthsInRange(clampedStart, clampedEnd);

  const monthBuffers: (Float64Array | null)[] = new Array(months.length).fill(null);
  let completedMonths = 0;
  let candlesLoaded = 0;
  let nextIdx = 0;
  const CONCURRENCY = 8;

  onProgress({
    completedMonths: 0,
    totalMonths: months.length,
    currentMonth: months[0]?.ym ?? '',
    candlesLoaded: 0,
    pct: 2,
  });

  const worker = async () => {
    while (nextIdx < months.length && !isAborted()) {
      const idx = nextIdx++;
      const spec = months[idx];
      const buf = await loadMonthBuffer(symbol, intervalKey, cfg, spec, clampedStart, clampedEnd, isAborted);
      monthBuffers[idx] = buf;
      completedMonths++;
      candlesLoaded += Math.floor(buf.length / FLOATS_PER_CANDLE);
      const pct = Math.min(92, Math.max(3, Math.round((completedMonths / Math.max(1, months.length)) * 92)));
      onProgress({
        completedMonths,
        totalMonths: months.length,
        currentMonth: spec.ym,
        candlesLoaded,
        pct,
      });
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, months.length)) }, () => worker()));

  if (isAborted()) return new Float64Array(0);

  const startSec = Math.floor(clampedStart / 1000);
  const endSec = Math.floor(clampedEnd / 1000);

  let totalFloats = 0;
  for (let i = 0; i < monthBuffers.length; i++) {
    const b = monthBuffers[i];
    if (b) totalFloats += b.length;
  }

  const merged = new Float64Array(totalFloats);
  let writeBar = 0;
  let lastTime = -1;

  for (let m = 0; m < monthBuffers.length; m++) {
    const b = monthBuffers[m];
    if (!b || b.length === 0) continue;
    const barCount = Math.floor(b.length / FLOATS_PER_CANDLE);
    for (let i = 0; i < barCount; i++) {
      const srcOff = i * FLOATS_PER_CANDLE;
      const t = b[srcOff];
      if (t < startSec || t > endSec || t <= lastTime) continue;
      const dstOff = writeBar * FLOATS_PER_CANDLE;
      merged[dstOff] = t;
      merged[dstOff + 1] = b[srcOff + 1];
      merged[dstOff + 2] = b[srcOff + 2];
      merged[dstOff + 3] = b[srcOff + 3];
      merged[dstOff + 4] = b[srcOff + 4];
      merged[dstOff + 5] = b[srcOff + 5];
      lastTime = t;
      writeBar++;
    }
  }

  return merged.subarray(0, writeBar * FLOATS_PER_CANDLE);
}

const DEX_FREE_LOOKBACK_MS = 180 * 86_400_000; // GeckoTerminal free OHLCV covers ~180 days

function getDexBacktestCacheFile(chainId: string, pairAddress: string, intervalKey: string): string {
  const hash = crypto.createHash('sha256').update(pairAddress).digest('hex').slice(0, 20);
  return safeCachePath(CACHE_DIR, `dex_bt_${chainId}_${hash}_${intervalKey}.f64`);
}

/**
 * Loads historical OHLCV candles for a DEX pool over a custom date range (up to 180 days via GeckoTerminal)
 * strictly for server-side backtesting, with persistent disk caching so repeated backtests run instantly.
 */
async function loadDexDateRangeBuffer(
  chainId: string,
  pairAddress: string,
  intervalKey: string,
  startMs: number,
  endMs: number,
  isAborted: () => boolean,
  onProgress: (info: {
    completedMonths: number;
    totalMonths: number;
    currentMonth: string;
    candlesLoaded: number;
    pct: number;
    unit: 'page';
  }) => void
): Promise<Float64Array> {
  const chainMeta = DEX_CHAIN_TO_GECKO[chainId];
  if (!chainMeta) {
    throw new Error(`شبکه ${chainId} برای بکتست تاریخی DEX پشتیبانی نمی‌شود.`);
  }

  const cfg = INTERVAL_CONFIG[intervalKey] ?? INTERVAL_CONFIG['15m'];
  const nowMs = Date.now();
  const minAllowedMs = nowMs - DEX_FREE_LOOKBACK_MS;
  const clampedStart = Math.max(minAllowedMs, startMs);
  const clampedEnd = Math.min(nowMs, endMs);
  if (clampedStart >= clampedEnd) {
    throw new Error('بازه تاریخ انتخاب‌شده خارج از محدوده ۱۸۰ روز اخیر سرویس رایگان DEX است.');
  }

  const startSec = Math.floor(clampedStart / 1000);
  const endSec = Math.floor(clampedEnd / 1000);
  const rawStepMs = cfg.resampleSec ? (cfg.geckoTf === 'minute' ? cfg.geckoAgg * 60_000 : 86_400_000) : cfg.ms;
  const estTotalBars = Math.max(1, Math.ceil((clampedEnd - clampedStart) / rawStepMs));
  const maxPages = Math.min(60, Math.max(1, Math.ceil(estTotalBars / 950) + 1));

  // Load any previously cached candles for this pool+timeframe (accumulated across runs)
  const rawCacheKey = cfg.resampleSec ? `${cfg.geckoTf}_${cfg.geckoAgg}` : intervalKey;
  const cacheFile = getDexBacktestCacheFile(chainId, pairAddress, rawCacheKey);
  const collected = new Map<number, Candle>();

  const existingBuf = readFloat64File(cacheFile);
  if (existingBuf && existingBuf.length > 0) {
    const existingMap = bufferToCandleMap(existingBuf);
    for (const [t, c] of existingMap) collected.set(t, c);
  }

  // Also seed from chart disk cache if non-resampled
  if (!cfg.resampleSec) {
    const chartCacheKey = makeDatasetCacheKey(
      { marketType: 'dex', symbol: `${chainId}:${pairAddress}`, chainId, pairAddress },
      intervalKey
    );
    const chartBuf = readFloat64File(getCacheFilePath(chartCacheKey));
    if (chartBuf && chartBuf.length > 0) {
      const chartMap = bufferToCandleMap(chartBuf);
      for (const [t, c] of chartMap) collected.set(t, c);
    }
  }

  let cachedMinSec = Infinity;
  let cachedMaxSec = -Infinity;
  for (const t of collected.keys()) {
    if (t < cachedMinSec) cachedMinSec = t;
    if (t > cachedMaxSec) cachedMaxSec = t;
  }

  const freshToleranceSec = Math.max(120, Math.floor(rawStepMs / 1000) * 2);
  const alreadyCovered =
    collected.size >= 30 &&
    cachedMinSec <= startSec + freshToleranceSec &&
    cachedMaxSec >= endSec - freshToleranceSec;

  onProgress({
    completedMonths: alreadyCovered ? 1 : 0,
    totalMonths: alreadyCovered ? 1 : maxPages,
    currentMonth: new Date(clampedEnd).toISOString().slice(0, 10),
    candlesLoaded: collected.size,
    pct: alreadyCovered ? 90 : 3,
    unit: 'page',
  });

  if (!alreadyCovered) {
    let beforeTimestamp = endSec + Math.floor(rawStepMs / 1000);
    let pagesFetched = 0;
    let newBarsAdded = 0;

    for (let page = 0; page < maxPages && !isAborted(); page++) {
      // Stop early if cursor entered a fully cached prefix down to startSec
      if (
        Number.isFinite(cachedMinSec) &&
        cachedMinSec <= startSec + freshToleranceSec &&
        beforeTimestamp <= cachedMaxSec &&
        beforeTimestamp >= cachedMinSec
      ) {
        break;
      }

      const params = new URLSearchParams({
        aggregate: String(cfg.geckoAgg),
        limit: '1000',
        currency: 'usd',
        token: 'base',
        before_timestamp: String(beforeTimestamp),
      });

      const url = `${GECKOTERMINAL_API}/networks/${encodeURIComponent(chainMeta.geckoNetwork)}/pools/${encodeURIComponent(pairAddress)}/ohlcv/${cfg.geckoTf}?${params.toString()}`;
      const payload = await fetchJsonWithRetry<{
        data?: { attributes?: { ohlcv_list?: number[][] } };
      }>(url, 14_000, 4, { Accept: 'application/json;version=20230302' });

      const list = payload.data?.attributes?.ohlcv_list;
      pagesFetched++;
      if (!Array.isArray(list) || list.length === 0) break;

      let oldestSec = Infinity;
      for (const row of list) {
        if (!Array.isArray(row) || row.length < 6) continue;
        const t = normalizeTimestampToSec(Number(row[0]));
        const o = Number(row[1]);
        const h = Number(row[2]);
        const l = Number(row[3]);
        const cl = Number(row[4]);
        const v = Number(row[5]);
        if (!Number.isFinite(t) || !Number.isFinite(cl)) continue;
        if (t < oldestSec) oldestSec = t;
        if (!collected.has(t)) newBarsAdded++;
        collected.set(t, { time: t, open: o, high: h, low: l, close: cl, volume: Number.isFinite(v) ? v : 0 });
      }

      const reachedDate = Number.isFinite(oldestSec)
        ? new Date(oldestSec * 1000).toISOString().slice(0, 10)
        : '';
      const spanTotal = Math.max(1, endSec - startSec);
      const spanCovered = Number.isFinite(oldestSec) ? Math.min(spanTotal, Math.max(0, endSec - oldestSec)) : 0;
      const pct = Math.min(92, Math.max(5, Math.round((spanCovered / spanTotal) * 90)));

      onProgress({
        completedMonths: pagesFetched,
        totalMonths: maxPages,
        currentMonth: reachedDate,
        candlesLoaded: collected.size,
        pct,
        unit: 'page',
      });

      if (!Number.isFinite(oldestSec) || oldestSec <= startSec || list.length < 200 || oldestSec >= beforeTimestamp) {
        break;
      }

      beforeTimestamp = oldestSec;
      // Polite pacing to stay safely under GeckoTerminal's 30 req/min public limit
      if (page + 1 < maxPages && !isAborted()) {
        await new Promise((r) => setTimeout(r, 2100));
      }
    }

    // Persist accumulated candles to disk even if partially aborted so next run resumes instantly
    if (newBarsAdded > 0 && collected.size > 0) {
      const allSorted = Array.from(collected.values()).sort((a, b) => a.time - b.time);
      const saveArr = new Float64Array(allSorted.length * FLOATS_PER_CANDLE);
      for (let i = 0; i < allSorted.length; i++) {
        const c = allSorted[i];
        const off = i * FLOATS_PER_CANDLE;
        saveArr[off] = c.time;
        saveArr[off + 1] = c.open;
        saveArr[off + 2] = c.high;
        saveArr[off + 3] = c.low;
        saveArr[off + 4] = c.close;
        saveArr[off + 5] = c.volume;
      }
      writeFloat64File(cacheFile, saveArr);
    }
  }

  if (isAborted()) return new Float64Array(0);

  let sorted = Array.from(collected.values()).sort((a, b) => a.time - b.time);
  if (cfg.resampleSec) {
    sorted = resampleCandles(sorted, cfg.resampleSec);
  }

  const filtered = sorted.filter((c) => c.time >= startSec && c.time <= endSec);
  const out = new Float64Array(filtered.length * FLOATS_PER_CANDLE);
  for (let i = 0; i < filtered.length; i++) {
    const c = filtered[i];
    const off = i * FLOATS_PER_CANDLE;
    out[off] = c.time;
    out[off + 1] = c.open;
    out[off + 2] = c.high;
    out[off + 3] = c.low;
    out[off + 4] = c.close;
    out[off + 5] = c.volume;
  }
  return out;
}

// ---------------- Chart Historical Sync (CEX & DEX) ----------------

function resampleCandles(sortedCandles: Candle[], bucketSec: number): Candle[] {
  if (sortedCandles.length === 0) return [];
  const out: Candle[] = [];
  let cur: Candle | null = null;
  let curBucket = -1;

  for (const c of sortedCandles) {
    const bucket = Math.floor(c.time / bucketSec) * bucketSec;
    if (cur && bucket === curBucket) {
      if (c.high > cur.high) cur.high = c.high;
      if (c.low < cur.low) cur.low = c.low;
      cur.close = c.close;
      cur.volume += c.volume;
    } else {
      if (cur) out.push(cur);
      curBucket = bucket;
      cur = { ...c, time: bucket };
    }
  }
  if (cur) out.push(cur);
  return out;
}

async function resolveCexVenues(symbol: string): Promise<{ hasBinance: boolean; hasMexc: boolean }> {
  if (symbol === DEFAULT_SYMBOL) {
    return { hasBinance: true, hasMexc: true };
  }
  try {
    const catalog = await getCexCatalog();
    const entry = catalog.get(symbol);
    if (entry) {
      return {
        hasBinance: entry.cexSources.includes('binance'),
        hasMexc: entry.cexSources.includes('mexc'),
      };
    }
  } catch {
    // fallback below
  }
  return { hasBinance: true, hasMexc: true };
}

async function syncHistoricalKlinesCex(
  symbol: string,
  intervalKey: string,
  requestedLimit: number,
  onProgress?: (info: { loaded: number; target: number; pct: number; source: string; fromCache: boolean }) => void
): Promise<CachedDataset> {
  const cfg = INTERVAL_CONFIG[intervalKey] ?? INTERVAL_CONFIG['15m'];
  const targetLimit = Math.min(Math.max(requestedLimit, 100), MAX_CHART_CANDLES);
  const venues = await resolveCexVenues(symbol);

  const nowMs = Date.now();
  const maxPossible = Math.max(100, Math.floor((nowMs - CRYPTO_GENESIS_MS) / cfg.ms));
  const effectiveTarget = Math.min(targetLimit, maxPossible);

  const useBinance = venues.hasBinance && (targetLimit > 3000 || !venues.hasMexc);
  const sourceLabel = useBinance
    ? venues.hasMexc
      ? 'Binance Vision + MEXC Live'
      : 'Binance Vision'
    : 'MEXC Spot';

  const cacheKey = makeDatasetCacheKey({ marketType: 'cex', symbol }, intervalKey);
  const cached = loadDiskCache(cacheKey, intervalKey, sourceLabel);
  const cachedNewestMs =
    cached && cached.count > 0 ? cached.buffer[(cached.count - 1) * FLOATS_PER_CANDLE] * 1000 : 0;

  if (
    cached &&
    cached.count >= effectiveTarget * 0.96 &&
    (!useBinance || cached.source.includes('Binance')) &&
    nowMs - cachedNewestMs < Math.max(45_000, cfg.ms)
  ) {
    onProgress?.({
      loaded: Math.min(cached.count, effectiveTarget),
      target: effectiveTarget,
      pct: 100,
      source: cached.source,
      fromCache: true,
    });
    return cached;
  }

  const collected =
    cached && (!useBinance || cached.source.includes('Binance'))
      ? bufferToCandleMap(cached.buffer)
      : new Map<number, Candle>();

  if (!useBinance) {
    const mexcTarget = Math.min(effectiveTarget, 20_000);
    let endTime: number | undefined = undefined;
    const maxPages = Math.ceil(mexcTarget / 500) + 1;
    let fetched = 0;

    for (let p = 0; p < maxPages && fetched < mexcTarget; p++) {
      const batch = Math.min(500, mexcTarget - fetched);
      const params = new URLSearchParams({
        symbol,
        interval: cfg.mexc,
        limit: String(batch),
      });
      if (endTime !== undefined) params.set('endTime', String(endTime));

      const rows = await fetchJsonWithRetry<unknown[][]>(`${MEXC_BASE}/api/v3/klines?${params.toString()}`);
      if (!Array.isArray(rows) || rows.length === 0) break;

      let earliest = Infinity;
      for (const r of rows) {
        const openMs = Number(r[0]);
        if (openMs < earliest) earliest = openMs;
        const c = parseKlineRow(r);
        if (Number.isFinite(c.time) && Number.isFinite(c.close)) {
          collected.set(c.time, c);
        }
      }
      fetched += rows.length;
      onProgress?.({
        loaded: Math.min(collected.size, mexcTarget),
        target: mexcTarget,
        pct: Math.min(99, Math.round((fetched / mexcTarget) * 100)),
        source: sourceLabel,
        fromCache: false,
      });

      if (rows.length < batch || !Number.isFinite(earliest)) break;
      endTime = earliest - 1;
    }

    const sorted = Array.from(collected.values()).sort((a, b) => a.time - b.time);
    const trimmed = sorted.slice(-MAX_CHART_CANDLES);
    const ds = saveDiskCache(cacheKey, intervalKey, trimmed, sourceLabel);
    onProgress?.({
      loaded: Math.min(ds.count, effectiveTarget),
      target: effectiveTarget,
      pct: 100,
      source: sourceLabel,
      fromCache: false,
    });
    return ds;
  }

  // Parallel Binance Vision REST sync (up to 300,000 candles)
  const batchLimit = 1000;
  const windowSpanMs = batchLimit * cfg.ms;
  const desiredStartMs = Math.max(CRYPTO_GENESIS_MS, nowMs - effectiveTarget * cfg.ms);

  const windows: { startMs: number; endMs: number }[] = [];
  const cachedOldestMs =
    cached && cached.count > 0 && cached.source.includes('Binance')
      ? cached.buffer[0] * 1000
      : Infinity;

  let cursorEnd = nowMs;
  while (cursorEnd > desiredStartMs) {
    const cursorStart = Math.max(desiredStartMs, cursorEnd - windowSpanMs);
    const alreadyCovered =
      Number.isFinite(cachedOldestMs) &&
      cursorStart >= cachedOldestMs &&
      cursorEnd <= cachedNewestMs - cfg.ms;

    if (!alreadyCovered) {
      windows.push({ startMs: Math.floor(cursorStart), endMs: Math.floor(cursorEnd) });
    }
    cursorEnd = cursorStart - 1;
  }

  const totalWindows = windows.length;
  let completedWindows = 0;
  const CONCURRENCY = 10;
  let nextIdx = 0;

  onProgress?.({
    loaded: Math.min(collected.size, effectiveTarget),
    target: effectiveTarget,
    pct: totalWindows === 0 ? 100 : Math.min(95, Math.round((collected.size / effectiveTarget) * 100)),
    source: sourceLabel,
    fromCache: false,
  });

  const worker = async () => {
    while (nextIdx < totalWindows) {
      const idx = nextIdx++;
      const w = windows[idx];
      const url = `${BINANCE_VISION_API}/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${cfg.binance}&startTime=${w.startMs}&endTime=${w.endMs}&limit=${batchLimit}`;
      try {
        const rows = await fetchJsonWithRetry<unknown[][]>(url, 10_000, 3);
        if (Array.isArray(rows)) {
          for (const r of rows) {
            const c = parseKlineRow(r);
            if (Number.isFinite(c.time) && Number.isFinite(c.close)) {
              collected.set(c.time, c);
            }
          }
        }
      } catch {
        // tolerate individual window timeout
      }
      completedWindows++;
      if (completedWindows % 3 === 0 || completedWindows === totalWindows) {
        const pct = Math.min(99, Math.round((completedWindows / Math.max(1, totalWindows)) * 100));
        onProgress?.({
          loaded: Math.min(collected.size, effectiveTarget),
          target: effectiveTarget,
          pct,
          source: sourceLabel,
          fromCache: false,
        });
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, totalWindows)) }, () => worker()));

  const sorted = Array.from(collected.values()).sort((a, b) => a.time - b.time);
  const trimmed = sorted.slice(-MAX_CHART_CANDLES);
  const ds = saveDiskCache(cacheKey, intervalKey, trimmed, sourceLabel);

  onProgress?.({
    loaded: Math.min(ds.count, effectiveTarget),
    target: effectiveTarget,
    pct: 100,
    source: sourceLabel,
    fromCache: false,
  });

  return ds;
}

async function syncHistoricalKlinesDex(
  chainId: string,
  pairAddress: string,
  intervalKey: string,
  requestedLimit: number,
  onProgress?: (info: { loaded: number; target: number; pct: number; source: string; fromCache: boolean }) => void
): Promise<CachedDataset> {
  const chainMeta = DEX_CHAIN_TO_GECKO[chainId];
  if (!chainMeta) {
    throw new Error(`شبکه ${chainId} برای دریافت کندل پشتیبانی نمی‌شود.`);
  }

  const cfg = INTERVAL_CONFIG[intervalKey] ?? INTERVAL_CONFIG['15m'];
  const sourceLabel = `GeckoTerminal (${chainMeta.label})`;
  const cacheKey = makeDatasetCacheKey(
    { marketType: 'dex', symbol: `${chainId}:${pairAddress}`, chainId, pairAddress },
    intervalKey
  );

  // DEX pools politely fetch up to 1,000–2,000 candles (respecting public rate limits)
  const dexTarget = Math.min(Math.max(requestedLimit, 100), 2000);
  const cached = loadDiskCache(cacheKey, intervalKey, sourceLabel);
  const nowMs = Date.now();
  const cachedNewestMs =
    cached && cached.count > 0 ? cached.buffer[(cached.count - 1) * FLOATS_PER_CANDLE] * 1000 : 0;

  if (cached && cached.count >= 100 && nowMs - cachedNewestMs < Math.max(120_000, cfg.ms * 2)) {
    onProgress?.({
      loaded: cached.count,
      target: Math.max(cached.count, dexTarget),
      pct: 100,
      source: sourceLabel,
      fromCache: true,
    });
    return cached;
  }

  const collected = new Map<number, Candle>();
  const pages = dexTarget > 1000 || cfg.resampleSec ? 2 : 1;
  let beforeTimestamp: number | undefined = undefined;

  for (let p = 0; p < pages; p++) {
    const params = new URLSearchParams({
      aggregate: String(cfg.geckoAgg),
      limit: '1000',
      currency: 'usd',
      token: 'base',
    });
    if (beforeTimestamp !== undefined) {
      params.set('before_timestamp', String(beforeTimestamp));
    }

    const url = `${GECKOTERMINAL_API}/networks/${encodeURIComponent(chainMeta.geckoNetwork)}/pools/${encodeURIComponent(pairAddress)}/ohlcv/${cfg.geckoTf}?${params.toString()}`;
    const payload = await fetchJsonWithRetry<{
      data?: { attributes?: { ohlcv_list?: number[][] } };
    }>(url, 12_000, 2, { Accept: 'application/json;version=20230302' });

    const list = payload.data?.attributes?.ohlcv_list;
    if (!Array.isArray(list) || list.length === 0) break;

    let oldestSec = Infinity;
    for (const row of list) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const t = normalizeTimestampToSec(Number(row[0]));
      const o = Number(row[1]);
      const h = Number(row[2]);
      const l = Number(row[3]);
      const cl = Number(row[4]);
      const v = Number(row[5]);
      if (!Number.isFinite(t) || !Number.isFinite(cl)) continue;
      if (t < oldestSec) oldestSec = t;
      collected.set(t, { time: t, open: o, high: h, low: l, close: cl, volume: Number.isFinite(v) ? v : 0 });
    }

    onProgress?.({
      loaded: collected.size,
      target: dexTarget,
      pct: Math.min(95, Math.round(((p + 1) / pages) * 90)),
      source: sourceLabel,
      fromCache: false,
    });

    if (list.length < 950 || !Number.isFinite(oldestSec)) break;
    beforeTimestamp = oldestSec;
    if (p + 1 < pages) {
      await new Promise((r) => setTimeout(r, 850));
    }
  }

  let sorted = Array.from(collected.values()).sort((a, b) => a.time - b.time);
  if (cfg.resampleSec) {
    sorted = resampleCandles(sorted, cfg.resampleSec);
  }

  if (sorted.length === 0) {
    throw new Error('کندل تاریخی برای این استخر DEX یافت نشد (ممکن است استخر تازه ساخته شده باشد).');
  }

  const ds = saveDiskCache(cacheKey, intervalKey, sorted, sourceLabel);
  onProgress?.({
    loaded: ds.count,
    target: ds.count,
    pct: 100,
    source: sourceLabel,
    fromCache: false,
  });
  return ds;
}

async function syncHistoricalKlines(
  market: MarketRequest,
  intervalKey: string,
  requestedLimit: number,
  onProgress?: (info: { loaded: number; target: number; pct: number; source: string; fromCache: boolean }) => void
): Promise<CachedDataset> {
  if (market.marketType === 'dex' && market.chainId && market.pairAddress) {
    return syncHistoricalKlinesDex(market.chainId, market.pairAddress, intervalKey, requestedLimit, onProgress);
  }
  return syncHistoricalKlinesCex(market.symbol, intervalKey, requestedLimit, onProgress);
}

// ---------------- Live Ticker & Stream Helpers ----------------

async function fetchCexTicker(symbol: string): Promise<TickerPayload> {
  const venues = await resolveCexVenues(symbol);

  if (venues.hasMexc) {
    try {
      const raw = await fetchJsonWithRetry<RawTicker24h>(
        `${MEXC_BASE}/api/v3/ticker/24hr?symbol=${encodeURIComponent(symbol)}`,
        6000,
        1
      );
      if (raw && raw.lastPrice) {
        return {
          symbol: raw.symbol || symbol,
          exchange: 'MEXC Spot',
          lastPrice: Number(raw.lastPrice),
          priceChange: Number(raw.priceChange),
          priceChangePercent: Number(raw.priceChangePercent) * 100,
          highPrice: Number(raw.highPrice),
          lowPrice: Number(raw.lowPrice),
          volume: Number(raw.volume),
          quoteVolume: Number(raw.quoteVolume),
          openPrice: Number(raw.openPrice),
          updatedAt: Date.now(),
        };
      }
    } catch {
      // fall through to Binance Vision
    }
  }

  const raw = await fetchJsonWithRetry<RawTicker24h>(
    `${BINANCE_VISION_API}/api/v3/ticker/24hr?symbol=${encodeURIComponent(symbol)}`,
    6000,
    1
  );
  return {
    symbol: raw.symbol || symbol,
    exchange: 'Binance Spot',
    lastPrice: Number(raw.lastPrice),
    priceChange: Number(raw.priceChange),
    priceChangePercent: Number(raw.priceChangePercent),
    highPrice: Number(raw.highPrice),
    lowPrice: Number(raw.lowPrice),
    volume: Number(raw.volume),
    quoteVolume: Number(raw.quoteVolume),
    openPrice: Number(raw.openPrice),
    updatedAt: Date.now(),
  };
}

async function fetchDexTicker(chainId: string, pairAddress: string): Promise<TickerPayload> {
  const url = `${DEXSCREENER_API}/latest/dex/pairs/${encodeURIComponent(chainId)}/${encodeURIComponent(pairAddress)}`;
  const data = await fetchJsonWithRetry<{ pairs?: DexScreenerPair[] }>(url, 7000, 1);
  const p = data.pairs?.[0];
  if (!p) {
    throw new Error('اطلاعات استخر DEX در دسترس نیست.');
  }
  const price = Number(p.priceUsd) || 0;
  const pct = Number(p.priceChange?.h24 ?? 0);
  const openPrice = pct !== -100 ? price / (1 + pct / 100) : price;
  const chainLabel = DEX_CHAIN_TO_GECKO[chainId]?.label ?? chainId;
  const dexLabel = formatDexName(p.dexId ?? 'DEX', p.labels);

  return {
    symbol: `${p.baseToken?.symbol ?? 'TOKEN'}/${p.quoteToken?.symbol ?? 'USD'}`,
    exchange: `${dexLabel} · ${chainLabel}`,
    lastPrice: price,
    priceChange: price - openPrice,
    priceChangePercent: pct,
    highPrice: price,
    lowPrice: price,
    volume: 0,
    quoteVolume: Number(p.volume?.h24 ?? 0),
    openPrice,
    liquidityUsd: Number(p.liquidity?.usd ?? 0),
    baseAddress: p.baseToken?.address,
    quoteAddress: p.quoteToken?.address,
    pairAddress: p.pairAddress || pairAddress,
    updatedAt: Date.now(),
  };
}

async function fetchMarketTicker(market: MarketRequest): Promise<TickerPayload> {
  if (market.marketType === 'dex' && market.chainId && market.pairAddress) {
    return fetchDexTicker(market.chainId, market.pairAddress);
  }
  return fetchCexTicker(market.symbol);
}

// ---------------- API Routes ----------------

/**
 * GET /api/search?q=...
 * Multi-source deep search across CEX (Binance + MEXC) AND on-chain DEX pools
 * (DexPaprika paginated index + DexScreener multi-chain fan-out + GeckoTerminal fee enrichment)
 * supporting Persian aliases, chain-wide browsing, coin symbols, pairs, and smart contracts.
 */
app.get('/api/search', async (req, res) => {
  try {
    const rawInput = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 128) : '';
    const effectiveQ = normalizeUserSearchQuery(rawInput);
    const forceFresh = req.query.fresh === '1' || req.query.fresh === 'true';
    const catalog = await getCexCatalog(forceFresh);

    // Empty query -> popular CEX pairs + trending DEX pools + top Ethereum pools with cursor pagination
    if (!effectiveQ) {
      const popularCex: MarketPair[] = [];
      for (const sym of POPULAR_CEX_SYMBOLS) {
        const entry = catalog.get(sym);
        if (entry) popularCex.push(catalogEntryToMarketPair(entry));
      }
      const [trendingDex, ethTopPage] = await Promise.all([
        getTrendingDexPools(forceFresh),
        fetchDexPaprikaPools({ network: 'ethereum', limit: 60, forceFresh }),
      ]);
      const mergedDexMap = new Map<string, MarketPair>();
      for (const tp of trendingDex) {
        mergedDexMap.set(`${tp.chainId}:${(tp.pairAddress ?? '').toLowerCase()}`, tp);
      }
      for (const ep of ethTopPage.pools) {
        const key = `${ep.chainId}:${(ep.pairAddress ?? '').toLowerCase()}`;
        const existing = mergedDexMap.get(key);
        mergedDexMap.set(key, existing ? mergeDexPoolRecords(existing, ep) : ep);
      }
      await enrichDexPoolsMap(mergedDexMap, 'ethereum', 1, 2);
      const dexList = Array.from(mergedDexMap.values());

      res.json({
        query: '',
        normalizedQuery: '',
        isContractQuery: false,
        cexCount: popularCex.length,
        dexCount: dexList.length,
        updatedAt: Date.now(),
        pagination: {
          hasMore: ethTopPage.hasNextPage,
          nextCursor: ethTopPage.nextCursor,
          network: 'ethereum',
        },
        pairs: [...popularCex, ...dexList],
      });
      return;
    }

    const isContract = isContractAddressQuery(effectiveQ);
    const compactUpper = effectiveQ.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const lowerQ = effectiveQ.toLowerCase();
    const chainProfile = !isContract ? CHAIN_SEARCH_PROFILES[lowerQ] : undefined;

    const mergedDexMap = new Map<string, MarketPair>();
    const ingestPool = (pool: MarketPair | null) => {
      if (!pool) return;
      const normKey = `${pool.chainId}:${(pool.pairAddress ?? '').toLowerCase()}`;
      const existing = mergedDexMap.get(normKey);
      mergedDexMap.set(normKey, existing ? mergeDexPoolRecords(existing, pool) : pool);
    };

    let pagination: {
      hasMore: boolean;
      nextCursor: string | null;
      network: string;
      tokenAddress?: string;
    } | null = null;

    if (chainProfile) {
      // Deep 1,000-pool chain / native-asset discovery (e.g. ETH / ethereum / اتریوم / SOL / BNB / Base / Arbitrum)
      const dsQueries = [effectiveQ, ...chainProfile.extraDexQueries];
      const [
        paprika1000,
        paprikaTokenPage,
        geckoPools,
        geckoNetPools,
        ...dsResults
      ] = await Promise.all([
        fetchDexPaprika1000Pools(chainProfile.network, forceFresh),
        chainProfile.primaryTokenAddress
          ? fetchDexPaprikaPools({
              network: chainProfile.network,
              tokenAddress: chainProfile.primaryTokenAddress,
              detailed: true,
              limit: 100,
              forceFresh,
            })
          : Promise.resolve<DexPaprikaPageResult>({ pools: [], hasNextPage: false, nextCursor: null }),
        searchGeckoPoolsCached(effectiveQ, forceFresh),
        fetchGeckoNetworkPoolsCached(chainProfile.network, chainProfile.geckoDexIds, forceFresh),
        ...dsQueries.map((dq) =>
          fetchJsonWithRetry<{ pairs?: DexScreenerPair[] }>(
            `${DEXSCREENER_API}/latest/dex/search?q=${encodeURIComponent(dq)}`,
            8000,
            1
          )
            .then((p) => (Array.isArray(p.pairs) ? p.pairs.map(dexPairToMarketPair) : []))
            .catch(() => [] as (MarketPair | null)[])
        ),
        ...chainProfile.wrappedTokens.map((wt) => fetchDexScreenerTokenPairs(wt.chainId, wt.address)),
      ]);

      // Ingest richest sources first (DexScreener + Gecko network/search + detailed token page), then 1,000-pool network index
      for (const batch of dsResults) {
        for (const p of batch) ingestPool(p);
      }
      for (const gp of geckoNetPools) ingestPool(gp);
      for (const gp of geckoPools) ingestPool(gp);
      for (const pp of paprikaTokenPage.pools) ingestPool(pp);
      for (const pp of paprika1000.pools) ingestPool(pp);

      // Full 3-layer batch enrichment: DexScreener (up to ~1,050 pools) + GeckoTerminal (top 120) + On-Chain RPC fee()!
      await enrichDexPoolsMap(mergedDexMap, chainProfile.network, 4, 36);

      // Also enrich on-chain fees for major secondary EVM chains in results
      await Promise.all(
        ['base', 'arbitrum', 'bsc', 'optimism', 'robinhood', 'elysium']
          .filter((ch) => ch !== chainProfile.network)
          .map((ch) => enrichOnChainFeesEvm(mergedDexMap, ch))
      );

      pagination = paprika1000.nextCursor
        ? {
            hasMore: true,
            nextCursor: paprika1000.nextCursor,
            network: chainProfile.network,
          }
        : null;
    } else {
      // General coin, pair, or smart contract search
      const [dexPayload, geckoPools] = await Promise.all([
        fetchJsonWithRetry<{ pairs?: DexScreenerPair[] }>(
          `${DEXSCREENER_API}/latest/dex/search?q=${encodeURIComponent(effectiveQ)}`,
          8000,
          1
        ).catch(() => ({ pairs: [] as DexScreenerPair[] })),
        searchGeckoPoolsCached(effectiveQ, forceFresh),
      ]);

      const rawDexPairs = Array.isArray(dexPayload.pairs) ? dexPayload.pairs : [];
      for (const dp of rawDexPairs) ingestPool(dexPairToMarketPair(dp));
      for (const gp of geckoPools) ingestPool(gp);

      // Follow-up deep expansion: find the primary token contract(s) and pull up to 100 pools from DexPaprika + DexScreener token-pairs
      const topTokenCandidates: { chainId: string; tokenAddress: string }[] = [];
      const seenTokenKeys = new Set<string>();
      const sortedInitial = Array.from(mergedDexMap.values()).sort(
        (a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0)
      );

      for (const p of sortedInitial) {
        if (!p.chainId || !p.baseAddress || !ADDRESS_REGEX.test(p.baseAddress)) continue;
        const tKey = `${p.chainId}:${p.baseAddress.toLowerCase()}`;
        if (seenTokenKeys.has(tKey)) continue;
        // Prefer exact symbol or contract match
        const matchesQuery =
          isContract
            ? p.baseAddress.toLowerCase() === lowerQ || (p.pairAddress ?? '').toLowerCase() === lowerQ
            : p.baseSymbol.toUpperCase() === compactUpper || topTokenCandidates.length === 0;
        if (matchesQuery) {
          seenTokenKeys.add(tKey);
          topTokenCandidates.push({ chainId: p.chainId, tokenAddress: p.baseAddress });
          if (topTokenCandidates.length >= 2) break;
        }
      }

      if (topTokenCandidates.length > 0) {
        const primaryTok = topTokenCandidates[0];
        const [paprikaTokPage, ...dsTokenBatches] = await Promise.all([
          fetchDexPaprikaPools({
            network: primaryTok.chainId,
            tokenAddress: primaryTok.tokenAddress,
            detailed: true,
            limit: 100,
            forceFresh,
          }),
          ...topTokenCandidates.map((tc) => fetchDexScreenerTokenPairs(tc.chainId, tc.tokenAddress)),
        ]);

        for (const batch of dsTokenBatches) {
          for (const p of batch) ingestPool(p);
        }
        for (const pp of paprikaTokPage.pools) ingestPool(pp);

        await enrichDexPoolsMap(mergedDexMap, primaryTok.chainId, 2, 6);

        if (paprikaTokPage.hasNextPage) {
          pagination = {
            hasMore: true,
            nextCursor: paprikaTokPage.nextCursor,
            network: primaryTok.chainId,
            tokenAddress: primaryTok.tokenAddress,
          };
        }
      } else {
        // Enrich on-chain fees on top EVM chains present in results
        const chains = new Set(Array.from(mergedDexMap.values()).map((p) => p.chainId).filter(Boolean) as string[]);
        await Promise.all(Array.from(chains).slice(0, 4).map((ch) => enrichOnChainFeesEvm(mergedDexMap, ch)));
      }
    }

    const dexPairs: MarketPair[] = [];
    for (const pool of mergedDexMap.values()) {
      // When browsing a specific blockchain (Base, Robinhood, Elysium, etc.), keep pools strictly on that network
      if (chainProfile?.strictChainFilter && pool.chainId !== chainProfile.network) continue;
      // Skip unresolved placeholder rows or dust pools
      if (pool.baseSymbol === 'TOKEN' && pool.quoteSymbol === 'USD') continue;
      const vol24h = pool.volume24hUsd ?? 0;
      const liq = pool.liquidityUsd ?? 0;
      if (vol24h < 10 && liq < 100) continue;
      // Filter spam pools with fake inflated liquidity and near-zero volume
      if (vol24h < 50 && liq > 500_000) continue;
      dexPairs.push(pool);
    }

    // Spam-proof ranking: prioritize real 24h volume + capped real liquidity + primary chain relevance + complete fee telemetry
    const primaryNet = chainProfile?.network;
    const rankScore = (p: MarketPair): number => {
      const vol = p.volume24hUsd ?? 0;
      const liq = Math.min(p.liquidityUsd ?? 0, Math.max(vol * 12, 25_000));
      const chainMult = primaryNet && p.chainId === primaryNet ? 1.5 : 1.0;
      const telemetryBonus = (p.feeTierPct !== null && p.feeTierPct !== undefined ? 1.15 : 1.0) * (p.volume5mUsd !== undefined ? 1.1 : 1.0);
      return (vol * 4 + liq) * chainMult * telemetryBonus;
    };
    dexPairs.sort((a, b) => rankScore(b) - rankScore(a));
    const topDex = dexPairs.slice(0, 1000);

    // 2. Match CEX pairs (directly by query, OR via matched token symbol when user pasted a contract address!)
    const cexTokensToMatch = new Set<string>();
    if (!isContract && compactUpper.length > 0) {
      cexTokensToMatch.add(compactUpper);
      if (lowerQ === 'ethereum') cexTokensToMatch.add('ETH');
      else if (lowerQ === 'solana') cexTokensToMatch.add('SOL');
      else if (lowerQ === 'polygon') cexTokensToMatch.add('POL');
      else if (lowerQ === 'arbitrum') cexTokensToMatch.add('ARB');
      else if (lowerQ === 'avalanche') cexTokensToMatch.add('AVAX');
      else if (lowerQ === 'optimism') cexTokensToMatch.add('OP');
    }
    if (isContract && topDex.length > 0) {
      const primarySym = topDex[0].baseSymbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (primarySym.length >= 2) {
        cexTokensToMatch.add(primarySym);
      }
    }

    const scoredCex: { entry: CexCatalogEntry; score: number }[] = [];
    if (cexTokensToMatch.size > 0) {
      for (const entry of catalog.values()) {
        let rank = 0;
        const nameLower = (entry.baseName ?? '').toLowerCase();

        for (const token of cexTokensToMatch) {
          let r = 0;
          if (!isContract) {
            if (entry.symbol === token) r = 1000;
            else if (entry.baseSymbol === token && entry.quoteSymbol === 'USDT') r = 950;
            else if (entry.baseSymbol === token) r = 880;
            else if (entry.quoteSymbol === token) r = 820;
            else if (nameLower && nameLower === lowerQ && entry.quoteSymbol === 'USDT') r = 850;
            else if (entry.symbol.startsWith(token)) r = 720;
            else if (entry.baseSymbol.startsWith(token)) r = 680;
            else if (nameLower && nameLower.includes(lowerQ)) r = 600;
            else if (token.length >= 3 && entry.symbol.includes(token)) r = 450;
          } else {
            if (entry.baseSymbol === token && entry.quoteSymbol === 'USDT') r = 900;
            else if (entry.baseSymbol === token) r = 800;
          }
          if (r > rank) rank = r;
        }

        if (rank > 0) {
          const quoteBoost = entry.quoteSymbol === 'USDT' ? 40 : entry.quoteSymbol === 'USDC' ? 20 : 0;
          const binanceBoost = entry.cexSources.includes('binance') ? 15 : 0;
          const volBoost = Math.min(35, Math.log10(Math.max(1, entry.quoteVolume)) * 3.5);
          scoredCex.push({ entry, score: rank + quoteBoost + binanceBoost + volBoost });
        }
      }
    }

    scoredCex.sort((a, b) => b.score - a.score);
    const topCex = scoredCex.slice(0, 100).map((s) => catalogEntryToMarketPair(s.entry));

    const pairs = isContract ? [...topDex, ...topCex] : [...topCex, ...topDex];

    res.json({
      query: rawInput,
      normalizedQuery: effectiveQ,
      isContractQuery: isContract,
      cexCount: topCex.length,
      dexCount: topDex.length,
      updatedAt: Date.now(),
      pagination,
      pairs,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'خطا در جستجوی ارزها';
    res.status(502).json({ error: message });
  }
});

/**
 * GET /api/search/more?network=ethereum&cursor=...&tokenAddress=...
 * Cursor-paginated loader fetching the next 100 on-chain DEX pools + batch fee/volume enrichment.
 */
app.get('/api/search/more', async (req, res) => {
  try {
    const network = typeof req.query.network === 'string' ? req.query.network.trim().toLowerCase() : '';
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim() : '';
    const tokenAddress = typeof req.query.tokenAddress === 'string' ? req.query.tokenAddress.trim() : undefined;

    if (!DEXPAPRIKA_SUPPORTED_NETWORKS.has(network)) {
      res.status(400).json({ error: 'شبکه انتخاب‌شده معتبر نیست.' });
      return;
    }
    if (!cursor || !CURSOR_REGEX.test(cursor)) {
      res.status(400).json({ error: 'نشانگر صفحه‌بندی نامعتبر است.' });
      return;
    }
    if (tokenAddress && !ADDRESS_REGEX.test(tokenAddress)) {
      res.status(400).json({ error: 'آدرس توکن نامعتبر است.' });
      return;
    }

    const page = await fetchDexPaprikaPools({
      network,
      tokenAddress,
      cursor,
      limit: 100,
    });

    const mergedMap = new Map<string, MarketPair>();
    for (const p of page.pools) {
      const key = `${p.chainId}:${(p.pairAddress ?? '').toLowerCase()}`;
      mergedMap.set(key, p);
    }

    await enrichDexPoolsMap(mergedMap, network, 1, 3);
    const pairs = Array.from(mergedMap.values());

    res.json({
      dexCount: pairs.length,
      updatedAt: Date.now(),
      pagination: {
        hasMore: page.hasNextPage,
        nextCursor: page.nextCursor,
        network,
        tokenAddress,
      },
      pairs,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'خطا در بارگذاری استخرهای بیشتر';
    res.status(502).json({ error: message });
  }
});

// ---------------- DEX Trending Aggregator (1 Day to 30 Days, Per Network) ----------------

const TRENDING_FEATURED_NETWORKS = [
  'ethereum',
  'base',
  'robinhood',
  'elysium',
  'solana',
  'bsc',
  'arbitrum',
  'polygon',
  'optimism',
  'avalanche',
] as const;

interface DexScreenerBoostItem {
  chainId?: string;
  tokenAddress?: string;
}

let dexBoostsCache: { updatedAt: number; items: DexScreenerBoostItem[] } | null = null;

async function fetchDexScreenerBoostedTokens(forceFresh = false): Promise<DexScreenerBoostItem[]> {
  const now = Date.now();
  const ttl = forceFresh ? 15_000 : 60_000;
  if (dexBoostsCache && now - dexBoostsCache.updatedAt < ttl) {
    return dexBoostsCache.items;
  }
  try {
    const list = await fetchJsonWithRetry<DexScreenerBoostItem[]>(
      `${DEXSCREENER_API}/token-boosts/top/v1`,
      6000,
      1
    );
    const items = Array.isArray(list) ? list : [];
    if (items.length > 0) {
      dexBoostsCache = { updatedAt: now, items };
    }
    return items;
  } catch {
    return dexBoostsCache?.items ?? [];
  }
}

interface DexTrendingCacheEntry {
  updatedAt: number;
  payload: {
    network: string;
    days: number;
    updatedAt: number;
    dexCount: number;
    chainCounts: Record<string, number>;
    pairs: MarketPair[];
  };
}

const dexTrendingCache = new Map<string, DexTrendingCacheEntry>();

function computeTrendingScore(p: MarketPair, days: number, nowMs: number): number {
  const vol24 = p.volume24hUsd ?? 0;
  const vol7 = p.volume7dUsd ?? vol24 * Math.min(7, days);
  const vol30 = p.volume30dUsd ?? vol7 * 3.5;
  const vol5m = p.volume5mUsd ?? 0;
  const liq = Math.min(p.liquidityUsd ?? 0, Math.max(vol24 * 12, 50_000));
  const txBoost = 1 + Math.min(0.6, Math.log10(Math.max(1, p.txns24h ?? 0)) * 0.12);
  const absChg = Math.min(200, Math.abs(p.priceChange24h ?? 0));
  const momentumBoost = 1 + absChg / 250;

  // Boost breakout pools launched inside the user's chosen timeframe window (1d..30d)
  const cutoffMs = nowMs - days * 86_400_000;
  const isLaunchedInWindow = typeof p.pairCreatedAt === 'number' && p.pairCreatedAt >= cutoffMs;
  const freshLaunchBoost = isLaunchedInWindow ? 1.45 : 1.0;

  // Pick timeframe-appropriate primary volume metric
  let windowVol = vol24;
  if (days <= 2) {
    windowVol = vol24 + vol5m * 36;
  } else if (days <= 10) {
    const ratio = days / 7;
    windowVol = vol7 * ratio;
  } else {
    const ratio = days / 30;
    windowVol = vol30 * ratio;
  }

  const telemetryBonus =
    (p.feeTierPct !== null && p.feeTierPct !== undefined ? 1.08 : 1.0) *
    (p.volume5mUsd !== undefined ? 1.05 : 1.0);

  return (windowVol * 4 + liq * 0.6) * txBoost * momentumBoost * freshLaunchBoost * telemetryBonus;
}

/**
 * GET /api/dex-trending?network=all|base|robinhood|elysium|...&days=1..30&fresh=0|1
 * Multi-source DEX Trending screener separated by blockchain network and configurable 1d–30d window.
 */
app.get('/api/dex-trending', async (req, res) => {
  try {
    const rawNetwork = typeof req.query.network === 'string' ? req.query.network.trim().toLowerCase() : 'all';
    const network = rawNetwork === 'all' || rawNetwork === '' ? 'all' : rawNetwork;
    if (network !== 'all' && !(network in DEX_CHAIN_TO_GECKO)) {
      res.status(400).json({ error: 'شبکه انتخاب‌شده پشتیبانی نمی‌شود.' });
      return;
    }

    const rawDays = Number(req.query.days ?? 1);
    const days = Number.isFinite(rawDays) ? Math.min(30, Math.max(1, Math.round(rawDays))) : 1;
    const forceFresh = req.query.fresh === '1' || req.query.fresh === 'true';

    const cacheKey = `${network}:${days}`;
    const now = Date.now();
    const ttl = forceFresh ? 15_000 : 45_000;
    const cached = dexTrendingCache.get(cacheKey);
    if (cached && now - cached.updatedAt < ttl) {
      res.json(cached.payload);
      return;
    }

    const orderBy: 'volume_usd_24h' | 'volume_usd_7d' | 'volume_usd_30d' =
      days <= 2 ? 'volume_usd_24h' : days <= 14 ? 'volume_usd_7d' : 'volume_usd_30d';
    // Round cutoff to the nearest 10 minutes so DexPaprika cache keys stay warm across refreshes
    const roundedCutoffMs = Math.floor((now - days * 86_400_000) / 600_000) * 600_000;
    const createdAfterIso = new Date(roundedCutoffMs).toISOString();

    const mergedMap = new Map<string, MarketPair>();
    const ingest = (pool: MarketPair | null) => {
      if (!pool || !pool.chainId || !pool.pairAddress) return;
      if (network !== 'all' && pool.chainId !== network) return;
      const key = `${pool.chainId}:${pool.pairAddress.toLowerCase()}`;
      const existing = mergedMap.get(key);
      mergedMap.set(key, existing ? mergeDexPoolRecords(existing, pool) : pool);
    };

    const boostedList = await fetchDexScreenerBoostedTokens(forceFresh);

    if (network === 'all') {
      // Aggregate trending pools across all featured networks in parallel
      const dpNetworks = TRENDING_FEATURED_NETWORKS.filter((n) => DEXPAPRIKA_SUPPORTED_NETWORKS.has(n));
      const [
        globalGeckoTrending,
        elysiumGecko,
        ...perChainBatches
      ] = await Promise.all([
        getTrendingDexPools(forceFresh),
        fetchGeckoNetworkPoolsCached('elysium', ELYSIUM_PROFILE.geckoDexIds, forceFresh),
        ...dpNetworks.map((net) =>
          fetchDexPaprikaPools({
            network: net,
            orderBy,
            detailed: true,
            limit: 40,
            forceFresh,
          }).then((r) => r.pools)
        ),
        ...(['ethereum', 'base', 'robinhood', 'solana', 'bsc', 'arbitrum'] as const).map((net) =>
          fetchDexPaprikaPools({
            network: net,
            orderBy,
            createdAfter: createdAfterIso,
            detailed: true,
            limit: 30,
            forceFresh,
          }).then((r) => r.pools)
        ),
        ...ELYSIUM_PROFILE.wrappedTokens.map((wt) => fetchDexScreenerTokenPairs(wt.chainId, wt.address)),
      ]);

      for (const p of globalGeckoTrending) ingest(p);
      for (const p of elysiumGecko) ingest(p);
      for (const batch of perChainBatches) {
        for (const p of batch) ingest(p);
      }

      // Enrich top boosted tokens across supported chains (up to 6 tokens)
      const boostTargets: { chainId: string; address: string }[] = [];
      const seenBoost = new Set<string>();
      for (const b of boostedList) {
        const ch = (b.chainId ?? '').toLowerCase();
        const addr = (b.tokenAddress ?? '').trim();
        if (!ch || !(ch in DEX_CHAIN_TO_GECKO) || !ADDRESS_REGEX.test(addr)) continue;
        const k = `${ch}:${addr.toLowerCase()}`;
        if (seenBoost.has(k)) continue;
        seenBoost.add(k);
        boostTargets.push({ chainId: ch, address: addr });
        if (boostTargets.length >= 6) break;
      }
      const boostBatches = await Promise.all(
        boostTargets.map((t) => fetchDexScreenerTokenPairs(t.chainId, t.address))
      );
      for (const batch of boostBatches) {
        for (const p of batch) ingest(p);
      }

      // Enrich per featured network with DexScreener batch pairs + On-Chain RPC fees (skip Gecko multi burst on 10-chain fan-out to avoid 429 backoff)
      await Promise.all(
        TRENDING_FEATURED_NETWORKS.map((net) => enrichDexPoolsMap(mergedMap, net, 0, 2))
      );
    } else {
      // Dedicated single-network deep DEX Trending discovery
      const profile = CHAIN_SEARCH_PROFILES[network];
      const networkBoosts = boostedList
        .filter((b) => (b.chainId ?? '').toLowerCase() === network && b.tokenAddress && ADDRESS_REGEX.test(b.tokenAddress))
        .slice(0, 6);

      const tasks: Promise<MarketPair[]>[] = [
        fetchGeckoNetworkPoolsCached(network, profile?.geckoDexIds, forceFresh),
      ];

      if (DEXPAPRIKA_SUPPORTED_NETWORKS.has(network)) {
        tasks.push(
          fetchDexPaprikaPools({
            network,
            orderBy,
            detailed: true,
            limit: 100,
            forceFresh,
          }).then((r) => r.pools),
          fetchDexPaprikaPools({
            network,
            orderBy,
            createdAfter: createdAfterIso,
            detailed: true,
            limit: 100,
            forceFresh,
          }).then((r) => r.pools)
        );
      } else if (profile?.wrappedTokens.length) {
        for (const wt of profile.wrappedTokens) {
          tasks.push(fetchDexScreenerTokenPairs(wt.chainId, wt.address));
        }
      }

      for (const b of networkBoosts) {
        tasks.push(fetchDexScreenerTokenPairs(network, b.tokenAddress!));
      }

      const batches = await Promise.all(tasks);
      for (const batch of batches) {
        for (const p of batch) ingest(p);
      }

      await enrichDexPoolsMap(mergedMap, network, 3, 10);
    }

    const validPools: MarketPair[] = [];
    const chainCounts: Record<string, number> = {};
    for (const pool of mergedMap.values()) {
      if (pool.baseSymbol === 'TOKEN' && pool.quoteSymbol === 'USD') continue;
      if (pool.baseSymbol.length > 32 || pool.quoteSymbol.length > 32) continue;
      const vol24h = pool.volume24hUsd ?? 0;
      const vol7d = pool.volume7dUsd ?? 0;
      const vol30d = pool.volume30dUsd ?? 0;
      const liq = pool.liquidityUsd ?? 0;
      if (Math.max(vol24h, vol7d, vol30d) < 10 && liq < 100) continue;
      if (vol24h < 50 && vol7d < 200 && liq > 500_000) continue;
      validPools.push(pool);
      if (pool.chainId) {
        chainCounts[pool.chainId] = (chainCounts[pool.chainId] ?? 0) + 1;
      }
    }

    validPools.sort((a, b) => computeTrendingScore(b, days, now) - computeTrendingScore(a, days, now));
    const maxRows = network === 'all' ? 400 : 250;
    const pairs = validPools.slice(0, maxRows);

    const payload = {
      network,
      days,
      updatedAt: Date.now(),
      dexCount: pairs.length,
      chainCounts,
      pairs,
    };

    if (dexTrendingCache.size > 60) {
      const oldestKey = dexTrendingCache.keys().next().value;
      if (oldestKey) dexTrendingCache.delete(oldestKey);
    }
    dexTrendingCache.set(cacheKey, { updatedAt: now, payload });

    res.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'خطا در دریافت لیست دکس ترند';
    res.status(502).json({ error: message });
  }
});

/**
 * POST /api/backtest-range
 * Streams real-time SSE progress while fetching arbitrary date ranges on CEX pairs (2017–now)
 * OR on-chain DEX pools (up to 180 days via GeckoTerminal + disk cache) strictly for server-side backtesting.
 */
app.post('/api/backtest-range', async (req, res) => {
  const body = req.body as {
    marketType?: string;
    symbol?: string;
    chainId?: string;
    pairAddress?: string;
    interval?: string;
    startDate?: string;
    endDate?: string;
    script?: string;
    settings?: BacktestSettings;
  };

  let market: MarketRequest;
  try {
    market = parseMarketQuery({
      marketType: body.marketType === 'dex' ? 'dex' : 'cex',
      symbol: body.symbol,
      chainId: body.chainId,
      pairAddress: body.pairAddress,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'مشخصات جفت‌ارز نامعتبر است.' });
    return;
  }

  const interval =
    typeof body.interval === 'string' && body.interval in INTERVAL_CONFIG ? body.interval : '15m';
  const startMs = Date.parse(`${body.startDate ?? '2019-01-01'}T00:00:00Z`);
  const endMs = Date.parse(`${body.endDate ?? new Date().toISOString().slice(0, 10)}T23:59:59Z`);

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs) {
    res.status(400).json({ error: 'بازه تاریخ واردشده نامعتبر است (تاریخ شروع باید قبل از تاریخ پایان باشد).' });
    return;
  }

  if (typeof body.script !== 'string' || !body.script.trim()) {
    res.status(400).json({ error: 'کد استراتژی خالی است.' });
    return;
  }

  const settings: BacktestSettings = {
    initialCapital: Number(body.settings?.initialCapital) || 10000,
    positionSizePct: Number(body.settings?.positionSizePct) || 100,
    commissionPct: Number(body.settings?.commissionPct) ?? 0.05,
    stopLossPct: Number(body.settings?.stopLossPct) || 0,
    takeProfitPct: Number(body.settings?.takeProfitPct) || 0,
    allowShort: body.settings?.allowShort ?? true,
  };

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let aborted = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      aborted = true;
    }
  });

  const sendEvent = (payload: unknown) => {
    if (!aborted) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  const t0 = Date.now();
  try {
    const buffer =
      market.marketType === 'dex' && market.chainId && market.pairAddress
        ? await loadDexDateRangeBuffer(
            market.chainId,
            market.pairAddress,
            interval,
            startMs,
            endMs,
            () => aborted,
            (progress) => {
              sendEvent({ type: 'progress', stage: 'downloading', ...progress });
            }
          )
        : await loadCustomDateRangeBuffer(
            market.symbol,
            interval,
            startMs,
            endMs,
            () => aborted,
            (progress) => {
              sendEvent({ type: 'progress', stage: 'downloading', unit: 'month', ...progress });
            }
          );

    if (aborted) return;

    const candleCount = Math.floor(buffer.length / FLOATS_PER_CANDLE);
    if (candleCount < 30) {
      sendEvent({
        type: 'error',
        message:
          market.marketType === 'dex'
            ? 'در این بازه تاریخی کندل کافی برای این استخر DEX یافت نشد (سرویس رایگان DEX تا ۱۸۰ روز اخیر را پوشش می‌دهد).'
            : `در این بازه تاریخی کندل کافی برای ${market.symbol} در آرشیو یافت نشد (ممکن است تاریخ لیست شدن ارز جدیدتر باشد یا فقط در MEXC لیست باشد).`,
      });
      res.end();
      return;
    }

    sendEvent({
      type: 'progress',
      stage: 'running',
      candlesLoaded: candleCount,
      pct: 96,
    });

    await new Promise((r) => setImmediate(r));
    if (aborted) return;

    const result = runPineBacktestFromBuffer(body.script, buffer, settings, {
      includePlots: false,
      includeMarkers: false,
      maxTrades: 2000,
    });

    if (aborted) return;

    const oldestTime = buffer[0];
    const newestTime = buffer[(candleCount - 1) * FLOATS_PER_CANDLE];

    sendEvent({
      type: 'done',
      symbol: market.symbol,
      interval,
      candleCount,
      oldestTime,
      newestTime,
      elapsedMs: Date.now() - t0,
      source: market.marketType === 'dex' ? 'GeckoTerminal DEX Archive' : 'Binance Vision Archive',
      result,
    });
    res.end();
  } catch (err) {
    if (!aborted) {
      const message = err instanceof Error ? err.message : 'خطا در اجرای بکتست بازه تاریخی';
      sendEvent({ type: 'error', message });
      res.end();
    }
  }
});

// SSE Endpoint: Sync chart deep history for any CEX pair (up to 300k candles) or DEX pool
app.get('/api/sync-history', async (req, res) => {
  let market: MarketRequest;
  try {
    market = parseMarketQuery(req.query as Record<string, unknown>);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid market parameters' });
    return;
  }

  const interval =
    typeof req.query.interval === 'string' && req.query.interval in INTERVAL_CONFIG
      ? req.query.interval
      : '15m';
  const limit = Math.min(MAX_CHART_CANDLES, Math.max(100, Number(req.query.limit) || 1500));

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  try {
    const ds = await syncHistoricalKlines(market, interval, limit, (progress) => {
      if (!closed) {
        res.write(`data: ${JSON.stringify({ type: 'progress', ...progress })}\n\n`);
      }
    });

    if (!closed) {
      const actualCount = Math.min(ds.count, limit);
      const startOffset = (ds.count - actualCount) * FLOATS_PER_CANDLE;
      const oldestTime = actualCount > 0 ? ds.buffer[startOffset] : 0;
      const newestTime = actualCount > 0 ? ds.buffer[(ds.count - 1) * FLOATS_PER_CANDLE] : 0;

      res.write(
        `data: ${JSON.stringify({
          type: 'done',
          interval,
          count: actualCount,
          source: ds.source,
          oldestTime,
          newestTime,
        })}\n\n`
      );
      res.end();
    }
  } catch (err) {
    if (!closed) {
      const message = err instanceof Error ? err.message : 'Failed to sync historical candles';
      res.write(`data: ${JSON.stringify({ type: 'error', message })}\n\n`);
      res.end();
    }
  }
});

// Binary Fast-Transfer Endpoint
app.get('/api/klines-bin', async (req, res) => {
  let market: MarketRequest;
  try {
    market = parseMarketQuery(req.query as Record<string, unknown>);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid market parameters' });
    return;
  }

  try {
    const interval =
      typeof req.query.interval === 'string' && req.query.interval in INTERVAL_CONFIG
        ? req.query.interval
        : '15m';
    const limit = Math.min(MAX_CHART_CANDLES, Math.max(100, Number(req.query.limit) || 1500));

    const cacheKey = makeDatasetCacheKey(market, interval);
    let ds = loadDiskCache(cacheKey, interval, market.marketType === 'dex' ? 'GeckoTerminal' : 'MEXC Spot');
    if (!ds || ds.count < Math.min(limit, 100)) {
      ds = await syncHistoricalKlines(market, interval, limit);
    }

    const takeCount = Math.min(ds.count, limit);
    const startFloats = (ds.count - takeCount) * FLOATS_PER_CANDLE;
    const slice = ds.buffer.subarray(startFloats);
    const outBuf = Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength);

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Candle-Count', String(takeCount));
    res.setHeader('X-Data-Source', ds.source);
    res.send(outBuf);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to serve binary klines';
    res.status(502).json({ error: message });
  }
});

app.get('/api/klines', async (req, res) => {
  let market: MarketRequest;
  try {
    market = parseMarketQuery(req.query as Record<string, unknown>);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid market parameters' });
    return;
  }

  try {
    const interval =
      typeof req.query.interval === 'string' && req.query.interval in INTERVAL_CONFIG
        ? req.query.interval
        : '15m';
    const limit = Math.min(10_000, Math.max(100, Number(req.query.limit) || 1000));
    const ds = await syncHistoricalKlines(market, interval, limit);
    const takeCount = Math.min(ds.count, limit);
    const startIdx = ds.count - takeCount;

    const candles: Candle[] = new Array(takeCount);
    for (let i = 0; i < takeCount; i++) {
      const off = (startIdx + i) * FLOATS_PER_CANDLE;
      candles[i] = {
        time: ds.buffer[off],
        open: ds.buffer[off + 1],
        high: ds.buffer[off + 2],
        low: ds.buffer[off + 3],
        close: ds.buffer[off + 4],
        volume: ds.buffer[off + 5],
      };
    }

    res.json({
      symbol: market.symbol,
      exchange: ds.source,
      interval,
      count: candles.length,
      candles,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch candles';
    res.status(502).json({ error: message });
  }
});

app.get('/api/ticker', async (req, res) => {
  let market: MarketRequest;
  try {
    market = parseMarketQuery(req.query as Record<string, unknown>);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid market parameters' });
    return;
  }

  try {
    const ticker = await fetchMarketTicker(market);
    res.json(ticker);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch ticker';
    res.status(502).json({ error: message });
  }
});

app.get('/api/stream', (req, res) => {
  let market: MarketRequest;
  try {
    market = parseMarketQuery(req.query as Record<string, unknown>);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid market parameters' });
    return;
  }

  const interval =
    typeof req.query.interval === 'string' && req.query.interval in INTERVAL_CONFIG
      ? req.query.interval
      : '15m';
  const cfg = INTERVAL_CONFIG[interval];

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  let lastDexCandle: Candle | null = null;

  const pushUpdate = async () => {
    if (closed) return;
    try {
      if (market.marketType === 'dex' && market.chainId && market.pairAddress) {
        const ticker = await fetchDexTicker(market.chainId, market.pairAddress);
        if (closed) return;

        const bucketSec = Math.floor(Date.now() / cfg.ms) * Math.floor(cfg.ms / 1000);
        const price = ticker.lastPrice;
        if (price > 0) {
          if (lastDexCandle && lastDexCandle.time === bucketSec) {
            lastDexCandle = {
              ...lastDexCandle,
              high: Math.max(lastDexCandle.high, price),
              low: Math.min(lastDexCandle.low, price),
              close: price,
            };
          } else {
            // Seed from cache's latest candle if same bucket
            const cacheKey = makeDatasetCacheKey(market, interval);
            const ds = memoryDatasets.get(cacheKey);
            const lastBarIdx = ds && ds.count > 0 ? (ds.count - 1) * FLOATS_PER_CANDLE : -1;
            if (ds && lastBarIdx >= 0 && ds.buffer[lastBarIdx] === bucketSec) {
              lastDexCandle = {
                time: bucketSec,
                open: ds.buffer[lastBarIdx + 1],
                high: Math.max(ds.buffer[lastBarIdx + 2], price),
                low: Math.min(ds.buffer[lastBarIdx + 3], price),
                close: price,
                volume: ds.buffer[lastBarIdx + 5],
              };
            } else {
              lastDexCandle = {
                time: bucketSec,
                open: lastDexCandle ? lastDexCandle.close : price,
                high: price,
                low: price,
                close: price,
                volume: 0,
              };
            }
          }
        }

        res.write(
          `data: ${JSON.stringify({
            type: 'tick',
            interval,
            ticker,
            candles: lastDexCandle ? [lastDexCandle] : [],
          })}\n\n`
        );
        return;
      }

      // CEX real-time tick (MEXC or Binance Vision fallback)
      const venues = await resolveCexVenues(market.symbol);
      const klineUrl = venues.hasMexc
        ? `${MEXC_BASE}/api/v3/klines?symbol=${encodeURIComponent(market.symbol)}&interval=${cfg.mexc}&limit=2`
        : `${BINANCE_VISION_API}/api/v3/klines?symbol=${encodeURIComponent(market.symbol)}&interval=${cfg.binance}&limit=2`;

      const [rawKlines, ticker] = await Promise.all([
        fetchJsonWithRetry<unknown[][]>(klineUrl, 5000, 0).catch(() =>
          venues.hasBinance
            ? fetchJsonWithRetry<unknown[][]>(
                `${BINANCE_VISION_API}/api/v3/klines?symbol=${encodeURIComponent(market.symbol)}&interval=${cfg.binance}&limit=2`,
                5000,
                0
              )
            : ([] as unknown[][])
        ),
        fetchCexTicker(market.symbol),
      ]);

      if (closed) return;

      const latestCandles = Array.isArray(rawKlines)
        ? rawKlines.map(parseKlineRow).sort((a, b) => a.time - b.time)
        : [];

      res.write(
        `data: ${JSON.stringify({
          type: 'tick',
          interval,
          ticker,
          candles: latestCandles,
        })}\n\n`
      );
    } catch (err) {
      if (!closed) {
        const message = err instanceof Error ? err.message : 'Stream fetch error';
        res.write(`data: ${JSON.stringify({ type: 'error', message })}\n\n`);
      }
    }
  };

  void pushUpdate();
  const pollMs = market.marketType === 'dex' ? 6000 : 2500;
  const timer = setInterval(() => {
    void pushUpdate();
  }, pollMs);

  req.on('close', () => {
    closed = true;
    clearInterval(timer);
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ETHLab server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
