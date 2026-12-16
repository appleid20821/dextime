export type PineDictCategory =
  | 'ta'
  | 'strategy'
  | 'input'
  | 'plot'
  | 'math'
  | 'color'
  | 'series'
  | 'keyword'
  | 'variable';

export interface PineDictEntry {
  label: string;
  insertText: string;
  signature: string;
  category: PineDictCategory;
  descriptionFa: string;
  isFunction?: boolean;
}

export interface PineCompletionResult {
  prefix: string;
  replaceStart: number;
  replaceEnd: number;
  items: PineDictEntry[];
}

export interface PineDiagnostic {
  line: number; // 1-based
  startCol: number; // 0-based inclusive
  endCol: number; // 0-based exclusive
  token: string;
  message: string;
  suggestion?: string;
  severity: 'error' | 'warning';
}

export const PINE_DICTIONARY: PineDictEntry[] = [
  // --- Technical Analysis (ta.*) ---
  { label: 'ta.ema', insertText: 'ta.ema(', signature: 'ta.ema(source, length)', category: 'ta', descriptionFa: 'میانگین متحرک نمایی (EMA)', isFunction: true },
  { label: 'ta.sma', insertText: 'ta.sma(', signature: 'ta.sma(source, length)', category: 'ta', descriptionFa: 'میانگین متحرک ساده (SMA)', isFunction: true },
  { label: 'ta.rma', insertText: 'ta.rma(', signature: 'ta.rma(source, length)', category: 'ta', descriptionFa: 'میانگین متحرک وایلدر (RMA)', isFunction: true },
  { label: 'ta.wma', insertText: 'ta.wma(', signature: 'ta.wma(source, length)', category: 'ta', descriptionFa: 'میانگین متحرک وزنی (WMA)', isFunction: true },
  { label: 'ta.hma', insertText: 'ta.hma(', signature: 'ta.hma(source, length)', category: 'ta', descriptionFa: 'میانگین متحرک هال (HMA)', isFunction: true },
  { label: 'ta.vwma', insertText: 'ta.vwma(', signature: 'ta.vwma(source, length)', category: 'ta', descriptionFa: 'میانگین متحرک وزنی بر اساس حجم', isFunction: true },
  { label: 'ta.swma', insertText: 'ta.swma(', signature: 'ta.swma(source)', category: 'ta', descriptionFa: 'میانگین متحرک متقارن (SWMA)', isFunction: true },
  { label: 'ta.alma', insertText: 'ta.alma(', signature: 'ta.alma(source, length, offset, sigma)', category: 'ta', descriptionFa: 'میانگین متحرک آرنو لگوکس (ALMA)', isFunction: true },
  { label: 'ta.vwap', insertText: 'ta.vwap(', signature: 'ta.vwap(source)', category: 'ta', descriptionFa: 'میانگین قیمت وزنی حجم (VWAP)', isFunction: true },
  { label: 'ta.rsi', insertText: 'ta.rsi(', signature: 'ta.rsi(source, length)', category: 'ta', descriptionFa: 'شاخص قدرت نسبی (RSI)', isFunction: true },
  { label: 'ta.macd', insertText: 'ta.macd(', signature: '[macdLine, signalLine, hist] = ta.macd(source, fast, slow, signal)', category: 'ta', descriptionFa: 'اندیکاتور مکدی (MACD)', isFunction: true },
  { label: 'ta.bb', insertText: 'ta.bb(', signature: '[middle, upper, lower] = ta.bb(source, length, mult)', category: 'ta', descriptionFa: 'باندهای بولینگر (Bollinger Bands)', isFunction: true },
  { label: 'ta.bbw', insertText: 'ta.bbw(', signature: 'ta.bbw(source, length, mult)', category: 'ta', descriptionFa: 'پهنای باند بولینگر (BBW)', isFunction: true },
  { label: 'ta.kc', insertText: 'ta.kc(', signature: '[middle, upper, lower] = ta.kc(source, length, mult)', category: 'ta', descriptionFa: 'کانال کلتنر (Keltner Channel)', isFunction: true },
  { label: 'ta.kcw', insertText: 'ta.kcw(', signature: 'ta.kcw(source, length, mult)', category: 'ta', descriptionFa: 'پهنای کانال کلتنر', isFunction: true },
  { label: 'ta.atr', insertText: 'ta.atr(', signature: 'ta.atr(length)', category: 'ta', descriptionFa: 'میانگین دامنه واقعی نوسان (ATR)', isFunction: true },
  { label: 'ta.tr', insertText: 'ta.tr(', signature: 'ta.tr(handle_na)', category: 'ta', descriptionFa: 'دامنه واقعی کندل (True Range)', isFunction: true },
  { label: 'ta.supertrend', insertText: 'ta.supertrend(', signature: '[supertrend, direction] = ta.supertrend(factor, atrPeriod)', category: 'ta', descriptionFa: 'اندیکاتور سوپرترند (SuperTrend)', isFunction: true },
  { label: 'ta.sar', insertText: 'ta.sar(', signature: 'ta.sar(start, inc, max)', category: 'ta', descriptionFa: 'پارابولیک سار (Parabolic SAR)', isFunction: true },
  { label: 'ta.stoch', insertText: 'ta.stoch(', signature: 'ta.stoch(close, high, low, length)', category: 'ta', descriptionFa: 'اسیلاتور استوکاستیک', isFunction: true },
  { label: 'ta.cci', insertText: 'ta.cci(', signature: 'ta.cci(source, length)', category: 'ta', descriptionFa: 'شاخص کانال کالا (CCI)', isFunction: true },
  { label: 'ta.wpr', insertText: 'ta.wpr(', signature: 'ta.wpr(length)', category: 'ta', descriptionFa: 'درصد ویلیامز (Williams %R)', isFunction: true },
  { label: 'ta.dmi', insertText: 'ta.dmi(', signature: '[diPlus, diMinus, adx] = ta.dmi(diLength, adxSmoothing)', category: 'ta', descriptionFa: 'شاخص جهت‌دار و ADX', isFunction: true },
  { label: 'ta.mfi', insertText: 'ta.mfi(', signature: 'ta.mfi(source, length)', category: 'ta', descriptionFa: 'شاخص جریان پول (MFI)', isFunction: true },
  { label: 'ta.cmf', insertText: 'ta.cmf(', signature: 'ta.cmf(length)', category: 'ta', descriptionFa: 'جریان پول چایکین (CMF)', isFunction: true },
  { label: 'ta.obv', insertText: 'ta.obv', signature: 'ta.obv', category: 'ta', descriptionFa: 'حجم تعادلی (On-Balance Volume)' },
  { label: 'ta.cmo', insertText: 'ta.cmo(', signature: 'ta.cmo(source, length)', category: 'ta', descriptionFa: 'اسیلاتور مومنتوم چنده (CMO)', isFunction: true },
  { label: 'ta.tsi', insertText: 'ta.tsi(', signature: 'ta.tsi(source, short_length, long_length)', category: 'ta', descriptionFa: 'شاخص قدرت واقعی (TSI)', isFunction: true },
  { label: 'ta.crossover', insertText: 'ta.crossover(', signature: 'ta.crossover(source1, source2)', category: 'ta', descriptionFa: 'تقاطع صعودی سری اول از روی دوم', isFunction: true },
  { label: 'ta.crossunder', insertText: 'ta.crossunder(', signature: 'ta.crossunder(source1, source2)', category: 'ta', descriptionFa: 'تقاطع نزولی سری اول به زیر دوم', isFunction: true },
  { label: 'ta.cross', insertText: 'ta.cross(', signature: 'ta.cross(source1, source2)', category: 'ta', descriptionFa: 'تقاطع در هر دو جهت', isFunction: true },
  { label: 'ta.highest', insertText: 'ta.highest(', signature: 'ta.highest(source, length)', category: 'ta', descriptionFa: 'بالاترین مقدار در N کندل اخیر', isFunction: true },
  { label: 'ta.lowest', insertText: 'ta.lowest(', signature: 'ta.lowest(source, length)', category: 'ta', descriptionFa: 'پایین‌ترین مقدار در N کندل اخیر', isFunction: true },
  { label: 'ta.highestbars', insertText: 'ta.highestbars(', signature: 'ta.highestbars(source, length)', category: 'ta', descriptionFa: 'فاصله کندل بالاترین مقدار', isFunction: true },
  { label: 'ta.lowestbars', insertText: 'ta.lowestbars(', signature: 'ta.lowestbars(source, length)', category: 'ta', descriptionFa: 'فاصله کندل پایین‌ترین مقدار', isFunction: true },
  { label: 'ta.pivothigh', insertText: 'ta.pivothigh(', signature: 'ta.pivothigh(source, leftbars, rightbars)', category: 'ta', descriptionFa: 'تشخیص پیوت سقف (Pivot High)', isFunction: true },
  { label: 'ta.pivotlow', insertText: 'ta.pivotlow(', signature: 'ta.pivotlow(source, leftbars, rightbars)', category: 'ta', descriptionFa: 'تشخیص پیوت کف (Pivot Low)', isFunction: true },
  { label: 'ta.pivots', insertText: 'ta.pivots(', signature: 'ta.pivots(length)', category: 'ta', descriptionFa: 'سطوح پیوت کلاسیک', isFunction: true },
  { label: 'ta.stdev', insertText: 'ta.stdev(', signature: 'ta.stdev(source, length)', category: 'ta', descriptionFa: 'انحراف معیار (Standard Deviation)', isFunction: true },
  { label: 'ta.variance', insertText: 'ta.variance(', signature: 'ta.variance(source, length)', category: 'ta', descriptionFa: 'واریانس آماری', isFunction: true },
  { label: 'ta.dev', insertText: 'ta.dev(', signature: 'ta.dev(source, length)', category: 'ta', descriptionFa: 'میانگین انحراف مطلق', isFunction: true },
  { label: 'ta.change', insertText: 'ta.change(', signature: 'ta.change(source, length)', category: 'ta', descriptionFa: 'تغییر نسبت به N کندل قبل', isFunction: true },
  { label: 'ta.mom', insertText: 'ta.mom(', signature: 'ta.mom(source, length)', category: 'ta', descriptionFa: 'مومنتوم قیمت', isFunction: true },
  { label: 'ta.roc', insertText: 'ta.roc(', signature: 'ta.roc(source, length)', category: 'ta', descriptionFa: 'نرخ تغییر درصدی (ROC)', isFunction: true },
  { label: 'ta.cum', insertText: 'ta.cum(', signature: 'ta.cum(source)', category: 'ta', descriptionFa: 'مجموع تجمعی سری', isFunction: true },
  { label: 'ta.rising', insertText: 'ta.rising(', signature: 'ta.rising(source, length)', category: 'ta', descriptionFa: 'صعودی بودن متوالی در N کندل', isFunction: true },
  { label: 'ta.falling', insertText: 'ta.falling(', signature: 'ta.falling(source, length)', category: 'ta', descriptionFa: 'نزولی بودن متوالی در N کندل', isFunction: true },
  { label: 'ta.barssince', insertText: 'ta.barssince(', signature: 'ta.barssince(condition)', category: 'ta', descriptionFa: 'تعداد کندل گذشته از آخرین شرط', isFunction: true },
  { label: 'ta.valuewhen', insertText: 'ta.valuewhen(', signature: 'ta.valuewhen(condition, source, occurrence)', category: 'ta', descriptionFa: 'مقدار سری هنگام برقراری شرط', isFunction: true },
  { label: 'ta.linreg', insertText: 'ta.linreg(', signature: 'ta.linreg(source, length, offset)', category: 'ta', descriptionFa: 'رگرسیون خطی (Linear Regression)', isFunction: true },

  // --- Strategy (strategy.*) ---
  { label: 'strategy', insertText: 'strategy("My Strategy", overlay=true)', signature: 'strategy(title, overlay=true)', category: 'strategy', descriptionFa: 'تعریف هدر استراتژی معاملاتی', isFunction: true },
  { label: 'strategy.entry', insertText: 'strategy.entry("Long", strategy.long)', signature: 'strategy.entry(id, direction, when=...)', category: 'strategy', descriptionFa: 'ارسال دستور ورود به معامله', isFunction: true },
  { label: 'strategy.close', insertText: 'strategy.close("Long")', signature: 'strategy.close(id, when=...)', category: 'strategy', descriptionFa: 'بستن معامله باز با شناسه مشخص', isFunction: true },
  { label: 'strategy.close_all', insertText: 'strategy.close_all()', signature: 'strategy.close_all()', category: 'strategy', descriptionFa: 'بستن همه معاملات باز', isFunction: true },
  { label: 'strategy.exit', insertText: 'strategy.exit("Exit", "Long", stop=..., limit=...)', signature: 'strategy.exit(id, from_entry, stop, limit, trail_points)', category: 'strategy', descriptionFa: 'تنظیم حد سود، حد ضرر یا تریل استاپ', isFunction: true },
  { label: 'strategy.long', insertText: 'strategy.long', signature: 'strategy.long', category: 'strategy', descriptionFa: 'جهت معامله خرید (Long)' },
  { label: 'strategy.short', insertText: 'strategy.short', signature: 'strategy.short', category: 'strategy', descriptionFa: 'جهت معامله فروش (Short)' },
  { label: 'strategy.position_size', insertText: 'strategy.position_size', signature: 'strategy.position_size', category: 'strategy', descriptionFa: 'حجم پوزیشن باز فعلی (>0 لانگ، <0 شورت)' },
  { label: 'strategy.position_avg_price', insertText: 'strategy.position_avg_price', signature: 'strategy.position_avg_price', category: 'strategy', descriptionFa: 'میانگین قیمت ورود پوزیشن باز' },
  { label: 'strategy.equity', insertText: 'strategy.equity', signature: 'strategy.equity', category: 'strategy', descriptionFa: 'ارزش لحظه‌ای کل سرمایه' },

  // --- Inputs (input.*) ---
  { label: 'input.int', insertText: 'input.int(14, "Length", minval=1)', signature: 'input.int(defval, title, minval, maxval, step)', category: 'input', descriptionFa: 'پارامتر ورودی عدد صحیح', isFunction: true },
  { label: 'input.float', insertText: 'input.float(2.0, "Multiplier", step=0.1)', signature: 'input.float(defval, title, minval, maxval, step)', category: 'input', descriptionFa: 'پارامتر ورودی عدد اعشاری', isFunction: true },
  { label: 'input.bool', insertText: 'input.bool(true, "Enable")', signature: 'input.bool(defval, title)', category: 'input', descriptionFa: 'پارامتر ورودی بولی (فعال/غیرفعال)', isFunction: true },
  { label: 'input.string', insertText: 'input.string("EMA", "Type", options=["EMA", "SMA"])', signature: 'input.string(defval, title, options)', category: 'input', descriptionFa: 'پارامتر ورودی متنی / انتخابی', isFunction: true },
  { label: 'input.source', insertText: 'input.source(close, "Source")', signature: 'input.source(defval, title)', category: 'input', descriptionFa: 'پارامتر انتخاب منبع قیمت', isFunction: true },
  { label: 'input.color', insertText: 'input.color(color.blue, "Color")', signature: 'input.color(defval, title)', category: 'input', descriptionFa: 'پارامتر انتخاب رنگ', isFunction: true },
  { label: 'input.timeframe', insertText: 'input.timeframe("15", "Timeframe")', signature: 'input.timeframe(defval, title)', category: 'input', descriptionFa: 'پارامتر انتخاب تایم‌فریم', isFunction: true },
  { label: 'input.session', insertText: 'input.session("0930-1600", "Session")', signature: 'input.session(defval, title)', category: 'input', descriptionFa: 'پارامتر انتخاب سشن زمانی', isFunction: true },
  { label: 'input', insertText: 'input(', signature: 'input(defval, title)', category: 'input', descriptionFa: 'پارامتر ورودی عمومی (نسخه ۴)', isFunction: true },

  // --- Plot & Visuals ---
  { label: 'indicator', insertText: 'indicator("My Indicator", overlay=true)', signature: 'indicator(title, overlay=true)', category: 'plot', descriptionFa: 'تعریف هدر اندیکاتور', isFunction: true },
  { label: 'plot', insertText: 'plot(', signature: 'plot(series, title, color, linewidth)', category: 'plot', descriptionFa: 'رسم خط سری روی چارت', isFunction: true },
  { label: 'hline', insertText: 'hline(', signature: 'hline(price, title, color)', category: 'plot', descriptionFa: 'رسم خط افقی ثابت (مثل سطوح RSI)', isFunction: true },
  { label: 'fill', insertText: 'fill(', signature: 'fill(plot1, plot2, color)', category: 'plot', descriptionFa: 'رنگ‌آمیزی فضای بین دو خط', isFunction: true },
  { label: 'plotshape', insertText: 'plotshape(', signature: 'plotshape(series, title, style, location, color)', category: 'plot', descriptionFa: 'رسم شکل/علامت روی کندل‌ها', isFunction: true },
  { label: 'plotchar', insertText: 'plotchar(', signature: 'plotchar(series, title, char, location, color)', category: 'plot', descriptionFa: 'رسم کاراکتر روی کندل‌ها', isFunction: true },
  { label: 'bgcolor', insertText: 'bgcolor(', signature: 'bgcolor(color)', category: 'plot', descriptionFa: 'تغییر رنگ پس‌زمینه کندل', isFunction: true },
  { label: 'barcolor', insertText: 'barcolor(', signature: 'barcolor(color)', category: 'plot', descriptionFa: 'تغییر رنگ بدنه کندل', isFunction: true },
  { label: 'alertcondition', insertText: 'alertcondition(', signature: 'alertcondition(condition, title, message)', category: 'plot', descriptionFa: 'تعریف شرط هشدار', isFunction: true },
  { label: 'alert', insertText: 'alert(', signature: 'alert(message, freq)', category: 'plot', descriptionFa: 'ارسال پیام هشدار لحظه‌ای', isFunction: true },

  // --- Math (math.*) ---
  { label: 'math.abs', insertText: 'math.abs(', signature: 'math.abs(number)', category: 'math', descriptionFa: 'قدر مطلق عدد', isFunction: true },
  { label: 'math.max', insertText: 'math.max(', signature: 'math.max(a, b)', category: 'math', descriptionFa: 'بیشترین مقدار بین دو یا چند عدد', isFunction: true },
  { label: 'math.min', insertText: 'math.min(', signature: 'math.min(a, b)', category: 'math', descriptionFa: 'کمترین مقدار بین دو یا چند عدد', isFunction: true },
  { label: 'math.avg', insertText: 'math.avg(', signature: 'math.avg(a, b, ...)', category: 'math', descriptionFa: 'میانگین مقادیر', isFunction: true },
  { label: 'math.sum', insertText: 'math.sum(', signature: 'math.sum(source, length)', category: 'math', descriptionFa: 'مجموع N کندل اخیر', isFunction: true },
  { label: 'math.round', insertText: 'math.round(', signature: 'math.round(number)', category: 'math', descriptionFa: 'گرد کردن به نزدیک‌ترین عدد', isFunction: true },
  { label: 'math.floor', insertText: 'math.floor(', signature: 'math.floor(number)', category: 'math', descriptionFa: 'گرد کردن به پایین', isFunction: true },
  { label: 'math.ceil', insertText: 'math.ceil(', signature: 'math.ceil(number)', category: 'math', descriptionFa: 'گرد کردن به بالا', isFunction: true },
  { label: 'math.sqrt', insertText: 'math.sqrt(', signature: 'math.sqrt(number)', category: 'math', descriptionFa: 'جذر (ریشه دوم)', isFunction: true },
  { label: 'math.pow', insertText: 'math.pow(', signature: 'math.pow(base, exponent)', category: 'math', descriptionFa: 'توان عدد', isFunction: true },
  { label: 'math.log', insertText: 'math.log(', signature: 'math.log(number)', category: 'math', descriptionFa: 'لگاریتم طبیعی', isFunction: true },
  { label: 'math.log10', insertText: 'math.log10(', signature: 'math.log10(number)', category: 'math', descriptionFa: 'لگاریتم در مبنای ۱۰', isFunction: true },
  { label: 'math.exp', insertText: 'math.exp(', signature: 'math.exp(number)', category: 'math', descriptionFa: 'تابع نمایی e^x', isFunction: true },
  { label: 'math.sign', insertText: 'math.sign(', signature: 'math.sign(number)', category: 'math', descriptionFa: 'علامت عدد (+1 / 0 / -1)', isFunction: true },
  { label: 'math.clamp', insertText: 'math.clamp(', signature: 'math.clamp(val, min, max)', category: 'math', descriptionFa: 'محدود کردن عدد بین کف و سقف', isFunction: true },

  // --- Colors (color.*) ---
  { label: 'color.green', insertText: 'color.green', signature: 'color.green', category: 'color', descriptionFa: 'رنگ سبز' },
  { label: 'color.red', insertText: 'color.red', signature: 'color.red', category: 'color', descriptionFa: 'رنگ قرمز' },
  { label: 'color.blue', insertText: 'color.blue', signature: 'color.blue', category: 'color', descriptionFa: 'رنگ آبی' },
  { label: 'color.orange', insertText: 'color.orange', signature: 'color.orange', category: 'color', descriptionFa: 'رنگ نارنجی' },
  { label: 'color.yellow', insertText: 'color.yellow', signature: 'color.yellow', category: 'color', descriptionFa: 'رنگ زرد' },
  { label: 'color.purple', insertText: 'color.purple', signature: 'color.purple', category: 'color', descriptionFa: 'رنگ بنفش' },
  { label: 'color.aqua', insertText: 'color.aqua', signature: 'color.aqua', category: 'color', descriptionFa: 'رنگ فیروزه‌ای' },
  { label: 'color.teal', insertText: 'color.teal', signature: 'color.teal', category: 'color', descriptionFa: 'رنگ سبز آبی' },
  { label: 'color.lime', insertText: 'color.lime', signature: 'color.lime', category: 'color', descriptionFa: 'رنگ سبز روشن' },
  { label: 'color.fuchsia', insertText: 'color.fuchsia', signature: 'color.fuchsia', category: 'color', descriptionFa: 'رنگ سرخابی' },
  { label: 'color.gray', insertText: 'color.gray', signature: 'color.gray', category: 'color', descriptionFa: 'رنگ خاکستری' },
  { label: 'color.silver', insertText: 'color.silver', signature: 'color.silver', category: 'color', descriptionFa: 'رنگ نقره‌ای' },
  { label: 'color.white', insertText: 'color.white', signature: 'color.white', category: 'color', descriptionFa: 'رنگ سفید' },
  { label: 'color.black', insertText: 'color.black', signature: 'color.black', category: 'color', descriptionFa: 'رنگ مشکی' },
  { label: 'color.new', insertText: 'color.new(', signature: 'color.new(color, transp)', category: 'color', descriptionFa: 'ساخت رنگ با شفافیت دلخواه', isFunction: true },
  { label: 'color.rgb', insertText: 'color.rgb(', signature: 'color.rgb(r, g, b)', category: 'color', descriptionFa: 'ساخت رنگ از مقادیر RGB', isFunction: true },

  // --- Built-in Series & Market Data ---
  { label: 'close', insertText: 'close', signature: 'series float', category: 'series', descriptionFa: 'قیمت بسته شدن کندل' },
  { label: 'open', insertText: 'open', signature: 'series float', category: 'series', descriptionFa: 'قیمت باز شدن کندل' },
  { label: 'high', insertText: 'high', signature: 'series float', category: 'series', descriptionFa: 'بالاترین قیمت کندل' },
  { label: 'low', insertText: 'low', signature: 'series float', category: 'series', descriptionFa: 'پایین‌ترین قیمت کندل' },
  { label: 'volume', insertText: 'volume', signature: 'series float', category: 'series', descriptionFa: 'حجم معاملات کندل' },
  { label: 'hl2', insertText: 'hl2', signature: '(high + low) / 2', category: 'series', descriptionFa: 'میانگین سقف و کف کندل' },
  { label: 'hlc3', insertText: 'hlc3', signature: '(high + low + close) / 3', category: 'series', descriptionFa: 'میانگین سقف، کف و کلوز' },
  { label: 'ohlc4', insertText: 'ohlc4', signature: '(open + high + low + close) / 4', category: 'series', descriptionFa: 'میانگین چهار قیمت کندل' },
  { label: 'hlcc4', insertText: 'hlcc4', signature: '(high + low + close + close) / 4', category: 'series', descriptionFa: 'میانگین وزنی کلوز' },
  { label: 'time', insertText: 'time', signature: 'series int', category: 'series', descriptionFa: 'زمان شروع کندل (میلی‌ثانیه)' },
  { label: 'bar_index', insertText: 'bar_index', signature: 'series int', category: 'series', descriptionFa: 'شماره اندیس کندل جاری' },
  { label: 'barstate.isconfirmed', insertText: 'barstate.isconfirmed', signature: 'bool', category: 'series', descriptionFa: 'تایید بسته شدن کندل' },
  { label: 'barstate.isrealtime', insertText: 'barstate.isrealtime', signature: 'bool', category: 'series', descriptionFa: 'آیا کندل در حالت لایو است' },
  { label: 'barstate.islast', insertText: 'barstate.islast', signature: 'bool', category: 'series', descriptionFa: 'آیا آخرین کندل چارت است' },
  { label: 'nz', insertText: 'nz(', signature: 'nz(source, replacement=0)', category: 'series', descriptionFa: 'جایگزینی مقادیر na با عدد جایگزین', isFunction: true },
  { label: 'na', insertText: 'na', signature: 'na(x) / na', category: 'series', descriptionFa: 'مقدار ناموجود یا بررسی na بودن' },
  { label: 'fixnan', insertText: 'fixnan(', signature: 'fixnan(source)', category: 'series', descriptionFa: 'پر کردن مقادیر na با آخرین مقدار معتبر', isFunction: true },

  // --- Keywords & Operators ---
  { label: 'if', insertText: 'if ', signature: 'if condition', category: 'keyword', descriptionFa: 'شرط اجرا' },
  { label: 'else', insertText: 'else ', signature: 'else', category: 'keyword', descriptionFa: 'در غیر این صورت' },
  { label: 'and', insertText: 'and ', signature: 'a and b', category: 'keyword', descriptionFa: 'عملگر منطقی «و»' },
  { label: 'or', insertText: 'or ', signature: 'a or b', category: 'keyword', descriptionFa: 'عملگر منطقی «یا»' },
  { label: 'not', insertText: 'not ', signature: 'not cond', category: 'keyword', descriptionFa: 'عملگر منطقی نقیض' },
  { label: 'var', insertText: 'var ', signature: 'var x = 0', category: 'keyword', descriptionFa: 'تعریف متغیر ماندگار بین کندل‌ها' },
  { label: 'true', insertText: 'true', signature: 'bool', category: 'keyword', descriptionFa: 'مقدار منطقی درست' },
  { label: 'false', insertText: 'false', signature: 'bool', category: 'keyword', descriptionFa: 'مقدار منطقی نادرست' },
  { label: '//@version=5', insertText: '//@version=5\n', signature: 'directive', category: 'keyword', descriptionFa: 'تعیین نسخه ۵ پاین اسکریپت' },
];

