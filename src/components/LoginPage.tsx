import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  UserPlus,
} from 'lucide-react';
import type { PublicUser } from '../../shared/pipelineTypes.ts';
import { login, requestAccess, setupInitialAdmin } from '../api.ts';

interface LoginPageProps {
  needsSetup: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (user: PublicUser) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  needsSetup,
  darkMode,
  onToggleDarkMode,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'request'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      if (needsSetup) {
        const res = await setupInitialAdmin({ name, email, password });
        onAuthenticated(res.user);
      } else if (mode === 'login') {
        const res = await login({ email, password });
        onAuthenticated(res.user);
      } else {
        const res = await requestAccess({ name, email, password });
        setSuccessMsg(res.message);
        setPassword('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication error');
    } finally {
      setLoading(false);
    }
  };

  const showStrengthHints = needsSetup || mode === 'request';
  const hasMinLen = password.length >= 10;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);

  return (
    <div className="min-h-screen flex flex-col justify-center items-center px-4 py-10 bg-slate-50 dark:bg-[#050706] app-ambient-bg relative">
      <button
        type="button"
        onClick={onToggleDarkMode}
        className="absolute top-5 right-5 p-2.5 rounded-xl border border-slate-200 dark:border-[#1c2b22] bg-white/90 dark:bg-[#0d1410]/90 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b] transition-colors cursor-pointer backdrop-blur-sm"
        aria-label="Toggle dark mode"
      >
        {darkMode ? (
          <Sun className="w-4 h-4 text-amber-400" />
        ) : (
          <Moon className="w-4 h-4" />
        )}
      </button>

      <div className="w-full max-w-md space-y-6">
        {/* Brand */}
        <div className="text-center space-y-2.5">
          <div className="w-15 h-15 rounded-2xl overflow-hidden shadow-lg shadow-emerald-500/25 mx-auto ring-2 ring-[#44d62c]/50 bg-[#050807]">
            <img
              src="/app-icon.png"
              alt="SplitIQ icon"
              className="w-full h-full object-cover"
            />
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-white">
            Split<span className="text-emerald-600 dark:text-[#44d62c]">IQ</span>
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            CRM Enrichment &amp; Segmentation • Admin-Approved Access
          </p>
        </div>

        {/* Card */}
        <div className="surface-card shadow-xl shadow-black/10 dark:shadow-black/60 p-6 sm:p-7 space-y-5 relative overflow-hidden">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#44d62c] via-emerald-500 to-teal-400" />
          {needsSetup ? (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <strong>One-Time Initial Admin Setup:</strong> Create the primary Administrator account to lock down the workspace. Once created, only an Admin can grant access to other users.
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#050806] border border-slate-200 dark:border-[#1c2b22]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setSuccessMsg(null);
                }}
                className={`py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#0d1410] text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('request');
                  setError(null);
                  setSuccessMsg(null);
                }}
                className={`py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  mode === 'request'
                    ? 'bg-white dark:bg-[#0d1410] text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Request Access
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 p-3 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 p-3 flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {(needsSetup || mode === 'request') && (
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jane Doe"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                Work Email
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={
                    mode === 'login' && !needsSetup
                      ? 'current-password'
                      : 'new-password'
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    needsSetup || mode === 'request'
                      ? 'Min 10 chars, letters & numbers'
                      : 'Enter your password'
                  }
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {showStrengthHints && (
                <div className="flex flex-wrap items-center gap-2 pt-1.5">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                      hasMinLen
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-[#131d17]/80 dark:text-zinc-400'
                    }`}
                  >
                    {hasMinLen ? '✓' : '•'} 10+ chars
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                      hasLetter
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-[#131d17]/80 dark:text-zinc-400'
                    }`}
                  >
                    {hasLetter ? '✓' : '•'} Letters
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                      hasNumber
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-[#131d17]/80 dark:text-zinc-400'
                    }`}
                  >
                    {hasNumber ? '✓' : '•'} Numbers
                  </span>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 text-white shadow-sm shadow-emerald-500/20 transition-all disabled:opacity-50 cursor-pointer"
            >
              {loading
                ? 'Authenticating...'
                : needsSetup
                  ? 'Create Admin Account & Enter'
                  : mode === 'login'
                    ? 'Sign In to SplitIQ'
                    : 'Submit Access Request'}
            </button>
          </form>

          {!needsSetup && mode === 'request' && (
            <p className="text-[11px] text-center text-slate-500 dark:text-zinc-400">
              Submitted requests stay <strong>Pending</strong> and cannot access any CRM data until an Administrator explicitly approves them.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-zinc-400">
          <span>• HttpOnly Cookie Sessions</span>
          <span>• Rate-Limited &amp; Lockout Protected</span>
          <span>• Security Audit Logged</span>
        </div>
      </div>
    </div>
  );
};
