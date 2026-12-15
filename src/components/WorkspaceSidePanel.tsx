import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  History,
  KeyRound,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import {
  AI_PROVIDER_PRESETS,
  DEFAULT_AI_MODEL,
  SEGMENTATION_TIER_ORDER,
  detectAiProvider,
  resolveEffectiveAiModel,
  type AiProvider,
  type Phase1Result,
  type Phase2Result,
  type PipelineSettings,
  type PublicUser,
  type SecurityAuditLogEntry,
  type UserRole,
} from '../../shared/pipelineTypes.ts';
import {
  createAdminUser,
  deleteAdminUser,
  fetchAdminUsers,
  fetchAuditLogs,
  updateAdminUser,
} from '../api.ts';
import { AuditGatePanel } from './AuditGatePanel.tsx';
import { DomainVerificationPanel } from './DomainVerificationPanel.tsx';

export type SidePanelTab = 'summary' | 'history' | 'settings' | 'access';

export interface RunHistoryEntry {
  id: string;
  phase: 'phase1' | 'phase2';
  fileName: string;
  summary: string;
  processingTimeMs: number;
  timestamp: string;
}

interface WorkspaceSidePanelProps {
  open: boolean;
  activeTab: SidePanelTab;
  onTabChange: (tab: SidePanelTab) => void;
  onClose: () => void;
  currentUser: PublicUser;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenChangePassword: () => void;
  onLogout: () => void;
  phase1: Phase1Result | null;
  phase2: Phase2Result | null;
  runHistory: RunHistoryEntry[];
  onClearHistory: () => void;
  onResetPipeline: () => Promise<void>;
  onJumpToPhaseAndTab: (
    phase: 'phase1' | 'phase2',
    subTab: 'bm' | 'ds' | 'eds_final' | 'bm_updated',
  ) => void;
  settings: PipelineSettings;
  onSaveSettings: (
    next: PipelineSettings & { clearGeminiApiKey?: boolean },
    reapply: boolean,
  ) => Promise<void>;
  onResetSettings: () => Promise<PipelineSettings>;
  p1Verifying: boolean;
  onReverifyDomains: () => void;
  onOpenMxChecker: () => void;
  onMoveDomainToPersonal: (domain: string) => void;
  onMoveDomainToBusiness: (domain: string) => void;
  onPendingCountChange: (count: number) => void;
  pendingUsersCount: number;
}