// Additional valid Pine Script v4/v5 built-ins, aliases, namespaces, and named argument keys (avoid false positives)
const EXTRA_KNOWN_IDENTIFIERS = new Set<string>([
  'study', 'ema', 'sma', 'rma', 'wma', 'hma', 'vwma', 'swma', 'alma', 'vwap', 'rsi', 'macd', 'bb', 'bbw',
  'kc', 'kcw', 'atr', 'tr', 'supertrend', 'sar', 'stoch', 'cci', 'wpr', 'dmi', 'mfi', 'cmf', 'obv', 'cmo',
  'tsi', 'crossover', 'crossunder', 'cross', 'highest', 'lowest', 'highestbars', 'lowestbars', 'pivothigh',
  'pivotlow', 'pivots', 'stdev', 'variance', 'dev', 'change', 'mom', 'roc', 'cum', 'rising', 'falling',
  'barssince', 'valuewhen', 'linreg', 'abs', 'max', 'min', 'avg', 'sum', 'round', 'floor', 'ceil', 'sqrt',
  'pow', 'log', 'log10', 'exp', 'sign', 'iff', 'float', 'int', 'bool', 'string', 'series', 'simple', 'const',
  'varip', 'for', 'to', 'by', 'while', 'switch', 'break', 'continue', 'return', 'method', 'type', 'export',
  'import', 'as', 'in', 'ta', 'math', 'strategy', 'input', 'color', 'barstate', 'syminfo', 'timeframe',
  'plot', 'shape', 'location', 'size', 'hline', 'display', 'format', 'alert', 'request', 'str', 'array',
  'line', 'label', 'box', 'table', 'position', 'color.maroon', 'color.navy', 'color.olive', 'color.from_gradient',
  'input.symbol', 'strategy.percent_of_equity', 'strategy.fixed', 'strategy.cash', 'strategy.order',
  'strategy.cancel', 'strategy.cancel_all', 'strategy.closedtrades', 'strategy.opentrades',
  'strategy.netprofit', 'strategy.grossprofit', 'strategy.grossloss',
  'plot.style_line', 'plot.style_stepline', 'plot.style_histogram', 'plot.style_cross', 'plot.style_area',
  'plot.style_columns', 'plot.style_circles', 'plot.style_linebr', 'plot.style_dashed', 'plot.style_dotted',
  'hline.style_solid', 'hline.style_dashed', 'hline.style_dotted',
  'shape.triangleup', 'shape.triangledown', 'shape.circle', 'shape.cross', 'shape.xcross', 'shape.diamond',
  'shape.square', 'shape.flag', 'shape.arrowup', 'shape.arrowdown', 'shape.labelup', 'shape.labeldown',
  'location.abovebar', 'location.belowbar', 'location.top', 'location.bottom', 'location.absolute',
  'size.auto', 'size.tiny', 'size.small', 'size.normal', 'size.large', 'size.huge',
  'syminfo.ticker', 'syminfo.tickerid', 'syminfo.mintick', 'syminfo.pointvalue',
  'timeframe.period', 'timeframe.multiplier', 'timeframe.isintraday', 'timeframe.isdaily',
  'alert.freq_once_per_bar', 'alert.freq_once_per_bar_close', 'alert.freq_all',
  'format.price', 'format.volume', 'format.percent', 'display.all', 'display.none',
  'dayofweek', 'hour', 'minute', 'second', 'year', 'month', 'dayofmonth', 'timenow', 'last_bar_index',
  'math.pi', 'math.e', 'math.sin', 'math.cos', 'math.tan', 'math.todegrees', 'math.toradians',
  'ta.adx', 'ta.dc', 'ta.keltner', 'ta.percentile_linear_interpolation', 'ta.percentrank',
  'library', 'red', 'green', 'blue', 'orange', 'yellow', 'purple', 'aqua', 'teal', 'white', 'black',
  'gray', 'silver', 'lime', 'maroon', 'navy', 'olive', 'fuchsia',
  'request.security', 'str.tostring', 'str.format', 'str.contains', 'str.length',
]);

