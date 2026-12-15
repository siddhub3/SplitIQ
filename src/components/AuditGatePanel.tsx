import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { AuditGateResult } from '../../shared/pipelineTypes.ts';

interface AuditGatePanelProps {
  auditGate: AuditGateResult;
}

export const AuditGatePanel: React.FC<AuditGatePanelProps> = ({ auditGate }) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div
      className={`rounded-2xl border p-4 space-y-3 transition-colors ${
        auditGate.passed
          ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/20'
          : 'border-rose-300 dark:border-rose-900/80 bg-rose-50/70 dark:bg-rose-950/25'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {auditGate.passed ? (
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          )}
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-zinc-100 truncate">
            Integrity Audit Gate
          </h3>
        </div>
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
            auditGate.passed
              ? 'bg-emerald-600 text-white'
              : 'bg-rose-600 text-white'
          }`}
        >
          {auditGate.passed ? (
            '4/4 PASSED'
          ) : (
            <>
              <Lock className="w-3 h-3" />
              LOCKED
            </>
          )}
        </span>
      </div>

      <div className="space-y-1.5">
        {auditGate.checks.map((chk) => {
          const isExpanded = expandedId === chk.id;
          return (
            <div
              key={chk.id}
              className={`rounded-xl border px-3 py-2 bg-white/90 dark:bg-[#0a0f0c] ${
                chk.passed
                  ? 'border-emerald-200/80 dark:border-emerald-900/50'
                  : 'border-rose-300 dark:border-rose-800/70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  {chk.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                      {chk.label}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
                      {chk.summary}
                    </div>
                  </div>
                </div>

                {chk.details.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : chk.id)}
                    className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                  >
                    Details
                    {isExpanded ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                )}
              </div>

              {isExpanded && chk.details.length > 0 && (
                <ul className="mt-2 pt-2 border-t border-slate-100 dark:border-[#1c2b22] space-y-1 text-[11px] font-mono text-rose-700 dark:text-rose-300 max-h-28 overflow-y-auto">
                  {chk.details.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
