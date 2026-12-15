import React, { useEffect, useState } from 'react';
import {
  Bot,
  KeyRound,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  X,
} from 'lucide-react';
import {
  DEFAULT_AI_MODEL,
  type PipelineSettings,
} from '../../shared/pipelineTypes.ts';

interface SettingsDrawerProps {
  open: boolean;
  settings: PipelineSettings;
  hasPhase1: boolean;
  onClose: () => void;
  onSave: (
    settings: PipelineSettings & { clearGeminiApiKey?: boolean },
    reapply: boolean,
  ) => Promise<void>;
  onReset: () => Promise<PipelineSettings>;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  settings,
  hasPhase1,
  onClose,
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
  const [aiModel, setAiModel] = useState<string>(
    settings.aiModel || DEFAULT_AI_MODEL,
  );
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);

  const [newPrefix, setNewPrefix] = useState('');
  const [newDomain, setNewDomain] = useState('');
  const [newBusinessDomain, setNewBusinessDomain] = useState('');
  const [bulkPrefixesMode, setBulkPrefixesMode] = useState(false);
  const [bulkDomainsMode, setBulkDomainsMode] = useState(false);
  const [bulkBusinessMode, setBulkBusinessMode] = useState(false);
  const [reapply, setReapply] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setBaseCrmUrl(settings.baseCrmUrl);
      setRolePrefixes(settings.rolePrefixes);
      setPersonalDomains(settings.personalDomains);
      setKnownBusinessDomains(settings.knownBusinessDomains ?? []);
      setAiVerificationEnabled(settings.aiVerificationEnabled ?? true);
      setAiModel(settings.aiModel || DEFAULT_AI_MODEL);
      setGeminiApiKeyInput('');
      setClearApiKey(false);
      setError(null);
    }
  }, [open, settings]);

  if (!open) return null;

  const addPrefixes = () => {
    const tokens = newPrefix
      .split(/[\s,;]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) return;
    setRolePrefixes((prev) => Array.from(new Set([...prev, ...tokens])));
    setNewPrefix('');
  };

  const addDomains = () => {
    const tokens = newDomain
      .split(/[\s,;]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) return;
    setPersonalDomains((prev) => Array.from(new Set([...prev, ...tokens])));
    setKnownBusinessDomains((prev) => prev.filter((b) => !tokens.includes(b)));
    setNewDomain('');
  };

  const addBusinessDomains = () => {
    const tokens = newBusinessDomain
      .split(/[\s,;]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) return;
    setKnownBusinessDomains((prev) => Array.from(new Set([...prev, ...tokens])));
    setPersonalDomains((prev) => prev.filter((p) => !tokens.includes(p)));
    setNewBusinessDomain('');
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          baseCrmUrl: baseCrmUrl.trim(),
          rolePrefixes,
          personalDomains,
          knownBusinessDomains,
          aiVerificationEnabled,
          aiModel,
          geminiApiKey: geminiApiKeyInput.trim() || undefined,
          clearGeminiApiKey: clearApiKey,
        },
        reapply && hasPhase1,
      );
      onClose();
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
      setAiModel(defaults.aiModel || DEFAULT_AI_MODEL);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
      <div className="w-full max-w-2xl bg-white dark:bg-[#0d1410] h-full shadow-2xl border-l border-slate-200 dark:border-[#1c2b22] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1c2b22] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Settings2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                Pipeline Configuration Settings
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Auto-updated by AI domain verification &amp; persisted in SQLite
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* AI Domain Verification Settings */}
          <div className="rounded-2xl border border-green-200/80 dark:border-green-900/70 bg-green-50/40 dark:bg-green-950/20 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-green-600 dark:text-green-400" />
                <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Gemini AI Dynamic Domain Verification
                </span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiVerificationEnabled}
                  onChange={(e) => setAiVerificationEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                Enabled on RDS Upload
              </label>
            </div>

            <p className="text-xs text-slate-600 dark:text-zinc-400">
              Unseen email domains in every new RDS upload are automatically verified by Gemini AI (with MX record evidence) and saved into Personal ISP/ESP or Known Business lists below.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Gemini Model
                </label>
                <select
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#050806] text-slate-900 dark:text-zinc-100"
                >
                  <option value="gemini-4-hydrogen">gemini-4-hydrogen (Recommended)</option>
                  <option value="gemini-4-neon">gemini-4-neon</option>
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                </select>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    Gemini API Key
                  </label>
                  {settings.hasGeminiApiKey && !clearApiKey && (
                    <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                      <KeyRound className="w-3 h-3" />
                      {settings.maskedGeminiApiKey}
                    </span>
                  )}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="password"
                    value={geminiApiKeyInput}
                    onChange={(e) => {
                      setGeminiApiKeyInput(e.target.value);
                      setClearApiKey(false);
                    }}
                    placeholder={
                      settings.hasGeminiApiKey && !clearApiKey
                        ? 'Enter new key to replace...'
                        : 'Paste GEMINI_API_KEY...'
                    }
                    className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#050806] text-slate-900 dark:text-zinc-100 font-mono"
                  />
                  {settings.hasGeminiApiKey && !clearApiKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setClearApiKey(true);
                        setGeminiApiKeyInput('');
                      }}
                      className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Base CRM URL */}
          <div className="space-y-1.5">
            <label className="block text-sm font-semibold text-slate-800 dark:text-zinc-200">
              Base CRM URL
            </label>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Used for <code className="font-mono">Linked Emails</code> hyperlinks in BM exports and preview tables.
            </p>
            <input
              type="url"
              value={baseCrmUrl}
              onChange={(e) => setBaseCrmUrl(e.target.value)}
              placeholder="https://mes.app.tdccommerce.com/relationships/customers/"
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </div>

          {/* Role-Based Email Prefixes */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-zinc-200">
                  Role-Based Email Prefixes ({rolePrefixes.length})
                </label>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Rule A (Highest Priority): matches exact prefix or prefix followed by <code className="font-mono">[._+-].*</code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkPrefixesMode((v) => !v)}
                className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                {bulkPrefixesMode ? 'Chip View' : 'Bulk Edit'}
              </button>
            </div>

            {bulkPrefixesMode ? (
              <textarea
                rows={6}
                value={rolePrefixes.join('\n')}
                onChange={(e) =>
                  setRolePrefixes(
                    e.target.value
                      .split(/[\n,;]+/)
                      .map((s) => s.trim().toLowerCase())
                      .filter(Boolean),
                  )
                }
                className="w-full p-3 text-xs font-mono rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            ) : (
              <>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newPrefix}
                    onChange={(e) => setNewPrefix(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addPrefixes();
                      }
                    }}
                    placeholder="Add prefix (e.g. logistics, payables)..."
                    className="flex-1 px-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                  <button
                    type="button"
                    onClick={addPrefixes}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-3 rounded-xl border border-slate-200 dark:border-[#1c2b22] bg-slate-50/70 dark:bg-black/50">
                  {rolePrefixes.map((prefix) => (
                    <span
                      key={prefix}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-mono bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60"
                    >
                      {prefix}
                      <button
                        type="button"
                        onClick={() =>
                          setRolePrefixes((prev) =>
                            prev.filter((p) => p !== prefix),
                          )
                        }
                        className="hover:text-rose-600 cursor-pointer"
                        aria-label={`Remove ${prefix}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Personal ISP/ESP Domains */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-zinc-200">
                  Personal ISP/ESP Email Domains ({personalDomains.length})
                </label>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Rule B: Supports exact domains &amp; wildcards (<code className="font-mono">yahoo.*</code>, <code className="font-mono">*.rr.com</code>). Auto-populated by AI verification.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkDomainsMode((v) => !v)}
                className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                {bulkDomainsMode ? 'Chip View' : 'Bulk Edit'}
              </button>
            </div>

            {bulkDomainsMode ? (
              <textarea
                rows={7}
                value={personalDomains.join('\n')}
                onChange={(e) =>
                  setPersonalDomains(
                    e.target.value
                      .split(/[\n,;]+/)
                      .map((s) => s.trim().toLowerCase())
                      .filter(Boolean),
                  )
                }
                className="w-full p-3 text-xs font-mono rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            ) : (
              <>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addDomains();
                      }
                    }}
                    placeholder="Add personal ISP/ESP domain (e.g. truvista.net, midco.net)..."
                    className="flex-1 px-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                  <button
                    type="button"
                    onClick={addDomains}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto p-3 rounded-xl border border-slate-200 dark:border-[#1c2b22] bg-slate-50/70 dark:bg-black/50">
                  {personalDomains.map((domain) => (
                    <span
                      key={domain}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-mono bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/60"
                    >
                      {domain}
                      <button
                        type="button"
                        onClick={() =>
                          setPersonalDomains((prev) =>
                            prev.filter((d) => d !== domain),
                          )
                        }
                        className="hover:text-rose-600 cursor-pointer"
                        aria-label={`Remove ${domain}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Known Business / Institutional Domains */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-zinc-200">
                  Known Business / Institutional Domains ({knownBusinessDomains.length})
                </label>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Rule C Cache: AI-verified business domains skip repeat AI verification on future sheet uploads.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkBusinessMode((v) => !v)}
                className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                {bulkBusinessMode ? 'Chip View' : 'Bulk Edit'}
              </button>
            </div>

            {bulkBusinessMode ? (
              <textarea
                rows={5}
                value={knownBusinessDomains.join('\n')}
                onChange={(e) =>
                  setKnownBusinessDomains(
                    e.target.value
                      .split(/[\n,;]+/)
                      .map((s) => s.trim().toLowerCase())
                      .filter(Boolean),
                  )
                }
                className="w-full p-3 text-xs font-mono rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            ) : (
              <>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newBusinessDomain}
                    onChange={(e) => setNewBusinessDomain(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addBusinessDomains();
                      }
                    }}
                    placeholder="Add known business domain (e.g. optum.com, bayada.com)..."
                    className="flex-1 px-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                  <button
                    type="button"
                    onClick={addBusinessDomains}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-3 rounded-xl border border-slate-200 dark:border-[#1c2b22] bg-slate-50/70 dark:bg-black/50">
                  {knownBusinessDomains.length === 0 ? (
                    <span className="text-xs text-slate-400">
                      No cached business domains yet — automatically populated when RDS sheets are processed.
                    </span>
                  ) : (
                    knownBusinessDomains.map((domain) => (
                      <span
                        key={domain}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-mono bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60"
                      >
                        {domain}
                        <button
                          type="button"
                          onClick={() =>
                            setKnownBusinessDomains((prev) =>
                              prev.filter((d) => d !== domain),
                            )
                          }
                          className="hover:text-rose-600 cursor-pointer"
                          aria-label={`Remove ${domain}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          {hasPhase1 && (
            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-[#1c2b22] bg-slate-50 dark:bg-black/50 cursor-pointer">
              <input
                type="checkbox"
                checked={reapply}
                onChange={(e) => setReapply(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                Immediately re-classify &amp; re-split current Phase 1 dataset with updated rules
              </span>
            </label>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-[#1c2b22] flex items-center justify-between bg-slate-50/60 dark:bg-black/40">
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-[#16231b] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Defaults
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