const KNOWN_DICT_LABELS = new Set<string>([
  ...PINE_DICTIONARY.map((e) => e.label),
  ...EXTRA_KNOWN_IDENTIFIERS,
]);

const KNOWN_FUNCTIONS = new Set<string>([
  ...PINE_DICTIONARY.filter((e) => e.isFunction).map((e) => e.label),
  'study', 'library', 'ema', 'sma', 'rma', 'wma', 'hma', 'vwma', 'swma', 'alma', 'vwap', 'rsi', 'macd', 'bb', 'bbw',
  'kc', 'kcw', 'atr', 'tr', 'supertrend', 'sar', 'stoch', 'cci', 'wpr', 'dmi', 'mfi', 'cmf', 'cmo', 'tsi',
  'crossover', 'crossunder', 'cross', 'highest', 'lowest', 'highestbars', 'lowestbars', 'pivothigh',
  'pivotlow', 'pivots', 'stdev', 'variance', 'dev', 'change', 'mom', 'roc', 'cum', 'rising', 'falling',
  'barssince', 'valuewhen', 'linreg', 'abs', 'max', 'min', 'avg', 'sum', 'round', 'floor', 'ceil', 'sqrt',
  'pow', 'log', 'log10', 'exp', 'sign', 'iff', 'na', 'nz', 'fixnan', 'color.from_gradient', 'input.symbol',
  'strategy.order', 'strategy.cancel', 'strategy.cancel_all', 'request.security', 'str.tostring',
  'str.format', 'str.contains', 'str.length', 'float', 'int', 'bool', 'string', 'ta.adx', 'ta.dc',
]);

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