export const WorkspaceSidePanel: React.FC<WorkspaceSidePanelProps> = ({
  open,
  activeTab,
  onTabChange,
  onClose,
  currentUser,
  darkMode,
  onToggleDarkMode,
  onOpenChangePassword,
  onLogout,
  phase1,
  phase2,
  runHistory,
  onClearHistory,
  onResetPipeline,
  onJumpToPhaseAndTab,
  settings,
  onSaveSettings,
  onResetSettings,
  p1Verifying,
  onReverifyDomains,
  onOpenMxChecker,
  onMoveDomainToPersonal,
  onMoveDomainToBusiness,
  onPendingCountChange,
  pendingUsersCount,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const [apiKeyDraft, setApiKeyDraft] = useState('');

  // Ensure non-admins cannot stay on admin-only tabs
  const effectiveTab: SidePanelTab =
    !isAdmin && (activeTab === 'settings' || activeTab === 'access')
      ? 'summary'
      : activeTab;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const initials = (currentUser.name || currentUser.email)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="fixed inset-0 z-40 flex justify-start">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-Over Side Panel */}
      <aside
        aria-label="Workspace side panel"
        className="relative z-10 w-full max-w-[420px] sm:max-w-[460px] h-full bg-white dark:bg-[#0a0f0c] border-r border-slate-200 dark:border-[#1c2b22] shadow-2xl flex flex-col"
      >
        {/* Panel Top Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-[#1c2b22] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg overflow-hidden shadow-xs ring-1 ring-emerald-500/40 bg-[#050807] shrink-0">
              <img
                src="/app-icon.png"
                alt=""
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-zinc-900 dark:text-white truncate">
                Split<span className="text-emerald-600 dark:text-[#44d62c]">IQ</span> Workspace
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                Summary, History, Settings &amp; Controls
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
            aria-label="Close side panel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Panel Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Workspace side panel sections"
          className="px-3 pt-2.5 pb-2 border-b border-slate-200 dark:border-[#1c2b22] bg-slate-50/70 dark:bg-black/40 flex items-center gap-1 overflow-x-auto"
        >
          <PanelTabButton
            active={effectiveTab === 'summary'}
            onClick={() => onTabChange('summary')}
            icon={<BarChart3 className="w-3.5 h-3.5" />}
            label="Summary"
          />
          <PanelTabButton
            active={effectiveTab === 'history'}
            onClick={() => onTabChange('history')}
            icon={<History className="w-3.5 h-3.5" />}
            label="History"
          />
          {isAdmin && (
            <PanelTabButton
              active={effectiveTab === 'settings'}
              onClick={() => onTabChange('settings')}
              icon={<Settings2 className="w-3.5 h-3.5" />}
              label="Settings"
            />
          )}
          {isAdmin && (
            <PanelTabButton
              active={effectiveTab === 'access'}
              onClick={() => onTabChange('access')}
              icon={<Shield className="w-3.5 h-3.5" />}
              label="Access"
              badge={pendingUsersCount > 0 ? pendingUsersCount : undefined}
            />
          )}
        </div>

        {/* Scrollable Tab Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {effectiveTab === 'summary' && (
            <SummaryTabContent
              phase1={phase1}
              phase2={phase2}
              isAdmin={isAdmin}
              hasGeminiApiKey={Boolean(settings.hasGeminiApiKey)}
              p1Verifying={p1Verifying}
              onReverifyDomains={onReverifyDomains}
              onOpenMxChecker={onOpenMxChecker}
              onOpenSettingsTab={() => onTabChange('settings')}
              onMoveDomainToPersonal={onMoveDomainToPersonal}
              onMoveDomainToBusiness={onMoveDomainToBusiness}
              onResetPipeline={onResetPipeline}
              onJumpToPhaseAndTab={(phase, subTab) => {
                onJumpToPhaseAndTab(phase, subTab);
                onClose();
              }}
            />
          )}

          {effectiveTab === 'history' && (
            <HistoryTabContent
              isAdmin={isAdmin}
              runHistory={runHistory}
              onClearHistory={onClearHistory}
            />
          )}

          {effectiveTab === 'settings' && isAdmin && (
            <SettingsTabContent
              settings={settings}
              hasPhase1={Boolean(phase1)}
              apiKeyDraft={apiKeyDraft}
              onApiKeyDraftChange={setApiKeyDraft}
              onSave={onSaveSettings}
              onReset={onResetSettings}
            />
          )}

          {effectiveTab === 'access' && isAdmin && (
            <AccessTabContent
              currentUser={currentUser}
              onPendingCountChange={onPendingCountChange}
            />
          )}
        </div>

        {/* Pinned Account Footer */}
        <div className="p-3.5 border-t border-slate-200 dark:border-[#1c2b22] bg-slate-50/80 dark:bg-black/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-green-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
              {initials || 'U'}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {currentUser.name}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                    isAdmin
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-slate-200 text-slate-700 dark:bg-[#131d17] dark:text-zinc-300'
                  }`}
                >
                  {currentUser.role}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                {currentUser.email}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {darkMode ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onOpenChangePassword}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
              title="Change password"
              aria-label="Change password"
            >
              <KeyRound className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Out</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};

const PanelTabButton: React.FC<{
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: number;
}> = ({ active, onClick, icon, label, badge }) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
      active
        ? 'bg-zinc-900 text-white dark:bg-[#44d62c] dark:text-[#041106] font-bold shadow-xs'
        : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-[#16231b]'
    }`}
  >
    {icon}
    <span>{label}</span>
    {badge !== undefined && badge > 0 && (
      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">
        {badge}
      </span>
    )}
  </button>
);

/* ==================== TAB 1: SUMMARY ==================== */

