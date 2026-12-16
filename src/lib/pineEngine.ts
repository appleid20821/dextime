import type {
  BacktestResult,
  BacktestSettings,
  Candle,
  ChartMarker,
  LiquidationEvent,
  MarginMode,
  PlotLine,
  TradeRecord,
} from '../types/market.ts';
import type { PineScriptKind, PineScriptVersion } from '../types/access.ts';
import {
  extractPineFunctions,
  resolveRuntimePineLibrary,
  type ParsedPineFunctionDef,
} from './pineLibraryRegistry.ts';

type SeriesVal = Float64Array; // length === candles.length, NaN for unavailable
type BoolSeries = Uint8Array; // 0 or 1 for compact memory & speed at 300k bars

interface StrategyAction {
  type: 'entry_long' | 'entry_short' | 'close' | 'close_all';
  condition: BoolSeries;
  label: string;
}

const COLOR_MAP: Record<string, string> = {
  'color.blue': '#3B82F6',
  'color.aqua': '#06B6D4',
  'color.teal': '#14B8A6',
  'color.green': '#10B981',
  'color.lime': '#84CC16',
  'color.yellow': '#EAB308',
  'color.orange': '#F59E0B',
  'color.red': '#F43F5E',
  'color.purple': '#A855F7',
  'color.fuchsia': '#D946EF',
  'color.gray': '#94A3B8',
  'color.silver': '#CBD5E1',
  'color.white': '#F8FAFC',
  'color.black': '#0F172A',
  'color.maroon': '#9F1239',
  'color.navy': '#1E3A8A',
  'color.olive': '#65A30D',
  // Legacy Pine Script v2/v3 bare color names
  blue: '#3B82F6',
  aqua: '#06B6D4',
  teal: '#14B8A6',
  green: '#10B981',
  lime: '#84CC16',
  yellow: '#EAB308',
  orange: '#F59E0B',
  red: '#F43F5E',
  purple: '#A855F7',
  fuchsia: '#D946EF',
  gray: '#94A3B8',
  silver: '#CBD5E1',
  white: '#F8FAFC',
  black: '#0F172A',
  maroon: '#9F1239',
  navy: '#1E3A8A',
  olive: '#65A30D',
};

const MAX_PINE_CALL_DEPTH = 16;

// ---------------- High-Speed Float64 Technical Indicators (300k+ bars) ----------------

function calcSMA(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const len = Math.max(1, Math.round(length));
  let sum = 0;
  let validCount = 0;

  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (v === v) {
      sum += v;
      validCount++;
    }
    if (i >= len) {
      const old = src[i - len];
      if (old === old) {
        sum -= old;
        validCount--;
      }
    }
    if (i >= len - 1 && validCount === len) {
      out[i] = sum / len;
    }
  }
  return out;
}

function calcEMA(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const len = Math.max(1, Math.round(length));
  const k = 2 / (len + 1);
  const oneMinusK = 1 - k;

  let startIdx = -1;
  let seedSum = 0;
  let count = 0;

  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (v !== v) {
      seedSum = 0;
      count = 0;
      continue;
    }
    seedSum += v;
    count++;
    if (count === len) {
      startIdx = i;
      out[i] = seedSum / len;
      break;
    }
  }

  if (startIdx === -1) return out;
  for (let i = startIdx + 1; i < n; i++) {
    const v = src[i];
    out[i] = v !== v ? out[i - 1] : v * k + out[i - 1] * oneMinusK;
  }
  return out;
}

function calcRMA(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const len = Math.max(1, Math.round(length));
  const alpha = 1 / len;
  const oneMinusA = 1 - alpha;

  let startIdx = -1;
  let seedSum = 0;
  let count = 0;

  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (v !== v) continue;
    seedSum += v;
    count++;
    if (count === len) {
      startIdx = i;
      out[i] = seedSum / len;
      break;
    }
  }

  if (startIdx === -1) return out;
  for (let i = startIdx + 1; i < n; i++) {
    const v = src[i];
    out[i] = alpha * (v !== v ? 0 : v) + oneMinusA * out[i - 1];
  }
  return out;
}

function calcRSI(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const gains = new Float64Array(n);
  const losses = new Float64Array(n);
  gains.fill(NaN);
  losses.fill(NaN);

  for (let i = 1; i < n; i++) {
    const diff = src[i] - src[i - 1];
    if (diff !== diff) continue;
    gains[i] = diff > 0 ? diff : 0;
    losses[i] = diff < 0 ? -diff : 0;
  }

  const avgGain = calcRMA(gains, length);
  const avgLoss = calcRMA(losses, length);
  const out = new Float64Array(n);
  out.fill(NaN);

  for (let i = 0; i < n; i++) {
    const g = avgGain[i];
    const l = avgLoss[i];
    if (g !== g || l !== l) continue;
    if (l === 0) out[i] = g === 0 ? 50 : 100;
    else out[i] = 100 - 100 / (1 + g / l);
  }
  return out;
}

function calcATR(high: SeriesVal, low: SeriesVal, close: SeriesVal, length: number): SeriesVal {
  const n = close.length;
  const tr = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h = high[i];
    const l = low[i];
    if (i === 0) {
      tr[i] = h - l;
    } else {
      const prevClose = close[i - 1];
      const a = h - l;
      const b = Math.abs(h - prevClose);
      const d = Math.abs(l - prevClose);
      tr[i] = a >= b ? (a >= d ? a : d) : b >= d ? b : d;
    }
  }
  return calcRMA(tr, length);
}

// O(n) rolling variance for 300k bars
function calcStdev(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const len = Math.max(1, Math.round(length));

  // Use sliding sum & sumSq with periodic re-centering if needed; fallback exact loop for small len <= 40
  if (len <= 40) {
    for (let i = len - 1; i < n; i++) {
      let sum = 0;
      let valid = true;
      for (let j = i - len + 1; j <= i; j++) {
        const v = src[j];
        if (v !== v) {
          valid = false;
          break;
        }
        sum += v;
      }
      if (!valid) continue;
      const mean = sum / len;
      let sqSum = 0;
      for (let j = i - len + 1; j <= i; j++) {
        const d = src[j] - mean;
        sqSum += d * d;
      }
      out[i] = Math.sqrt(sqSum / len);
    }
    return out;
  }

  let sum = 0;
  let sumSq = 0;
  let validCount = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (v === v) {
      sum += v;
      sumSq += v * v;
      validCount++;
    }
    if (i >= len) {
      const old = src[i - len];
      if (old === old) {
        sum -= old;
        sumSq -= old * old;
        validCount--;
      }
    }
    if (i >= len - 1 && validCount === len) {
      const mean = sum / len;
      const variance = Math.max(0, sumSq / len - mean * mean);
      out[i] = Math.sqrt(variance);
    }
  }
  return out;
}

// O(n) monotonic deque rolling max for 300k bars
function calcHighest(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const len = Math.max(1, Math.round(length));
  const deque = new Int32Array(n);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < n; i++) {
    const v = src[i];
    while (head < tail && deque[head] <= i - len) head++;
    if (v === v) {
      while (head < tail && src[deque[tail - 1]] <= v) tail--;
      deque[tail++] = i;
    }
    if (i >= len - 1 && head < tail) {
      out[i] = src[deque[head]];
    }
  }
  return out;
}

// O(n) monotonic deque rolling min for 300k bars
function calcLowest(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const len = Math.max(1, Math.round(length));
  const deque = new Int32Array(n);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < n; i++) {
    const v = src[i];
    while (head < tail && deque[head] <= i - len) head++;
    if (v === v) {
      while (head < tail && src[deque[tail - 1]] >= v) tail--;
      deque[tail++] = i;
    }
    if (i >= len - 1 && head < tail) {
      out[i] = src[deque[head]];
    }
  }
  return out;
}

function calcCrossover(a: SeriesVal, b: SeriesVal): BoolSeries {
  const n = a.length;
  const out = new Uint8Array(n);
  for (let i = 1; i < n; i++) {
    const a0 = a[i - 1];
    const b0 = b[i - 1];
    const a1 = a[i];
    const b1 = b[i];
    if (a0 === a0 && b0 === b0 && a1 === a1 && b1 === b1 && a0 <= b0 && a1 > b1) {
      out[i] = 1;
    }
  }
  return out;
}

function calcCrossunder(a: SeriesVal, b: SeriesVal): BoolSeries {
  const n = a.length;
  const out = new Uint8Array(n);
  for (let i = 1; i < n; i++) {
    const a0 = a[i - 1];
    const b0 = b[i - 1];
    const a1 = a[i];
    const b1 = b[i];
    if (a0 === a0 && b0 === b0 && a1 === a1 && b1 === b1 && a0 >= b0 && a1 < b1) {
      out[i] = 1;
    }
  }
  return out;
}

function shiftSeries(src: SeriesVal, offset: number): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const k = Math.max(0, Math.round(offset));
  if (k < n) {
    out.set(src.subarray(0, n - k), k);
  }
  return out;
}

function calcWMA(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);
  const len = Math.max(1, Math.round(length));
  const denom = (len * (len + 1)) / 2;
  for (let i = len - 1; i < n; i++) {
    let weighted = 0;
    let ok = true;
    for (let j = 0; j < len; j++) {
      const v = src[i - len + 1 + j];
      if (!Number.isFinite(v)) {
        ok = false;
        break;
      }
      weighted += v * (j + 1);
    }
    if (ok) out[i] = weighted / denom;
  }
  return out;
}

function calcHMA(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const len = Math.max(4, Math.round(length));
  const halfLen = Math.max(2, Math.floor(len / 2));
  const sqrtLen = Math.max(2, Math.round(Math.sqrt(len)));
  const wmaHalf = calcWMA(src, halfLen);
  const wmaFull = calcWMA(src, len);
  const diff = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(wmaHalf[i]) && Number.isFinite(wmaFull[i])) {
      diff[i] = 2 * wmaHalf[i] - wmaFull[i];
    }
  }
  return calcWMA(diff, sqrtLen);
}

function calcVWAP(
  times: Float64Array,
  high: SeriesVal,
  low: SeriesVal,
  close: SeriesVal,
  volume: SeriesVal
): SeriesVal {
  const n = close.length;
  const out = new Float64Array(n).fill(NaN);
  let curDay = -1;
  let cumPV = 0;
  let cumV = 0;
  for (let i = 0; i < n; i++) {
    const day = Math.floor(times[i] / 86400);
    if (day !== curDay) {
      curDay = day;
      cumPV = 0;
      cumV = 0;
    }
    const tp = (high[i] + low[i] + close[i]) / 3;
    const v = Number.isFinite(volume[i]) ? volume[i] : 0;
    cumPV += tp * v;
    cumV += v;
    out[i] = cumV > 0 ? cumPV / cumV : tp;
  }
  return out;
}

function calcSuperTrend(
  high: SeriesVal,
  low: SeriesVal,
  close: SeriesVal,
  factor: number,
  atrPeriod: number
): [SeriesVal, SeriesVal] {
  const n = close.length;
  const atr = calcATR(high, low, close, atrPeriod);
  const finalUpper = new Float64Array(n).fill(NaN);
  const finalLower = new Float64Array(n).fill(NaN);
  const st = new Float64Array(n).fill(NaN);
  const dirArr = new Float64Array(n).fill(1);
  let dir = 1;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(atr[i])) continue;
    const hl2 = (high[i] + low[i]) * 0.5;
    const basicUpper = hl2 + factor * atr[i];
    const basicLower = hl2 - factor * atr[i];
    if (i === 0 || !Number.isFinite(finalUpper[i - 1])) {
      finalUpper[i] = basicUpper;
      finalLower[i] = basicLower;
      dir = close[i] >= hl2 ? 1 : -1;
    } else {
      finalUpper[i] =
        basicUpper < finalUpper[i - 1] || close[i - 1] > finalUpper[i - 1]
          ? basicUpper
          : finalUpper[i - 1];
      finalLower[i] =
        basicLower > finalLower[i - 1] || close[i - 1] < finalLower[i - 1]
          ? basicLower
          : finalLower[i - 1];
      if (dir === 1 && close[i] < finalLower[i]) dir = -1;
      else if (dir === -1 && close[i] > finalUpper[i]) dir = 1;
    }
    st[i] = dir === 1 ? finalLower[i] : finalUpper[i];
    dirArr[i] = dir;
  }
  return [st, dirArr];
}

function calcPSAR(
  high: SeriesVal,
  low: SeriesVal,
  close: SeriesVal,
  start: number,
  inc: number,
  maxStep: number
): SeriesVal {
  const n = close.length;
  const sar = new Float64Array(n).fill(NaN);
  if (n < 2) return sar;
  let isUp = close[1] >= close[0];
  let af = start;
  let ep = isUp ? high[0] : low[0];
  let currSar = isUp ? low[0] : high[0];
  for (let i = 1; i < n; i++) {
    currSar = currSar + af * (ep - currSar);
    if (isUp) {
      currSar = i >= 2 ? Math.min(currSar, low[i - 1], low[i - 2]) : Math.min(currSar, low[i - 1]);
      if (low[i] < currSar) {
        isUp = false;
        currSar = ep;
        ep = low[i];
        af = start;
      } else if (high[i] > ep) {
        ep = high[i];
        af = Math.min(maxStep, af + inc);
      }
    } else {
      currSar = i >= 2 ? Math.max(currSar, high[i - 1], high[i - 2]) : Math.max(currSar, high[i - 1]);
      if (high[i] > currSar) {
        isUp = true;
        currSar = ep;
        ep = high[i];
        af = start;
      } else if (low[i] < ep) {
        ep = low[i];
        af = Math.min(maxStep, af + inc);
      }
    }
    sar[i] = currSar;
  }
  return sar;
}

function calcStoch(src: SeriesVal, high: SeriesVal, low: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);
  const hi = calcHighest(high, length);
  const lo = calcLowest(low, length);
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(hi[i]) && Number.isFinite(lo[i]) && Number.isFinite(src[i])) {
      const span = hi[i] - lo[i];
      out[i] = span > 0 ? ((src[i] - lo[i]) / span) * 100 : 50;
    }
  }
  return out;
}

function calcCCI(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const len = Math.max(2, Math.round(length));
  const mean = calcSMA(src, len);
  const out = new Float64Array(n).fill(NaN);
  for (let i = len - 1; i < n; i++) {
    const m = mean[i];
    if (!Number.isFinite(m)) continue;
    let mad = 0;
    for (let j = i - len + 1; j <= i; j++) mad += Math.abs(src[j] - m);
    mad /= len;
    out[i] = mad > 0 ? (src[i] - m) / (0.015 * mad) : 0;
  }
  return out;
}

function calcWPR(high: SeriesVal, low: SeriesVal, close: SeriesVal, length: number): SeriesVal {
  const n = close.length;
  const out = new Float64Array(n).fill(NaN);
  const hi = calcHighest(high, length);
  const lo = calcLowest(low, length);
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(hi[i]) && Number.isFinite(lo[i])) {
      const span = hi[i] - lo[i];
      out[i] = span > 0 ? ((hi[i] - close[i]) / span) * -100 : -50;
    }
  }
  return out;
}

function calcDMI(
  high: SeriesVal,
  low: SeriesVal,
  close: SeriesVal,
  diLen: number,
  adxSmooth: number
): [SeriesVal, SeriesVal, SeriesVal] {
  const n = close.length;
  const len = Math.max(2, Math.round(diLen));
  const sm = Math.max(2, Math.round(adxSmooth));
  const atr = calcATR(high, low, close, len);
  const plusDm = new Float64Array(n);
  const minusDm = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const up = high[i] - high[i - 1];
    const down = low[i - 1] - low[i];
    plusDm[i] = up > down && up > 0 ? up : 0;
    minusDm[i] = down > up && down > 0 ? down : 0;
  }
  const smPlus = calcRMA(plusDm, len);
  const smMinus = calcRMA(minusDm, len);
  const plusDi = new Float64Array(n).fill(NaN);
  const minusDi = new Float64Array(n).fill(NaN);
  const dx = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(atr[i]) && atr[i] > 0 && Number.isFinite(smPlus[i]) && Number.isFinite(smMinus[i])) {
      plusDi[i] = (100 * smPlus[i]) / atr[i];
      minusDi[i] = (100 * smMinus[i]) / atr[i];
      const denom = plusDi[i] + minusDi[i];
      dx[i] = denom > 0 ? (100 * Math.abs(plusDi[i] - minusDi[i])) / denom : 0;
    }
  }
  return [plusDi, minusDi, calcRMA(dx, sm)];
}

function calcOBV(close: SeriesVal, volume: SeriesVal): SeriesVal {
  const n = close.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  out[0] = Number.isFinite(volume[0]) ? volume[0] : 0;
  for (let i = 1; i < n; i++) {
    const v = Number.isFinite(volume[i]) ? volume[i] : 0;
    if (close[i] > close[i - 1]) out[i] = out[i - 1] + v;
    else if (close[i] < close[i - 1]) out[i] = out[i - 1] - v;
    else out[i] = out[i - 1];
  }
  return out;
}