function findClosestSuggestion(token: string, candidates: Iterable<string>): string | undefined {
  const lower = token.toLowerCase();
  if (lower.length < 2) return undefined;
  let best: string | undefined;
  let bestDist = Infinity;
  const maxDist = lower.length <= 4 ? 1 : lower.length <= 8 ? 2 : 3;

  for (const cand of candidates) {
    const cLow = cand.toLowerCase();
    if (cLow === lower) return cand;
    if (Math.abs(cLow.length - lower.length) > maxDist) continue;
    const d = levenshtein(lower, cLow);
    if (d < bestDist && d <= maxDist) {
      bestDist = d;
      best = cand;
    }
  }
  return best;
}

/** Strip line comments (`//...`) and string literals while preserving exact character column indices */
function maskLineCommentsAndStrings(line: string): { masked: string; unclosedQuoteCol: number | null } {
  let out = '';
  let inQuote: '"' | "'" | null = null;
  let quoteStart = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '\\' && i + 1 < line.length) {
        out += '  ';
        i++;
        continue;
      }
      if (ch === inQuote) {
        inQuote = null;
        quoteStart = -1;
      }
      out += ' ';
    } else {
      if (ch === '/' && line[i + 1] === '/') {
        out += ' '.repeat(line.length - i);
        break;
      }
      if (ch === '"' || ch === "'") {
        inQuote = ch;
        quoteStart = i;
        out += ' ';
      } else {
        out += ch;
      }
    }
  }
  return { masked: out, unclosedQuoteCol: inQuote ? quoteStart : null };
}

