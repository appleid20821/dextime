import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Mail, Server, ShieldCheck, User as UserIcon, X } from 'lucide-react';
import { useAuth, type AuthModalTab } from '../context/AuthContext';

function GoogleGlyph() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.94H1.28v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.31A7.22 7.22 0 0 1 4.9 12c0-.8.14-1.58.38-2.31V6.59H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.41l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.59l4 3.1C6.23 6.86 8.88 4.75 12 4.75z"
      />
    </svg>
  );
}

export function AuthModal() {
  const {
    authModalOpen,
    authModalTab,
    authLoading,
    authError,
    closeAuthModal,
    clearAuthError,
    loginWithEmail,
    registerWithEmail,
    signInWithGoogle,
  } = useAuth();

  const [tab, setTab] = useState<AuthModalTab>(authModalTab);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (authModalOpen) {
      setTab(authModalTab);
      setLocalError(null);
      setPassword('');
    }
  }, [authModalOpen, authModalTab]);

  useEffect(() => {
    if (!authModalOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAuthModal();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [authModalOpen, closeAuthModal]);

  if (!authModalOpen) return null;

  const switchTab = (next: AuthModalTab) => {
    setTab(next);
    setLocalError(null);
    clearAuthError();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setLocalError('لطفاً یک آدرس جیمیل / ایمیل معتبر وارد کنید (مثلاً name@gmail.com).');
      return;
    }
    if (password.length < 6) {
      setLocalError('رمز عبور باید حداقل ۶ کاراکتر باشد.');
      return;
    }

    if (tab === 'register') {
      await registerWithEmail(cleanEmail, password, displayName.trim() || undefined);
    } else {
      await loginWithEmail(cleanEmail, password);
    }
  };

  const activeError = localError || authError;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeAuthModal();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ethlab-auth-title"
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-[#243047] bg-white dark:bg-[#101521] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[#1E2636]">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <Mail className="w-4 h-4" />
            </span>
            <div>
              <h2
                id="ethlab-auth-title"
                className="text-sm font-bold text-slate-900 dark:text-white"
              >
                حساب کاربری جیمیل ETHLab
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                ذخیره دائمی کدهای پاین اسکریپت، ترسیم‌های چارت و تنظیمات
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="بستن پنجره ورود"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#192234] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-[#1E2636]">
            <button
              type="button"
              onClick={() => switchTab('login')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                tab === 'login'
                  ? 'bg-white dark:bg-[#1A2438] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              ورود با جیمیل
            </button>
            <button
              type="button"
              onClick={() => switchTab('register')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                tab === 'register'
                  ? 'bg-white dark:bg-[#1A2438] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              ساخت حساب جدید
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-700 dark:text-emerald-300 leading-relaxed">
            <Server className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              با ورود یا ثبت‌نام با جیمیل، تمام استراتژی‌ها و ترسیم‌های شما مستقیماً روی همین سرور ذخیره می‌شود و از هر مرورگر یا دستگاهی قابل دسترسی است (بدون محدودیت دامنه یا فیلترشکن).
            </span>
          </div>

          {activeError && (
            <div className="px-3 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/25 text-xs text-rose-700 dark:text-rose-200 leading-relaxed">
              {activeError}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            {tab === 'register' && (
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  نام نمایشی (اختیاری)
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="مثلاً علی رضایی"
                    maxLength={80}
                    className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-200 dark:border-[#243047] bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                آدرس جیمیل / ایمیل
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder="yourname@gmail.com"
                  className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-200 dark:border-[#243047] bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 text-left"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                رمز عبور {tab === 'register' && <span className="text-slate-400">(حداقل ۶ کاراکتر)</span>}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete={tab === 'register' ? 'new-password' : 'current-password'}
                  required
                  minLength={6}
                  maxLength={128}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder="••••••••"
                  className="w-full ps-9 pe-9 py-2 rounded-xl border border-slate-200 dark:border-[#243047] bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 text-left"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {authLoading
                ? 'لطفاً صبر کنید...'
                : tab === 'register'
                ? 'ساخت حساب و ورود به فضای شخصی'
                : 'ورود به حساب کاربری'}
            </button>
          </form>

          {/* Divider + Optional Firebase Google Popup */}
          <div className="relative flex items-center py-0.5">
            <div className="flex-1 border-t border-slate-200 dark:border-[#1E2636]" />
            <span className="px-3 text-[11px] text-slate-400">یا</span>
            <div className="flex-1 border-t border-slate-200 dark:border-[#1E2636]" />
          </div>

          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={authLoading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-[#243047] bg-slate-50 dark:bg-[#131926] hover:bg-slate-100 dark:hover:bg-[#192234] text-xs font-medium text-slate-800 dark:text-slate-100 transition-colors disabled:opacity-60"
          >
            <GoogleGlyph />
            <span>ورود با پاپ‌آپ اکانت گوگل (Firebase)</span>
          </button>

          <p className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            رمز عبور شما به صورت رمزنگاری‌شده نگهداری می‌شود و هر حساب فضای کاملاً جداگانه دارد.
          </p>
        </div>
      </div>
    </div>
  );
}
