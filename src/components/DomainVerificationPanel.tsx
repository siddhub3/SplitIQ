import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  Bot,
  CheckCircle2,
  Cpu,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { DomainVerificationReport } from '../../shared/pipelineTypes.ts';

interface DomainVerificationPanelProps {
  report: DomainVerificationReport;
  hasGeminiApiKey: boolean;
  canOpenSettings?: boolean;
  verifying: boolean;
  onReverify: () => void;
  onOpenSettings: () => void;
  onOpenMxChecker: () => void;
  onMoveDomainToPersonal: (domain: string) => void;
  onMoveDomainToBusiness: (domain: string) => void;
}

export const DomainVerificationPanel: React.FC<DomainVerificationPanelProps> = ({
  report,
  hasGeminiApiKey,
  canOpenSettings = true,
  verifying,
  onReverify,
  onOpenSettings,
  onOpenMxChecker,
  onMoveDomainToPersonal,
  onMoveDomainToBusiness,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [filterMode, setFilterMode] = useState<'new' | 'all'>(
    report.newlyVerifiedCount > 0 ? 'new' : 'all',
  );

  const visibleItems = useMemo(() => {
    return filterMode === 'new'
      ? report.items.filter(
          (i) =>
            i.source !== 'cached_personal' && i.source !== 'cached_business',
        )
      : report.items;
  }, [report.items, filterMode]);

  const modeBadge =
    report.mode === 'gemini_ai' ? (
      <span
        title={report.modelUsed || 'AI Verified'}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
      >
        <Sparkles className="w-3 h-3" />
        AI Verified
      </span>
    ) : report.mode === 'all_cached' ? (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300">
        <CheckCircle2 className="w-3 h-3" />
        0 Tokens (Cached)
      </span>
    ) : report.mode === 'manual_local' ? (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-200 text-slate-800 dark:bg-[#131d17] dark:text-zinc-200">
        <Cpu className="w-3 h-3" />
        Manual / Local Only
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
        <Cpu className="w-3 h-3" />
        MX Heuristic
      </span>
    );

  return (
    <>
      <div className="surface-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Bot className="w-4 h-4 text-green-500 shrink-0" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-300 truncate">
              Domain Verification
            </h3>
          </div>
          {modeBadge}
        </div>

        <div className="text-xs text-slate-600 dark:text-zinc-400 space-y-1 tabular-nums">
          <div className="flex items-center justify-between">
            <span>Unique Domains</span>
            <strong className="text-slate-900 dark:text-zinc-100">
              {report.totalUniqueDomains}
            </strong>
          </div>
          <div className="flex items-center justify-between">
            <span>Pre-filtered (Config / Typo / Cols)</span>
            <strong className="text-slate-900 dark:text-zinc-100">
              {report.cachedMatchCount + (report.localPreResolvedCount ?? 0)}
            </strong>
          </div>
          <div className="flex items-center justify-between">
            <span>Sent to AI</span>
            <strong className="text-slate-900 dark:text-zinc-100">
              {report.aiSentCount ?? 0}
            </strong>
          </div>
          {report.modelUsed && (
            <div className="flex items-center justify-between gap-2">
              <span>Model Used</span>
              <strong className="text-slate-900 dark:text-zinc-100 truncate max-w-[170px]" title={report.modelUsed}>
                {report.modelUsed}
              </strong>
            </div>
          )}
          {report.newlyAddedPersonal.length + report.newlyAddedBusiness.length >
            0 && (
            <div className="pt-1 text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
              Auto-saved +{report.newlyAddedPersonal.length} Personal &amp; +
              {report.newlyAddedBusiness.length} Business
            </div>
          )}
          {report.aiError && (
            <div
              title={report.aiError}
              className="pt-1 text-[11px] text-rose-600 dark:text-rose-400 break-words line-clamp-4"
            >
              {report.aiError}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => {
              setFilterMode(report.newlyVerifiedCount > 0 ? 'new' : 'all');
              setDrawerOpen(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-[#131d17]/90 text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#16231b] transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-500" />
            Domains ({report.items.length})
          </button>

          <button
            type="button"
            onClick={onOpenMxChecker}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-[#24382c] text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-[#16231b] transition-colors cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-teal-500" />
            Check MX
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-slate-100 dark:border-[#1c2b22]/70">
          <button
            type="button"
            disabled={verifying}
            onClick={onReverify}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline disabled:opacity-50 cursor-pointer pt-1"
          >
            {verifying ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RefreshCw className="w-3 h-3" />
            )}
            {verifying ? 'Re-verifying...' : 'Re-run verification'}
          </button>

          {!hasGeminiApiKey && canOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer pt-1"
            >
              <KeyRound className="w-3 h-3" />
              Add AI Key
            </button>
          )}
        </div>
      </div>

      {/* Domain Review Modal */}
      {drawerOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-[#0a0f0c] border border-slate-200 dark:border-[#1c2b22] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1c2b22] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-green-50 dark:bg-green-950/70 text-green-600 dark:text-green-400 flex items-center justify-center">
                    <Bot className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                      Domain Verification &amp; Overrides
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      Toggling a domain updates Pipeline Configuration and re-splits BM &amp; DS immediately.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="px-6 py-3 bg-slate-50/70 dark:bg-black/40 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#1c2b22]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFilterMode('new')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      filterMode === 'new'
                        ? 'bg-zinc-900 text-white dark:bg-[#44d62c] dark:text-[#041106] font-bold'
                        : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-[#16231b]'
                    }`}
                  >
                    Newly Verified ({report.newlyVerifiedCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode('all')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      filterMode === 'all'
                        ? 'bg-zinc-900 text-white dark:bg-[#44d62c] dark:text-[#041106] font-bold'
                        : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-[#16231b]'
                    }`}
                  >
                    All Domains ({report.items.length})
                  </button>
                </div>
                {modeBadge}
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1a291f]/70">
                {visibleItems.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500 dark:text-zinc-400">
                    All domains in this sheet matched existing Pipeline Configuration rules.
                  </div>
                ) : (
                  visibleItems.map((item) => {
                    const isPersonal =
                      item.classification === 'Personal - ISP/ESP domain';
                    return (
                      <div
                        key={item.domain}
                        className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-50/70 dark:hover:bg-[#16231b]/30"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                              {item.domain}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                isPersonal
                                  ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                              }`}
                            >
                              {isPersonal ? 'Personal ISP/ESP' : 'Business / Other'}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#131d17] text-slate-600 dark:text-zinc-300 text-[11px] tabular-nums">
                              {item.rowCount} {item.rowCount === 1 ? 'row' : 'rows'}
                            </span>
                            {item.autoLearned && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium">
                                Saved
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate max-w-xl">
                            {item.reason}
                            {item.mxHosts.length > 0 &&
                              ` • MX: ${item.mxHosts.slice(0, 2).join(', ')}`}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            isPersonal
                              ? onMoveDomainToBusiness(item.domain)
                              : onMoveDomainToPersonal(item.domain)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#24382c] text-[11px] font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer shrink-0"
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                          {isPersonal ? 'Move to Business' : 'Move to Personal'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
