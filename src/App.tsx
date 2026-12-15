import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  FilePlus2,
  Info,
  Lock,
  LogOut,
  Moon,
  PanelLeft,
  RefreshCw,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  BM_OUTPUT_COLUMNS,
  DEFAULT_AI_MODEL,
  DEFAULT_BASE_CRM_URL,
  DEFAULT_PERSONAL_DOMAINS,
  DEFAULT_ROLE_PREFIXES,
  DS_OUTPUT_COLUMNS,
  EDS_FINAL_COLUMNS,
  RDS_FILTERED_COLUMNS,
  type DomainMxCheckResult,
  type EmailClassification,
  type Phase1Result,
  type Phase2Result,
  type PipelineSettings,
  type PublicUser,
} from '../shared/pipelineTypes.ts';
import {
  checkCustomDomains,
  clearSession,
  fetchAdminUsers,
  fetchAuthMe,
  fetchSession,
  getExportUrl,
  logout,
  reclassifyPhase1,
  resetSettings,
  runSamplePhase1,
  runSamplePhase2,
  saveSettings,
  uploadWithProgress,
  verifyPhase1Domains,
  type Phase1ProcessResponse,
} from './api.ts';
import { ChangePasswordModal } from './components/ChangePasswordModal.tsx';
import { DataTable } from './components/DataTable.tsx';
import { DropzoneCard } from './components/DropzoneCard.tsx';
import { LoginPage } from './components/LoginPage.tsx';
import { MxDomainModal } from './components/MxDomainModal.tsx';
import {
  WorkspaceSidePanel,
  type RunHistoryEntry,
  type SidePanelTab,
} from './components/WorkspaceSidePanel.tsx';

type ActivePhase = 'phase1' | 'phase2';
type Phase1Tab = 'rds' | 'bm' | 'ds';
type Phase2Tab = 'eds_final' | 'bm_updated';

const HISTORY_STORAGE_KEY = 'crm_pipeline_run_history';