function calcMFI(src: SeriesVal, volume: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const len = Math.max(2, Math.round(length));
  const pos = new Float64Array(n);
  const neg = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const mf = src[i] * (Number.isFinite(volume[i]) ? volume[i] : 0);
    if (src[i] > src[i - 1]) pos[i] = mf;
    else if (src[i] < src[i - 1]) neg[i] = mf;
  }
  const out = new Float64Array(n).fill(NaN);
  let sumPos = 0;
  let sumNeg = 0;
  for (let i = 1; i < n; i++) {
    sumPos += pos[i];
    sumNeg += neg[i];
    if (i > len) {
      sumPos -= pos[i - len];
      sumNeg -= neg[i - len];
    }
    if (i >= len) {
      out[i] = sumNeg === 0 ? 100 : 100 - 100 / (1 + sumPos / sumNeg);
    }
  }
  return out;
}

function calcCMF(
  high: SeriesVal,
  low: SeriesVal,
  close: SeriesVal,
  volume: SeriesVal,
  length: number
): SeriesVal {
  const n = close.length;
  const len = Math.max(2, Math.round(length));
  const mfv = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const span = high[i] - low[i];
    const mult = span > 0 ? (close[i] - low[i] - (high[i] - close[i])) / span : 0;
    mfv[i] = mult * (Number.isFinite(volume[i]) ? volume[i] : 0);
  }
  const out = new Float64Array(n).fill(NaN);
  let sumMfv = 0;
  let sumVol = 0;
  for (let i = 0; i < n; i++) {
    sumMfv += mfv[i];
    sumVol += Number.isFinite(volume[i]) ? volume[i] : 0;
    if (i >= len) {
      sumMfv -= mfv[i - len];
      sumVol -= Number.isFinite(volume[i - len]) ? volume[i - len] : 0;
    }
    if (i >= len - 1) {
      out[i] = sumVol > 0 ? sumMfv / sumVol : 0;
    }
  }
  return out;
}

function calcPivots(
  times: Float64Array,
  high: SeriesVal,
  low: SeriesVal,
  close: SeriesVal
): [SeriesVal, SeriesVal, SeriesVal] {
  const n = close.length;
  const pArr = new Float64Array(n).fill(NaN);
  const r1Arr = new Float64Array(n).fill(NaN);
  const s1Arr = new Float64Array(n).fill(NaN);
  let curDay = -1;
  let dayH = -Infinity;
  let dayL = Infinity;
  let dayC = NaN;
  let prevP = NaN;
  let prevR1 = NaN;
  let prevS1 = NaN;
  for (let i = 0; i < n; i++) {
    const day = Math.floor(times[i] / 86400);
    if (day !== curDay) {
      if (curDay !== -1 && Number.isFinite(dayH) && Number.isFinite(dayL) && Number.isFinite(dayC)) {
        prevP = (dayH + dayL + dayC) / 3;
        prevR1 = 2 * prevP - dayL;
        prevS1 = 2 * prevP - dayH;
      }
      curDay = day;
      dayH = high[i];
      dayL = low[i];
      dayC = close[i];
    } else {
      if (high[i] > dayH) dayH = high[i];
      if (low[i] < dayL) dayL = low[i];
      dayC = close[i];
    }
    if (Number.isFinite(prevP)) {
      pArr[i] = prevP;
      r1Arr[i] = prevR1;
      s1Arr[i] = prevS1;
    }
  }
  return [pArr, r1Arr, s1Arr];
}

// ---------------- Extended Pine v2–v6 Technical & Math Helpers ----------------

function calcTrueRange(high: SeriesVal, low: SeriesVal, close: SeriesVal, handleNa = false): SeriesVal {
  const n = close.length;
  const tr = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h = high[i];
    const l = low[i];
    if (i === 0) {
      tr[i] = handleNa ? h - l : NaN;
    } else {
      const pc = close[i - 1];
      const a = h - l;
      const b = Math.abs(h - pc);
      const d = Math.abs(l - pc);
      tr[i] = a >= b ? (a >= d ? a : d) : b >= d ? b : d;
    }
  }
  return tr;
}

function calcVWMA(src: SeriesVal, vol: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const pv = new Float64Array(n);
  for (let i = 0; i < n; i++) pv[i] = src[i] * vol[i];
  const sumPv = calcSMA(pv, length);
  const sumVol = calcSMA(vol, length);
  const out = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    out[i] = sumVol[i] > 0 ? sumPv[i] / sumVol[i] : NaN;
  }
  return out;
}

function calcSWMA(src: SeriesVal): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);
  for (let i = 3; i < n; i++) {
    out[i] = src[i - 3] * (1 / 6) + src[i - 2] * (2 / 6) + src[i - 1] * (2 / 6) + src[i] * (1 / 6);
  }
  return out;
}

function calcALMA(src: SeriesVal, length: number, offset = 0.85, sigma = 6): SeriesVal {
  const n = src.length;
  const len = Math.max(1, Math.round(length));
  const out = new Float64Array(n).fill(NaN);
  const m = offset * (len - 1);
  const s = len / Math.max(0.0001, sigma);
  const weights = new Float64Array(len);
  let norm = 0;
  for (let j = 0; j < len; j++) {
    const w = Math.exp(-((j - m) * (j - m)) / (2 * s * s));
    weights[j] = w;
    norm += w;
  }
  for (let i = len - 1; i < n; i++) {
    let acc = 0;
    for (let j = 0; j < len; j++) {
      acc += src[i - len + 1 + j] * weights[j];
    }
    out[i] = norm > 0 ? acc / norm : NaN;
  }
  return out;
}

function calcSum(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const len = Math.max(1, Math.round(length));
  const out = new Float64Array(n).fill(NaN);
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (v === v) {
      sum += v;
      valid++;
    }
    if (i >= len) {
      const old = src[i - len];
      if (old === old) {
        sum -= old;
        valid--;
      }
    }
    if (i >= len - 1 && valid === len) out[i] = sum;
  }
  return out;
}

function calcChange(src: SeriesVal, length = 1): SeriesVal {
  const n = src.length;
  const len = Math.max(1, Math.round(length));
  const out = new Float64Array(n).fill(NaN);
  for (let i = len; i < n; i++) out[i] = src[i] - src[i - len];
  return out;
}

function calcROC(src: SeriesVal, length = 1): SeriesVal {
  const n = src.length;
  const len = Math.max(1, Math.round(length));
  const out = new Float64Array(n).fill(NaN);
  for (let i = len; i < n; i++) {
    const prev = src[i - len];
    out[i] = prev !== 0 ? ((src[i] - prev) / prev) * 100 : NaN;
  }
  return out;
}

function calcCum(src: SeriesVal): SeriesVal {
  const n = src.length;
  const out = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    if (src[i] === src[i]) acc += src[i];
    out[i] = acc;
  }
  return out;
}

function calcRising(src: SeriesVal, length: number): BoolSeries {
  const n = src.length;
  const len = Math.max(1, Math.round(length));
  const out = new Uint8Array(n);
  for (let i = len; i < n; i++) {
    const cur = src[i];
    if (cur !== cur) continue;
    let ok = 1;
    for (let k = 1; k <= len; k++) {
      if (!(cur > src[i - k])) {
        ok = 0;
        break;
      }
    }
    out[i] = ok;
  }
  return out;
}

function calcFalling(src: SeriesVal, length: number): BoolSeries {
  const n = src.length;
  const len = Math.max(1, Math.round(length));
  const out = new Uint8Array(n);
  for (let i = len; i < n; i++) {
    const cur = src[i];
    if (cur !== cur) continue;
    let ok = 1;
    for (let k = 1; k <= len; k++) {
      if (!(cur < src[i - k])) {
        ok = 0;
        break;
      }
    }
    out[i] = ok;
  }
  return out;
}

function calcBarsSince(cond: BoolSeries): SeriesVal {
  const n = cond.length;
  const out = new Float64Array(n).fill(NaN);
  let count = -1;
  for (let i = 0; i < n; i++) {
    if (cond[i]) {
      count = 0;
    } else if (count >= 0) {
      count++;
    }
    if (count >= 0) out[i] = count;
  }
  return out;
}

function calcValueWhen(cond: BoolSeries, src: SeriesVal, occurrence = 0): SeriesVal {
  const n = src.length;
  const occ = Math.max(0, Math.round(occurrence));
  const out = new Float64Array(n).fill(NaN);
  const ring: number[] = [];
  for (let i = 0; i < n; i++) {
    if (cond[i]) {
      ring.push(src[i]);
      if (ring.length > occ + 2) ring.shift();
    }
    const idx = ring.length - 1 - occ;
    if (idx >= 0) out[i] = ring[idx];
  }
  return out;
}

function calcPivotHigh(src: SeriesVal, leftBars: number, rightBars: number): SeriesVal {
  const n = src.length;
  const lb = Math.max(1, Math.round(leftBars));
  const rb = Math.max(1, Math.round(rightBars));
  const out = new Float64Array(n).fill(NaN);
  for (let i = lb + rb; i < n; i++) {
    const pivotIdx = i - rb;
    const pivotVal = src[pivotIdx];
    if (pivotVal !== pivotVal) continue;
    let isPivot = true;
    for (let j = pivotIdx - lb; j <= i; j++) {
      if (j === pivotIdx) continue;
      if (src[j] >= pivotVal) {
        isPivot = false;
        break;
      }
    }
    if (isPivot) out[i] = pivotVal;
  }
  return out;
}

function calcPivotLow(src: SeriesVal, leftBars: number, rightBars: number): SeriesVal {
  const n = src.length;
  const lb = Math.max(1, Math.round(leftBars));
  const rb = Math.max(1, Math.round(rightBars));
  const out = new Float64Array(n).fill(NaN);
  for (let i = lb + rb; i < n; i++) {
    const pivotIdx = i - rb;
    const pivotVal = src[pivotIdx];
    if (pivotVal !== pivotVal) continue;
    let isPivot = true;
    for (let j = pivotIdx - lb; j <= i; j++) {
      if (j === pivotIdx) continue;
      if (src[j] <= pivotVal) {
        isPivot = false;
        break;
      }
    }
    if (isPivot) out[i] = pivotVal;
  }
  return out;
}

function calcLinReg(src: SeriesVal, length: number, offset = 0): SeriesVal {
  const n = src.length;
  const len = Math.max(2, Math.round(length));
  const off = Math.round(offset);
  const out = new Float64Array(n).fill(NaN);
  const xMean = (len - 1) / 2;
  let denom = 0;
  for (let j = 0; j < len; j++) {
    const dx = j - xMean;
    denom += dx * dx;
  }
  for (let i = len - 1; i < n; i++) {
    let sumY = 0;
    let valid = true;
    for (let j = 0; j < len; j++) {
      const v = src[i - len + 1 + j];
      if (v !== v) {
        valid = false;
        break;
      }
      sumY += v;
    }
    if (!valid) continue;
    const yMean = sumY / len;
    let num = 0;
    for (let j = 0; j < len; j++) {
      num += (j - xMean) * (src[i - len + 1 + j] - yMean);
    }
    const slope = denom > 0 ? num / denom : 0;
    const intercept = yMean - slope * xMean;
    out[i] = intercept + slope * (len - 1 - off);
  }
  return out;
}

function calcCMO(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const up = new Float64Array(n);
  const down = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const d = src[i] - src[i - 1];
    if (d > 0) up[i] = d;
    else if (d < 0) down[i] = -d;
  }
  const sUp = calcSum(up, length);
  const sDown = calcSum(down, length);
  const out = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const denom = sUp[i] + sDown[i];
    out[i] = denom > 0 ? ((sUp[i] - sDown[i]) / denom) * 100 : 0;
  }
  return out;
}

function calcTSI(src: SeriesVal, shortLen: number, longLen: number): SeriesVal {
  const pc = calcChange(src, 1);
  const absPc = new Float64Array(src.length);
  for (let i = 0; i < src.length; i++) absPc[i] = Math.abs(pc[i]);
  const dsPc = calcEMA(calcEMA(pc, longLen), shortLen);
  const dsAbs = calcEMA(calcEMA(absPc, longLen), shortLen);
  const out = new Float64Array(src.length).fill(NaN);
  for (let i = 0; i < src.length; i++) {
    out[i] = dsAbs[i] !== 0 ? (dsPc[i] / dsAbs[i]) * 100 : 0;
  }
  return out;
}

function calcHighestBars(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const len = Math.max(1, Math.round(length));
  const out = new Float64Array(n).fill(NaN);
  for (let i = len - 1; i < n; i++) {
    let bestVal = -Infinity;
    let bestOffset = 0;
    for (let k = 0; k < len; k++) {
      const v = src[i - k];
      if (v > bestVal) {
        bestVal = v;
        bestOffset = -k;
      }
    }
    out[i] = bestOffset;
  }
  return out;
}

function calcLowestBars(src: SeriesVal, length: number): SeriesVal {
  const n = src.length;
  const len = Math.max(1, Math.round(length));
  const out = new Float64Array(n).fill(NaN);
  for (let i = len - 1; i < n; i++) {
    let bestVal = Infinity;
    let bestOffset = 0;
    for (let k = 0; k < len; k++) {
      const v = src[i - k];
      if (v < bestVal) {
        bestVal = v;
        bestOffset = -k;
      }
    }
    out[i] = bestOffset;
  }
  return out;
}

// ---------------- Expression Tokenizer & Parser ----------------

type TokenType =
  | 'num'
  | 'str'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'lbracket'
  | 'rbracket'
  | 'comma'
  | 'qmark'
  | 'colon'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = '';
      i++;
      while (i < expr.length && expr[i] !== quote) {
        str += expr[i++];
      }
      i++;
      tokens.push({ type: 'str', value: str });
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(expr[i + 1] ?? ''))) {
      let num = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        num += expr[i++];
      }
      tokens.push({ type: 'num', value: num });
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[a-zA-Z0-9_.]/.test(expr[i])) {
        ident += expr[i++];
      }
      if (ident === 'and' || ident === 'or' || ident === 'not') {
        tokens.push({ type: 'op', value: ident });
      } else {
        tokens.push({ type: 'ident', value: ident });
      }
      continue;
    }

    const two = expr.slice(i, i + 2);
    if (['>=', '<=', '==', '!=', '&&', '||'].includes(two)) {
      const normalized = two === '&&' ? 'and' : two === '||' ? 'or' : two;
      tokens.push({ type: 'op', value: normalized });
      i += 2;
      continue;
    }

    if ('+-*/%><='.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '!') {
      tokens.push({ type: 'op', value: 'not' });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')' });
      i++;
      continue;
    }
    if (ch === '[') {
      tokens.push({ type: 'lbracket', value: '[' });
      i++;
      continue;
    }
    if (ch === ']') {
      tokens.push({ type: 'rbracket', value: ']' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ',' });
      i++;
      continue;
    }
    if (ch === '?') {
      tokens.push({ type: 'qmark', value: '?' });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon', value: ':' });
      i++;
      continue;
    }

    throw new Error(`کاراکتر غیرمنتظره "${ch}"`);
  }

  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

type EvalValue =
  | { kind: 'series'; data: SeriesVal }
  | { kind: 'bool'; data: BoolSeries }
  | { kind: 'scalar'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'tuple'; items: SeriesVal[] };

class ExprEvaluator {
  private tokens: Token[];
  private pos = 0;
  private env: Map<string, EvalValue>;
  private n: number;
  private funcs: Map<string, ParsedPineFunctionDef>;
  private depth: number;