const SummaryTabContent: React.FC<{
  phase1: Phase1Result | null;
  phase2: Phase2Result | null;
  isAdmin: boolean;
  hasGeminiApiKey: boolean;
  p1Verifying: boolean;
  onReverifyDomains: () => void;
  onOpenMxChecker: () => void;
  onOpenSettingsTab: () => void;
  onMoveDomainToPersonal: (domain: string) => void;
  onMoveDomainToBusiness: (domain: string) => void;
  onResetPipeline: () => Promise<void>;
  onJumpToPhaseAndTab: (
    phase: 'phase1' | 'phase2',
    subTab: 'bm' | 'ds' | 'eds_final' | 'bm_updated',
  ) => void;
}> = ({
  phase1,
  phase2,
  isAdmin,
  hasGeminiApiKey,
  p1Verifying,
  onReverifyDomains,
  onOpenMxChecker,
  onOpenSettingsTab,
  onMoveDomainToPersonal,
  onMoveDomainToBusiness,
  onResetPipeline,
  onJumpToPhaseAndTab,
}) => {
  if (!phase1 && !phase2) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-200 dark:border-[#1c2b22] p-6 text-center space-y-2">
        <BarChart3 className="w-7 h-7 text-slate-400 mx-auto" />
        <div className="text-sm font-semibold text-slate-700 dark:text-zinc-200">
          No Active Pipeline Session
        </div>
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          Upload an RDS sheet in the workspace to view row breakdowns, domain verification details, and Phase 2 audit checks here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {phase1 && (
        <div className="surface-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-300">
              Phase 1 • RDS Breakdown
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              {phase1.stats.processingTimeMs} ms
            </span>
          </div>

          <div className="text-xs font-medium text-slate-700 dark:text-zinc-200 truncate">
            File: <span className="font-mono">{phase1.fileName}</span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
            <div className="rounded-xl bg-slate-50 dark:bg-[#0d1410]/70 border border-slate-200/70 dark:border-[#1c2b22] py-2 px-1">
              <div className="text-[10px] text-slate-500 dark:text-zinc-400">Raw</div>
              <div className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                {phase1.stats.totalRawRows.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/50 py-2 px-1">
              <div className="text-[10px] text-amber-700 dark:text-amber-300">Dupes Cut</div>
              <div className="text-sm font-bold text-amber-800 dark:text-amber-200">
                {phase1.stats.duplicatesRemoved.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-rose-50/60 dark:bg-rose-950/25 border border-rose-200/70 dark:border-rose-900/50 py-2 px-1">
              <div className="text-[10px] text-rose-700 dark:text-rose-300">Filtered</div>
              <div className="text-sm font-bold text-rose-800 dark:text-rose-200">
                {phase1.stats.filteredOutTotal.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onJumpToPhaseAndTab('phase1', 'bm')}
              className="text-left rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/30 p-2.5 hover:border-emerald-400 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                <span>BM Review</span>
                <Building2 className="w-3.5 h-3.5" />
              </div>
              <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                {phase1.stats.bmCount.toLocaleString()}
              </div>
            </button>
            <button
              type="button"
              onClick={() => onJumpToPhaseAndTab('phase1', 'ds')}
              className="text-left rounded-xl border border-teal-200/80 dark:border-teal-900/60 bg-teal-50/50 dark:bg-teal-950/30 p-2.5 hover:border-teal-400 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                <span>DS Enrichment</span>
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                {phase1.stats.dsCount.toLocaleString()}
              </div>
            </button>
          </div>
        </div>
      )}

      {phase1?.domainVerification && (
        <DomainVerificationPanel
          report={phase1.domainVerification}
          hasGeminiApiKey={hasGeminiApiKey}
          canOpenSettings={isAdmin}
          verifying={p1Verifying}
          onReverify={onReverifyDomains}
          onOpenSettings={onOpenSettingsTab}
          onOpenMxChecker={onOpenMxChecker}
          onMoveDomainToPersonal={onMoveDomainToPersonal}
          onMoveDomainToBusiness={onMoveDomainToBusiness}
        />
      )}

      {phase2 && (
        <>
          <div className="surface-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-300">
                Phase 2 • Tiers &amp; Outputs
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {phase2.stats.processingTimeMs} ms
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onJumpToPhaseAndTab('phase2', 'eds_final')}
                className="text-left rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/25 p-2.5 hover:border-emerald-400 cursor-pointer"
              >
                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Final Consumers
                </div>
                <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                  {phase2.stats.edsFinalConsumerCount.toLocaleString()}
                </div>
              </button>
              <button
                type="button"
                onClick={() => onJumpToPhaseAndTab('phase2', 'bm_updated')}
                className="text-left rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/25 p-2.5 hover:border-emerald-400 cursor-pointer"
              >
                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Updated BM (+{phase2.stats.newlyMovedBusinessCount})
                </div>
                <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                  {phase2.stats.updatedTotalBmCount.toLocaleString()}
                </div>
              </button>
            </div>

            <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-[#1c2b22]/70">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                <span className="font-semibold">Segmentation Tiers</span>
                <span className="tabular-nums">
                  {phase2.stats.segmentationBreakdown.upgradedFromRep} REP upgraded
                </span>
              </div>
              {SEGMENTATION_TIER_ORDER.map((tier) => {
                const count =
                  phase2.stats.segmentationBreakdown.tierCounts[tier] ?? 0;
                const total = Math.max(1, phase2.stats.edsFinalConsumerCount);
                const pct = Math.round((count / total) * 100);
                return (
                  <div key={tier} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="text-slate-600 dark:text-zinc-300 truncate">
                        {tier}
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-zinc-200">
                        {count.toLocaleString()} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-[#131d17] overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 to-green-500 rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <AuditGatePanel auditGate={phase2.auditGate} />
        </>
      )}

      {(phase1 || phase2) && (
        <button
          type="button"
          onClick={onResetPipeline}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-rose-200 dark:border-rose-900/70 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          New Project (Reset Workspace)
        </button>
      )}
    </div>
  );
};

/* ==================== TAB 2: HISTORY ==================== */

const HistoryTabContent: React.FC<{
  isAdmin: boolean;
  runHistory: RunHistoryEntry[];
  onClearHistory: () => void;
}> = ({ isAdmin, runHistory, onClearHistory }) => {
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const loadAudit = async () => {
    if (!isAdmin) return;
    setLoadingLogs(true);
    try {
      const res = await fetchAuditLogs();
      setAuditLogs(res.logs);
    } catch {
      // ignore
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    loadAudit();
  }, [isAdmin]);

  return (
    <div className="space-y-4">
      {/* File Processing History */}
      <div className="surface-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-emerald-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-300">
              Recent Sheet Runs ({runHistory.length})
            </h3>
          </div>
          {runHistory.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {runHistory.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-zinc-400 py-3 text-center">
            Uploaded RDS and EDS runs will appear here automatically.
          </p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
            {runHistory.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200/80 dark:border-[#1c2b22] bg-slate-50/70 dark:bg-[#0d1410]/60 p-2.5 space-y-1 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                      item.phase === 'phase1'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                    }`}
                  >
                    {item.phase === 'phase1' ? 'Phase 1 RDS' : 'Phase 2 EDS'}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono tabular-nums">
                    {new Date(item.timestamp).toLocaleTimeString()} • {item.processingTimeMs}ms
                  </span>
                </div>
                <div className="font-mono font-semibold text-slate-800 dark:text-zinc-100 truncate">
                  {item.fileName}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {item.summary}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Security & Export Audit Activity (Admin only) */}
      {isAdmin && (
        <div className="surface-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <History className="w-4 h-4 text-emerald-500" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-300">
                Security &amp; Export Log
              </h3>
            </div>
            <button
              type="button"
              onClick={loadAudit}
              disabled={loadingLogs}
              className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loadingLogs ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div className="space-y-1.5 max-h-80 overflow-y-auto pr-0.5">
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-zinc-400 py-3 text-center">
                No audit events recorded yet.
              </p>
            ) : (
              auditLogs.slice(0, 40).map((log) => (
                <div
                  key={log.id}
                  className="rounded-lg border border-slate-100 dark:border-[#1c2b22]/80 bg-slate-50/50 dark:bg-[#0d1410]/40 px-2.5 py-2 text-[11px] space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-slate-800 dark:text-zinc-200 truncate">
                      {log.eventType}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono shrink-0">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-slate-600 dark:text-zinc-400 truncate">
                    {log.actorEmail} {log.targetEmail ? `→ ${log.targetEmail}` : ''}
                  </div>
                  <div className="text-slate-500 dark:text-zinc-400">
                    {log.detail}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ==================== TAB 3: SETTINGS (ADMIN) ==================== */

const SettingsTabContent: React.FC<{
  settings: PipelineSettings;
  hasPhase1: boolean;
  apiKeyDraft: string;
  onApiKeyDraftChange: (v: string) => void;
  onSave: (
    next: PipelineSettings & { clearGeminiApiKey?: boolean },
    reapply: boolean,
  ) => Promise<void>;
  onReset: () => Promise<PipelineSettings>;
}> = ({
  settings,
  hasPhase1,
  apiKeyDraft,
  onApiKeyDraftChange,
  onSave,
  onReset,
}) => {
  const [baseCrmUrl, setBaseCrmUrl] = useState(settings.baseCrmUrl);
  const [rolePrefixes, setRolePrefixes] = useState<string[]>(settings.rolePrefixes);
  const [personalDomains, setPersonalDomains] = useState<string[]>(
    settings.personalDomains,
  );
  const [knownBusinessDomains, setKnownBusinessDomains] = useState<string[]>(
    settings.knownBusinessDomains ?? [],
  );
  const [aiVerificationEnabled, setAiVerificationEnabled] = useState<boolean>(
    settings.aiVerificationEnabled ?? true,
  );
  const [aiProvider, setAiProvider] = useState<AiProvider>(
    settings.aiProvider ?? 'auto',
  );
  const [aiBaseUrl, setAiBaseUrl] = useState<string>(settings.aiBaseUrl ?? '');
  const [aiModel, setAiModel] = useState<string>(
    settings.aiModel || DEFAULT_AI_MODEL,
  );
  const [showApiKey, setShowApiKey] = useState(false);
  const [clearApiKey, setClearApiKey] = useState(false);
  const [savingKeyOnly, setSavingKeyOnly] = useState(false);
  const [keySavedBanner, setKeySavedBanner] = useState<string | null>(null);

  const [newPrefix, setNewPrefix] = useState('');
  const [newDomain, setNewDomain] = useState('');
  const [newBusinessDomain, setNewBusinessDomain] = useState('');
  const [reapply, setReapply] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Preserve unsaved apiKeyDraft when settings refresh in background or user switches tabs
  useEffect(() => {
    setBaseCrmUrl(settings.baseCrmUrl);
    setRolePrefixes(settings.rolePrefixes);
    setPersonalDomains(settings.personalDomains);
    setKnownBusinessDomains(settings.knownBusinessDomains ?? []);
    setAiVerificationEnabled(settings.aiVerificationEnabled ?? true);
    setAiProvider(settings.aiProvider ?? 'auto');
    setAiBaseUrl(settings.aiBaseUrl ?? '');
    setAiModel(settings.aiModel || DEFAULT_AI_MODEL);
    setClearApiKey(false);
  }, [settings]);

  const effectiveResolvedProvider = detectAiProvider(
    apiKeyDraft,
    aiProvider,
    aiBaseUrl,
    aiModel,
  );
  const activePreset = AI_PROVIDER_PRESETS[effectiveResolvedProvider];

  const handleProviderChange = (nextProvider: AiProvider) => {
    setAiProvider(nextProvider);
    const nextResolved = detectAiProvider(
      apiKeyDraft,
      nextProvider,
      aiBaseUrl,
      aiModel,
    );
    setAiModel((prev) => resolveEffectiveAiModel(nextResolved, prev));
  };

  const handleApiKeyInput = (val: string) => {
    onApiKeyDraftChange(val);
    setClearApiKey(false);
    setKeySavedBanner(null);
    if (aiProvider === 'auto' && val.trim().length >= 4) {
      const detected = detectAiProvider(val, 'auto', aiBaseUrl, aiModel);
      setAiModel((prev) => resolveEffectiveAiModel(detected, prev));
    }
  };

  const addTokens = (
    raw: string,
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    clearInput: () => void,
  ) => {
    const tokens = raw
      .split(/[\s,;]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) return;
    setter((prev) => Array.from(new Set([...prev, ...tokens])));
    clearInput();
  };

  const buildPayload = (overrideClearKey?: boolean): PipelineSettings & { clearGeminiApiKey?: boolean } => {
    const cleanKey = apiKeyDraft.trim();
    const resolvedProv = detectAiProvider(cleanKey, aiProvider, aiBaseUrl, aiModel);
    const syncedModel = resolveEffectiveAiModel(resolvedProv, aiModel);
    return {
      baseCrmUrl: baseCrmUrl.trim(),
      rolePrefixes,
      personalDomains,
      knownBusinessDomains,
      aiVerificationEnabled,
      aiProvider,
      aiBaseUrl: aiBaseUrl.trim(),
      aiModel: syncedModel,
      geminiApiKey: cleanKey || undefined,
      clearGeminiApiKey: overrideClearKey ?? clearApiKey,
    };
  };

  const handleSaveKeyOnly = async () => {
    if (!apiKeyDraft.trim() && !clearApiKey) return;
    setSavingKeyOnly(true);
    setError(null);
    setKeySavedBanner(null);
    try {
      const payload = buildPayload();
      await onSave(payload, false);
      onApiKeyDraftChange('');
      setClearApiKey(false);
      setKeySavedBanner(
        clearApiKey
          ? 'Saved API key cleared.'
          : `Saved ${activePreset.label} key cleanly (Model: ${payload.aiModel}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save API key');
    } finally {
      setSavingKeyOnly(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    setKeySavedBanner(null);
    try {
      const hadNewKey = apiKeyDraft.trim().length > 0;
      const payload = buildPayload();
      await onSave(payload, reapply && hasPhase1);
      if (hadNewKey || clearApiKey) {
        onApiKeyDraftChange('');
      }
      setClearApiKey(false);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setError(null);
    try {
      const defaults = await onReset();
      setBaseCrmUrl(defaults.baseCrmUrl);
      setRolePrefixes(defaults.rolePrefixes);
      setPersonalDomains(defaults.personalDomains);
      setKnownBusinessDomains(defaults.knownBusinessDomains ?? []);
      setAiVerificationEnabled(defaults.aiVerificationEnabled ?? true);
      setAiProvider(defaults.aiProvider ?? 'auto');
      setAiBaseUrl(defaults.aiBaseUrl ?? '');
      setAiModel(defaults.aiModel || DEFAULT_AI_MODEL);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset settings');
    } finally {
      setSaving(false);
    }
  };

  const savedProviderLabel =
    settings.resolvedAiProvider && settings.resolvedAiProvider in AI_PROVIDER_PRESETS
      ? AI_PROVIDER_PRESETS[settings.resolvedAiProvider].label
      : 'AI Provider';

  return (
    <div className="space-y-4">
      {error && (
        <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {savedNotice && (
        <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
          Settings saved cleanly.
        </div>
      )}

      {/* AI Config */}
      <div className="surface-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Bot className="w-4 h-4 text-green-500" />
            <span className="text-xs font-bold text-slate-900 dark:text-zinc-100">
              AI Domain Check (Any Key)
            </span>
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={aiVerificationEnabled}
              onChange={(e) => setAiVerificationEnabled(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            Enabled
          </label>
        </div>

        {/* Active Stored Key Status */}
        {settings.hasGeminiApiKey && !clearApiKey && (
          <div className="rounded-lg border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/40 px-2.5 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Saved Key Active ({savedProviderLabel})</span>
              </div>
              <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 truncate mt-0.5">
                {settings.maskedGeminiApiKey}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                setSavingKeyOnly(true);
                setError(null);
                try {
                  onApiKeyDraftChange('');
                  await onSave(buildPayload(true), false);
                  setKeySavedBanner('Saved API key removed.');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Failed to clear key');
                } finally {
                  setSavingKeyOnly(false);
                }
              }}
              disabled={savingKeyOnly || saving}
              className="px-2 py-1 rounded-md text-[11px] font-semibold border border-rose-200 dark:border-rose-800 bg-white dark:bg-[#0d1410] text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
            >
              Remove
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="ai-provider-select"
              className="block text-[11px] font-semibold text-slate-600 dark:text-zinc-400 mb-1"
            >
              Provider
            </label>
            <select
              id="ai-provider-select"
              value={aiProvider}
              onChange={(e) => handleProviderChange(e.target.value as AiProvider)}
              className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100"
            >
              <option value="auto">Auto-Detect Key</option>
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic Claude</option>
              <option value="openrouter">OpenRouter</option>
              <option value="groq">Groq</option>
              <option value="custom">Custom Compatible</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="ai-model-input"
              className="block text-[11px] font-semibold text-slate-600 dark:text-zinc-400 mb-1"
            >
              Model
            </label>
            <input
              id="ai-model-input"
              type="text"
              list="ai-model-suggestions"
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              placeholder={activePreset.defaultModel}
              className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100"
            />
            <datalist id="ai-model-suggestions">
              {activePreset.suggestedModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
        </div>

        {(aiProvider === 'custom' || aiBaseUrl.trim().length > 0) && (
          <div>
            <label
              htmlFor="ai-base-url-input"
              className="block text-[11px] font-semibold text-slate-600 dark:text-zinc-400 mb-1"
            >
              API Base URL (OpenAI-compatible `/v1`)
            </label>
            <input
              id="ai-base-url-input"
              type="url"
              value={aiBaseUrl}
              onChange={(e) => setAiBaseUrl(e.target.value)}
              placeholder="https://api.deepseek.com/v1"
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="ai-api-key-input"
              className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400"
            >
              {settings.hasGeminiApiKey ? 'Replace API Key' : 'API Key'}
            </label>
            {apiKeyDraft.trim().length > 0 && (
              <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                Detected: {activePreset.label}
              </span>
            )}
          </div>

          <div className="flex gap-1.5">
            <div className="relative flex-1">
              <input
                id="ai-api-key-input"
                type={showApiKey ? 'text' : 'password'}
                value={apiKeyDraft}
                onChange={(e) => handleApiKeyInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && apiKeyDraft.trim()) {
                    e.preventDefault();
                    void handleSaveKeyOnly();
                  }
                }}
                autoComplete="off"
                spellCheck={false}
                placeholder={activePreset.keyPlaceholder}
                className="w-full pl-2.5 pr-8 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                {showApiKey ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={handleSaveKeyOnly}
              disabled={savingKeyOnly || saving || !apiKeyDraft.trim()}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-45 cursor-pointer shrink-0"
            >
              {savingKeyOnly ? 'Saving...' : 'Save Key'}
            </button>
          </div>

          {apiKeyDraft.trim().length > 0 && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              Unsaved key in box — click <strong>Save Key</strong> above or{' '}
              <strong>Save Settings</strong> below.
            </p>
          )}
          {keySavedBanner && (
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              {keySavedBanner}
            </p>
          )}
        </div>
      </div>

      {/* Base CRM URL */}
      <div className="surface-card p-3.5 space-y-1.5">
        <label className="block text-xs font-bold text-slate-800 dark:text-zinc-200">
          Base CRM URL
        </label>
        <input
          type="url"
          value={baseCrmUrl}
          onChange={(e) => setBaseCrmUrl(e.target.value)}
          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100"
        />
      </div>

      {/* Role Prefixes */}
      <ChipListEditor
        title={`Role Prefixes (${rolePrefixes.length})`}
        items={rolePrefixes}
        inputValue={newPrefix}
        onInputChange={setNewPrefix}
        placeholder="Add role prefix..."
        badgeClass="bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60"
        onAdd={() => addTokens(newPrefix, setRolePrefixes, () => setNewPrefix(''))}
        onRemove={(val) =>
          setRolePrefixes((prev) => prev.filter((x) => x !== val))
        }
      />

      {/* Personal Domains */}
      <ChipListEditor
        title={`Personal ISP/ESP Domains (${personalDomains.length})`}
        items={personalDomains}
        inputValue={newDomain}
        onInputChange={setNewDomain}
        placeholder="Add personal domain..."
        badgeClass="bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border-teal-200/80 dark:border-teal-800/60"
        onAdd={() => addTokens(newDomain, setPersonalDomains, () => setNewDomain(''))}
        onRemove={(val) =>
          setPersonalDomains((prev) => prev.filter((x) => x !== val))
        }
      />

      {/* Known Business Domains */}
      <ChipListEditor
        title={`Known Business Domains (${knownBusinessDomains.length})`}
        items={knownBusinessDomains}
        inputValue={newBusinessDomain}
        onInputChange={setNewBusinessDomain}
        placeholder="Add business domain..."
        badgeClass="bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60"
        onAdd={() =>
          addTokens(newBusinessDomain, setKnownBusinessDomains, () =>
            setNewBusinessDomain(''),
          )
        }
        onRemove={(val) =>
          setKnownBusinessDomains((prev) => prev.filter((x) => x !== val))
        }
      />

      {hasPhase1 && (
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={reapply}
            onChange={(e) => setReapply(e.target.checked)}
            className="rounded border-slate-300 text-emerald-600"
          />
          Re-apply rules to active Phase 1 session
        </label>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={handleReset}
          disabled={saving}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Defaults
        </button>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 text-white shadow-xs disabled:opacity-50 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </div>
    </div>
  );
};

const ChipListEditor: React.FC<{
  title: string;
  items: string[];
  inputValue: string;
  onInputChange: (v: string) => void;
  placeholder: string;
  badgeClass: string;
  onAdd: () => void;
  onRemove: (val: string) => void;
}> = ({
  title,
  items,
  inputValue,
  onInputChange,
  placeholder,
  badgeClass,
  onAdd,
  onRemove,
}) => (
  <div className="surface-card p-3.5 space-y-2">
    <div className="text-xs font-bold text-slate-800 dark:text-zinc-200">
      {title}
    </div>
    <div className="flex gap-1.5">
      <input
        type="text"
        value={inputValue}
        onChange={(e) => onInputChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onAdd();
          }
        }}
        placeholder={placeholder}
        className="flex-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100"
      />
      <button
        type="button"
        onClick={onAdd}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-[#44d62c] text-white dark:text-[#041106] text-xs font-bold cursor-pointer"
      >
        <Plus className="w-3 h-3" />
        Add
      </button>
    </div>
    <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto pt-0.5">
      {items.map((item) => (
        <span
          key={item}
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono border ${badgeClass}`}
        >
          {item}
          <button
            type="button"
            onClick={() => onRemove(item)}
            className="hover:text-rose-600 cursor-pointer"
            aria-label={`Remove ${item}`}
          >
            <X className="w-2.5 h-2.5" />
          </button>
        </span>
      ))}
    </div>
  </div>
);

/* ==================== TAB 4: ACCESS CONTROL (ADMIN) ==================== */

const AccessTabContent: React.FC<{
  currentUser: PublicUser;
  onPendingCountChange: (count: number) => void;
}> = ({ currentUser, onPendingCountChange }) => {
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('analyst');
  const [newCanExport, setNewCanExport] = useState(true);
  const [newMustChange, setNewMustChange] = useState(true);
  const [creating, setCreating] = useState(false);

  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');

  const loadUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminUsers();
      setUsers(res.users);
      onPendingCountChange(
        res.users.filter((u) => u.status === 'pending').length,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await createAdminUser({
        name: newName,
        email: newEmail,
        password: newPassword,
        role: newRole,
        canExport: newCanExport,
        mustChangePassword: newMustChange,
      });
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setShowCreate(false);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdate = async (
    id: number,
    payload: Parameters<typeof updateAdminUser>[1],
  ) => {
    setError(null);
    try {
      await updateAdminUser(id, payload);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user');
    }
  };

  const handleDelete = async (id: number) => {
    setError(null);
    try {
      await deleteAdminUser(id);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete user');
    }
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-300">
          Users ({users.length})
        </span>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5" />
          {showCreate ? 'Cancel' : 'Add User'}
        </button>
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreateUser} className="surface-card p-3.5 space-y-2.5">
          <input
            type="text"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Full Name"
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806]"
          />
          <input
            type="email"
            required
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="Work Email"
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806]"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Temp password (10+)"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806]"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806]"
            >
              <option value="analyst">Analyst</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-zinc-300">
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={newRole === 'admin' ? true : newCanExport}
                disabled={newRole === 'admin'}
                onChange={(e) => setNewCanExport(e.target.checked)}
              />
              Can Export
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={newMustChange}
                onChange={(e) => setNewMustChange(e.target.checked)}
              />
              Must Change Pw
            </label>
          </div>
          <button
            type="submit"
            disabled={creating}
            className="w-full py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
          >
            {creating ? 'Creating...' : 'Create User'}
          </button>
        </form>
      )}

      <div className="space-y-2.5">
        {loading && users.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">Loading users...</p>
        ) : (
          users.map((u) => {
            const isSelf = u.id === currentUser.id;
            return (
              <div key={u.id} className="surface-card p-3 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-zinc-100 truncate">
                      {u.name} {isSelf && <span className="text-emerald-500">(You)</span>}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 truncate">
                      {u.email}
                    </div>
                  </div>
                  {u.status === 'active' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
                      <CheckCircle2 className="w-3 h-3" />
                      Active
                    </span>
                  ) : u.status === 'pending' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 shrink-0">
                      <ShieldAlert className="w-3 h-3" />
                      Pending
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 shrink-0">
                      Disabled
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-[#1c2b22]/70">
                  <div className="flex items-center gap-1.5">
                    <select
                      value={u.role}
                      disabled={isSelf}
                      onChange={(e) =>
                        handleUpdate(u.id, { role: e.target.value as UserRole })
                      }
                      className="px-2 py-1 rounded-md border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#0d1410] text-[11px] disabled:opacity-50"
                    >
                      <option value="analyst">Analyst</option>
                      <option value="admin">Admin</option>
                    </select>

                    <button
                      type="button"
                      disabled={u.role === 'admin'}
                      onClick={() => handleUpdate(u.id, { canExport: !u.canExport })}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer disabled:opacity-50 ${
                        u.role === 'admin' || u.canExport
                          ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800'
                          : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-[#131d17] dark:text-zinc-400 dark:border-[#24382c]'
                      }`}
                    >
                      {u.role === 'admin' || u.canExport ? 'Export: On' : 'Export: Off'}
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {u.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => handleUpdate(u.id, { status: 'active' })}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <UserCheck className="w-3 h-3" />
                        Approve
                      </button>
                    )}

                    {u.status === 'active' && !isSelf && (
                      <button
                        type="button"
                        onClick={() => handleUpdate(u.id, { status: 'disabled' })}
                        className="p-1 rounded-md border border-slate-200 dark:border-[#24382c] text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                        title="Disable user"
                      >
                        <UserX className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {u.status === 'disabled' && (
                      <button
                        type="button"
                        onClick={() => handleUpdate(u.id, { status: 'active' })}
                        className="px-2 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Enable
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setResetUserId(resetUserId === u.id ? null : u.id);
                        setResetPwValue('');
                      }}
                      className="p-1 rounded-md border border-slate-200 dark:border-[#24382c] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
                      title="Reset password"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>

                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => handleDelete(u.id)}
                        className="p-1 rounded-md border border-slate-200 dark:border-[#24382c] text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Delete user"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {resetUserId === u.id && (
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="password"
                      value={resetPwValue}
                      onChange={(e) => setResetPwValue(e.target.value)}
                      placeholder="New password (10+ chars)"
                      className="flex-1 px-2 py-1 text-[11px] rounded-md border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await handleUpdate(u.id, {
                          newPassword: resetPwValue,
                          mustChangePassword: true,
                        });
                        setResetUserId(null);
                        setResetPwValue('');
                      }}
                      className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
