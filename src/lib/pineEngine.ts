import type {
  BacktestResult,
  BacktestSettings,
  Candle,
  ChartMarker,
  PlotLine,
  TradeRecord,
} from '../types/market';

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
};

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

    if ('+-*/><='.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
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

  constructor(expr: string, env: Map<string, EvalValue>, n: number) {
    this.tokens = tokenize(expr);
    this.env = env;
    this.n = n;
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
    while (this.peek().type === 'op' && (this.peek().value === '*' || this.peek().value === '/')) {
      const op = this.consume().value;
      const right = this.parseUnary();
      if (left.kind === 'scalar' && right.kind === 'scalar') {
        left = {
          kind: 'scalar',
          value: op === '*' ? left.value * right.value : right.value === 0 ? NaN : left.value / right.value,
        };
      } else {
        const l = this.toSeries(left);
        const r = this.toSeries(right);
        const out = new Float64Array(this.n);
        if (op === '*') {
          for (let i = 0; i < this.n; i++) out[i] = l[i] * r[i];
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

      if (name.startsWith('color.')) {
        return { kind: 'string', value: COLOR_MAP[name] ?? '#3B82F6' };
      }

      const found = this.env.get(name);
      if (!found) {
        throw new Error(`متغیر یا شناسه ناشناخته: "${name}"`);
      }
      return found;
    }

    throw new Error(`عبارت نامعتبر در "${tok.value || 'انتهای خط'}"`);
  }

  private evalFunction(
    name: string,
    args: EvalValue[],
    named: Record<string, EvalValue>
  ): EvalValue {
    if (name === 'input' || name === 'input.int' || name === 'input.float' || name === 'input.source') {
      const def = named.defval ?? args[0];
      if (!def) throw new Error(`مقدار پیش‌فرض در ${name} مشخص نشده است`);
      return def;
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

    if (name === 'math.abs' || name === 'abs') {
      const s = this.toSeries(args[0]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = Math.abs(s[i]);
      return { kind: 'series', data: out };
    }

    if (name === 'math.max' || name === 'max') {
      const a = this.toSeries(args[0]);
      const b = this.toSeries(args[1]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = a[i] >= b[i] ? a[i] : b[i];
      return { kind: 'series', data: out };
    }

    if (name === 'math.min' || name === 'min') {
      const a = this.toSeries(args[0]);
      const b = this.toSeries(args[1]);
      const out = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) out[i] = a[i] <= b[i] ? a[i] : b[i];
      return { kind: 'series', data: out };
    }

    if (name === 'color.new') {
      return args[0] ?? { kind: 'string', value: '#3B82F6' };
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
    },
    trades: [],
    equityCurve: [],
    plots: [],
    markers: [],
    error,
  };
}

/**
 * Downsamples equity curve to <= maxPoints while preserving start, end,
 * and local peaks/troughs so drawdown visual accuracy stays exact.
 */
function downsampleEquityCurve(
  times: Float64Array,
  values: Float64Array,
  maxPoints = 2000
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

    for (let i = start + 1; i < end; i++) {
      const v = values[i];
      if (v < minVal) {
        minVal = v;
        minIdx = i;
      }
      if (v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
    }

    const firstIdx = minIdx <= maxIdx ? minIdx : maxIdx;
    const secondIdx = minIdx <= maxIdx ? maxIdx : minIdx;

    if (times[firstIdx] > lastTime) {
      out.push({ time: times[firstIdx], value: Math.round(values[firstIdx] * 100) / 100 });
      lastTime = times[firstIdx];
    }
    if (secondIdx !== firstIdx && times[secondIdx] > lastTime) {
      out.push({ time: times[secondIdx], value: Math.round(values[secondIdx] * 100) / 100 });
      lastTime = times[secondIdx];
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

interface SeriesColumns {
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

  const env = new Map<string, EvalValue>([
    ['open', { kind: 'series', data: open }],
    ['high', { kind: 'series', data: high }],
    ['low', { kind: 'series', data: low }],
    ['close', { kind: 'series', data: close }],
    ['volume', { kind: 'series', data: volume }],
    ['hl2', { kind: 'series', data: hl2 }],
    ['hlc3', { kind: 'series', data: hlc3 }],
    ['ohlc4', { kind: 'series', data: ohlc4 }],
  ]);

  let strategyName = 'استراتژی سفارشی';
  const plots: PlotLine[] = [];
  const actions: StrategyAction[] = [];

  const rawLines = script.split(/\r?\n/);
  let activeCondition: BoolSeries | null = null;
  let activeIndent = 0;

  const avgPrice = priceSum / n;

  try {
    for (let idx = 0; idx < rawLines.length; idx++) {
      const lineNumber = idx + 1;
      const noComment = stripComment(rawLines[idx]);
      if (!noComment.trim()) continue;

      const indent = noComment.length - noComment.trimStart().length;
      const trimmed = noComment.trim();

      if (activeCondition && indent <= activeIndent) {
        activeCondition = null;
      }

      if (/^(strategy|indicator)\s*\(/.test(trimmed)) {
        const titleMatch = trimmed.match(/\(\s*["']([^"']+)["']/);
        if (titleMatch) strategyName = titleMatch[1];
        continue;
      }

      const plotMatch = trimmed.match(/^plot\s*\((.*)\)$/);
      if (plotMatch) {
        if (!includePlots) continue;
        const argParts = splitTopLevelArgs(plotMatch[1]);
        if (argParts.length > 0) {
          const seriesExpr = argParts[0].replace(/^series\s*=\s*/, '');
          const evaluated = new ExprEvaluator(seriesExpr, env, n).parse();
          let seriesData: Float64Array | null = null;
          if (evaluated.kind === 'series') {
            seriesData = evaluated.data;
          } else if (evaluated.kind === 'scalar') {
            seriesData = new Float64Array(n);
            seriesData.fill(evaluated.value);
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
                if (COLOR_MAP[cVal]) color = COLOR_MAP[cVal];
                else if (/^["']#[0-9a-fA-F]{3,8}["']$/.test(cVal)) color = cVal.slice(1, -1);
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

      if (/^(hline|fill|bgcolor|barcolor|plotshape|alertcondition)\s*\(/.test(trimmed)) {
        continue;
      }

      const ifMatch = trimmed.match(/^if\s+(.+)$/);
      if (ifMatch) {
        const rest = ifMatch[1].trim();
        const inlineStratIdx = rest.indexOf('strategy.');
        if (inlineStratIdx > 0) {
          const condStr = rest.slice(0, inlineStratIdx).trim();
          const actionStr = rest.slice(inlineStratIdx).trim();
          const condVal = new ExprEvaluator(condStr, env, n).parse();
          const condBool = toBoolArray(condVal, n);
          parseStrategyAction(actionStr, condBool, actions, lineNumber);
        } else {
          const condVal = new ExprEvaluator(rest, env, n).parse();
          activeCondition = toBoolArray(condVal, n);
          activeIndent = indent;
        }
        continue;
      }

      if (trimmed.startsWith('strategy.')) {
        const cond = activeCondition ?? new Uint8Array(n);
        parseStrategyAction(trimmed, cond, actions, lineNumber);
        continue;
      }

      const tupleMatch = trimmed.match(/^\[([^\]]+)\]\s*=\s*(.+)$/);
      if (tupleMatch) {
        const vars = tupleMatch[1].split(',').map((v) => v.trim());
        const exprVal = new ExprEvaluator(tupleMatch[2].trim(), env, n).parse();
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
        /^(?:(?:var|int|float|bool|series)\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*:?=\s*(.+)$/
      );
      if (assignMatch) {
        const varName = assignMatch[1];
        const exprStr = assignMatch[2].trim();
        const val = new ExprEvaluator(exprStr, env, n).parse();
        env.set(varName, val);
        continue;
      }

      throw new Error(`خط ${lineNumber}: دستور ناشناخته یا پشتیبانی‌نشده: "${trimmed.slice(0, 40)}"`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'خطا در تفسیر کد Pine Script';
    return emptyResult(strategyName, msg);
  }

  // ---------------- Bar-by-Bar Portfolio Simulation (4M+ bar tuned) ----------------

  const trades: TradeRecord[] = [];
  const markers: ChartMarker[] = [];
  const rawEquity = new Float64Array(n);

  let equity = settings.initialCapital;
  let peakEquity = settings.initialCapital;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  let totalTradesCount = 0;
  let winningTrades = 0;
  let losingTrades = 0;
  let grossProfit = 0;
  let grossLoss = 0;

  interface OpenPosition {
    direction: 'long' | 'short';
    entryPrice: number;
    entryTime: number;
    entryBar: number;
    quantity: number;
    entryCommission: number;
  }

  const portfolio: { position: OpenPosition | null } = { position: null };

  const commRate = Math.max(0, settings.commissionPct) / 100;
  const slRate = Math.max(0, settings.stopLossPct) / 100;
  const tpRate = Math.max(0, settings.takeProfitPct) / 100;
  const posSizeFraction = Math.min(1, Math.max(0.05, settings.positionSizePct / 100));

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
    const netPnl = grossPnl - totalCommission;
    const entryNotional = pos.entryPrice * pos.quantity;
    const pnlPct = entryNotional > 0 ? (netPnl / entryNotional) * 100 : 0;

    equity += netPnl;
    totalTradesCount++;

    if (netPnl >= 0) {
      grossProfit += netPnl;
      winningTrades++;
    } else {
      grossLoss += Math.abs(netPnl);
      losingTrades++;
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
    });

    if (includeMarkers && (reason === 'حد سود' || reason === 'حد ضرر')) {
      markers.push({
        time: exitTime,
        position: pos.direction === 'long' ? 'aboveBar' : 'belowBar',
        color: reason === 'حد سود' ? '#10B981' : '#F43F5E',
        shape: 'circle',
        text: reason === 'حد سود' ? 'TP' : 'SL',
      });
    }

    portfolio.position = null;
  };

  const openPosition = (direction: 'long' | 'short', price: number, time: number, barIdx: number) => {
    if (equity <= 0 || price <= 0) return;
    const capitalToUse = equity * posSizeFraction;
    const quantity = capitalToUse / price;
    const entryCommission = capitalToUse * commRate;

    portfolio.position = {
      direction,
      entryPrice: price,
      entryTime: time,
      entryBar: barIdx,
      quantity,
      entryCommission,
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

  const actionCount = actions.length;

  for (let i = 0; i < n; i++) {
    const barTime = times[i];
    const barHigh = high[i];
    const barLow = low[i];
    const barClose = close[i];

    // 1. Intrabar SL / TP
    const activePos = portfolio.position;
    if (activePos && i > activePos.entryBar) {
      if (activePos.direction === 'long') {
        if (slRate > 0) {
          const slPrice = activePos.entryPrice * (1 - slRate);
          if (barLow <= slPrice) {
            closePosition(slPrice, barTime, i, 'حد ضرر');
          } else if (tpRate > 0) {
            const tpPrice = activePos.entryPrice * (1 + tpRate);
            if (barHigh >= tpPrice) closePosition(tpPrice, barTime, i, 'حد سود');
          }
        } else if (tpRate > 0) {
          const tpPrice = activePos.entryPrice * (1 + tpRate);
          if (barHigh >= tpPrice) closePosition(tpPrice, barTime, i, 'حد سود');
        }
      } else {
        if (slRate > 0) {
          const slPrice = activePos.entryPrice * (1 + slRate);
          if (barHigh >= slPrice) {
            closePosition(slPrice, barTime, i, 'حد ضرر');
          } else if (tpRate > 0) {
            const tpPrice = activePos.entryPrice * (1 - tpRate);
            if (barLow <= tpPrice) closePosition(tpPrice, barTime, i, 'حد سود');
          }
        } else if (tpRate > 0) {
          const tpPrice = activePos.entryPrice * (1 - tpRate);
          if (barLow <= tpPrice) closePosition(tpPrice, barTime, i, 'حد سود');
        }
      }
    }

    // 2. Strategy signals
    for (let a = 0; a < actionCount; a++) {
      const act = actions[a];
      if (!act.condition[i]) continue;

      if (act.type === 'close' || act.type === 'close_all') {
        if (portfolio.position) {
          closePosition(barClose, barTime, i, 'سیگنال');
        }
      } else if (act.type === 'entry_long') {
        if (portfolio.position?.direction === 'short') {
          closePosition(barClose, barTime, i, 'سیگنال');
        }
        if (!portfolio.position) {
          openPosition('long', barClose, barTime, i);
        }
      } else if (act.type === 'entry_short') {
        if (portfolio.position?.direction === 'long') {
          closePosition(barClose, barTime, i, 'سیگنال');
        }
        if (settings.allowShort && !portfolio.position) {
          openPosition('short', barClose, barTime, i);
        }
      }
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

  if (portfolio.position) {
    closePosition(close[n - 1], times[n - 1], n - 1, 'بسته در پایان');
    rawEquity[n - 1] = equity;
  }

  const netProfit = equity - settings.initialCapital;
  const netProfitPct = settings.initialCapital > 0 ? (netProfit / settings.initialCapital) * 100 : 0;
  const winRate = totalTradesCount > 0 ? (winningTrades / totalTradesCount) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99.9 : 0;
  const avgWin = winningTrades > 0 ? grossProfit / winningTrades : 0;
  const avgLoss = losingTrades > 0 ? grossLoss / losingTrades : 0;
  const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? 99.9 : 0;
  const buyAndHoldPct = close[0] > 0 ? ((close[n - 1] - close[0]) / close[0]) * 100 : 0;

  let sortedMarkers: ChartMarker[] = [];
  if (includeMarkers && markers.length > 0) {
    const markerByTime = new Map<number, ChartMarker>();
    for (let i = 0; i < markers.length; i++) {
      markerByTime.set(markers[i].time, markers[i]);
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
    },
    trades: cappedTrades,
    equityCurve: downsampleEquityCurve(times, rawEquity, 2000),
    plots,
    markers: sortedMarkers,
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

function parseStrategyAction(
  stmt: string,
  condition: BoolSeries,
  actions: StrategyAction[],
  lineNumber: number
) {
  if (/^strategy\.entry\s*\(/.test(stmt)) {
    const isShort = /strategy\.short/.test(stmt);
    const labelMatch = stmt.match(/\(\s*["']([^"']+)["']/);
    actions.push({
      type: isShort ? 'entry_short' : 'entry_long',
      condition,
      label: labelMatch?.[1] ?? (isShort ? 'Short' : 'Long'),
    });
    return;
  }

  if (/^strategy\.close_all\s*\(/.test(stmt)) {
    actions.push({ type: 'close_all', condition, label: 'Close All' });
    return;
  }

  if (/^strategy\.close\s*\(/.test(stmt)) {
    actions.push({ type: 'close', condition, label: 'Close' });
    return;
  }

  if (/^strategy\.exit\s*\(/.test(stmt)) {
    return;
  }

  throw new Error(`خط ${lineNumber}: دستور استراتژی ناشناخته: "${stmt}"`);
}
