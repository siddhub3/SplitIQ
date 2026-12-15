import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  UploadCloud,
} from 'lucide-react';

interface DropzoneCardProps {
  title: string;
  subtitle: string;
  badge: string;
  acceptHint: string;
  disabled?: boolean;
  disabledReason?: string;
  currentFileName?: string;
  isLoading: boolean;
  progress: number;
  progressStage: 'uploading' | 'processing' | null;
  error: string | null;
  onFileSelected: (file: File) => void;
  aiOption?: {
    enabled: boolean;
    hasKey: boolean;
    onChange: (enabled: boolean) => void;
  };
  sampleAction?: {
    label: string;
    onClick: () => void;
    downloadHref?: string;
  };
}

export const DropzoneCard: React.FC<DropzoneCardProps> = ({
  title,
  subtitle,
  badge,
  acceptHint,
  disabled = false,
  disabledReason,
  currentFileName,
  isLoading,
  progress,
  progressStage,
  error,
  onFileSelected,
  aiOption,
  sampleAction,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [expandedWhenLoaded, setExpandedWhenLoaded] = useState(false);

  useEffect(() => {
    setExpandedWhenLoaded(!currentFileName);
  }, [currentFileName]);

  const handleFiles = (files: FileList | null) => {
    if (disabled || isLoading || !files || files.length === 0) return;
    onFileSelected(files[0]);
  };

  const showDropArea = !currentFileName || isLoading || expandedWhenLoaded || Boolean(error);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled && !isLoading) setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={`surface-card p-4 space-y-3 transition-all ${
        isDragging ? 'ring-2 ring-emerald-500/60 border-emerald-400' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
            {badge}
          </span>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
            {title}
          </h2>
        </div>

        {currentFileName && !isLoading && !disabled && (
          <button
            type="button"
            onClick={() => setExpandedWhenLoaded((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#24382c] text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-[#16231b] transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3 h-3 text-emerald-500" />
            {expandedWhenLoaded ? 'Hide' : 'Replace'}
          </button>
        )}
      </div>

      {currentFileName && !isLoading && (
        <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 px-3 py-2 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="font-medium truncate" title={currentFileName}>
            {currentFileName}
          </span>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept=".csv,.xlsx,.xls"
        className="hidden"
        disabled={disabled || isLoading}
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {showDropArea && (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-label={title}
          onClick={() => !disabled && !isLoading && inputRef.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !disabled && !isLoading) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={`rounded-xl border-2 border-dashed p-4 text-center transition-all ${
            disabled
              ? 'border-slate-200 dark:border-[#1c2b22] bg-slate-50/70 dark:bg-black/40 opacity-60 cursor-not-allowed'
              : isDragging
                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 cursor-pointer'
                : 'border-slate-300 dark:border-[#24382c]/90 hover:border-emerald-400 dark:hover:border-emerald-500 hover:bg-slate-50/80 dark:hover:bg-[#16231b]/35 cursor-pointer'
          }`}
        >
          {isLoading ? (
            <div className="space-y-2.5 py-1">
              <Loader2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 animate-spin mx-auto" />
              <div className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                {progressStage === 'uploading'
                  ? `Uploading... ${progress}%`
                  : 'Processing sheet...'}
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-[#131d17] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-600 via-green-500 to-teal-500 transition-all duration-200 rounded-full"
                  style={{ width: `${Math.max(progress, 12)}%` }}
                />
              </div>
            </div>
          ) : disabled ? (
            <div className="space-y-1 py-1">
              <FileSpreadsheet className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {disabledReason || 'Complete Phase 1 first.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-100 dark:border-emerald-900 flex items-center justify-center mx-auto text-emerald-600 dark:text-emerald-400">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                  Drop CSV / XLSX or{' '}
                  <span className="text-emerald-600 dark:text-emerald-400">browse</span>
                </p>
                <p
                  className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 line-clamp-2"
                  title={`${subtitle} ${acceptHint}`}
                >
                  {subtitle}
                </p>
              </div>
              <div className="flex items-center justify-center gap-1 pt-0.5">
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-[#131d17] text-slate-500 dark:text-zinc-400">
                  .CSV
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-[#131d17] text-slate-500 dark:text-zinc-400">
                  .XLSX
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 dark:bg-[#131d17] text-slate-500 dark:text-zinc-400">
                  Max 50 MB
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {aiOption && !disabled && (
        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 dark:border-[#1c2b22] bg-slate-50/80 dark:bg-[#0d1410]/60 p-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={aiOption.enabled}
            onChange={(e) => aiOption.onChange(e.target.checked)}
            className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
          />
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-100">
              <span>AI Domain Analysis</span>
              {!aiOption.hasKey && aiOption.enabled && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  No API Key — Local Rules
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
              {aiOption.enabled
                ? 'Checks existing domains, typos & columns (Company Name) first; sends only unresolved domains to AI.'
                : 'Unchecked (Manual Mode): 0 API tokens spent. Uses saved domains, typo checks, columns & local MX.'}
            </p>
          </div>
        </label>
      )}

      {sampleAction && !disabled && !currentFileName && (
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-[#1c2b22]/70">
          <button
            type="button"
            onClick={sampleAction.onClick}
            disabled={isLoading}
            className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline disabled:opacity-50 cursor-pointer"
          >
            {sampleAction.label}
          </button>
          {sampleAction.downloadHref && (
            <a
              href={sampleAction.downloadHref}
              download
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <Download className="w-3 h-3" />
              Sample CSV
            </a>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 p-2.5 flex items-start gap-2 text-rose-800 dark:text-rose-200 text-xs">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
          <div className="break-words">{error}</div>
        </div>
      )}
    </div>
  );
};