export function extractUserSymbols(code: string): {
  vars: Set<string>;
  funcs: Set<string>;
  imports: Set<string>;
} {
  const vars = new Set<string>();
  const funcs = new Set<string>();
  const imports = new Set<string>();
  const lines = code.split('\n');

  for (const rawLine of lines) {
    const { masked } = maskLineCommentsAndStrings(rawLine);
    const trimmed = masked.trim();
    if (!trimmed) continue;

    // Library import: import Owner/LibraryName/1 as alias
    const importMatch = trimmed.match(/^import\s+[A-Za-z0-9_./-]+\s+as\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (importMatch) {
      imports.add(importMatch[1]);
      vars.add(importMatch[1]);
      continue;
    }

    // Function definition: [export] myFunc(series float a, simple int b = 14) =>
    const fnMatch = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*=>/);
    if (fnMatch) {
      funcs.add(fnMatch[1]);
      vars.add(fnMatch[1]);
      const params = fnMatch[2].split(',');
      for (const p of params) {
        const beforeDefault = p.split('=')[0].trim();
        const words = beforeDefault.split(/\s+/).filter(Boolean);
        // The parameter name is always the last token before `=` (after optional `series`/`simple`/`float`/`int` qualifiers)
        const pName = words[words.length - 1];
        if (pName && /^[A-Za-z_][A-Za-z0-9_]*$/.test(pName)) {
          vars.add(pName);
        }
      }
      continue;
    }

    // Tuple assignment: [a, b, c] = ...
    const tupleMatch = trimmed.match(/^\[([^\]]+)\]\s*=/);
    if (tupleMatch) {
      for (const part of tupleMatch[1].split(',')) {
        const name = part.trim();
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && name !== '_') {
          vars.add(name);
        }
      }
      continue;
    }

    // Standard variable declaration / assignment: [var|varip] [type] name = ... or name := ...
    const assignMatch = trimmed.match(
      /^(?:(?:var|varip)\s+)?(?:(?:series|simple|const)\s+)?(?:(?:float|int|bool|string|color)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*(?::?=)(?!=)/
    );
    if (assignMatch) {
      vars.add(assignMatch[1]);
    }

    // for i = 0 to N
    const forMatch = trimmed.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (forMatch) {
      vars.add(forMatch[1]);
    }
  }

  return { vars, funcs, imports };
}

