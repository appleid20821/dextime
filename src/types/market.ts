export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';

export type MarketType = 'cex' | 'dex';

export interface MarketPair {
  id: string;
  marketType: MarketType;
  displayPair: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseName?: string;
  // CEX fields
  symbol?: string;
  cexSources?: ('binance' | 'mexc')[];
  // DEX fields
  chainId?: string;
  chainLabel?: string;
  dexId?: string;
  dexLabel?: string;
  pairAddress?: string;
  baseAddress?: string;
  quoteAddress?: string;
  // Snapshot stats returned from search
  priceUsd?: number;
  priceChange5m?: number;
  priceChange24h?: number;
  volume30dUsd?: number;
  volume7dUsd?: number;
  volume24hUsd?: number;
  volume6hUsd?: number;
  volume1hUsd?: number;
  volume30mUsd?: number;
  volume15mUsd?: number;
  volume5mUsd?: number;
  txns24h?: number;
  liquidityUsd?: number;
  pairCreatedAt?: number; // Unix timestamp in milliseconds
  feeTierPct?: number | null; // e.g. 0.01, 0.05, 0.25, 0.3, 1
  feeTierSource?: 'exact' | 'protocol' | 'unknown';
  fees5mUsd?: number | null; // volume5mUsd * (feeTierPct / 100)
  fees30mUsd?: number | null;
  fees1hUsd?: number | null;
  fees24hUsd?: number | null; // volume24hUsd * (feeTierPct / 100)
  feeChange10mPct?: number | null; // % change in fee rate vs prior 10m window
  feeChange30mPct?: number | null; // % change in fees last 30m vs prior 30m
  feeChange1hPct?: number | null; // % change in fees last 1h vs prior 5h avg/hr
  txns5m?: number;
}

export const DEFAULT_MARKET_PAIR: MarketPair = {
  id: 'cex:ETHUSDT',
  marketType: 'cex',
  displayPair: 'ETH / USDT',
  baseSymbol: 'ETH',
  quoteSymbol: 'USDT',
  baseName: 'Ethereum',
  symbol: 'ETHUSDT',
  cexSources: ['binance', 'mexc'],
};

export interface Candle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Ticker24h {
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

export interface BacktestSettings {
  initialCapital: number;
  positionSizePct: number; // % of current equity per trade
  commissionPct: number; // per side, e.g. 0.05 = 0.05%
  stopLossPct: number; // 0 = disabled
  takeProfitPct: number; // 0 = disabled
  allowShort: boolean;
}

export interface PlotLine {
  title: string;
  color: string;
  isOverlay: boolean;
  values: Float64Array;
}

export interface TradeRecord {
  id: number;
  direction: 'long' | 'short';
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  pnl: number;
  pnlPct: number;
  commission: number;
  barsHeld: number;
  exitReason: 'سیگنال' | 'حد سود' | 'حد ضرر' | 'بسته در پایان';
}

export interface ChartMarker {
  time: number;
  position: 'belowBar' | 'aboveBar';
  color: string;
  shape: 'arrowUp' | 'arrowDown' | 'circle';
  text: string;
}

export interface BacktestMetrics {
  netProfit: number;
  netProfitPct: number;
  finalEquity: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  profitFactor: number;
  grossProfit: number;
  grossLoss: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  avgWin: number;
  avgLoss: number;
  payoffRatio: number;
  buyAndHoldPct: number;
}

export interface BacktestResult {
  strategyName: string;
  metrics: BacktestMetrics;
  trades: TradeRecord[];
  equityCurve: { time: number; value: number }[];
  plots: PlotLine[];
  markers: ChartMarker[];
  error?: string;
}

export interface StrategyPreset {
  id: string;
  name: string;
  description: string;
  code: string;
  recommendedTimeframe: Timeframe;
}
