import React from 'react';
import {
  CheckCircle2,
  Globe,
  Loader2,
  PlusCircle,
  Server,
  X,
} from 'lucide-react';
import type { DomainMxCheckResult } from '../../shared/pipelineTypes.ts';

interface MxDomainModalProps {
  open: boolean;
  loading: boolean;
  results: DomainMxCheckResult[];
  personalDomains: string[];
  error: string | null;
  onClose: () => void;
  onAddDomainToPersonal: (domain: string) => void;
}

export const MxDomainModal: React.FC<MxDomainModalProps> = ({
  open,
  loading,
  results,
  personalDomains,
  error,
  onClose,
  onAddDomainToPersonal,
}) => {
  if (!open) return null;

  const personalSet = new Set(personalDomains.map((d) => d.toLowerCase()));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
      <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-[#0d1410] border border-slate-200 dark:border-[#1c2b22] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1c2b22] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950 text-teal-600 dark:text-teal-400 flex items-center justify-center">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                Smart MX-Aware Domain Inspector
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Inspects DNS MX records of custom domains in RDS to help spot regional ISPs before splitting
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="py-12 text-center space-y-3">
              <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mx-auto" />
              <p className="text-sm text-slate-600 dark:text-zinc-300">
                Resolving DNS MX records for custom domains...
              </p>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          ) : results.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-zinc-400">
              No custom/other domains remaining in the current filtered RDS dataset.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1a291f]">
              {results.map((item) => {
                const alreadyPersonal = personalSet.has(item.domain.toLowerCase());
                return (
                  <div
                    key={item.domain}
                    className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold font-mono text-slate-900 dark:text-zinc-100">
                          {item.domain}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-[#131d17] text-slate-600 dark:text-zinc-300">
                          {item.rowCount} {item.rowCount === 1 ? 'row' : 'rows'}
                        </span>
                        {item.likelyPersonalProvider && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            {item.likelyPersonalProvider}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                        <Server className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-mono truncate max-w-md">
                          {item.mxHosts.length > 0
                            ? item.mxHosts.slice(0, 3).join(', ')
                            : item.error || 'No MX records found'}
                        </span>
                      </div>
                    </div>

                    {alreadyPersonal ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" />
                        Moved to Personal ISP/ESP
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAddDomainToPersonal(item.domain)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 cursor-pointer"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        Mark as Personal ISP/ESP
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