export function getPineCompletions(code: string, cursorOffset: number): PineCompletionResult | null {
  if (cursorOffset <= 0 || cursorOffset > code.length) return null;

  // Avoid showing autocomplete inside comments or strings on the current line
  const lineStart = code.lastIndexOf('\n', cursorOffset - 1) + 1;
  const lineUpToCursor = code.slice(lineStart, cursorOffset);
  if (lineUpToCursor.includes('//')) return null;

  let quoteCountD = 0;
  let quoteCountS = 0;
  for (let i = 0; i < lineUpToCursor.length; i++) {
    if (lineUpToCursor[i] === '"' && lineUpToCursor[i - 1] !== '\\') quoteCountD++;
    if (lineUpToCursor[i] === "'" && lineUpToCursor[i - 1] !== '\\') quoteCountS++;
  }
  if (quoteCountD % 2 === 1 || quoteCountS % 2 === 1) return null;

  // Match identifier/dot prefix immediately before cursor
  const match = lineUpToCursor.match(/([A-Za-z_][A-Za-z0-9_.]*)$/);
  if (!match) return null;

  const prefix = match[1];
  if (prefix.length < 1) return null;

  const replaceStart = cursorOffset - prefix.length;
  const replaceEnd = cursorOffset;
  const lowPrefix = prefix.toLowerCase();

  const { vars, funcs } = extractUserSymbols(code);
  const allEntries: PineDictEntry[] = [...PINE_DICTIONARY];
  const seen = new Set(PINE_DICTIONARY.map((d) => d.label));

  for (const v of vars) {
    if (seen.has(v) || v === prefix) continue;
    seen.add(v);
    const isFn = funcs.has(v);
    allEntries.push({
      label: v,
      insertText: isFn ? `${v}(` : v,
      signature: isFn ? `${v}(...)` : 'متغیر اسکریپت',
      category: 'variable',
      descriptionFa: isFn ? 'تابع تعریف‌شده در اسکریپت' : 'متغیر تعریف‌شده در اسکریپت',
      isFunction: isFn,
    });
  }

  const scored: Array<{ entry: PineDictEntry; score: number }> = [];
  for (const entry of allEntries) {
    const lowLabel = entry.label.toLowerCase();
    if (lowLabel === lowPrefix) continue; // already completely typed

    let score = 0;
    if (lowLabel.startsWith(lowPrefix)) {
      score = 100 - (lowLabel.length - lowPrefix.length) * 0.2;
    } else if (lowLabel.includes('.')) {
      const member = lowLabel.slice(lowLabel.indexOf('.') + 1);
      if (member.startsWith(lowPrefix)) {
        score = 80 - (member.length - lowPrefix.length) * 0.2;
      } else if (lowLabel.includes(lowPrefix)) {
        score = 50;
      }
    } else if (lowLabel.includes(lowPrefix)) {
      score = 45;
    }

    if (score > 0) {
      if (entry.category === 'variable') score += 5;
      scored.push({ entry, score });
    }
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label));

  return {
    prefix,
    replaceStart,
    replaceEnd,
    items: scored.slice(0, 8).map((s) => s.entry),
  };
}