function loadSavedHistory(): RunHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 25) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = localStorage.getItem('crm_pipeline_theme');
    if (saved) return saved === 'dark';
    return true;
  });

  const [activePhase, setActivePhase] = useState<ActivePhase>('phase1');
  const [phase1Tab, setPhase1Tab] = useState<Phase1Tab>('bm');
  const [phase2Tab, setPhase2Tab] = useState<Phase2Tab>('eds_final');

  const [settings, setSettings] = useState<PipelineSettings>({
    baseCrmUrl: DEFAULT_BASE_CRM_URL,
    rolePrefixes: DEFAULT_ROLE_PREFIXES,
    personalDomains: DEFAULT_PERSONAL_DOMAINS,
    knownBusinessDomains: [],
    aiVerificationEnabled: true,
    aiProvider: 'auto',
    aiBaseUrl: '',
    aiModel: DEFAULT_AI_MODEL,
    hasGeminiApiKey: false,
  });

  const [phase1, setPhase1] = useState<Phase1Result | null>(null);
  const [phase2, setPhase2] = useState<Phase2Result | null>(null);
  const [initializing, setInitializing] = useState(false);

  const [authLoading, setAuthLoading] = useState(true);
  const [authUser, setAuthUser] = useState<PublicUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [pendingUsersCount, setPendingUsersCount] = useState(0);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  // Collapsible Website Side Panel state
  const [sidePanelOpen, setSidePanelOpen] = useState(false);
  const [sidePanelTab, setSidePanelTab] = useState<SidePanelTab>('summary');
  const [showReplaceDropzone, setShowReplaceDropzone] = useState(false);
  const [useAiForPhase1, setUseAiForPhase1] = useState(true);

  const [runHistory, setRunHistory] = useState<RunHistoryEntry[]>(loadSavedHistory);

  const [p1Loading, setP1Loading] = useState(false);
  const [p1Progress, setP1Progress] = useState(0);
  const [p1Stage, setP1Stage] = useState<'uploading' | 'processing' | null>(null);
  const [p1Error, setP1Error] = useState<string | null>(null);
  const [p1Verifying, setP1Verifying] = useState(false);

  const [p2Loading, setP2Loading] = useState(false);
  const [p2Progress, setP2Progress] = useState(0);
  const [p2Stage, setP2Stage] = useState<'uploading' | 'processing' | null>(null);
  const [p2Error, setP2Error] = useState<string | null>(null);

  const [mxModalOpen, setMxModalOpen] = useState(false);
  const [mxLoading, setMxLoading] = useState(false);
  const [mxResults, setMxResults] = useState<DomainMxCheckResult[]>([]);
  const [mxError, setMxError] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('crm_pipeline_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    setShowReplaceDropzone(false);
  }, [activePhase]);

  const appendHistory = (entry: Omit<RunHistoryEntry, 'id' | 'timestamp'>) => {
    setRunHistory((prev) => {
      const next: RunHistoryEntry[] = [
        {
          ...entry,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ].slice(0, 25);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota issues
      }
      return next;
    });
  };

  useEffect(() => {
    fetchAuthMe()
      .then((auth) => {
        setAuthUser(auth.user);
        setNeedsSetup(auth.needsSetup);
      })
      .catch(() => {
        setAuthUser(null);
      })
      .finally(() => setAuthLoading(false));
  }, []);

  useEffect(() => {
    if (!authUser) {
      setPhase1(null);
      setPhase2(null);
      setInitializing(false);
      return;
    }

    setInitializing(true);
    fetchSession()
      .then((session) => {
        setSettings(session.settings);
        setUseAiForPhase1(Boolean(session.settings.aiVerificationEnabled));
        setPhase1(session.phase1);
        setPhase2(session.phase2);
        if (session.phase2) setActivePhase('phase2');
      })
      .catch(() => {})
      .finally(() => setInitializing(false));

    if (authUser.role === 'admin') {
      fetchAdminUsers()
        .then((res) => {
          setPendingUsersCount(
            res.users.filter((u) => u.status === 'pending').length,
          );
        })
        .catch(() => {});
    } else {
      setPendingUsersCount(0);
    }
  }, [authUser?.id, authUser?.role]);

  const openPanel = (tab: SidePanelTab) => {
    setSidePanelTab(tab);
    setSidePanelOpen(true);
  };

  const recordPhase1Run = (res: Phase1ProcessResponse) => {
    appendHistory({
      phase: 'phase1',
      fileName: res.fileName,
      summary: `${res.stats.totalRawRows} raw → ${res.stats.bmCount} BM • ${res.stats.dsCount} DS (${res.stats.duplicatesRemoved} dupes cut)`,
      processingTimeMs: res.stats.processingTimeMs,
    });
  };

  const recordPhase2Run = (res: Phase2Result) => {
    appendHistory({
      phase: 'phase2',
      fileName: res.fileName,
      summary: `${res.stats.edsFinalConsumerCount} Consumers • ${res.stats.updatedTotalBmCount} Total BM • Audit ${res.auditGate.passed ? 'Passed' : 'Locked'}`,
      processingTimeMs: res.stats.processingTimeMs,
    });
  };

  const handlePhase1Upload = async (file: File) => {
    setP1Loading(true);
    setP1Error(null);
    setP1Progress(10);
    setP1Stage('uploading');
    try {
      const result = await uploadWithProgress<Phase1ProcessResponse>(
        `/api/phase1/process?useAi=${useAiForPhase1 ? 'true' : 'false'}`,
        file,
        (pct, stage) => {
          setP1Progress(pct);
          setP1Stage(stage);
        },
      );
      if (result.settings) setSettings(result.settings);
      setPhase1(result);
      setPhase2(null);
      setPhase1Tab('bm');
      setShowReplaceDropzone(false);
      recordPhase1Run(result);
    } catch (err) {
      setP1Error(err instanceof Error ? err.message : 'Phase 1 processing failed');
    } finally {
      setP1Loading(false);
      setP1Stage(null);
    }
  };

  const handlePhase2Upload = async (file: File) => {
    setP2Loading(true);
    setP2Error(null);
    setP2Progress(10);
    setP2Stage('uploading');
    try {
      const result = await uploadWithProgress<Phase2Result>(
        '/api/phase2/process',
        file,
        (pct, stage) => {
          setP2Progress(pct);
          setP2Stage(stage);
        },
      );
      setPhase2(result);
      setPhase2Tab('eds_final');
      setShowReplaceDropzone(false);
      recordPhase2Run(result);
    } catch (err) {
      setP2Error(err instanceof Error ? err.message : 'Phase 2 processing failed');
    } finally {
      setP2Loading(false);
      setP2Stage(null);
    }
  };

  const handleRunSamplePhase1 = async () => {
    setP1Loading(true);
    setP1Error(null);
    setP1Progress(80);
    setP1Stage('processing');
    try {
      const result = await runSamplePhase1(useAiForPhase1);
      if (result.settings) setSettings(result.settings);
      setPhase1(result);
      setPhase2(null);
      setPhase1Tab('bm');
      setShowReplaceDropzone(false);
      recordPhase1Run(result);
    } catch (err) {
      setP1Error(err instanceof Error ? err.message : 'Failed to load sample RDS');
    } finally {
      setP1Loading(false);
      setP1Stage(null);
    }
  };

  const handleRunSamplePhase2 = async () => {
    setP2Loading(true);
    setP2Error(null);
    setP2Progress(80);
    setP2Stage('processing');
    try {
      const result = await runSamplePhase2();
      setPhase2(result);
      setPhase2Tab('eds_final');
      setShowReplaceDropzone(false);
      recordPhase2Run(result);
    } catch (err) {
      setP2Error(err instanceof Error ? err.message : 'Failed to load sample EDS');
    } finally {
      setP2Loading(false);
      setP2Stage(null);
    }
  };

  const handleReverifyDomains = async () => {
    setP1Verifying(true);
    setP1Error(null);
    try {
      const res = await verifyPhase1Domains(useAiForPhase1);
      setPhase1(res.phase1);
      setSettings(res.settings);
      setPhase2(null);
    } catch (err) {
      setP1Error(err instanceof Error ? err.message : 'Failed to verify domains');
    } finally {
      setP1Verifying(false);
    }
  };

  const handleToggleEmailClassification = async (
    email: string,
    classification: EmailClassification,
  ) => {
    try {
      const res = await reclassifyPhase1({ email, classification });
      setPhase1(res.phase1);
      setSettings(res.settings);
      setPhase2(null);
    } catch (err) {
      setP1Error(err instanceof Error ? err.message : 'Failed to reclassify email');
    }
  };

  const handleAddDomainToPersonal = async (domain: string) => {
    try {
      const res = await reclassifyPhase1({ addDomainToSettings: domain });
      setPhase1(res.phase1);
      setSettings(res.settings);
      setPhase2(null);
    } catch (err) {
      setP1Error(err instanceof Error ? err.message : 'Failed to update domain');
    }
  };

  const handleAddDomainToBusiness = async (domain: string) => {
    try {
      const res = await reclassifyPhase1({ addDomainToBusiness: domain });
      setPhase1(res.phase1);
      setSettings(res.settings);
      setPhase2(null);
    } catch (err) {
      setP1Error(err instanceof Error ? err.message : 'Failed to update domain');
    }
  };

  const handleOpenMxChecker = async () => {
    setMxModalOpen(true);
    setMxLoading(true);
    setMxError(null);
    try {
      const res = await checkCustomDomains();
      setMxResults(res.domains);
    } catch (err) {
      setMxError(err instanceof Error ? err.message : 'MX domain check failed');
    } finally {
      setMxLoading(false);
    }
  };

  const handleResetSession = async () => {
    try {
      await clearSession();
    } catch {
      // still clear local view even if session already empty
    }
    setPhase1(null);
    setPhase2(null);
    setP1Error(null);
    setP2Error(null);
    setShowReplaceDropzone(false);
    setActivePhase('phase1');
  };

  const handleLogout = async () => {
    await logout().catch(() => {});
    setAuthUser(null);
    setPhase1(null);
    setPhase2(null);
    setSidePanelOpen(false);
    setMxModalOpen(false);
    setChangePasswordOpen(false);
    setPendingUsersCount(0);
    setActivePhase('phase1');
    try {
      const auth = await fetchAuthMe();
      setNeedsSetup(auth.needsSetup);
    } catch {
      // ignore
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#050706] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-slate-500 dark:text-zinc-400">
          <div className="w-11 h-11 rounded-xl overflow-hidden shadow-sm ring-1 ring-emerald-500/25 bg-[#050807]">
            <img
              src="/app-icon.png"
              alt="CRM Pipeline"
              className="w-full h-full object-cover animate-pulse scale-105"
            />
          </div>
          <span className="text-sm font-medium">Checking secure session...</span>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <LoginPage
        needsSetup={needsSetup}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onAuthenticated={(user) => {
          setNeedsSetup(false);
          setAuthUser(user);
        }}
      />
    );
  }

  const isAdmin = authUser.role === 'admin';
  const canExport = isAdmin || authUser.canExport;

  return (
    <div className="min-h-screen flex flex-col app-ambient-bg">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-3.5 focus:py-2 focus:rounded-xl focus:bg-emerald-600 focus:text-white focus:text-xs focus:font-semibold focus:shadow-lg"
      >
        Skip to main workspace
      </a>

      {/* Minimal Workspace Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-[#1c2b22]/80 bg-white/85 dark:bg-[#050706]/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Open/Close Side Panel Button */}
            <button
              type="button"
              onClick={() => setSidePanelOpen((v) => !v)}
              aria-label="Open side panel"
              aria-expanded={sidePanelOpen}
              className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-[#1c2b22] bg-white dark:bg-[#0d1410] text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-[#16231b] transition-colors cursor-pointer shrink-0"
              title="Open side panel (Summary, History, Settings, Access)"
            >
              <PanelLeft className="w-4 h-4 text-emerald-500" />
              <span className="hidden sm:inline text-xs font-semibold">Panel</span>
              {isAdmin && pendingUsersCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-amber-500" />
              )}
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg overflow-hidden shadow-xs ring-1 ring-emerald-500/40 bg-[#050807] shrink-0">
                <img
                  src="/app-icon.png"
                  alt=""
                  className="w-full h-full object-cover"
                />
              </div>
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-zinc-900 dark:text-white truncate">
                Split<span className="text-emerald-600 dark:text-[#44d62c]">IQ</span>
              </h1>
            </div>

            {/* Clean Phase Switcher */}
            <div className="hidden md:flex items-center gap-1 ml-2 p-1 rounded-xl bg-slate-100/90 dark:bg-[#0d1410] border border-slate-200/80 dark:border-[#1c2b22] whitespace-nowrap">
              <button
                type="button"
                onClick={() => setActivePhase('phase1')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activePhase === 'phase1'
                    ? 'bg-white dark:bg-[#131d17] text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {phase1 ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <span className="w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold flex items-center justify-center">
                    1
                  </span>
                )}
                <span>1. Raw RDS</span>
              </button>

              <button
                type="button"
                onClick={() => setActivePhase('phase2')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activePhase === 'phase2'
                    ? 'bg-white dark:bg-[#131d17] text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {phase2?.auditGate.passed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-[#1a291f] text-slate-700 dark:text-zinc-200 text-[10px] font-bold flex items-center justify-center">
                    2
                  </span>
                )}
                <span>2. Enriched EDS</span>
              </button>
            </div>
          </div>

          {/* Right Panel Shortcuts */}
          <div className="flex items-center gap-1.5 shrink-0">
            {(phase1 || phase2) && (
              <button
                type="button"
                onClick={handleResetSession}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] text-slate-700 dark:text-zinc-200 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 transition-colors cursor-pointer"
                title="Clear current sheets and start a fresh project"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-emerald-500" />
                <span className="hidden sm:inline">New Project</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openPanel('history')}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b]/80 transition-colors cursor-pointer"
              title="View sheet run history & audit log"
            >
              <Clock className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">History</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => openPanel('settings')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b]/80 transition-colors cursor-pointer"
                title="Open Settings in Side Panel"
              >
                <Settings className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Settings</span>
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => openPanel('access')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b]/80 transition-colors cursor-pointer"
                title="Manage user access in Side Panel"
              >
                <Shield className="w-3.5 h-3.5 text-emerald-500" />
                <span className="hidden lg:inline">Access</span>
                {pendingUsersCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">
                    {pendingUsersCount}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-xl border border-slate-200 dark:border-[#1c2b22] bg-white dark:bg-[#0d1410] text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-[#16231b] transition-colors cursor-pointer"
              aria-label="Toggle dark mode"
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="p-2 rounded-xl border border-slate-200 dark:border-[#1c2b22] bg-white dark:bg-[#0d1410] text-slate-500 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Focused Excel Canvas */}
      <main id="main-content" tabIndex={-1} className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 space-y-4 focus:outline-none">
        <div className="sr-only" aria-live="polite">
          {phase2
            ? `Phase 2 active: ${phase2.stats.edsFinalConsumerCount} consumer records, audit gate ${phase2.auditGate.passed ? 'passed' : 'locked'}.`
            : phase1
              ? `Phase 1 active: ${phase1.stats.bmCount} BM rows and ${phase1.stats.dsCount} DS rows.`
              : 'Ready to upload RDS spreadsheet.'}
        </div>
        {/* Mobile Phase Switcher */}
        <div className="grid grid-cols-2 gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setActivePhase('phase1')}
            className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
              activePhase === 'phase1'
                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-[#1c2b22] bg-white dark:bg-[#0d1410] text-slate-600 dark:text-zinc-300'
            }`}
          >
            1. Raw RDS
          </button>
          <button
            type="button"
            onClick={() => setActivePhase('phase2')}
            className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
              activePhase === 'phase2'
                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-[#1c2b22] bg-white dark:bg-[#0d1410] text-slate-600 dark:text-zinc-300'
            }`}
          >
            2. Enriched EDS
          </button>
        </div>

        {initializing ? (
          <div className="py-20 text-center text-sm text-slate-500 dark:text-zinc-400">
            Restoring pipeline session...
          </div>
        ) : activePhase === 'phase1' ? (
          !phase1 ? (
            /* Clean Centered Upload View (Before Phase 1 File) */
            <div className="max-w-xl mx-auto pt-4 sm:pt-8 space-y-3">
              <DropzoneCard
                badge="Step 1 • Raw ERP Export (RDS)"
                title="Upload RDS Spreadsheet"
                subtitle="Drag & drop your CSV or XLSX export. Deduplicates emails, filters Consumer/blank scope, checks domains, and prepares BM & DS."
                acceptHint="Required column: Email (+ Customer Name, Address, Profile Category, IDs, etc.)"
                isLoading={p1Loading}
                progress={p1Progress}
                progressStage={p1Stage}
                error={p1Error}
                onFileSelected={handlePhase1Upload}
                aiOption={{
                  enabled: useAiForPhase1,
                  hasKey: Boolean(settings.hasGeminiApiKey),
                  onChange: setUseAiForPhase1,
                }}
                sampleAction={{
                  label: 'Load Sample RDS',
                  onClick: handleRunSamplePhase1,
                  downloadHref: canExport ? '/api/sample/rds' : undefined,
                }}
              />
            </div>
          ) : (
            /* Clean Loaded Phase 1 Sheet Workspace */
            <div className="space-y-4">
              {/* Sleek Single File & Export Strip */}
              <div className="surface-card p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-900/60 text-xs font-semibold text-emerald-800 dark:text-emerald-300 max-w-[230px]">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate font-mono">{phase1.fileName}</span>
                  </span>

                  <span className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                    <strong className="text-slate-800 dark:text-zinc-100">
                      {phase1.stats.totalRawRows.toLocaleString()}
                    </strong>{' '}
                    raw •{' '}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {phase1.stats.bmCount.toLocaleString()}
                    </strong>{' '}
                    BM •{' '}
                    <strong className="text-teal-600 dark:text-teal-400">
                      {phase1.stats.dsCount.toLocaleString()}
                    </strong>{' '}
                    DS
                  </span>

                  {phase1.domainVerification && (
                    <button
                      type="button"
                      onClick={() => openPanel('summary')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-[#131d17] text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#1b2c22] cursor-pointer"
                      title="Open Summary & Domain Check in Side Panel"
                    >
                      <Sparkles className="w-3 h-3 text-green-500" />
                      {phase1.domainVerification.mode === 'all_cached'
                        ? '0 Tokens (Cached)'
                        : phase1.domainVerification.mode === 'manual_local'
                          ? 'Manual / Local Rules'
                          : phase1.domainVerification.mode === 'gemini_ai'
                            ? `${phase1.domainVerification.aiSentCount ?? 0} AI • ${
                                phase1.domainVerification.cachedMatchCount +
                                (phase1.domainVerification.localPreResolvedCount ?? 0)
                              } Local`
                            : `${phase1.domainVerification.newlyVerifiedCount} Local Verified`}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowReplaceDropzone((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-[#24382c] text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-[#16231b] cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    {showReplaceDropzone ? 'Hide Uploader' : 'Replace File'}
                  </button>
                </div>

                {/* Single Clean Export Bar */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {canExport ? (
                    <>
                      <a
                        href={getExportUrl('ds', 'csv')}
                        download
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white shadow-xs"
                      >
                        <Download className="w-3.5 h-3.5" />
                        DS .CSV
                      </a>
                      <a
                        href={getExportUrl('ds', 'xlsx')}
                        download
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        DS .XLSX
                      </a>
                      <a
                        href={getExportUrl('bm', 'xlsx')}
                        download
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 text-white shadow-xs"
                      >
                        <Download className="w-3.5 h-3.5" />
                        BM .XLSX
                      </a>
                      <a
                        href={getExportUrl('bm', 'csv')}
                        download
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-[#24382c] text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-[#16231b]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        BM .CSV
                      </a>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-[#131d17] text-slate-500 dark:text-zinc-400">
                      <Lock className="w-3.5 h-3.5" />
                      Exports locked
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => setActivePhase('phase2')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-xs cursor-pointer"
                  >
                    Phase 2
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {showReplaceDropzone && (
                <DropzoneCard
                  badge="Replace Phase 1 RDS"
                  title="Upload New RDS File"
                  subtitle="Replaces the active Phase 1 dataset cleanly."
                  acceptHint="CSV or XLSX up to 50 MB"
                  isLoading={p1Loading}
                  progress={p1Progress}
                  progressStage={p1Stage}
                  error={p1Error}
                  onFileSelected={handlePhase1Upload}
                  aiOption={{
                    enabled: useAiForPhase1,
                    hasKey: Boolean(settings.hasGeminiApiKey),
                    onChange: setUseAiForPhase1,
                  }}
                />
              )}

              {phase1.schemaWarnings?.length > 0 && (
                <SchemaWarningsBanner warnings={phase1.schemaWarnings} />
              )}

              {/* Sheet Tabs + Full-Width DataTable */}
              <div className="space-y-3">
                <div role="tablist" aria-label="Phase 1 datasets" className="flex flex-wrap items-center gap-1.5">
                  <TabButton
                    active={phase1Tab === 'bm'}
                    onClick={() => setPhase1Tab('bm')}
                    label="BM (Business / Review)"
                    count={phase1.bmRows.length}
                  />
                  <TabButton
                    active={phase1Tab === 'ds'}
                    onClick={() => setPhase1Tab('ds')}
                    label="DS (Enrichment-Ready)"
                    count={phase1.dsRows.length}
                  />
                  <TabButton
                    active={phase1Tab === 'rds'}
                    onClick={() => setPhase1Tab('rds')}
                    label="RDS (Filtered Scope)"
                    count={phase1.rdsFiltered.length}
                  />
                </div>

                {phase1Tab === 'bm' && (
                  <DataTable
                    title="BM — Business & Role-Based Manual Review"
                    description="Includes Business/Other domains and Role-based local parts with clickable CRM Linked Emails."
                    columns={BM_OUTPUT_COLUMNS}
                    rows={phase1.bmRows}
                    baseCrmUrl={settings.baseCrmUrl}
                    hasHyperlinks
                    filterColumn="Personal / Business"
                    canExport={canExport}
                  />
                )}

                {phase1Tab === 'ds' && (
                  <DataTable
                    title="DS — Enrichment-Ready Personal ISP/ESP Dataset"
                    description="Exact 18 columns prepared for the external enrichment engine."
                    columns={DS_OUTPUT_COLUMNS}
                    rows={phase1.dsRows}
                    filterColumn="Billing State"
                    canExport={canExport}
                  />
                )}

                {phase1Tab === 'rds' && (
                  <DataTable
                    title="RDS — Filtered & Classified Scope"
                    description="Override any email or domain inline to re-split BM & DS instantaneously."
                    columns={RDS_FILTERED_COLUMNS}
                    rows={phase1.rdsFiltered}
                    filterColumn="Personal / Business"
                    allowReclassify
                    onToggleEmailClassification={handleToggleEmailClassification}
                    onAddDomainToPersonal={handleAddDomainToPersonal}
                    canExport={canExport}
                  />
                )}
              </div>
            </div>
          )
        ) : !phase2 ? (
          /* Clean Centered Upload View (Before Phase 2 File) */
          <div className="max-w-xl mx-auto pt-4 sm:pt-8 space-y-3">
            <DropzoneCard
              badge="Step 2 • Enriched Data (EDS)"
              title="Upload EDS Spreadsheet"
              subtitle={
                phase1
                  ? `Merges against ${phase1.stats.filteredRdsCount.toLocaleString()} Phase 1 RDS records, routes non-Consumers to BM, resolves tiers & runs the 4-point Audit Gate.`
                  : 'Complete Phase 1 RDS processing first so records are ready to merge.'
              }
              acceptHint="Email, Profile Category, Profile Segmentation, Profile Classification"
              disabled={!phase1}
              disabledReason="Complete Phase 1 first before uploading EDS."
              isLoading={p2Loading}
              progress={p2Progress}
              progressStage={p2Stage}
              error={p2Error}
              onFileSelected={handlePhase2Upload}
              sampleAction={
                phase1
                  ? {
                      label: 'Load Sample EDS',
                      onClick: handleRunSamplePhase2,
                      downloadHref: canExport ? '/api/sample/eds' : undefined,
                    }
                  : undefined
              }
            />
          </div>
        ) : (
          /* Clean Loaded Phase 2 Sheet Workspace */
          <div className="space-y-4">
            {/* Sleek Single File & Export Strip */}
            <div className="surface-card p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-900/60 text-xs font-semibold text-emerald-800 dark:text-emerald-300 max-w-[230px]">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate font-mono">{phase2.fileName}</span>
                </span>

                <span className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {phase2.stats.edsFinalConsumerCount.toLocaleString()}
                  </strong>{' '}
                  Final Consumers •{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {phase2.stats.updatedTotalBmCount.toLocaleString()}
                  </strong>{' '}
                  Total BM
                </span>

                <button
                  type="button"
                  onClick={() => openPanel('summary')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                    phase2.auditGate.passed
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                  }`}
                  title="Open Audit Gate & Tiers in Side Panel"
                >
                  {phase2.auditGate.passed ? (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5" />
                  )}
                  {phase2.auditGate.passed ? '4/4 Audit Passed' : 'Audit Locked'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowReplaceDropzone((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-[#24382c] text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-[#16231b] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  {showReplaceDropzone ? 'Hide Uploader' : 'Replace File'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {!canExport ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-[#131d17] text-slate-500 dark:text-zinc-400">
                    <Lock className="w-3.5 h-3.5" />
                    Exports locked
                  </span>
                ) : (
                  <>
                    {phase2.auditGate.passed ? (
                      <>
                        <a
                          href={getExportUrl('eds_final', 'xlsx')}
                          download
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-xs"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Final EDS .XLSX
                        </a>
                        <a
                          href={getExportUrl('eds_final', 'csv')}
                          download
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          EDS .CSV
                        </a>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                        <Lock className="w-3.5 h-3.5" />
                        EDS Export Locked
                      </span>
                    )}
                    <a
                      href={getExportUrl('bm_updated', 'xlsx')}
                      download
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 text-white shadow-xs"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Updated BM .XLSX
                    </a>
                    <a
                      href={getExportUrl('bm_updated', 'csv')}
                      download
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-[#24382c] text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-[#16231b]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      BM .CSV
                    </a>
                  </>
                )}
              </div>
            </div>

            {showReplaceDropzone && (
              <DropzoneCard
                badge="Replace Phase 2 EDS"
                title="Upload New EDS File"
                subtitle="Re-merges with stored Phase 1 RDS data."
                acceptHint="CSV or XLSX up to 50 MB"
                isLoading={p2Loading}
                progress={p2Progress}
                progressStage={p2Stage}
                error={p2Error}
                onFileSelected={handlePhase2Upload}
              />
            )}

            {phase2.schemaWarnings?.length > 0 && (
              <SchemaWarningsBanner warnings={phase2.schemaWarnings} />
            )}

            {phase2.unmatchedEmails.length > 0 && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">
                    {phase2.stats.unmatchedCount} unmatched email(s):{' '}
                  </span>
                  <span className="font-mono break-all">
                    {phase2.unmatchedEmails.join(', ')}
                  </span>
                </div>
              </div>
            )}

            {/* Sheet Tabs + Full-Width DataTable */}
            <div className="space-y-3">
              <div role="tablist" aria-label="Phase 2 datasets" className="flex flex-wrap items-center gap-1.5">
                <TabButton
                  active={phase2Tab === 'eds_final'}
                  onClick={() => setPhase2Tab('eds_final')}
                  label="Final EDS (CRM Import)"
                  count={phase2.edsFinalRows.length}
                />
                <TabButton
                  active={phase2Tab === 'bm_updated'}
                  onClick={() => setPhase2Tab('bm_updated')}
                  label="Updated BM (+New B2B)"
                  count={phase2.bmUpdatedRows.length}
                />
              </div>

              {phase2Tab === 'eds_final' && (
                <DataTable
                  title="Final EDS — CRM Import Ready (6 Columns)"
                  description="Clean-trimmed static strings verified 1-to-1 against Phase 1 RDS."
                  columns={EDS_FINAL_COLUMNS}
                  rows={phase2.edsFinalRows}
                  filterColumn="Profile Segmentation"
                  canExport={canExport}
                  exportLocked={!phase2.auditGate.passed}
                />
              )}

              {phase2Tab === 'bm_updated' && (
                <DataTable
                  title="Updated BM — Phase 1 + Newly Discovered B2B Accounts"
                  description="Includes all Phase 1 business rows plus non-Consumer accounts discovered during Phase 2 enrichment."
                  columns={BM_OUTPUT_COLUMNS}
                  rows={phase2.bmUpdatedRows}
                  rowOrigins={phase2.bmUpdatedMeta}
                  baseCrmUrl={settings.baseCrmUrl}
                  hasHyperlinks
                  filterColumn="Profile Category"
                  canExport={canExport}
                />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Collapsible Side Panel (Summary / History / Settings / Access) */}
      <WorkspaceSidePanel
        open={sidePanelOpen}
        activeTab={sidePanelTab}
        onTabChange={setSidePanelTab}
        onClose={() => setSidePanelOpen(false)}
        currentUser={authUser}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onOpenChangePassword={() => {
          setSidePanelOpen(false);
          setChangePasswordOpen(true);
        }}
        onLogout={handleLogout}
        phase1={phase1}
        phase2={phase2}
        runHistory={runHistory}
        onClearHistory={() => {
          setRunHistory([]);
          try {
            localStorage.removeItem(HISTORY_STORAGE_KEY);
          } catch {
            // ignore
          }
        }}
        onResetPipeline={async () => {
          await handleResetSession();
          setSidePanelOpen(false);
        }}
        onJumpToPhaseAndTab={(phase, subTab) => {
          setActivePhase(phase);
          if (subTab === 'bm' || subTab === 'ds') setPhase1Tab(subTab);
          if (subTab === 'eds_final' || subTab === 'bm_updated') {
            setPhase2Tab(subTab);
          }
        }}
        settings={settings}
        onSaveSettings={async (nextSettings, reapply) => {
          const res = await saveSettings(nextSettings, reapply);
          setSettings(res.settings);
          if (res.phase1) {
            setPhase1(res.phase1);
            setPhase2(null);
          }
        }}
        onResetSettings={async () => {
          const defaults = await resetSettings();
          setSettings(defaults);
          return defaults;
        }}
        p1Verifying={p1Verifying}
        onReverifyDomains={handleReverifyDomains}
        onOpenMxChecker={handleOpenMxChecker}
        onMoveDomainToPersonal={handleAddDomainToPersonal}
        onMoveDomainToBusiness={handleAddDomainToBusiness}
        onPendingCountChange={setPendingUsersCount}
        pendingUsersCount={pendingUsersCount}
      />

      <ChangePasswordModal
        open={changePasswordOpen || authUser.mustChangePassword}
        forced={authUser.mustChangePassword}
        onClose={() => setChangePasswordOpen(false)}
        onSuccess={(updated) => {
          setAuthUser(updated);
          setChangePasswordOpen(false);
        }}
      />

      <MxDomainModal
        open={mxModalOpen}
        loading={mxLoading}
        results={mxResults}
        personalDomains={settings.personalDomains}
        error={mxError}
        onClose={() => setMxModalOpen(false)}
        onAddDomainToPersonal={handleAddDomainToPersonal}
      />
    </div>
  );
}

const SchemaWarningsBanner: React.FC<{ warnings: string[] }> = ({ warnings }) => (
  <div className="rounded-xl border border-teal-200 dark:border-teal-900/70 bg-teal-50/70 dark:bg-teal-950/30 p-3 flex items-start gap-2.5 text-xs text-teal-900 dark:text-teal-200">
    <Info className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
    <ul className="space-y-0.5">
      {warnings.map((w, i) => (
        <li key={i}>{w}</li>
      ))}
    </ul>
  </div>
);

interface TabButtonProps {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}

const TabButton: React.FC<TabButtonProps> = ({
  active,
  onClick,
  label,
  count,
}) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
    onClick={onClick}
    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
      active
        ? 'bg-zinc-900 text-white dark:bg-[#44d62c] dark:text-[#041106] font-bold shadow-xs'
        : 'bg-white/70 dark:bg-[#0d1410]/70 border border-slate-200/80 dark:border-[#1c2b22] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b]'
    }`}
  >
    <span>{label}</span>
    <span
      className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
        active
          ? 'bg-white/20 dark:bg-[#0d1410]/15'
          : 'bg-slate-200/70 dark:bg-[#131d17] text-slate-700 dark:text-zinc-300'
      }`}
    >
      {count.toLocaleString()}
    </span>
  </button>
);