  constructor(
    expr: string,
    env: Map<string, EvalValue>,
    n: number,
    funcs?: Map<string, ParsedPineFunctionDef>,
    depth = 0
  ) {
    this.tokens = tokenize(expr);
    this.env = env;
    this.n = n;
    this.funcs = funcs ?? new Map();
    this.depth = depth;
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: 'eof', value: '' };
  }

  private consume(): Token {
    return this.tokens[this.pos++] ?? { type: 'eof', value: '' };
  }

  private toSeries(v: EvalValue): SeriesVal {
    if (v.kind === 'series') return v.data;
    if (v.kind === 'scalar') {
      const arr = new Float64Array(this.n);
      arr.fill(v.value);
      return arr;
    }
    if (v.kind === 'bool') {
      const arr = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) arr[i] = v.data[i];
      return arr;
    }
    throw new Error('مقدار عددی یا سری مورد انتظار بود');
  }

  private toScalar(v: EvalValue): number {
    if (v.kind === 'scalar') return v.value;
    if (v.kind === 'series') {
      const last = v.data[v.data.length - 1];
      if (!Number.isNaN(last)) return last;
    }
    throw new Error('عدد ثابت مورد انتظار بود');
  }

  private toBool(v: EvalValue): BoolSeries {
    if (v.kind === 'bool') return v.data;
    const out = new Uint8Array(this.n);
    if (v.kind === 'scalar') {
      if (v.value !== 0) out.fill(1);
      return out;
    }
    if (v.kind === 'series') {
      for (let i = 0; i < this.n; i++) {
        const x = v.data[i];
        out[i] = x === x && x !== 0 ? 1 : 0;
      }
      return out;
    }
    throw new Error('شرط منطقی مورد انتظار بود');
  }

  public parse(): EvalValue {
    return this.parseTernary();
  }

  private parseTernary(): EvalValue {
    const cond = this.parseOr();
    if (this.peek().type === 'qmark') {
      this.consume();
      const thenExpr = this.parseTernary();
      if (this.peek().type !== 'colon') {
        throw new Error('در عملگر شرطی (?:) علامت ":" یافت نشد');
      }
      this.consume();
      const elseExpr = this.parseTernary();
      const c = this.toBool(cond);
      const a = this.toSeries(thenExpr);
      const b = this.toSeries(elseExpr);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = c[i] ? a[i] : b[i];
      return { kind: 'series', data: out };
    }
    return cond;
  }

  private parseOr(): EvalValue {
    let left = this.parseAnd();
    while (this.peek().type === 'op' && this.peek().value === 'or') {
      this.consume();
      const right = this.parseAnd();
      const l = this.toBool(left);
      const r = this.toBool(right);
      const out = new Uint8Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = l[i] | r[i];
      left = { kind: 'bool', data: out };
    }
    return left;
  }

  private parseAnd(): EvalValue {
    let left = this.parseComparison();
    while (this.peek().type === 'op' && this.peek().value === 'and') {
      this.consume();
      const right = this.parseComparison();
      const l = this.toBool(left);
      const r = this.toBool(right);
      const out = new Uint8Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = l[i] & r[i];
      left = { kind: 'bool', data: out };
    }
    return left;
  }

  private parseComparison(): EvalValue {
    let left = this.parseAddSub();
    while (
      this.peek().type === 'op' &&
      ['>', '<', '>=', '<=', '==', '!='].includes(this.peek().value)
    ) {
      const op = this.consume().value;
      const right = this.parseAddSub();
      const l = this.toSeries(left);
      const r = this.toSeries(right);
      const out = new Uint8Array(this.n);
      for (let i = 0; i < this.n; i++) {
        const lv = l[i];
        const rv = r[i];
        if (lv !== lv || rv !== rv) continue;
        if (op === '>') out[i] = lv > rv ? 1 : 0;
        else if (op === '<') out[i] = lv < rv ? 1 : 0;
        else if (op === '>=') out[i] = lv >= rv ? 1 : 0;
        else if (op === '<=') out[i] = lv <= rv ? 1 : 0;
        else if (op === '==') out[i] = lv === rv ? 1 : 0;
        else if (op === '!=') out[i] = lv !== rv ? 1 : 0;
      }
      left = { kind: 'bool', data: out };
    }
    return left;
  }

  private parseAddSub(): EvalValue {
    let left = this.parseMulDiv();
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value;
      const right = this.parseMulDiv();
      if (left.kind === 'scalar' && right.kind === 'scalar') {
        left = { kind: 'scalar', value: op === '+' ? left.value + right.value : left.value - right.value };
      } else {
        const l = this.toSeries(left);
        const r = this.toSeries(right);
        const out = new Float64Array(this.n);
        if (op === '+') {
          for (let i = 0; i < this.n; i++) out[i] = l[i] + r[i];
        } else {
          for (let i = 0; i < this.n; i++) out[i] = l[i] - r[i];
        }
        left = { kind: 'series', data: out };
      }
    }
    return left;
  }

  private parseMulDiv(): EvalValue {
    let left = this.parseUnary();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.consume().value;
      const right = this.parseUnary();
      if (left.kind === 'scalar' && right.kind === 'scalar') {
        left = {
          kind: 'scalar',
          value:
            op === '*'
              ? left.value * right.value
              : op === '%'
                ? right.value === 0
                  ? NaN
                  : left.value % right.value
                : right.value === 0
                  ? NaN
                  : left.value / right.value,
        };
      } else {
        const l = this.toSeries(left);
        const r = this.toSeries(right);
        const out = new Float64Array(this.n);
        if (op === '*') {
          for (let i = 0; i < this.n; i++) out[i] = l[i] * r[i];
        } else if (op === '%') {
          for (let i = 0; i < this.n; i++) out[i] = r[i] === 0 ? NaN : l[i] % r[i];
        } else {
          for (let i = 0; i < this.n; i++) out[i] = r[i] === 0 ? NaN : l[i] / r[i];
        }
        left = { kind: 'series', data: out };
      }
    }
    return left;
  }

  private parseUnary(): EvalValue {
    if (this.peek().type === 'op' && this.peek().value === 'not') {
      this.consume();
      const val = this.toBool(this.parseUnary());
      const out = new Uint8Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = val[i] ? 0 : 1;
      return { kind: 'bool', data: out };
    }
    if (this.peek().type === 'op' && this.peek().value === '+') {
      this.consume();
      return this.parseUnary();
    }
    if (this.peek().type === 'op' && this.peek().value === '-') {
      this.consume();
      const val = this.parseUnary();
      if (val.kind === 'scalar') return { kind: 'scalar', value: -val.value };
      const s = this.toSeries(val);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = -s[i];
      return { kind: 'series', data: out };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): EvalValue {
    let val = this.parsePrimary();
    while (this.peek().type === 'lbracket') {
      this.consume();
      const idxExpr = this.parseTernary();
      if (this.peek().type !== 'rbracket') {
        throw new Error('بسته شدن براکت "]" فراموش شده است');
      }
      this.consume();
      const offset = this.toScalar(idxExpr);
      val = { kind: 'series', data: shiftSeries(this.toSeries(val), offset) };
    }
    return val;
  }

  private parsePrimary(): EvalValue {
    const tok = this.peek();

    if (tok.type === 'num') {
      this.consume();
      return { kind: 'scalar', value: Number(tok.value) };
    }

    if (tok.type === 'str') {
      this.consume();
      return { kind: 'string', value: tok.value };
    }

    if (tok.type === 'lparen') {
      this.consume();
      const inner = this.parseTernary();
      if (this.peek().type !== 'rparen') {
        throw new Error('پرانتز بسته ")" یافت نشد');
      }
      this.consume();
      return inner;
    }

    if (tok.type === 'ident') {
      this.consume();
      const name = tok.value;

      if (name === 'true') {
        const arr = new Uint8Array(this.n);
        arr.fill(1);
        return { kind: 'bool', data: arr };
      }
      if (name === 'false') return { kind: 'bool', data: new Uint8Array(this.n) };
      if (name === 'na') return { kind: 'scalar', value: NaN };

      if (this.peek().type === 'lparen') {
        this.consume();
        const positional: EvalValue[] = [];
        const named: Record<string, EvalValue> = {};

        while (this.peek().type !== 'rparen' && this.peek().type !== 'eof') {
          if (
            this.peek().type === 'ident' &&
            this.tokens[this.pos + 1]?.type === 'op' &&
            this.tokens[this.pos + 1]?.value === '='
          ) {
            const argName = this.consume().value;
            this.consume();
            named[argName] = this.parseTernary();
          } else {
            positional.push(this.parseTernary());
          }
          if (this.peek().type === 'comma') {
            this.consume();
          } else {
            break;
          }
        }
        if (this.peek().type !== 'rparen') {
          throw new Error(`پرانتز بسته برای تابع ${name} یافت نشد`);
        }
        this.consume();
        return this.evalFunction(name, positional, named);
      }

      if (name.startsWith('color.') || COLOR_MAP[name]) {
        return { kind: 'string', value: COLOR_MAP[name] ?? '#3B82F6' };
      }

      if (
        name.startsWith('plot.style_') ||
        name.startsWith('shape.') ||
        name.startsWith('location.') ||
        name.startsWith('size.') ||
        name.startsWith('hline.style_') ||
        name.startsWith('strategy.') ||
        name.startsWith('input.') ||
        name.startsWith('timeframe.') ||
        name.startsWith('syminfo.')
      ) {
        if (name === 'syminfo.mintick') return { kind: 'scalar', value: 0.01 };
        if (name === 'strategy.position_size') return { kind: 'scalar', value: 0 };
        return { kind: 'string', value: name };
      }

      const found = this.env.get(name);
      if (!found) {
        throw new Error(`متغیر یا شناسه ناشناخته: "${name}"`);
      }
      return found;
    }

    throw new Error(`عبارت نامعتبر در "${tok.value || 'انتهای خط'}"`);
  }

  private evalUserFunction(
    fn: ParsedPineFunctionDef,
    args: EvalValue[],
    named: Record<string, EvalValue>
  ): EvalValue {
    if (this.depth >= MAX_PINE_CALL_DEPTH) {
      throw new Error(`عمق فراخوانی تابع "${fn.name}" از حد مجاز فراتر رفت`);
    }
    const localEnv = new Map<string, EvalValue>(this.env);
    for (let i = 0; i < fn.params.length; i++) {
      const p = fn.params[i];
      if (named[p.name] !== undefined) {
        localEnv.set(p.name, named[p.name]);
      } else if (args[i] !== undefined) {
        localEnv.set(p.name, args[i]);
      } else if (p.defaultExpr) {
        localEnv.set(
          p.name,
          new ExprEvaluator(p.defaultExpr, localEnv, this.n, this.funcs, this.depth + 1).parse()
        );
      } else {
        localEnv.set(p.name, { kind: 'scalar', value: NaN });
      }
    }

    let lastVal: EvalValue = { kind: 'scalar', value: NaN };
    for (const bodyLine of fn.bodyLines) {
      const trimmed = bodyLine.trim();
      if (!trimmed) continue;

      const tupleRet = trimmed.match(/^\[([^\]]+)\]\s*$/);
      if (tupleRet) {
        const items: SeriesVal[] = [];
        const parts = splitTopLevelArgs(tupleRet[1]);
        for (const part of parts) {
          const ev = new ExprEvaluator(part, localEnv, this.n, this.funcs, this.depth + 1).parse();
          items.push(this.toSeries(ev));
        }
        lastVal = { kind: 'tuple', items };
        continue;
      }

      const tupleAssign = trimmed.match(/^\[([^\]]+)\]\s*=\s*(.+)$/);
      if (tupleAssign) {
        const vars = tupleAssign[1].split(',').map((v) => v.trim());
        const ev = new ExprEvaluator(tupleAssign[2].trim(), localEnv, this.n, this.funcs, this.depth + 1).parse();
        if (ev.kind === 'tuple') {
          vars.forEach((vn, vi) => {
            if (vn && vn !== '_' && ev.items[vi]) {
              localEnv.set(vn, { kind: 'series', data: ev.items[vi] });
            }
          });
        }
        lastVal = ev;
        continue;
      }

      const assign = trimmed.match(
        /^(?:(?:varip|var|const|simple|series|int|float|bool|string|color)\s+)*([a-zA-Z_][a-zA-Z0-9_]*)\s*:?=\s*(.+)$/
      );
      if (assign) {
        const val = new ExprEvaluator(assign[2].trim(), localEnv, this.n, this.funcs, this.depth + 1).parse();
        localEnv.set(assign[1], val);
        lastVal = val;
        continue;
      }

      lastVal = new ExprEvaluator(trimmed, localEnv, this.n, this.funcs, this.depth + 1).parse();
    }

    return lastVal;
  }

  private evalFunction(
    name: string,
    args: EvalValue[],
    named: Record<string, EvalValue>
  ): EvalValue {
    const userFn = this.funcs.get(name);
    if (userFn) {
      return this.evalUserFunction(userFn, args, named);
    }

    if (
      name === 'input' ||
      name === 'input.int' ||
      name === 'input.float' ||
      name === 'input.source' ||
      name === 'input.bool' ||
      name === 'input.string' ||
      name === 'input.color' ||
      name === 'input.timeframe' ||
      name === 'input.session' ||
      name === 'input.symbol'
    ) {
      const def = named.defval ?? args[0];
      if (!def) {
        if (name === 'input.bool') return { kind: 'bool', data: new Uint8Array(this.n) };
        if (name === 'input.string' || name === 'input.timeframe' || name === 'input.session') {
          return { kind: 'string', value: '' };
        }
        throw new Error(`مقدار پیش‌فرض در ${name} مشخص نشده است`);
      }
      return def;
    }

    if (name === 'iff') {
      const c = this.toBool(args[0]);
      const a = this.toSeries(args[1]);
      const b = this.toSeries(args[2]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = c[i] ? a[i] : b[i];
      return { kind: 'series', data: out };
    }

    if (name === 'nz') {
      const s = this.toSeries(args[0]);
      const repl = args[1] ? this.toSeries(args[1]) : null;
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) {
        out[i] = s[i] === s[i] ? s[i] : repl ? repl[i] : 0;
      }
      return { kind: 'series', data: out };
    }

    if (name === 'na') {
      if (args.length === 0) return { kind: 'scalar', value: NaN };
      const s = this.toSeries(args[0]);
      const out = new Uint8Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = s[i] !== s[i] ? 1 : 0;
      return { kind: 'bool', data: out };
    }

    if (name === 'fixnan') {
      const s = this.toSeries(args[0]);
      const out = new Float64Array(this.n);
      let last = NaN;
      for (let i = 0; i < this.n; i++) {
        if (s[i] === s[i]) last = s[i];
        out[i] = last;
      }
      return { kind: 'series', data: out };
    }

    if (name === 'int' || name === 'float') {
      if (!args[0]) return { kind: 'scalar', value: NaN };
      if (args[0].kind === 'scalar') {
        return { kind: 'scalar', value: name === 'int' ? Math.trunc(args[0].value) : args[0].value };
      }
      const s = this.toSeries(args[0]);
      if (name === 'float') return { kind: 'series', data: s };
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.trunc(s[i]);
      return { kind: 'series', data: out };
    }

    if (name === 'bool') {
      return { kind: 'bool', data: this.toBool(args[0] ?? { kind: 'scalar', value: 0 }) };
    }

    if (name === 'request.security' || name === 'security') {
      // Single-timeframe graceful compatibility passthrough (evaluates expression on active series)
      const exprArg = args[2] ?? named.expression ?? args[0];
      return exprArg ?? { kind: 'series', data: this.toSeries(this.env.get('close')!) };
    }

    if (name === 'ta.ema' || name === 'ema') {
      return { kind: 'series', data: calcEMA(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.sma' || name === 'sma') {
      return { kind: 'series', data: calcSMA(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.rma' || name === 'rma') {
      return { kind: 'series', data: calcRMA(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.rsi' || name === 'rsi') {
      return { kind: 'series', data: calcRSI(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.atr' || name === 'atr') {
      const h = this.toSeries(this.env.get('high')!);
      const l = this.toSeries(this.env.get('low')!);
      const c = this.toSeries(this.env.get('close')!);
      return { kind: 'series', data: calcATR(h, l, c, this.toScalar(args[0])) };
    }

    if (name === 'ta.stdev' || name === 'stdev') {
      return { kind: 'series', data: calcStdev(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.highest' || name === 'highest') {
      const src = args.length >= 2 ? this.toSeries(args[0]) : this.toSeries(this.env.get('high')!);
      const len = this.toScalar(args.length >= 2 ? args[1] : args[0]);
      return { kind: 'series', data: calcHighest(src, len) };
    }

    if (name === 'ta.lowest' || name === 'lowest') {
      const src = args.length >= 2 ? this.toSeries(args[0]) : this.toSeries(this.env.get('low')!);
      const len = this.toScalar(args.length >= 2 ? args[1] : args[0]);
      return { kind: 'series', data: calcLowest(src, len) };
    }

    if (name === 'ta.crossover' || name === 'crossover') {
      return { kind: 'bool', data: calcCrossover(this.toSeries(args[0]), this.toSeries(args[1])) };
    }

    if (name === 'ta.crossunder' || name === 'crossunder') {
      return { kind: 'bool', data: calcCrossunder(this.toSeries(args[0]), this.toSeries(args[1])) };
    }

    if (name === 'ta.macd' || name === 'macd') {
      const src = this.toSeries(args[0]);
      const fast = calcEMA(src, this.toScalar(args[1]));
      const slow = calcEMA(src, this.toScalar(args[2]));
      const macdLine = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) macdLine[i] = fast[i] - slow[i];
      const signalLine = calcEMA(macdLine, this.toScalar(args[3]));
      const histLine = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) histLine[i] = macdLine[i] - signalLine[i];
      return { kind: 'tuple', items: [macdLine, signalLine, histLine] };
    }

    if (name === 'ta.bb' || name === 'bb') {
      const src = this.toSeries(args[0]);
      const len = this.toScalar(args[1]);
      const mult = this.toScalar(args[2]);
      const basis = calcSMA(src, len);
      const dev = calcStdev(src, len);
      const upper = new Float64Array(this.n);
      const lower = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) {
        upper[i] = basis[i] + mult * dev[i];
        lower[i] = basis[i] - mult * dev[i];
      }
      return { kind: 'tuple', items: [basis, upper, lower] };
    }

    if (name === 'ta.wma' || name === 'wma') {
      return { kind: 'series', data: calcWMA(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.hma' || name === 'hma') {
      return { kind: 'series', data: calcHMA(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.vwap' || name === 'vwap') {
      const existing = this.env.get('ta.vwap');
      if (existing && existing.kind === 'series') return existing;
      throw new Error('داده VWAP در دسترس نیست');
    }

    if (name === 'ta.supertrend' || name === 'supertrend') {
      const factor = this.toScalar(args[0]);
      const atrPeriod = this.toScalar(args[1]);
      const h = this.toSeries(this.env.get('high')!);
      const l = this.toSeries(this.env.get('low')!);
      const c = this.toSeries(this.env.get('close')!);
      const [st, dir] = calcSuperTrend(h, l, c, factor, atrPeriod);
      return { kind: 'tuple', items: [st, dir] };
    }

    if (name === 'ta.sar' || name === 'sar') {
      const start = this.toScalar(args[0]);
      const inc = this.toScalar(args[1]);
      const maxS = this.toScalar(args[2]);
      const h = this.toSeries(this.env.get('high')!);
      const l = this.toSeries(this.env.get('low')!);
      const c = this.toSeries(this.env.get('close')!);
      return { kind: 'series', data: calcPSAR(h, l, c, start, inc, maxS) };
    }

    if (name === 'ta.stoch' || name === 'stoch') {
      const src = this.toSeries(args[0]);
      const h = this.toSeries(args[1]);
      const l = this.toSeries(args[2]);
      const len = this.toScalar(args[3]);
      return { kind: 'series', data: calcStoch(src, h, l, len) };
    }

    if (name === 'ta.cci' || name === 'cci') {
      return { kind: 'series', data: calcCCI(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.wpr' || name === 'wpr') {
      const h = this.toSeries(this.env.get('high')!);
      const l = this.toSeries(this.env.get('low')!);
      const c = this.toSeries(this.env.get('close')!);
      return { kind: 'series', data: calcWPR(h, l, c, this.toScalar(args[0])) };
    }

    if (name === 'ta.dmi' || name === 'dmi') {
      const diLen = this.toScalar(args[0]);
      const adxSmooth = args[1] ? this.toScalar(args[1]) : diLen;
      const h = this.toSeries(this.env.get('high')!);
      const l = this.toSeries(this.env.get('low')!);
      const c = this.toSeries(this.env.get('close')!);
      const [pdi, mdi, adx] = calcDMI(h, l, c, diLen, adxSmooth);
      return { kind: 'tuple', items: [pdi, mdi, adx] };
    }

    if (name === 'ta.mfi' || name === 'mfi') {
      const src = this.toSeries(args[0]);
      const len = this.toScalar(args[1]);
      const vol = this.toSeries(this.env.get('volume')!);
      return { kind: 'series', data: calcMFI(src, vol, len) };
    }

    if (name === 'ta.cmf' || name === 'cmf') {
      const len = this.toScalar(args[0]);
      const h = this.toSeries(this.env.get('high')!);
      const l = this.toSeries(this.env.get('low')!);
      const c = this.toSeries(this.env.get('close')!);
      const vol = this.toSeries(this.env.get('volume')!);
      return { kind: 'series', data: calcCMF(h, l, c, vol, len) };
    }

    if (name === 'ta.kc' || name === 'kc') {
      const src = this.toSeries(args[0]);
      const len = this.toScalar(args[1]);
      const mult = this.toScalar(args[2]);
      const h = this.toSeries(this.env.get('high')!);
      const l = this.toSeries(this.env.get('low')!);
      const c = this.toSeries(this.env.get('close')!);
      const mid = calcEMA(src, len);
      const atr = calcATR(h, l, c, len);
      const upper = new Float64Array(this.n);
      const lower = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) {
        upper[i] = mid[i] + mult * atr[i];
        lower[i] = mid[i] - mult * atr[i];
      }
      return { kind: 'tuple', items: [mid, upper, lower] };
    }

    if (name === 'ta.pivots' || name === 'pivots') {
      const tVal = this.env.get('__times');
      const times = tVal && tVal.kind === 'series' ? tVal.data : new Float64Array(this.n);
      const h = this.toSeries(this.env.get('high')!);
      const l = this.toSeries(this.env.get('low')!);
      const c = this.toSeries(this.env.get('close')!);
      const [p, r1, s1] = calcPivots(times, h, l, c);
      return { kind: 'tuple', items: [p, r1, s1] };
    }

    if (name === 'ta.tr' || name === 'tr') {
      const h = this.toSeries(this.env.get('high')!);
      const l = this.toSeries(this.env.get('low')!);
      const c = this.toSeries(this.env.get('close')!);
      const handleNa = args[0] ? this.toBool(args[0])[0] === 1 : false;
      return { kind: 'series', data: calcTrueRange(h, l, c, handleNa) };
    }

    if (name === 'ta.vwma' || name === 'vwma') {
      const vol = this.toSeries(this.env.get('volume')!);
      return { kind: 'series', data: calcVWMA(this.toSeries(args[0]), vol, this.toScalar(args[1])) };
    }

    if (name === 'ta.swma' || name === 'swma') {
      return { kind: 'series', data: calcSWMA(this.toSeries(args[0])) };
    }

    if (name === 'ta.alma' || name === 'alma') {
      const off = args[2] ? this.toScalar(args[2]) : 0.85;
      const sig = args[3] ? this.toScalar(args[3]) : 6;
      return { kind: 'series', data: calcALMA(this.toSeries(args[0]), this.toScalar(args[1]), off, sig) };
    }

    if (name === 'ta.change' || name === 'change' || name === 'ta.mom' || name === 'mom') {
      const len = args[1] ? this.toScalar(args[1]) : 1;
      return { kind: 'series', data: calcChange(this.toSeries(args[0]), len) };
    }

    if (name === 'ta.roc' || name === 'roc') {
      const len = args[1] ? this.toScalar(args[1]) : 1;
      return { kind: 'series', data: calcROC(this.toSeries(args[0]), len) };
    }

    if (name === 'ta.cum' || name === 'cum') {
      return { kind: 'series', data: calcCum(this.toSeries(args[0])) };
    }

    if (name === 'ta.rising' || name === 'rising') {
      return { kind: 'bool', data: calcRising(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.falling' || name === 'falling') {
      return { kind: 'bool', data: calcFalling(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.cross' || name === 'cross') {
      const a = this.toSeries(args[0]);
      const b = this.toSeries(args[1]);
      const up = calcCrossover(a, b);
      const dn = calcCrossunder(a, b);
      const out = new Uint8Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = up[i] | dn[i];
      return { kind: 'bool', data: out };
    }

    if (name === 'ta.barssince' || name === 'barssince') {
      return { kind: 'series', data: calcBarsSince(this.toBool(args[0])) };
    }

    if (name === 'ta.valuewhen' || name === 'valuewhen') {
      const occ = args[2] ? this.toScalar(args[2]) : 0;
      return { kind: 'series', data: calcValueWhen(this.toBool(args[0]), this.toSeries(args[1]), occ) };
    }

    if (name === 'ta.pivothigh' || name === 'pivothigh') {
      const hasSrc = args.length >= 3;
      const src = hasSrc ? this.toSeries(args[0]) : this.toSeries(this.env.get('high')!);
      const lb = this.toScalar(hasSrc ? args[1] : args[0]);
      const rb = this.toScalar(hasSrc ? args[2] : args[1]);
      return { kind: 'series', data: calcPivotHigh(src, lb, rb) };
    }

    if (name === 'ta.pivotlow' || name === 'pivotlow') {
      const hasSrc = args.length >= 3;
      const src = hasSrc ? this.toSeries(args[0]) : this.toSeries(this.env.get('low')!);
      const lb = this.toScalar(hasSrc ? args[1] : args[0]);
      const rb = this.toScalar(hasSrc ? args[2] : args[1]);
      return { kind: 'series', data: calcPivotLow(src, lb, rb) };
    }

    if (name === 'ta.linreg' || name === 'linreg') {
      const off = args[2] ? this.toScalar(args[2]) : 0;
      return { kind: 'series', data: calcLinReg(this.toSeries(args[0]), this.toScalar(args[1]), off) };
    }

    if (name === 'ta.cmo' || name === 'cmo') {
      return { kind: 'series', data: calcCMO(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'ta.tsi' || name === 'tsi') {
      return { kind: 'series', data: calcTSI(this.toSeries(args[0]), this.toScalar(args[1]), this.toScalar(args[2])) };
    }

    if (name === 'ta.highestbars' || name === 'highestbars') {
      const src = args.length >= 2 ? this.toSeries(args[0]) : this.toSeries(this.env.get('high')!);
      const len = this.toScalar(args.length >= 2 ? args[1] : args[0]);
      return { kind: 'series', data: calcHighestBars(src, len) };
    }

    if (name === 'ta.lowestbars' || name === 'lowestbars') {
      const src = args.length >= 2 ? this.toSeries(args[0]) : this.toSeries(this.env.get('low')!);
      const len = this.toScalar(args.length >= 2 ? args[1] : args[0]);
      return { kind: 'series', data: calcLowestBars(src, len) };
    }

    if (name === 'ta.bbw' || name === 'bbw') {
      const src = this.toSeries(args[0]);
      const len = this.toScalar(args[1]);
      const mult = this.toScalar(args[2]);
      const basis = calcSMA(src, len);
      const dev = calcStdev(src, len);
      const out = new Float64Array(this.n).fill(NaN);
      for (let i = 0; i < this.n; i++) {
        out[i] = basis[i] !== 0 ? (2 * mult * dev[i]) / basis[i] : NaN;
      }
      return { kind: 'series', data: out };
    }

    if (name === 'ta.kcw' || name === 'kcw') {
      const src = this.toSeries(args[0]);
      const len = this.toScalar(args[1]);
      const mult = this.toScalar(args[2]);
      const mid = calcEMA(src, len);
      const atr = calcATR(
        this.toSeries(this.env.get('high')!),
        this.toSeries(this.env.get('low')!),
        this.toSeries(this.env.get('close')!),
        len
      );
      const out = new Float64Array(this.n).fill(NaN);
      for (let i = 0; i < this.n; i++) {
        out[i] = mid[i] !== 0 ? (2 * mult * atr[i]) / mid[i] : NaN;
      }
      return { kind: 'series', data: out };
    }

    if (name === 'ta.variance' || name === 'variance') {
      const sd = calcStdev(this.toSeries(args[0]), this.toScalar(args[1]));
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = sd[i] * sd[i];
      return { kind: 'series', data: out };
    }

    if (name === 'ta.dev' || name === 'dev') {
      const src = this.toSeries(args[0]);
      const len = Math.max(1, Math.round(this.toScalar(args[1])));
      const mean = calcSMA(src, len);
      const out = new Float64Array(this.n).fill(NaN);
      for (let i = len - 1; i < this.n; i++) {
        let sum = 0;
        for (let j = 0; j < len; j++) sum += Math.abs(src[i - j] - mean[i]);
        out[i] = sum / len;
      }
      return { kind: 'series', data: out };
    }

    if (name === 'math.sum' || name === 'sum') {
      return { kind: 'series', data: calcSum(this.toSeries(args[0]), this.toScalar(args[1])) };
    }

    if (name === 'math.avg' || name === 'avg') {
      if (args.length === 0) return { kind: 'scalar', value: NaN };
      const seriesList = args.map((a) => this.toSeries(a));
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) {
        let s = 0;
        for (let k = 0; k < seriesList.length; k++) s += seriesList[k][i];
        out[i] = s / seriesList.length;
      }
      return { kind: 'series', data: out };
    }

    if (name === 'math.round' || name === 'round') {
      const s = this.toSeries(args[0]);
      const prec = args[1] ? Math.pow(10, Math.round(this.toScalar(args[1]))) : 1;
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.round(s[i] * prec) / prec;
      return { kind: 'series', data: out };
    }

    if (name === 'math.floor' || name === 'floor') {
      const s = this.toSeries(args[0]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.floor(s[i]);
      return { kind: 'series', data: out };
    }

    if (name === 'math.ceil' || name === 'ceil') {
      const s = this.toSeries(args[0]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.ceil(s[i]);
      return { kind: 'series', data: out };
    }

    if (name === 'math.pow' || name === 'pow') {
      const a = this.toSeries(args[0]);
      const b = this.toSeries(args[1]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.pow(a[i], b[i]);
      return { kind: 'series', data: out };
    }

    if (name === 'math.log' || name === 'log') {
      const s = this.toSeries(args[0]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = s[i] > 0 ? Math.log(s[i]) : NaN;
      return { kind: 'series', data: out };
    }

    if (name === 'math.log10' || name === 'log10') {
      const s = this.toSeries(args[0]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = s[i] > 0 ? Math.log10(s[i]) : NaN;
      return { kind: 'series', data: out };
    }

    if (name === 'math.exp' || name === 'exp') {
      const s = this.toSeries(args[0]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.exp(s[i]);
      return { kind: 'series', data: out };
    }

    if (name === 'math.sign' || name === 'sign') {
      const s = this.toSeries(args[0]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.sign(s[i]);
      return { kind: 'series', data: out };
    }

    if (name === 'math.clamp') {
      const s = this.toSeries(args[0]);
      const lo = this.toSeries(args[1]);
      const hi = this.toSeries(args[2]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.min(hi[i], Math.max(lo[i], s[i]));
      return { kind: 'series', data: out };
    }

    if (name === 'math.sqrt' || name === 'sqrt') {
      const s = this.toSeries(args[0]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.sqrt(Math.max(0, s[i]));
      return { kind: 'series', data: out };
    }

    if (name === 'math.abs' || name === 'abs') {
      const s = this.toSeries(args[0]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.abs(s[i]);
      return { kind: 'series', data: out };
    }

    if (name === 'math.max' || name === 'max') {
      if (args.length <= 2) {
        const a = this.toSeries(args[0]);
        const b = this.toSeries(args[1]);
        const out = new Float64Array(this.n);
        for (let i = 0; i < this.n; i++) out[i] = a[i] >= b[i] ? a[i] : b[i];
        return { kind: 'series', data: out };
      }
      const list = args.map((x) => this.toSeries(x));
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) {
        let m = list[0][i];
        for (let k = 1; k < list.length; k++) if (list[k][i] > m) m = list[k][i];
        out[i] = m;
      }
      return { kind: 'series', data: out };
    }

    if (name === 'math.min' || name === 'min') {
      if (args.length <= 2) {
        const a = this.toSeries(args[0]);
        const b = this.toSeries(args[1]);
        const out = new Float64Array(this.n);
        for (let i = 0; i < this.n; i++) out[i] = a[i] <= b[i] ? a[i] : b[i];
        return { kind: 'series', data: out };
      }
      const list = args.map((x) => this.toSeries(x));
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) {
        let m = list[0][i];
        for (let k = 1; k < list.length; k++) if (list[k][i] < m) m = list[k][i];
        out[i] = m;
      }
      return { kind: 'series', data: out };
    }

    if (name === 'color.new' || name === 'color.from_gradient') {
      return args[0] ?? { kind: 'string', value: '#3B82F6' };
    }

    if (name === 'color.rgb') {
      const r = Math.max(0, Math.min(255, Math.round(args[0] ? this.toScalar(args[0]) : 59)));
      const g = Math.max(0, Math.min(255, Math.round(args[1] ? this.toScalar(args[1]) : 130)));
      const b = Math.max(0, Math.min(255, Math.round(args[2] ? this.toScalar(args[2]) : 246)));
      const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
      return { kind: 'string', value: hex };
    }

    throw new Error(`تابع "${name}" در این نسخه پشتیبانی نمی‌شود`);
  }
}

// ---------------- Pine Script Runner & High-Speed Backtester ----------------

function stripComment(line: string): string {
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inStr) {
      if (ch === inStr) inStr = null;
    } else {
      if (ch === '"' || ch === "'") inStr = ch;
      else if (ch === '/' && line[i + 1] === '/') return line.slice(0, i);
    }
  }
  return line;
}

function splitTopLevelArgs(argStr: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let inStr: string | null = null;
  let current = '';

  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (inStr) {
      current += ch;
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      current += ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;

    if (ch === ',' && depth === 0) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current.trim());
  return result;
}

function emptyResult(strategyName: string, error?: string): BacktestResult {
  return {
    strategyName,
    metrics: {
      netProfit: 0,
      netProfitPct: 0,
      finalEquity: 0,
      totalTrades: 0,
      winningTrades: 0,
      losingTrades: 0,
      winRate: 0,
      profitFactor: 0,
      grossProfit: 0,
      grossLoss: 0,
      maxDrawdown: 0,
      maxDrawdownPct: 0,
      avgWin: 0,
      avgLoss: 0,
      payoffRatio: 0,
      buyAndHoldPct: 0,
      liquidationCount: 0,
      totalLiquidatedLoss: 0,
    },
    trades: [],
    equityCurve: [],
    plots: [],
    markers: [],
    liquidations: [],
    error,
  };
}

/**
 * Downsamples equity curve to <= maxPoints while preserving start, end,
 * liquidation timestamps, and local peaks/troughs so drawdown visual accuracy stays exact.
 */
function downsampleEquityCurve(
  times: Float64Array,
  values: Float64Array,
  maxPoints = 2000,
  mustKeepTimes?: Set<number>
): { time: number; value: number }[] {
  const n = values.length;
  if (n <= maxPoints) {
    const out = new Array<{ time: number; value: number }>(n);
    for (let i = 0; i < n; i++) {
      out[i] = { time: times[i], value: Math.round(values[i] * 100) / 100 };
    }
    return out;
  }

  const bucketCount = Math.floor(maxPoints / 2);
  const bucketSize = n / bucketCount;
  const out: { time: number; value: number }[] = [];
  let lastTime = -1;

  for (let b = 0; b < bucketCount; b++) {
    const start = Math.floor(b * bucketSize);
    const end = Math.min(n, Math.floor((b + 1) * bucketSize));
    if (start >= end) continue;

    let minIdx = start;
    let maxIdx = start;
    let minVal = values[start];
    let maxVal = values[start];
    const extraIdxs: number[] = [];

    for (let i = start; i < end; i++) {
      const v = values[i];
      if (v < minVal) {
        minVal = v;
        minIdx = i;
      }
      if (v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
      if (mustKeepTimes && mustKeepTimes.size > 0 && mustKeepTimes.has(times[i])) {
        extraIdxs.push(i);
      }
    }

    const picked = new Set<number>([minIdx, maxIdx, ...extraIdxs]);
    const sortedPicked = Array.from(picked).sort((a, c) => a - c);
    for (let p = 0; p < sortedPicked.length; p++) {
      const idx = sortedPicked[p];
      if (times[idx] > lastTime) {
        out.push({ time: times[idx], value: Math.round(values[idx] * 100) / 100 });
        lastTime = times[idx];
      }
    }
  }

  if (times[n - 1] > lastTime) {
    out.push({ time: times[n - 1], value: Math.round(values[n - 1] * 100) / 100 });
  }
  return out;
}

export interface BacktestRunOptions {
  includePlots?: boolean;
  includeMarkers?: boolean;
  maxTrades?: number;
}

export interface SeriesColumns {
  times: Float64Array;
  open: Float64Array;
  high: Float64Array;
  low: Float64Array;
  close: Float64Array;
  volume: Float64Array;
}

export function runPineBacktest(
  script: string,
  candles: Candle[],
  settings: BacktestSettings,
  options?: BacktestRunOptions
): BacktestResult {
  if (!candles || candles.length < 30) {
    return emptyResult('استراتژی', 'دیتای کافی برای اجرای بکتست موجود نیست.');
  }

  const n = candles.length;
  const times = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    times[i] = c.time;
    open[i] = c.open;
    high[i] = c.high;
    low[i] = c.low;
    close[i] = c.close;
    volume[i] = c.volume;
  }

  return runPineBacktestCore(script, { times, open, high, low, close, volume }, settings, options);
}

/**
 * Zero-object-allocation backtester directly on a packed Float64Array
 * ([timeSec, open, high, low, close, volume] per bar). Handles 4M+ 1m bars smoothly.
 */
export function runPineBacktestFromBuffer(
  script: string,
  buffer: Float64Array,
  settings: BacktestSettings,
  options?: BacktestRunOptions
): BacktestResult {
  const n = Math.floor(buffer.length / 6);
  if (n < 30) {
    return emptyResult('استراتژی', 'در بازه تاریخی انتخاب‌شده کندل کافی برای بکتست وجود ندارد.');
  }

  const times = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const off = i * 6;
    times[i] = buffer[off];
    open[i] = buffer[off + 1];
    high[i] = buffer[off + 2];
    low[i] = buffer[off + 3];
    close[i] = buffer[off + 4];
    volume[i] = buffer[off + 5];
  }

  return runPineBacktestCore(script, { times, open, high, low, close, volume }, settings, options);
}

/**
 * Direct column-oriented backtester avoiding intermediate packed-buffer duplication on 3M+ bars.
 */
export function runPineBacktestFromColumns(
  script: string,
  cols: SeriesColumns,
  settings: BacktestSettings,
  options?: BacktestRunOptions
): BacktestResult {
  if (!cols || cols.close.length < 30) {
    return emptyResult('استراتژی', 'در بازه تاریخی انتخاب‌شده کندل کافی برای بکتست وجود ندارد.');
  }
  return runPineBacktestCore(script, cols, settings, options);
}

function runPineBacktestCore(
  script: string,
  cols: SeriesColumns,
  settings: BacktestSettings,
  options?: BacktestRunOptions
): BacktestResult {
  const includePlots = options?.includePlots ?? true;
  const includeMarkers = options?.includeMarkers ?? true;
  const maxTrades = options?.maxTrades ?? Infinity;

  const { times, open, high, low, close, volume } = cols;
  const n = close.length;

  const hl2 = new Float64Array(n);
  const hlc3 = new Float64Array(n);
  const ohlc4 = new Float64Array(n);

  let priceSum = 0;
  for (let i = 0; i < n; i++) {
    const h = high[i];
    const l = low[i];
    const cl = close[i];
    hl2[i] = (h + l) * 0.5;
    hlc3[i] = (h + l + cl) / 3;
    ohlc4[i] = (open[i] + h + l + cl) * 0.25;
    priceSum += cl;
  }

  const { env } = buildBasePineEnv(times, open, high, low, close, volume, hl2, hlc3, ohlc4);

  let strategyName = 'استراتژی سفارشی';
  const plots: PlotLine[] = [];
  const actions: StrategyAction[] = [];

  let activeCondition: BoolSeries | null = null;
  let activeIndent = 0;

  const avgPrice = priceSum / n;

  try {
    const prepared = preparePineScript(script);
    if (prepared.missingImports.length > 0) {
      throw new Error(
        `کتابخانه پاین‌اسکریپت یافت نشد: "${prepared.missingImports[0]}". لطفاً آن را در بخش «کتابخانه‌های پاین‌اسکریپت» پنل ادمین اضافه و فعال کنید.`
      );
    }
    const funcs = prepared.functions;

    for (let idx = 0; idx < prepared.lines.length; idx++) {
      const { lineNumber, indent, text: trimmed } = prepared.lines[idx];
      if (!trimmed) continue;

      if (activeCondition && indent <= activeIndent) {
        activeCondition = null;
      }

      if (/^(strategy|indicator|study|library)\s*\(/.test(trimmed)) {
        const titleMatch = trimmed.match(/\(\s*(?:title\s*=\s*)?["']([^"']+)["']/);
        if (titleMatch) strategyName = titleMatch[1];
        continue;
      }

      if (/^import\s+/.test(trimmed)) {
        continue;
      }

      const plotMatch = trimmed.match(/^plot\s*\((.*)\)$/);
      if (plotMatch) {
        if (!includePlots) continue;
        const argParts = splitTopLevelArgs(plotMatch[1]);
        if (argParts.length > 0) {
          const seriesExpr = argParts[0].replace(/^series\s*=\s*/, '');
          const evaluated = new ExprEvaluator(seriesExpr, env, n, funcs).parse();
          let seriesData: Float64Array | null = null;
          if (evaluated.kind === 'series') {
            seriesData = evaluated.data;
          } else if (evaluated.kind === 'scalar') {
            seriesData = new Float64Array(n);
            seriesData.fill(evaluated.value);
          } else if (evaluated.kind === 'bool') {
            seriesData = new Float64Array(n);
            for (let k = 0; k < n; k++) seriesData[k] = evaluated.data[k];
          }

          if (seriesData) {
            let title = `Line ${plots.length + 1}`;
            let color = '#3B82F6';

            for (let p = 1; p < argParts.length; p++) {
              const part = argParts[p];
              const titleNamed = part.match(/^title\s*=\s*["']([^"']+)["']$/);
              if (titleNamed) {
                title = titleNamed[1];
                continue;
              }
              const plainStr = part.match(/^["']([^"']+)["']$/);
              if (plainStr && p === 1) {
                title = plainStr[1];
                continue;
              }
              const colorNamed = part.match(/^color\s*=\s*(.+)$/);
              if (colorNamed) {
                const cVal = colorNamed[1].trim();
                const resolved = resolveColorLiteral(cVal);
                if (resolved) color = resolved;
                else {
                  const innerColor = cVal.match(/color\.[a-z]+/);
                  if (innerColor && COLOR_MAP[innerColor[0]]) color = COLOR_MAP[innerColor[0]];
                }
              }
            }

            const step = Math.max(1, Math.floor(n / 500));
            let sumVals = 0;
            let cnt = 0;
            for (let k = 0; k < n; k += step) {
              const v = seriesData[k];
              if (v === v && Number.isFinite(v)) {
                sumVals += v;
                cnt++;
              }
            }
            const meanVal = cnt > 0 ? sumVals / cnt : 0;
            const isOverlay = meanVal > avgPrice * 0.25 && meanVal < avgPrice * 4;

            plots.push({
              title,
              color,
              isOverlay,
              values: seriesData,
            });
          }
        }
        continue;
      }

      if (
        /^(hline|fill|bgcolor|barcolor|plotshape|plotchar|plotbar|plotcandle|alert|alertcondition|label\.|line\.|box\.|table\.|log\.|runtime\.)\s*[(a-zA-Z_]/.test(
          trimmed
        )
      ) {
        continue;
      }

      const ifMatch = trimmed.match(/^(?:else\s+)?if\s+(.+)$/);
      if (ifMatch) {
        const rest = ifMatch[1].trim();
        const inlineStratIdx = rest.indexOf('strategy.');
        if (inlineStratIdx > 0) {
          const condStr = rest.slice(0, inlineStratIdx).trim();
          const actionStr = rest.slice(inlineStratIdx).trim();
          const condVal = new ExprEvaluator(condStr, env, n, funcs).parse();
          const condBool = toBoolArray(condVal, n);
          parseStrategyAction(actionStr, condBool, actions, lineNumber, env, n, funcs);
        } else {
          const condVal = new ExprEvaluator(rest, env, n, funcs).parse();
          activeCondition = toBoolArray(condVal, n);
          activeIndent = indent;
        }
        continue;
      }

      if (/^else\b/.test(trimmed)) {
        if (activeCondition) {
          const inv = new Uint8Array(n);
          for (let k = 0; k < n; k++) inv[k] = activeCondition[k] ? 0 : 1;
          activeCondition = inv;
          activeIndent = indent;
        }
        continue;
      }

      if (trimmed.startsWith('strategy.')) {
        const cond = activeCondition ?? new Uint8Array(n);
        parseStrategyAction(trimmed, cond, actions, lineNumber, env, n, funcs);
        continue;
      }

      const tupleMatch = trimmed.match(/^\[([^\]]+)\]\s*=\s*(.+)$/);
      if (tupleMatch) {
        const vars = tupleMatch[1].split(',').map((v) => v.trim());
        const exprVal = new ExprEvaluator(tupleMatch[2].trim(), env, n, funcs).parse();
        if (exprVal.kind !== 'tuple') {
          throw new Error(`خط ${lineNumber}: خروجی عبارت چندمقداری (Tuple) نیست`);
        }
        vars.forEach((varName, vi) => {
          if (varName && varName !== '_' && exprVal.items[vi]) {
            env.set(varName, { kind: 'series', data: exprVal.items[vi] });
          }
        });
        continue;
      }

      const assignMatch = trimmed.match(
        /^(?:(?:export|varip|var|const|simple|series|int|float|bool|string|color)\s+)*([a-zA-Z_][a-zA-Z0-9_]*)\s*:?=\s*(.+)$/
      );
      if (assignMatch) {
        const varName = assignMatch[1];
        const exprStr = assignMatch[2].trim();
        const val = new ExprEvaluator(exprStr, env, n, funcs).parse();
        if (activeCondition && env.has(varName) && val.kind !== 'string' && val.kind !== 'tuple') {
          const prevVal = env.get(varName)!;
          if (prevVal.kind === 'series' || prevVal.kind === 'scalar' || prevVal.kind === 'bool') {
            const prevSeries = toFloatSeries(prevVal, n);
            const nextSeries = toFloatSeries(val, n);
            const merged = new Float64Array(n);
            for (let k = 0; k < n; k++) merged[k] = activeCondition[k] ? nextSeries[k] : prevSeries[k];
            env.set(varName, { kind: 'series', data: merged });
            continue;
          }
        }
        env.set(varName, val);
        continue;
      }

      throw new Error(`خط ${lineNumber}: دستور ناشناخته یا پشتیبانی‌نشده: "${trimmed.slice(0, 48)}"`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'خطا در تفسیر کد Pine Script';
    return emptyResult(strategyName, msg);
  }

  // ---------------- Bar-by-Bar Portfolio Simulation (4M+ bar tuned) ----------------

  const trades: TradeRecord[] = [];
  const markers: ChartMarker[] = [];
  const liquidations: LiquidationEvent[] = [];
  const liquidationTimeSet = new Set<number>();
  const rawEquity = new Float64Array(n);

  let equity = settings.initialCapital;
  let cumulativeRealizedPnl = 0;
  let peakEquity = settings.initialCapital;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  let totalTradesCount = 0;
  let winningTrades = 0;
  let losingTrades = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let liquidationCount = 0;
  let totalLiquidatedLoss = 0;

  interface OpenPosition {
    direction: 'long' | 'short';
    entryPrice: number;
    entryTime: number;
    entryBar: number;
    quantity: number;
    marginUsed: number;
    liquidationPrice: number | null;
    entryCommission: number;
    highestPrice: number;
    lowestPrice: number;
    fixedStopPrice: number | null;
    takeProfitPrice: number | null;
    trailingStopPrice: number | null;
    trailingActivated: boolean;
    sarAf: number;
    sarEp: number;
    stepLevel: number;
  }

  const portfolio: { position: OpenPosition | null } = { position: null };

  const commRate = Math.max(0, settings.commissionPct) / 100;
  const liqEnabled = Boolean(settings.liquidationEnabled);
  const leverage = liqEnabled
    ? Math.max(1, Math.min(125, Math.round(Number.isFinite(Number(settings.leverage)) ? Number(settings.leverage) : 10)))
    : 1;
  const marginMode: MarginMode = settings.marginMode === 'cross' ? 'cross' : 'isolated';
  // Standard perpetual tier-1 Maintenance Margin Rate (0.5%, scaled safely at >80x)
  const mmr = liqEnabled ? Math.min(0.005, 0.4 / leverage) : 0;

  const fixedSlEnabled =
    settings.stopLossEnabled !== undefined ? settings.stopLossEnabled : settings.stopLossPct > 0;
  const tpEnabled =
    settings.takeProfitEnabled !== undefined ? settings.takeProfitEnabled : settings.takeProfitPct > 0;
  const slRate = fixedSlEnabled ? Math.max(0, settings.stopLossPct) / 100 : 0;
  const tpRate = tpEnabled ? Math.max(0, settings.takeProfitPct) / 100 : 0;
  const posSizeFraction = Math.min(1, Math.max(0.01, settings.positionSizePct / 100));
  const posSizeMode = settings.positionSizeMode === 'fixed_usd' ? 'fixed_usd' : 'percent';
  const posSizeUsd = Math.max(1, Number(settings.positionSizeUsd ?? settings.initialCapital * posSizeFraction));
  const compoundProfit = Boolean(settings.compoundProfit);

  const trailEnabled = Boolean(settings.trailingStopEnabled);
  const trailType = settings.trailingStopType ?? 'percent';
  const trailPctRate = Math.max(0.05, Number(settings.trailingStopPct ?? 2.0)) / 100;
  const trailActRate = Math.max(0, Number(settings.trailingActivationPct ?? 0)) / 100;
  const trailAtrPeriod = Math.max(2, Math.min(200, Math.round(Number(settings.trailingAtrPeriod ?? 14))));
  const trailAtrMult = Math.max(0.2, Math.min(20, Number(settings.trailingAtrMult ?? 2.5)));
  const trailSwingLookback = Math.max(2, Math.min(200, Math.round(Number(settings.trailingSwingLookback ?? 10))));
  const trailStepRate = Math.max(0.05, Number(settings.trailingStepPct ?? 1.0)) / 100;
  const trailSarStep = Math.max(0.002, Math.min(0.2, Number(settings.trailingSarStep ?? 0.02)));
  const trailSarMax = Math.max(trailSarStep, Math.min(0.5, Number(settings.trailingSarMax ?? 0.2)));
  const shouldEmitRiskPlots =
    includePlots &&
    settings.showRiskLevelsOnChart === true &&
    (slRate > 0 || tpRate > 0 || trailEnabled);
  const reverseSignals = Boolean(settings.reverseSignals);
  const tradeDirection: 'both' | 'long_only' | 'short_only' =
    settings.tradeDirection === 'long_only' ||
    settings.tradeDirection === 'short_only' ||
    settings.tradeDirection === 'both'
      ? settings.tradeDirection
      : settings.allowShort === false
        ? 'long_only'
        : 'both';
  const canOpenLong = tradeDirection === 'both' || tradeDirection === 'long_only';
  const canOpenShort = tradeDirection === 'both' || tradeDirection === 'short_only';

  // Precompute ATR series only when ATR/Chandelier trailing stop is active
  let atrSeries: Float64Array | null = null;
  if (trailEnabled && trailType === 'atr') {
    atrSeries = new Float64Array(n);
    let rma = 0;
    for (let i = 0; i < n; i++) {
      const tr =
        i === 0
          ? high[i] - low[i]
          : Math.max(
              high[i] - low[i],
              Math.abs(high[i] - close[i - 1]),
              Math.abs(low[i] - close[i - 1])
            );
      if (i < trailAtrPeriod) {
        rma += tr;
        atrSeries[i] = rma / (i + 1);
      } else if (i === trailAtrPeriod) {
        rma = (rma + tr) / (trailAtrPeriod + 1);
        atrSeries[i] = rma;
      } else {
        rma = (rma * (trailAtrPeriod - 1) + tr) / trailAtrPeriod;
        atrSeries[i] = rma;
      }
    }
  }

  const fixedSlPlot = shouldEmitRiskPlots && slRate > 0 ? new Float64Array(n).fill(NaN) : null;
  const trailPlot = shouldEmitRiskPlots && trailEnabled ? new Float64Array(n).fill(NaN) : null;
  const tpPlot = shouldEmitRiskPlots && tpRate > 0 ? new Float64Array(n).fill(NaN) : null;

  const computeSwingLevel = (dir: 'long' | 'short', barIdx: number): number => {
    const start = Math.max(0, barIdx - trailSwingLookback + 1);
    if (dir === 'long') {
      let minL = low[start];
      for (let k = start + 1; k <= barIdx; k++) {
        if (low[k] < minL) minL = low[k];
      }
      return minL;
    } else {
      let maxH = high[start];
      for (let k = start + 1; k <= barIdx; k++) {
        if (high[k] > maxH) maxH = high[k];
      }
      return maxH;
    }
  };

  const closePosition = (
    exitPrice: number,
    exitTime: number,
    exitBar: number,
    reason: TradeRecord['exitReason']
  ) => {
    const pos = portfolio.position;
    if (!pos) return;
    const exitNotional = pos.quantity * exitPrice;
    const exitCommission = exitNotional * commRate;
    const grossPnl =
      pos.direction === 'long'
        ? (exitPrice - pos.entryPrice) * pos.quantity
        : (pos.entryPrice - exitPrice) * pos.quantity;

    const totalCommission = pos.entryCommission + exitCommission;
    let netPnl = grossPnl - totalCommission;
    let pnlPct = 0;

    if (reason === 'لیکویید') {
      const lossUsd =
        marginMode === 'cross'
          ? Math.max(0, equity)
          : Math.min(Math.max(0, equity), pos.marginUsed);
      netPnl = -lossUsd;
      pnlPct = pos.marginUsed > 0 ? -(lossUsd / pos.marginUsed) * 100 : -100;
      equity = Math.max(0, equity - lossUsd);
      liquidationCount++;
      totalLiquidatedLoss += lossUsd;
      liquidationTimeSet.add(exitTime);
    } else {
      if (liqEnabled) {
        const maxLossCap = marginMode === 'cross' ? Math.max(0, equity) : pos.marginUsed;
        if (netPnl < -maxLossCap) {
          netPnl = -maxLossCap;
        }
        pnlPct = pos.marginUsed > 0 ? (netPnl / pos.marginUsed) * 100 : 0;
        equity = Math.max(0, equity + netPnl);
      } else {
        const entryNotional = pos.entryPrice * pos.quantity;
        pnlPct = entryNotional > 0 ? (netPnl / entryNotional) * 100 : 0;
        equity += netPnl;
      }
    }

    cumulativeRealizedPnl += netPnl;
    totalTradesCount++;

    if (netPnl >= 0) {
      grossProfit += netPnl;
      winningTrades++;
    } else {
      grossLoss += Math.abs(netPnl);
      losingTrades++;
    }

    if (reason === 'لیکویید') {
      liquidations.push({
        tradeId: totalTradesCount,
        direction: pos.direction,
        entryTime: pos.entryTime,
        time: exitTime,
        entryPrice: pos.entryPrice,
        liquidationPrice: exitPrice,
        leverage,
        marginMode,
        lossUsd: Math.abs(netPnl),
        marginUsed: pos.marginUsed,
      });
    }

    trades.push({
      id: totalTradesCount,
      direction: pos.direction,
      entryTime: pos.entryTime,
      exitTime,
      entryPrice: pos.entryPrice,
      exitPrice,
      quantity: pos.quantity,
      pnl: netPnl,
      pnlPct,
      commission: totalCommission,
      barsHeld: Math.max(1, exitBar - pos.entryBar),
      exitReason: reason,
      ...(liqEnabled
        ? {
            liquidationPrice: pos.liquidationPrice ?? undefined,
            leverage,
            marginMode,
            marginUsed: pos.marginUsed,
          }
        : {}),
    });

    if (
      includeMarkers &&
      (reason === 'حد سود' ||
        reason === 'حد ضرر' ||
        reason === 'استاپ تریل' ||
        reason === 'سیگنال' ||
        reason === 'لیکویید')
    ) {
      markers.push({
        time: exitTime,
        position: pos.direction === 'long' ? 'aboveBar' : 'belowBar',
        color:
          reason === 'لیکویید'
            ? '#EF4444'
            : reason === 'حد سود'
              ? '#10B981'
              : reason === 'استاپ تریل'
                ? '#F59E0B'
                : reason === 'سیگنال'
                  ? '#38BDF8'
                  : '#F43F5E',
        shape: reason === 'لیکویید' ? 'square' : 'circle',
        text:
          reason === 'لیکویید'
            ? `LIQ ${leverage}x`
            : reason === 'حد سود'
              ? 'TP'
              : reason === 'استاپ تریل'
                ? 'TSL'
                : reason === 'سیگنال'
                  ? 'Exit'
                  : 'SL',
        kind:
          reason === 'لیکویید'
            ? 'liquidation'
            : reason === 'حد سود'
              ? 'takeProfit'
              : reason === 'استاپ تریل'
                ? 'trailingStop'
                : reason === 'سیگنال'
                  ? 'signalExit'
                  : 'stopLoss',
      });
    }

    portfolio.position = null;
  };

  const openPosition = (direction: 'long' | 'short', price: number, time: number, barIdx: number) => {
    if (price <= 0) return;
    // When liquidation simulation is active and a previous liquidation wiped account equity to 0,
    // re-seed working margin from initialCapital so subsequent trades still get tested for all liquidation points
    // while cumulativeRealizedPnl preserves the full true historical losses.
    if (equity <= 1) {
      if (liqEnabled && settings.initialCapital > 0) {
        equity = settings.initialCapital;
      } else {
        return;
      }
    }

    let marginToUse: number;
    if (posSizeMode === 'fixed_usd') {
      const baseStake = compoundProfit
        ? posSizeUsd + Math.max(0, equity - settings.initialCapital)
        : posSizeUsd;
      marginToUse = Math.min(equity, Math.max(1, baseStake));
    } else {
      marginToUse = Math.min(equity, Math.max(1, settings.initialCapital * posSizeFraction));
    }

    const notional = liqEnabled ? marginToUse * leverage : marginToUse;
    const quantity = notional / price;
    const entryCommission = notional * commRate;

    let liquidationPrice: number | null = null;
    if (liqEnabled) {
      const backingMargin =
        marginMode === 'cross'
          ? Math.max(marginToUse * 0.05, equity - entryCommission)
          : Math.max(marginToUse * 0.05, marginToUse - entryCommission);
      const liqDistFraction = Math.max(0.0005, backingMargin / notional - mmr);
      liquidationPrice =
        direction === 'long'
          ? Math.max(price * 0.0001, price * (1 - liqDistFraction))
          : price * (1 + liqDistFraction);
    }

    const fixedStopPrice =
      slRate > 0 ? (direction === 'long' ? price * (1 - slRate) : price * (1 + slRate)) : null;
    const takeProfitPrice =
      tpRate > 0 ? (direction === 'long' ? price * (1 + tpRate) : price * (1 - tpRate)) : null;

    let trailingStopPrice: number | null = null;
    let trailingActivated = false;

    if (trailEnabled && trailActRate <= 0) {
      trailingActivated = true;
      if (trailType === 'percent') {
        trailingStopPrice = direction === 'long' ? price * (1 - trailPctRate) : price * (1 + trailPctRate);
      } else if (trailType === 'atr') {
        const atrVal = atrSeries ? atrSeries[barIdx] : price * 0.015;
        const dist = Math.max(atrVal * trailAtrMult, price * 0.0005);
        trailingStopPrice = direction === 'long' ? price - dist : price + dist;
      } else if (trailType === 'swing') {
        const sw = computeSwingLevel(direction, barIdx);
        trailingStopPrice =
          direction === 'long' ? Math.min(sw, price * 0.999) : Math.max(sw, price * 1.001);
      } else if (trailType === 'step') {
        trailingStopPrice = direction === 'long' ? price * (1 - trailPctRate) : price * (1 + trailPctRate);
      } else if (trailType === 'parabolic') {
        const initDist = Math.max(high[barIdx] - low[barIdx], price * 0.01);
        trailingStopPrice =
          direction === 'long'
            ? Math.min(low[barIdx], price - initDist)
            : Math.max(high[barIdx], price + initDist);
      }
    }

    portfolio.position = {
      direction,
      entryPrice: price,
      entryTime: time,
      entryBar: barIdx,
      quantity,
      marginUsed: marginToUse,
      liquidationPrice,
      entryCommission,
      highestPrice: price,
      lowestPrice: price,
      fixedStopPrice,
      takeProfitPrice,
      trailingStopPrice,
      trailingActivated,
      sarAf: trailSarStep,
      sarEp: price,
      stepLevel: 0,
    };

    if (includeMarkers) {
      markers.push({
        time,
        position: direction === 'long' ? 'belowBar' : 'aboveBar',
        color: direction === 'long' ? '#10B981' : '#F43F5E',
        shape: direction === 'long' ? 'arrowUp' : 'arrowDown',
        text: direction === 'long' ? 'Long' : 'Short',
      });
    }
  };

  const advanceTrailingStop = (pos: OpenPosition, barIdx: number, barHigh: number, barLow: number) => {
    if (!trailEnabled) return;

    if (barHigh > pos.highestPrice) pos.highestPrice = barHigh;
    if (barLow < pos.lowestPrice) pos.lowestPrice = barLow;

    const favGainPct =
      pos.direction === 'long'
        ? (pos.highestPrice - pos.entryPrice) / pos.entryPrice
        : (pos.entryPrice - pos.lowestPrice) / pos.entryPrice;

    if (!pos.trailingActivated) {
      if (favGainPct >= trailActRate) {
        pos.trailingActivated = true;
      } else {
        return;
      }
    }

    let candidate: number | null = null;
    if (trailType === 'percent') {
      candidate =
        pos.direction === 'long'
          ? pos.highestPrice * (1 - trailPctRate)
          : pos.lowestPrice * (1 + trailPctRate);
    } else if (trailType === 'atr') {
      const atrVal = atrSeries ? atrSeries[barIdx] : pos.entryPrice * 0.015;
      const dist = Math.max(atrVal * trailAtrMult, pos.entryPrice * 0.0005);
      candidate =
        pos.direction === 'long' ? pos.highestPrice - dist : pos.lowestPrice + dist;
    } else if (trailType === 'swing') {
      candidate = computeSwingLevel(pos.direction, barIdx);
    } else if (trailType === 'step') {
      const stepsAboveAct = Math.floor(Math.max(0, favGainPct - trailActRate) / trailStepRate);
      if (stepsAboveAct > pos.stepLevel || pos.trailingStopPrice === null) {
        pos.stepLevel = Math.max(pos.stepLevel, stepsAboveAct);
        const lockedGain = trailActRate + pos.stepLevel * trailStepRate - trailPctRate;
        // Once activation > 0 is hit, never worse than breakeven when step >= 0 and trailPctRate <= activation
        const effectiveOffset =
          trailActRate > 0 ? Math.max(0, lockedGain) : lockedGain;
        candidate =
          pos.direction === 'long'
            ? pos.entryPrice * (1 + effectiveOffset)
            : pos.entryPrice * (1 - effectiveOffset);
      }
    } else if (trailType === 'parabolic') {
      if (pos.trailingStopPrice === null) {
        const initDist = Math.max(barHigh - barLow, pos.entryPrice * 0.01);
        pos.sarEp = pos.direction === 'long' ? pos.highestPrice : pos.lowestPrice;
        pos.sarAf = trailSarStep;
        candidate =
          pos.direction === 'long'
            ? Math.min(barLow, pos.entryPrice - initDist)
            : Math.max(barHigh, pos.entryPrice + initDist);
      } else {
        let nextSar = pos.trailingStopPrice + pos.sarAf * (pos.sarEp - pos.trailingStopPrice);
        if (pos.direction === 'long') {
          if (barHigh > pos.sarEp) {
            pos.sarEp = barHigh;
            pos.sarAf = Math.min(trailSarMax, pos.sarAf + trailSarStep);
          }
          // Classic SAR rule: cannot rise above prior 2 lows
          const prevLow1 = barIdx > 0 ? low[barIdx - 1] : barLow;
          nextSar = Math.min(nextSar, barLow, prevLow1);
        } else {
          if (barLow < pos.sarEp) {
            pos.sarEp = barLow;
            pos.sarAf = Math.min(trailSarMax, pos.sarAf + trailSarStep);
          }
          const prevHigh1 = barIdx > 0 ? high[barIdx - 1] : barHigh;
          nextSar = Math.max(nextSar, barHigh, prevHigh1);
        }
        candidate = nextSar;
      }
    }

    if (candidate !== null && Number.isFinite(candidate) && candidate > 0) {
      if (pos.trailingStopPrice === null) {
        pos.trailingStopPrice = candidate;
      } else if (pos.direction === 'long') {
        pos.trailingStopPrice = Math.max(pos.trailingStopPrice, candidate);
      } else {
        pos.trailingStopPrice = Math.min(pos.trailingStopPrice, candidate);
      }
    }
  };

  const actionCount = actions.length;

  for (let i = 0; i < n; i++) {
    const barTime = times[i];
    const barOpen = open[i];
    const barHigh = high[i];
    const barLow = low[i];
    const barClose = close[i];

    // 1. Intrabar Liquidation, Fixed SL, Trailing Stop & Take Profit evaluation
    let closedByRiskThisBar = false;
    const activePos = portfolio.position;
    if (activePos && i > activePos.entryBar) {
      const fSl = activePos.fixedStopPrice;
      const tSl = activePos.trailingStopPrice;
      const tp = activePos.takeProfitPrice;
      const liqP = activePos.liquidationPrice;

      if (activePos.direction === 'long') {
        let effectiveStop: number | null = null;
        let stopReason: 'حد ضرر' | 'استاپ تریل' = 'حد ضرر';
        if (fSl !== null && tSl !== null) {
          if (tSl >= fSl) {
            effectiveStop = tSl;
            stopReason = 'استاپ تریل';
          } else {
            effectiveStop = fSl;
            stopReason = 'حد ضرر';
          }
        } else if (tSl !== null) {
          effectiveStop = tSl;
          stopReason = 'استاپ تریل';
        } else if (fSl !== null) {
          effectiveStop = fSl;
          stopReason = 'حد ضرر';
        }

        const hitStop = effectiveStop !== null && barLow <= effectiveStop;
        const hitLiq = liqP !== null && barLow <= liqP;

        if (hitLiq && (!hitStop || (effectiveStop !== null && liqP >= effectiveStop))) {
          closePosition(liqP, barTime, i, 'لیکویید');
          closedByRiskThisBar = true;
        } else if (hitStop && effectiveStop !== null) {
          const fillPrice = Math.min(barOpen, effectiveStop);
          closePosition(fillPrice, barTime, i, stopReason);
          closedByRiskThisBar = true;
        } else if (tp !== null && barHigh >= tp) {
          const fillPrice = Math.max(barOpen, tp);
          closePosition(fillPrice, barTime, i, 'حد سود');
          closedByRiskThisBar = true;
        }
      } else {
        let effectiveStop: number | null = null;
        let stopReason: 'حد ضرر' | 'استاپ تریل' = 'حد ضرر';
        if (fSl !== null && tSl !== null) {
          if (tSl <= fSl) {
            effectiveStop = tSl;
            stopReason = 'استاپ تریل';
          } else {
            effectiveStop = fSl;
            stopReason = 'حد ضرر';
          }
        } else if (tSl !== null) {
          effectiveStop = tSl;
          stopReason = 'استاپ تریل';
        } else if (fSl !== null) {
          effectiveStop = fSl;
          stopReason = 'حد ضرر';
        }

        const hitStop = effectiveStop !== null && barHigh >= effectiveStop;
        const hitLiq = liqP !== null && barHigh >= liqP;

        if (hitLiq && (!hitStop || (effectiveStop !== null && liqP <= effectiveStop))) {
          closePosition(liqP, barTime, i, 'لیکویید');
          closedByRiskThisBar = true;
        } else if (hitStop && effectiveStop !== null) {
          const fillPrice = Math.max(barOpen, effectiveStop);
          closePosition(fillPrice, barTime, i, stopReason);
          closedByRiskThisBar = true;
        } else if (tp !== null && barLow <= tp) {
          const fillPrice = Math.min(barOpen, tp);
          closePosition(fillPrice, barTime, i, 'حد سود');
          closedByRiskThisBar = true;
        }
      }

      // Advance trailing stop based on current bar's favorable price excursion, then check intrabar pullback
      if (portfolio.position) {
        const pos = portfolio.position;
        advanceTrailingStop(pos, i, barHigh, barLow);

        const newTSl = pos.trailingStopPrice;
        if (
          trailEnabled &&
          newTSl !== null &&
          trailType !== 'swing' &&
          trailType !== 'parabolic'
        ) {
          if (pos.direction === 'long') {
            // barClose always occurs after barHigh; on bearish bars (Open -> High -> Low -> Close), barLow also follows barHigh
            const hitAfterPeak =
              barClose <= newTSl || (barClose < barOpen && barLow <= newTSl);
            if (hitAfterPeak) {
              const fillPrice = Math.min(barHigh, Math.max(barLow, newTSl));
              closePosition(fillPrice, barTime, i, 'استاپ تریل');
              closedByRiskThisBar = true;
            }
          } else {
            // barClose always occurs after barLow; on bullish bars (Open -> Low -> High -> Close), barHigh also follows barLow
            const hitAfterTrough =
              barClose >= newTSl || (barClose > barOpen && barHigh >= newTSl);
            if (hitAfterTrough) {
              const fillPrice = Math.min(barHigh, Math.max(barLow, newTSl));
              closePosition(fillPrice, barTime, i, 'استاپ تریل');
              closedByRiskThisBar = true;
            }
          }
        }
      }
    }

    // 2. Strategy signals (skip same-bar re-entry if SL/TP/TSL just closed a position on this bar)
    if (!closedByRiskThisBar) {
      for (let a = 0; a < actionCount; a++) {
        const act = actions[a];
        if (!act.condition[i]) continue;

        let effectiveType = act.type;
        if (reverseSignals) {
          if (act.type === 'entry_long') effectiveType = 'entry_short';
          else if (act.type === 'entry_short') effectiveType = 'entry_long';
        }

        if (effectiveType === 'close' || effectiveType === 'close_all') {
          if (portfolio.position) {
            closePosition(barClose, barTime, i, 'سیگنال');
          }
        } else if (effectiveType === 'entry_long') {
          if (portfolio.position?.direction === 'short') {
            closePosition(barClose, barTime, i, 'سیگنال');
          }
          if (canOpenLong && !portfolio.position) {
            openPosition('long', barClose, barTime, i);
          }
        } else if (effectiveType === 'entry_short') {
          if (portfolio.position?.direction === 'long') {
            closePosition(barClose, barTime, i, 'سیگنال');
          }
          if (canOpenShort && !portfolio.position) {
            openPosition('short', barClose, barTime, i);
          }
        }
      }
    }

    // Record active SL / Trailing Stop / TP levels for chart overlays
    const curPos = portfolio.position;
    if (curPos) {
      if (fixedSlPlot && curPos.fixedStopPrice !== null) fixedSlPlot[i] = curPos.fixedStopPrice;
      if (trailPlot && curPos.trailingStopPrice !== null) trailPlot[i] = curPos.trailingStopPrice;
      if (tpPlot && curPos.takeProfitPrice !== null) tpPlot[i] = curPos.takeProfitPrice;
    }

    // 3. Mark-to-market equity
    let unrealized = 0;
    const mtmPos = portfolio.position;
    if (mtmPos) {
      unrealized =
        mtmPos.direction === 'long'
          ? (barClose - mtmPos.entryPrice) * mtmPos.quantity
          : (mtmPos.entryPrice - barClose) * mtmPos.quantity;
    }
    const markEquity = equity + unrealized > 0 ? equity + unrealized : 0;
    if (markEquity > peakEquity) peakEquity = markEquity;
    const dd = peakEquity - markEquity;
    const ddPct = peakEquity > 0 ? (dd / peakEquity) * 100 : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    rawEquity[i] = markEquity;
  }

  // Capture live open-position SL/TP/Trailing levels before end-of-history force-close
  let liveRiskLevels: BacktestResult['liveRiskLevels'] = null;
  if (portfolio.position) {
    const p = portfolio.position;
    let effectiveStopPrice: number | null = null;
    if (p.fixedStopPrice !== null && p.trailingStopPrice !== null) {
      effectiveStopPrice =
        p.direction === 'long'
          ? Math.max(p.fixedStopPrice, p.trailingStopPrice)
          : Math.min(p.fixedStopPrice, p.trailingStopPrice);
    } else {
      effectiveStopPrice = p.trailingStopPrice ?? p.fixedStopPrice;
    }
    liveRiskLevels = {
      direction: p.direction,
      entryPrice: p.entryPrice,
      entryTime: p.entryTime,
      fixedStopPrice: p.fixedStopPrice,
      trailingStopPrice: p.trailingStopPrice,
      effectiveStopPrice,
      takeProfitPrice: p.takeProfitPrice,
      trailingType: trailEnabled ? trailType : undefined,
      trailingActivated: p.trailingActivated,
    };
    closePosition(close[n - 1], times[n - 1], n - 1, 'بسته در پایان');
    rawEquity[n - 1] = equity;
  }

  // Append risk overlay series so EthChart renders Fixed SL, Trailing Stop & TP live on the chart
  if (fixedSlPlot) {
    plots.push({
      title: 'Fixed SL',
      color: '#F43F5E',
      isOverlay: true,
      values: fixedSlPlot,
      lineStyle: 'dashed',
      lineWidth: 1,
    });
  }
  if (trailPlot) {
    plots.push({
      title: 'Trailing Stop',
      color: '#F59E0B',
      isOverlay: true,
      values: trailPlot,
      lineStyle: 'solid',
      lineWidth: 2,
    });
  }
  if (tpPlot) {
    plots.push({
      title: 'Take Profit',
      color: '#10B981',
      isOverlay: true,
      values: tpPlot,
      lineStyle: 'dashed',
      lineWidth: 1,
    });
  }

  const netProfit = cumulativeRealizedPnl;
  const netProfitPct = settings.initialCapital > 0 ? (netProfit / settings.initialCapital) * 100 : 0;
  const winRate = totalTradesCount > 0 ? (winningTrades / totalTradesCount) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99.9 : 0;
  const avgWin = winningTrades > 0 ? grossProfit / winningTrades : 0;
  const avgLoss = losingTrades > 0 ? grossLoss / losingTrades : 0;
  const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? 99.9 : 0;
  const buyAndHoldPct = close[0] > 0 ? ((close[n - 1] - close[0]) / close[0]) * 100 : 0;

  let sortedMarkers: ChartMarker[] = [];
  if (includeMarkers && markers.length > 0) {
    const getMarkerPriority = (m: ChartMarker): number => {
      if (m.kind === 'liquidation') return 4;
      if (m.shape === 'arrowUp' || m.shape === 'arrowDown') return 3;
      if (m.kind === 'stopLoss' || m.kind === 'trailingStop' || m.kind === 'takeProfit') return 2;
      return 1; // signalExit
    };
    const markerByTime = new Map<number, ChartMarker>();
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const existing = markerByTime.get(m.time);
      if (!existing || getMarkerPriority(m) >= getMarkerPriority(existing)) {
        markerByTime.set(m.time, m);
      }
    }
    sortedMarkers = Array.from(markerByTime.values()).sort((a, b) => a.time - b.time);
  }

  const reversedTrades = trades.reverse();
  const cappedTrades =
    Number.isFinite(maxTrades) && reversedTrades.length > maxTrades
      ? reversedTrades.slice(0, maxTrades)
      : reversedTrades;

  return {
    strategyName,
    metrics: {
      netProfit,
      netProfitPct,
      finalEquity: equity,
      totalTrades: totalTradesCount,
      winningTrades,
      losingTrades,
      winRate,
      profitFactor,
      grossProfit,
      grossLoss,
      maxDrawdown,
      maxDrawdownPct,
      avgWin,
      avgLoss,
      payoffRatio,
      buyAndHoldPct,
      liquidationCount,
      totalLiquidatedLoss,
    },
    trades: cappedTrades,
    equityCurve: downsampleEquityCurve(
      times,
      rawEquity,
      2000,
      liquidationTimeSet.size > 0 ? liquidationTimeSet : undefined
    ),
    plots,
    markers: sortedMarkers,
    liquidations,
    liveRiskLevels,
  };
}

function toBoolArray(val: EvalValue, n: number): BoolSeries {
  if (val.kind === 'bool') return val.data;
  const out = new Uint8Array(n);
  if (val.kind === 'series') {
    for (let i = 0; i < n; i++) {
      const x = val.data[i];
      out[i] = x === x && x !== 0 ? 1 : 0;
    }
  } else if (val.kind === 'scalar' && val.value !== 0) {
    out.fill(1);
  }
  return out;
}

function toFloatSeries(val: EvalValue, n: number): Float64Array {
  if (val.kind === 'series') return val.data;
  const out = new Float64Array(n);
  if (val.kind === 'scalar') {
    out.fill(val.value);
    return out;
  }
  if (val.kind === 'bool') {
    for (let i = 0; i < n; i++) out[i] = val.data[i];
    return out;
  }
  out.fill(NaN);
  return out;
}

function buildBasePineEnv(
  times: Float64Array,
  open: Float64Array,
  high: Float64Array,
  low: Float64Array,
  close: Float64Array,
  volume: Float64Array,
  hl2: Float64Array,
  hlc3: Float64Array,
  ohlc4: Float64Array
): { env: Map<string, EvalValue> } {
  const n = close.length;
  const barIndex = new Float64Array(n);
  const timeMs = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    barIndex[i] = i;
    timeMs[i] = times[i] * 1000;
  }
  const trSeries = calcTrueRange(high, low, close, true);
  const vwapSeries = calcVWAP(times, high, low, close, volume);
  const obvSeries = calcOBV(close, volume);

  const env = new Map<string, EvalValue>([
    ['__times', { kind: 'series', data: times }],
    ['time', { kind: 'series', data: timeMs }],
    ['bar_index', { kind: 'series', data: barIndex }],
    ['open', { kind: 'series', data: open }],
    ['high', { kind: 'series', data: high }],
    ['low', { kind: 'series', data: low }],
    ['close', { kind: 'series', data: close }],
    ['volume', { kind: 'series', data: volume }],
    ['hl2', { kind: 'series', data: hl2 }],
    ['hlc3', { kind: 'series', data: hlc3 }],
    ['ohlc4', { kind: 'series', data: ohlc4 }],
    ['tr', { kind: 'series', data: trSeries }],
    ['ta.tr', { kind: 'series', data: trSeries }],
    ['vwap', { kind: 'series', data: vwapSeries }],
    ['ta.vwap', { kind: 'series', data: vwapSeries }],
    ['obv', { kind: 'series', data: obvSeries }],
    ['ta.obv', { kind: 'series', data: obvSeries }],
  ]);
  return { env };
}

interface PreparedPineLine {
  lineNumber: number;
  indent: number;
  text: string;
}

interface PreparedPineScript {
  version: PineScriptVersion;
  lines: PreparedPineLine[];
  functions: Map<string, ParsedPineFunctionDef>;
  imports: { path: string; alias: string; resolved: boolean }[];
  missingImports: string[];
}

export function detectPineVersion(script: string): PineScriptVersion {
  const m = script.match(/\/\/@version\s*=\s*([2-6])/);
  if (m) {
    const v = Number(m[1]);
    if (v >= 2 && v <= 6) return v as PineScriptVersion;
  }
  if (/\bstudy\s*\(/.test(script)) return 4;
  return 5;
}

export function detectPineKind(script: string): PineScriptKind {
  if (/\bstrategy\s*\(/.test(script) || /\bstrategy\.(entry|order|close)\s*\(/.test(script)) {
    return 'strategy';
  }
  return 'indicator';
}

function countOpenDelimiters(text: string): number {
  let depth = 0;
  let inStr: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
  }
  return depth;
}

function joinMultilineStatements(rawLines: string[]): PreparedPineLine[] {
  const out: PreparedPineLine[] = [];
  let i = 0;
  while (i < rawLines.length) {
    const startLineNumber = i + 1;
    const noComment = stripComment(rawLines[i]);
    if (!noComment.trim()) {
      i++;
      continue;
    }
    const indent = noComment.length - noComment.trimStart().length;
    let combined = noComment.trim();
    let depth = countOpenDelimiters(combined);

    while (
      i + 1 < rawLines.length &&
      (depth > 0 || /(?:,|\?|\band|\bor|\+|-|\*|\/)$/.test(combined))
    ) {
      i++;
      const nextNoComment = stripComment(rawLines[i]).trim();
      if (!nextNoComment) continue;
      combined = `${combined} ${nextNoComment}`;
      depth += countOpenDelimiters(nextNoComment);
    }

    out.push({ lineNumber: startLineNumber, indent, text: combined });
    i++;
  }
  return out;
}

function preparePineScript(script: string): PreparedPineScript {
  const version = detectPineVersion(script);
  const { functions: userFuncs, remainingLines } = extractPineFunctions(script, false);
  const lines = joinMultilineStatements(remainingLines);
  const functions = new Map<string, ParsedPineFunctionDef>(userFuncs);
  const imports: { path: string; alias: string; resolved: boolean }[] = [];
  const missingImports: string[] = [];

  for (const line of lines) {
    const impMatch = line.text.match(/^import\s+([^\s]+)(?:\s+as\s+([a-zA-Z_][a-zA-Z0-9_]*))?$/);
    if (!impMatch) continue;
    const rawPath = impMatch[1].trim();
    const pathParts = rawPath.split('/');
    const fallbackAlias = pathParts.length >= 2 ? pathParts[1] : pathParts[0];
    const alias = (impMatch[2] || fallbackAlias).trim();
    const lib = resolveRuntimePineLibrary(rawPath);
    if (!lib) {
      imports.push({ path: rawPath, alias, resolved: false });
      missingImports.push(rawPath);
      continue;
    }
    imports.push({ path: rawPath, alias, resolved: true });
    for (const [fnName, fnDef] of lib.functions.entries()) {
      functions.set(`${alias}.${fnName}`, fnDef);
    }
  }

  return { version, lines, functions, imports, missingImports };
}

function parseStrategyAction(
  stmt: string,
  condition: BoolSeries,
  actions: StrategyAction[],
  lineNumber: number,
  env?: Map<string, EvalValue>,
  n?: number,
  funcs?: Map<string, ParsedPineFunctionDef>
) {
  if (/^strategy\.(entry|order)\s*\(/.test(stmt)) {
    const isShort = /strategy\.short/.test(stmt);
    const labelMatch = stmt.match(/\(\s*["']([^"']+)["']/);
    let effectiveCond = condition;
    // Support inline Pine v2-v4 `when = cond` parameter inside strategy.entry(...)
    const parenIdx = stmt.indexOf('(');
    if (parenIdx >= 0 && stmt.endsWith(')') && env && n) {
      const inner = stmt.slice(parenIdx + 1, -1);
      const args = splitTopLevelArgs(inner);
      for (const a of args) {
        const whenMatch = a.match(/^when\s*=\s*(.+)$/);
        if (whenMatch) {
          const whenVal = new ExprEvaluator(whenMatch[1].trim(), env, n, funcs).parse();
          const whenBool = toBoolArray(whenVal, n);
          const combined = new Uint8Array(n);
          const hasOuter = condition.some((v) => v === 1);
          for (let i = 0; i < n; i++) {
            combined[i] = hasOuter ? condition[i] & whenBool[i] : whenBool[i];
          }
          effectiveCond = combined;
        }
      }
    }
    actions.push({
      type: isShort ? 'entry_short' : 'entry_long',
      condition: effectiveCond,
      label: labelMatch?.[1] ?? (isShort ? 'Short' : 'Long'),
    });
    return;
  }

  if (/^strategy\.close_all\s*\(/.test(stmt)) {
    actions.push({ type: 'close_all', condition, label: 'Close All' });
    return;
  }

  if (/^strategy\.close\s*\(/.test(stmt)) {
    let effectiveCond = condition;
    const parenIdx = stmt.indexOf('(');
    if (parenIdx >= 0 && stmt.endsWith(')') && env && n) {
      const args = splitTopLevelArgs(stmt.slice(parenIdx + 1, -1));
      for (const a of args) {
        const whenMatch = a.match(/^when\s*=\s*(.+)$/);
        if (whenMatch) {
          const whenVal = new ExprEvaluator(whenMatch[1].trim(), env, n, funcs).parse();
          effectiveCond = toBoolArray(whenVal, n);
        }
      }
    }
    actions.push({ type: 'close', condition: effectiveCond, label: 'Close' });
    return;
  }

  if (/^strategy\.(exit|cancel|cancel_all|risk\.)/.test(stmt)) {
    return;
  }

  throw new Error(`خط ${lineNumber}: دستور استراتژی ناشناخته: "${stmt}"`);
}

// ---------------- Live Pine Script v5 Indicator Evaluator ----------------

export interface PineIndicatorSeriesOutput {
  key: string;
  label: string;
  color: string;
  seriesType: 'line' | 'histogram' | 'dots';
  lineWidth?: 1 | 2 | 3 | 4;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  values: Float64Array;
  barColors?: (string | undefined)[];
}

export interface PineIndicatorEvalOutput {
  title: string | null;
  isOverlay: boolean | null;
  series: PineIndicatorSeriesOutput[];
  referenceLines: { value: number; color: string; label?: string }[];
  error?: string;
}

function resolveColorLiteral(expr: string): string | null {
  const trimmed = expr.trim();
  if (COLOR_MAP[trimmed]) return COLOR_MAP[trimmed];
  if (/^["']#[0-9a-fA-F]{3,8}["']$/.test(trimmed)) return trimmed.slice(1, -1);
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  const colorNewMatch = trimmed.match(/^color\.new\s*\(\s*([^,)]+)/);
  if (colorNewMatch) {
    return resolveColorLiteral(colorNewMatch[1]);
  }
  return null;
}

/**
 * Evaluates a Pine Script v5 indicator snippet in real time against chart candles,
 * returning plot series (line / histogram / dots), optional per-bar ternary colors,
 * and hline reference levels without running portfolio trade simulation.
 */
export function evaluatePineIndicatorScript(
  script: string,
  candles: Candle[]
): PineIndicatorEvalOutput {
  const n = candles.length;
  if (n === 0) {
    return { title: null, isOverlay: null, series: [], referenceLines: [] };
  }

  const times = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);
  const hl2 = new Float64Array(n);
  const hlc3 = new Float64Array(n);
  const ohlc4 = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    times[i] = c.time;
    open[i] = c.open;
    high[i] = c.high;
    low[i] = c.low;
    close[i] = c.close;
    volume[i] = Number.isFinite(c.volume) ? c.volume : 0;
    hl2[i] = (c.high + c.low) * 0.5;
    hlc3[i] = (c.high + c.low + c.close) / 3;
    ohlc4[i] = (c.open + c.high + c.low + c.close) * 0.25;
  }

  const { env } = buildBasePineEnv(times, open, high, low, close, volume, hl2, hlc3, ohlc4);

  let title: string | null = null;
  let isOverlay: boolean | null = null;
  const series: PineIndicatorSeriesOutput[] = [];
  const referenceLines: { value: number; color: string; label?: string }[] = [];

  try {
    const prepared = preparePineScript(script);
    if (prepared.missingImports.length > 0) {
      throw new Error(
        `کتابخانه پاین‌اسکریپت یافت نشد: "${prepared.missingImports[0]}". لطفاً آن را در بخش کتابخانه‌های پنل ادمین اضافه کنید.`
      );
    }
    const funcs = prepared.functions;

    for (let idx = 0; idx < prepared.lines.length; idx++) {
      const { lineNumber, text: trimmed } = prepared.lines[idx];
      if (!trimmed) continue;

      if (/^(indicator|strategy|study|library)\s*\(/.test(trimmed)) {
        const titleMatch = trimmed.match(/\(\s*(?:title\s*=\s*)?["']([^"']+)["']/);
        if (titleMatch) title = titleMatch[1];
        const overlayMatch = trimmed.match(/overlay\s*=\s*(true|false)/);
        if (overlayMatch) isOverlay = overlayMatch[1] === 'true';
        continue;
      }

      if (/^import\s+/.test(trimmed)) {
        continue;
      }

      const hlineMatch = trimmed.match(/^hline\s*\((.*)\)$/);
      if (hlineMatch) {
        const argParts = splitTopLevelArgs(hlineMatch[1]);
        if (argParts.length > 0) {
          const valExpr = argParts[0].replace(/^price\s*=\s*/, '');
          const ev = new ExprEvaluator(valExpr, env, n, funcs).parse();
          const numVal = ev.kind === 'scalar' ? ev.value : NaN;
          if (Number.isFinite(numVal)) {
            let color = 'rgba(148, 163, 184, 0.4)';
            let label: string | undefined;
            for (let p = 1; p < argParts.length; p++) {
              const part = argParts[p];
              const titleNamed = part.match(/^title\s*=\s*["']([^"']+)["']$/);
              if (titleNamed) {
                label = titleNamed[1];
                continue;
              }
              const plainStr = part.match(/^["']([^"']+)["']$/);
              if (plainStr && p === 1) {
                label = plainStr[1];
                continue;
              }
              const colorNamed = part.match(/^color\s*=\s*(.+)$/);
              if (colorNamed) {
                const resolved = resolveColorLiteral(colorNamed[1]);
                if (resolved) color = resolved;
              }
            }
            referenceLines.push({ value: numVal, color, label });
          }
        }
        continue;
      }

      const plotMatch = trimmed.match(/^plot\s*\((.*)\)$/);
      if (plotMatch) {
        const argParts = splitTopLevelArgs(plotMatch[1]);
        if (argParts.length > 0) {
          const seriesExpr = argParts[0].replace(/^series\s*=\s*/, '');
          const evaluated = new ExprEvaluator(seriesExpr, env, n, funcs).parse();
          let seriesData: Float64Array | null = null;
          if (evaluated.kind === 'series') {
            seriesData = evaluated.data;
          } else if (evaluated.kind === 'scalar') {
            seriesData = new Float64Array(n).fill(evaluated.value);
          } else if (evaluated.kind === 'bool') {
            seriesData = new Float64Array(n);
            for (let k = 0; k < n; k++) seriesData[k] = evaluated.data[k];
          }

          if (seriesData) {
            let label = `Line ${series.length + 1}`;
            let color = '#3B82F6';
            let lineWidth: 1 | 2 | 3 | 4 = 2;
            let seriesType: 'line' | 'histogram' | 'dots' = 'line';
            let lineStyle: 'solid' | 'dashed' | 'dotted' | undefined;
            let barColors: (string | undefined)[] | undefined;

            for (let p = 1; p < argParts.length; p++) {
              const part = argParts[p];
              const titleNamed = part.match(/^title\s*=\s*["']([^"']+)["']$/);
              if (titleNamed) {
                label = titleNamed[1];
                continue;
              }
              const plainStr = part.match(/^["']([^"']+)["']$/);
              if (plainStr && p === 1) {
                label = plainStr[1];
                continue;
              }
              const lwNamed = part.match(/^linewidth\s*=\s*(\d+)$/);
              if (lwNamed) {
                const w = Number(lwNamed[1]);
                if (w >= 1 && w <= 4) lineWidth = w as 1 | 2 | 3 | 4;
                continue;
              }
              const styleNamed = part.match(/^style\s*=\s*(.+)$/);
              if (styleNamed) {
                const sv = styleNamed[1].trim();
                if (sv.includes('histogram') || sv.includes('columns')) seriesType = 'histogram';
                else if (sv.includes('circles') || sv.includes('cross')) seriesType = 'dots';
                else if (sv.includes('dashed')) lineStyle = 'dashed';
                else if (sv.includes('dotted')) lineStyle = 'dotted';
                continue;
              }
              const colorNamed = part.match(/^color\s*=\s*(.+)$/);
              if (colorNamed) {
                const cExpr = colorNamed[1].trim();
                const direct = resolveColorLiteral(cExpr);
                if (direct) {
                  color = direct;
                } else {
                  const ternMatch = cExpr.match(/^(.+?)\s*\?\s*([^:]+?)\s*:\s*(.+)$/);
                  if (ternMatch) {
                    const colA = resolveColorLiteral(ternMatch[2]);
                    const colB = resolveColorLiteral(ternMatch[3]);
                    if (colA && colB) {
                      const condVal = new ExprEvaluator(ternMatch[1].trim(), env, n, funcs).parse();
                      const condBool = toBoolArray(condVal, n);
                      barColors = new Array(n);
                      for (let k = 0; k < n; k++) {
                        barColors[k] = condBool[k] ? colA : colB;
                      }
                      color = colA;
                    }
                  } else {
                    const innerColor = cExpr.match(/color\.[a-z]+/);
                    if (innerColor && COLOR_MAP[innerColor[0]]) color = COLOR_MAP[innerColor[0]];
                  }
                }
              }
            }

            series.push({
              key: `pine_plot_${series.length}`,
              label,
              color,
              seriesType,
              lineWidth,
              lineStyle,
              values: seriesData,
              barColors,
            });
          }
        }
        continue;
      }

      const ifMatch = trimmed.match(/^(?:else\s+)?if\s+(.+)$/);
      if (ifMatch) {
        const rest = ifMatch[1].trim();
        const inlineStratIdx = rest.indexOf('strategy.');
        const condStr = inlineStratIdx > 0 ? rest.slice(0, inlineStratIdx).trim() : rest;
        new ExprEvaluator(condStr, env, n, funcs).parse();
        continue;
      }

      if (/^else\b/.test(trimmed)) {
        continue;
      }

      if (
        /^(fill|bgcolor|barcolor|plotshape|plotchar|plotbar|plotcandle|alert|alertcondition|label\.|line\.|box\.|table\.|log\.|runtime\.|strategy\.)/.test(
          trimmed
        )
      ) {
        continue;
      }

      const tupleMatch = trimmed.match(/^\[([^\]]+)\]\s*=\s*(.+)$/);
      if (tupleMatch) {
        const vars = tupleMatch[1].split(',').map((v) => v.trim());
        const exprVal = new ExprEvaluator(tupleMatch[2].trim(), env, n, funcs).parse();
        if (exprVal.kind !== 'tuple') {
          throw new Error(`خط ${lineNumber}: خروجی عبارت چندمقداری (Tuple) نیست`);
        }
        vars.forEach((varName, vi) => {
          if (varName && varName !== '_' && exprVal.items[vi]) {
            env.set(varName, { kind: 'series', data: exprVal.items[vi] });
          }
        });
        continue;
      }

      const assignMatch = trimmed.match(
        /^(?:(?:export|varip|var|const|simple|series|int|float|bool|string|color)\s+)*([a-zA-Z_][a-zA-Z0-9_]*)\s*:?=\s*(.+)$/
      );
      if (assignMatch) {
        const varName = assignMatch[1];
        const exprStr = assignMatch[2].trim();
        const val = new ExprEvaluator(exprStr, env, n, funcs).parse();
        env.set(varName, val);
        continue;
      }

      throw new Error(`خط ${lineNumber}: دستور ناشناخته: "${trimmed.slice(0, 48)}"`);
    }
  } catch (err) {
    return {
      title,
      isOverlay,
      series: [],
      referenceLines: [],
      error: err instanceof Error ? err.message : 'خطا در اجرای کد Pine Script',
    };
  }

  return { title, isOverlay, series, referenceLines };
}

// ---------------- Admin Pine Script Validator & Live Tester ----------------

export interface PineValidationReport {
  ok: boolean;
  version: PineScriptVersion;
  kind: PineScriptKind;
  title: string | null;
  imports: { path: string; alias: string; resolved: boolean }[];
  missingImports: string[];
  plotCount: number;
  totalTrades: number;
  winRate: number;
  netProfitPct: number;
  summary: string;
  error: string | null;
}

function generateSyntheticTestCandles(count = 400): Candle[] {
  const out: Candle[] = [];
  const startSec = Math.floor(Date.now() / 1000) - count * 3600;
  let price = 2500;
  for (let i = 0; i < count; i++) {
    // Deterministic multi-wave price movement so trend, breakout, and mean-reversion strategies all fire signals
    const wave =
      Math.sin(i * 0.08) * 35 +
      Math.cos(i * 0.23) * 18 +
      Math.sin(i * 0.025) * 90;
    const target = 2500 + wave + (i % 17 === 0 ? 22 : i % 19 === 0 ? -24 : 0);
    const open = price;
    const close = Math.max(100, target);
    const high = Math.max(open, close) + 12 + (i % 7) * 3;
    const low = Math.max(50, Math.min(open, close) - 12 - (i % 5) * 3);
    const volume = 1200 + ((i * 197) % 1800) + (i % 11 === 0 ? 2600 : 0);
    out.push({
      time: startSec + i * 3600,
      open,
      high,
      low,
      close,
      volume,
    });
    price = close;
  }
  return out;
}

const VALIDATION_SETTINGS: BacktestSettings = {
  initialCapital: 10000,
  commissionPct: 0.05,
  positionSizePct: 100,
  allowShort: true,
  stopLossEnabled: false,
  stopLossPct: 0,
  takeProfitEnabled: false,
  takeProfitPct: 0,
};

export function validatePineScript(
  script: string,
  candles?: Candle[]
): PineValidationReport {
  const testCandles = candles && candles.length >= 60 ? candles : generateSyntheticTestCandles(420);
  const prepared = preparePineScript(script);
  const kind = detectPineKind(script);

  if (prepared.missingImports.length > 0) {
    return {
      ok: false,
      version: prepared.version,
      kind,
      title: null,
      imports: prepared.imports,
      missingImports: prepared.missingImports,
      plotCount: 0,
      totalTrades: 0,
      winRate: 0,
      netProfitPct: 0,
      summary: `کتابخانه ناموجود: ${prepared.missingImports.join(', ')}`,
      error: `کتابخانه پاین‌اسکریپت "${prepared.missingImports[0]}" پیدا نشد. آن را در تب «کتابخانه‌ها» اضافه و فعال کنید.`,
    };
  }

  if (kind === 'strategy') {
    const res = runPineBacktest(script, testCandles, VALIDATION_SETTINGS, {
      includePlots: true,
      includeMarkers: false,
    });
    if (res.error) {
      return {
        ok: false,
        version: prepared.version,
        kind,
        title: res.strategyName || null,
        imports: prepared.imports,
        missingImports: [],
        plotCount: 0,
        totalTrades: 0,
        winRate: 0,
        netProfitPct: 0,
        summary: 'دارای خطا در اجرا',
        error: res.error,
      };
    }
    const summary = `تأیید شد (v${prepared.version}) • ${res.metrics.totalTrades} معامله تستی • ${res.plots.length} خط چارت`;
    return {
      ok: true,
      version: prepared.version,
      kind,
      title: res.strategyName || null,
      imports: prepared.imports,
      missingImports: [],
      plotCount: res.plots.length,
      totalTrades: res.metrics.totalTrades,
      winRate: res.metrics.winRate,
      netProfitPct: res.metrics.netProfitPct,
      summary,
      error: null,
    };
  }

  const indRes = evaluatePineIndicatorScript(script, testCandles);
  if (indRes.error) {
    return {
      ok: false,
      version: prepared.version,
      kind,
      title: indRes.title,
      imports: prepared.imports,
      missingImports: [],
      plotCount: 0,
      totalTrades: 0,
      winRate: 0,
      netProfitPct: 0,
      summary: 'دارای خطا در اجرا',
      error: indRes.error,
    };
  }

  return {
    ok: true,
    version: prepared.version,
    kind,
    title: indRes.title,
    imports: prepared.imports,
    missingImports: [],
    plotCount: indRes.series.length,
    totalTrades: 0,
    winRate: 0,
    netProfitPct: 0,
    summary: `تأیید شد (v${prepared.version}) • ${indRes.series.length} سری رسم روی چارت`,
    error: null,
  };
}