export function analyzePineDiagnostics(
  code: string,
  externalError?: string | null
): PineDiagnostic[] {
  const diagnostics: PineDiagnostic[] = [];
  const lines = code.split('\n');
  const { vars: userVars, funcs: userFuncs, imports: userImports } = extractUserSymbols(code);

  const allKnownIds = new Set<string>([...KNOWN_DICT_LABELS, ...userVars, ...userFuncs, ...userImports]);
  const allKnownFns = new Set<string>([...KNOWN_FUNCTIONS, ...userFuncs]);

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx];
    const lineNum = lineIdx + 1;
    const { masked, unclosedQuoteCol } = maskLineCommentsAndStrings(rawLine);

    if (unclosedQuoteCol !== null) {
      diagnostics.push({
        line: lineNum,
        startCol: unclosedQuoteCol,
        endCol: Math.max(unclosedQuoteCol + 1, rawLine.length),
        token: rawLine.slice(unclosedQuoteCol).trim().slice(0, 24),
        message: 'رشته متنی بسته نشده است (علامت نقل‌قول پایانی جا افتاده).',
        severity: 'error',
      });
      continue;
    }

    const trimmedMasked = masked.trim();
    if (!trimmedMasked) continue;
    // Skip `import Owner/Library/1 as alias` directive lines
    if (/^import\s+/.test(trimmedMasked)) continue;

    // 1. Check balanced parentheses & brackets per line
    const parenStack: Array<{ ch: string; col: number }> = [];
    for (let c = 0; c < masked.length; c++) {
      const ch = masked[c];
      if (ch === '(' || ch === '[') {
        parenStack.push({ ch, col: c });
      } else if (ch === ')' || ch === ']') {
        const expected = ch === ')' ? '(' : '[';
        const top = parenStack[parenStack.length - 1];
        if (!top || top.ch !== expected) {
          diagnostics.push({
            line: lineNum,
            startCol: c,
            endCol: c + 1,
            token: ch,
            message: ch === ')' ? 'پرانتز بسته اضافی ")" بدون پرانتز باز.' : 'براکت بسته اضافی "]" بدون براکت باز.',
            severity: 'error',
          });
        } else {
          parenStack.pop();
        }
      }
    }
    if (parenStack.length > 0) {
      // Only flag unclosed paren on single-line statements (if next line isn't an indented continuation)
      const nextRaw = lines[lineIdx + 1] ?? '';
      const nextLooksContinuation = /^\s{2,}/.test(nextRaw) && !/^\s*(if|else|for|var|strategy\.|plot|hline)/.test(nextRaw);
      if (!nextLooksContinuation) {
        const unclosed = parenStack[parenStack.length - 1];
        diagnostics.push({
          line: lineNum,
          startCol: unclosed.col,
          endCol: unclosed.col + 1,
          token: unclosed.ch,
          message: unclosed.ch === '(' ? 'پرانتز باز "(" بسته نشده است.' : 'براکت باز "[" بسته نشده است.',
          severity: 'error',
        });
      }
    }

    // 2. Scan identifier & dotted tokens on this line
    const tokenRe = /\b([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\b/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(masked)) !== null) {
      const token = m[1];
      const startCol = m.index;
      const endCol = startCol + token.length;

      // Skip named argument keys like `title=`, `color=`, `linewidth=`, `overlay=`
      const afterToken = masked.slice(endCol);
      const isNamedArgOrAssignLhs = /^\s*=(?!=)/.test(afterToken);
      if (isNamedArgOrAssignLhs) continue;

      // Skip function definition name `myFn(...) =>`
      if (/^\s*\([^)]*\)\s*=>/.test(afterToken)) continue;

      // Accept calls/members on imported Pine library aliases (e.g. `smc.bosUp(...)`, `tvta.tema(...)`)
      const dotIdx = token.indexOf('.');
      if (dotIdx > 0 && userImports.has(token.slice(0, dotIdx))) {
        continue;
      }

      const isFunctionCall = /^\s*\(/.test(afterToken);

      if (isFunctionCall) {
        if (!allKnownFns.has(token)) {
          const suggestion = findClosestSuggestion(token, allKnownFns);
          diagnostics.push({
            line: lineNum,
            startCol,
            endCol,
            token,
            message: suggestion
              ? `تابع ناشناخته «${token}» — آیا منظورتان «${suggestion}» بود؟`
              : `تابع «${token}» در دیکشنری پاین‌اسکریپت پشتیبانی نمی‌شود.`,
            suggestion,
            severity: 'error',
          });
        }
        continue;
      }

      if (!allKnownIds.has(token)) {
        const suggestion = findClosestSuggestion(token, allKnownIds);
        diagnostics.push({
          line: lineNum,
          startCol,
          endCol,
          token,
          message: suggestion
            ? `شناسه ناشناخته «${token}» — آیا منظورتان «${suggestion}» بود؟`
            : `متغیر یا شناسه «${token}» تعریف نشده است.`,
          suggestion,
          severity: 'error',
        });
      }
    }
  }

  // 3. Map runtime / parser error from pineEngine.ts to exact line & word if not already covered
  if (externalError && externalError.trim()) {
    const errText = externalError.trim();
    const lineMatch = errText.match(/خط\s*(\d+)/);
    const quoteMatch = errText.match(/["«]([^"»]+)["»]/);
    const quotedToken = quoteMatch?.[1]?.trim() || '';

    let targetLine = lineMatch ? Number(lineMatch[1]) : 0;
    let startCol = 0;
    let endCol = 1;

    if (targetLine >= 1 && targetLine <= lines.length) {
      const raw = lines[targetLine - 1];
      if (quotedToken) {
        const idx = raw.indexOf(quotedToken);
        if (idx >= 0) {
          startCol = idx;
          endCol = idx + quotedToken.length;
        } else {
          const firstNonSpace = raw.search(/\S/);
          startCol = firstNonSpace >= 0 ? firstNonSpace : 0;
          endCol = Math.max(startCol + 1, raw.length);
        }
      } else {
        const firstNonSpace = raw.search(/\S/);
        startCol = firstNonSpace >= 0 ? firstNonSpace : 0;
        endCol = Math.max(startCol + 1, raw.length);
      }
    } else if (quotedToken) {
      // Search lines for exact offending token
      for (let i = 0; i < lines.length; i++) {
        const { masked } = maskLineCommentsAndStrings(lines[i]);
        const idx = masked.indexOf(quotedToken);
        if (idx >= 0) {
          targetLine = i + 1;
          startCol = idx;
          endCol = idx + quotedToken.length;
          break;
        }
      }
    }

    if (targetLine >= 1 && targetLine <= lines.length) {
      const alreadyMarked = diagnostics.some(
        (d) =>
          d.line === targetLine &&
          ((quotedToken && d.token === quotedToken) ||
            (d.startCol <= startCol && d.endCol >= endCol))
      );
      if (!alreadyMarked) {
        const suggestion = quotedToken ? findClosestSuggestion(quotedToken, allKnownIds) : undefined;
        diagnostics.unshift({
          line: targetLine,
          startCol,
          endCol,
          token: quotedToken || lines[targetLine - 1].slice(startCol, endCol).trim(),
          message: suggestion ? `${errText} — پیشنهاد: ${suggestion}` : errText,
          suggestion,
          severity: 'error',
        });
      }
    }
  }

  return diagnostics;
}
