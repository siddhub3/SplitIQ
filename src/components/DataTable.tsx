import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  Download,
  ExternalLink,
  Filter,
  Lock,
  PlusCircle,
  Rows3,
  Search,
  SearchX,
  X,
} from 'lucide-react';
import type { EmailClassification, TabularRow } from '../../shared/pipelineTypes.ts';

interface DataTableProps {
  title: string;
  description?: string;
  columns: readonly string[];
  rows: TabularRow[];
  baseCrmUrl?: string;
  hasHyperlinks?: boolean;
  /** Optional metadata array matching rows index for Phase 2 Updated BM */
  rowOrigins?: Array<'phase1' | 'phase2'>;
  /** Allow quick classification toggle on Personal / Business column */
  allowReclassify?: boolean;
  onToggleEmailClassification?: (
    email: string,
    nextClassification: EmailClassification,
  ) => void;
  onAddDomainToPersonal?: (domain: string) => void;
  filterColumn?: string;
  exportCsvHref?: string;
  exportXlsxHref?: string;
  exportLocked?: boolean;
  exportLockedReason?: string;
  canExport?: boolean;
  extraHeaderActions?: React.ReactNode;
}

function sanitizeClientCsvCell(raw: string): string {
  const val = raw ?? '';
  const safe =
    val && ['=', '+', '@', '\t', '\r'].includes(val[0]) ? `'${val}` : val;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

const CLASSIFICATION_OPTIONS: EmailClassification[] = [
  'Personal - ISP/ESP domain',
  'Business - Business/Other domain',
  'Business - Role-based local part',
];

function buildClientCrmUrl(
  baseCrmUrl: string,
  id: string,
  crmEntityProfileId: string,
): string {
  const trimmed = (baseCrmUrl || '').trim();
  const base = trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
  return `${base}${encodeURIComponent(id.trim())}?profileId=${encodeURIComponent(
    crmEntityProfileId.trim(),
  )}&tab=Details`;
}

function classificationBadgeClass(val: string): string {
  if (val === 'Personal - ISP/ESP domain') {
    return 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/70';
  }
  if (val === 'Business - Role-based local part') {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70';
  }
  if (val.startsWith('Business - Enriched')) {
    return 'bg-lime-50 text-lime-700 border-lime-200 dark:bg-lime-950/60 dark:text-lime-300 dark:border-lime-800/70';
  }
  return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70';
}

export const DataTable: React.FC<DataTableProps> = ({
  title,
  description,
  columns,
  rows,
  baseCrmUrl = 'https://mes.app.tdccommerce.com/relationships/customers/',
  hasHyperlinks = false,
  rowOrigins,
  allowReclassify = false,
  onToggleEmailClassification,
  onAddDomainToPersonal,
  filterColumn,
  exportCsvHref,
  exportXlsxHref,
  exportLocked = false,
  exportLockedReason,
  canExport = true,
  extraHeaderActions,
}) => {
  const [search, setSearch] = useState('');
  const [filterValue, setFilterValue] = useState<string>('ALL');
  const [originFilter, setOriginFilter] = useState<'ALL' | 'phase1' | 'phase2'>('ALL');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable');
  const [hiddenCols, setHiddenCols] = useState<string[]>([]);
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedOrigIndices, setSelectedOrigIndices] = useState<Set<number>>(
    () => new Set(),
  );
  const [batchFeedback, setBatchFeedback] = useState<string | null>(null);
  const colMenuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setHiddenCols([]);
    setPage(1);
    setSelectedOrigIndices(new Set());
  }, [columns, rows]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.target as HTMLElement | null)?.isContentEditable) return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  useEffect(() => {
    if (!colMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) {
        setColMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [colMenuOpen]);

  const visibleColumns = useMemo(() => {
    const hiddenSet = new Set(hiddenCols);
    const active = columns.filter((c) => !hiddenSet.has(c));
    return active.length > 0 ? active : [...columns];
  }, [columns, hiddenCols]);

  const toggleColumn = (col: string) => {
    setHiddenCols((prev) => {
      const has = prev.includes(col);
      if (has) return prev.filter((c) => c !== col);
      // Keep at least 1 column visible
      if (columns.length - prev.length <= 1) return prev;
      return [...prev, col];
    });
  };

  const handleCopyCell = (key: string, text: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1400);
    }).catch(() => {});
  };

  const filterChoices = useMemo(() => {
    if (!filterColumn) return [];
    const set = new Set<string>();
    for (const r of rows) {
      const v = (r[filterColumn] ?? '').trim();
      set.add(v || '(Blank)');
    }
    return Array.from(set).sort();
  }, [rows, filterColumn]);

  const filteredIndexed = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: Array<{ row: TabularRow; origIdx: number }> = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];

      if (rowOrigins && originFilter !== 'ALL') {
        if (rowOrigins[i] !== originFilter) continue;
      }

      if (filterColumn && filterValue !== 'ALL') {
        const cell = (row[filterColumn] ?? '').trim() || '(Blank)';
        if (cell !== filterValue) continue;
      }

      if (q) {
        let matched = false;
        for (const col of columns) {
          if ((row[col] ?? '').toLowerCase().includes(q)) {
            matched = true;
            break;
          }
        }
        if (!matched) continue;
      }

      list.push({ row, origIdx: i });
    }

    if (sortCol) {
      list.sort((a, b) => {
        const va = (a.row[sortCol] ?? '').toLowerCase();
        const vb = (b.row[sortCol] ?? '').toLowerCase();
        const cmp = va.localeCompare(vb, undefined, { numeric: true });
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }

    return list;
  }, [
    rows,
    rowOrigins,
    originFilter,
    filterColumn,
    filterValue,
    search,
    columns,
    sortCol,
    sortDir,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredIndexed.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStartIdx = (safePage - 1) * pageSize;
  const pageItems = filteredIndexed.slice(pageStartIdx, pageStartIdx + pageSize);
  const hasActiveFilters =
    search.trim() !== '' || filterValue !== 'ALL' || originFilter !== 'ALL';

  const clearAllFilters = () => {
    setSearch('');
    setFilterValue('ALL');
    setOriginFilter('ALL');
    setPage(1);
  };

  const handleSort = (col: string) => {
    if (sortCol === col) {
      if (sortDir === 'asc') setSortDir('desc');
      else setSortCol(null);
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
    setPage(1);
  };

  const cellPad = density === 'compact' ? 'py-1.5 px-2.5' : 'py-2.5 px-3';

  const pageSelectedCount = pageItems.reduce(
    (acc, item) => (selectedOrigIndices.has(item.origIdx) ? acc + 1 : acc),
    0,
  );
  const allPageSelected =
    pageItems.length > 0 && pageSelectedCount === pageItems.length;
  const somePageSelected = pageSelectedCount > 0 && !allPageSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  const toggleSelectPage = () => {
    setSelectedOrigIndices((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const item of pageItems) next.delete(item.origIdx);
      } else {
        for (const item of pageItems) next.add(item.origIdx);
      }
      return next;
    });
  };

  const toggleSelectRow = (origIdx: number) => {
    setSelectedOrigIndices((prev) => {
      const next = new Set(prev);
      if (next.has(origIdx)) next.delete(origIdx);
      else next.add(origIdx);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedOrigIndices(new Set(filteredIndexed.map((i) => i.origIdx)));
  };

  const handleCopySelectedEmails = () => {
    const emails = Array.from(selectedOrigIndices)
      .map((i) => (rows[i]?.['Email'] ?? '').trim())
      .filter(Boolean);
    if (emails.length === 0) return;
    navigator.clipboard?.writeText(emails.join('\n')).then(() => {
      setBatchFeedback(`Copied ${emails.length} email(s)`);
      setTimeout(() => setBatchFeedback(null), 2000);
    }).catch(() => {});
  };

  const handleExportSelectedCsv = () => {
    if (!canExport || selectedOrigIndices.size === 0) return;
    const selectedRows = Array.from(selectedOrigIndices)
      .sort((a, b) => a - b)
      .map((i) => rows[i])
      .filter(Boolean);
    const headerLine = visibleColumns.map(sanitizeClientCsvCell).join(',');
    const bodyLines = selectedRows.map((r) =>
      visibleColumns.map((col) => sanitizeClientCsvCell(r[col] ?? '')).join(','),
    );
    const blob = new Blob(['\uFEFF' + [headerLine, ...bodyLines].join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `selected_${selectedRows.length}_rows.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasEmailCol = columns.includes('Email');

  return (
    <section aria-label={title} className="surface-card overflow-hidden">
      {/* Toolbar */}
      <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-[#1c2b22] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                {title}
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums bg-slate-100 dark:bg-[#131d17] text-slate-700 dark:text-zinc-300">
                {filteredIndexed.length.toLocaleString()} / {rows.length.toLocaleString()} rows
              </span>
            </div>
            {description && (
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                {description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {extraHeaderActions}

            {exportCsvHref &&
              (exportLocked ? (
                <button
                  type="button"
                  disabled
                  title={exportLockedReason}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-[#131d17] text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-[#24382c] cursor-not-allowed"
                >
                  <Lock className="w-3.5 h-3.5" />
                  CSV Locked
                </button>
              ) : (
                <a
                  href={exportCsvHref}
                  download
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-300 dark:border-[#24382c] text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-[#16231b] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download CSV
                </a>
              ))}

            {exportXlsxHref &&
              (exportLocked ? (
                <button
                  type="button"
                  disabled
                  title={exportLockedReason}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-[#131d17] text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-[#24382c] cursor-not-allowed"
                >
                  <Lock className="w-3.5 h-3.5" />
                  XLSX Locked
                </button>
              ) : (
                <a
                  href={exportXlsxHref}
                  download
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 text-white shadow-xs transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download XLSX
                </a>
              ))}
          </div>
        </div>

        {/* Search, Filters & Table Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search table (press /)"
                aria-label="Search table rows"
                className="w-full pl-9 pr-8 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {filterColumn && filterChoices.length > 0 && (
              <div className="inline-flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={filterValue}
                  onChange={(e) => {
                    setFilterValue(e.target.value);
                    setPage(1);
                  }}
                  aria-label={`Filter by ${filterColumn}`}
                  className="text-xs font-medium px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                >
                  <option value="ALL">All {filterColumn}</option>
                  {filterChoices.map((choice) => (
                    <option key={choice} value={choice}>
                      {choice}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {rowOrigins && (
              <select
                value={originFilter}
                onChange={(e) => {
                  setOriginFilter(e.target.value as 'ALL' | 'phase1' | 'phase2');
                  setPage(1);
                }}
                aria-label="Filter by source phase"
                className="text-xs font-medium px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              >
                <option value="ALL">All Origins (Phase 1 + Phase 2)</option>
                <option value="phase1">Phase 1 Initial BM</option>
                <option value="phase2">Phase 2 Newly Moved B2B</option>
              </select>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors cursor-pointer"
              >
                <X className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Density Toggle */}
            <button
              type="button"
              onClick={() =>
                setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))
              }
              title={`Switch to ${density === 'comfortable' ? 'Compact' : 'Comfortable'} rows`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b] transition-colors cursor-pointer"
            >
              <Rows3 className="w-3.5 h-3.5 text-slate-400" />
              <span>{density === 'compact' ? 'Compact' : 'Comfortable'}</span>
            </button>

            {/* Customize Columns Popover */}
            <div className="relative" ref={colMenuRef}>
              <button
                type="button"
                onClick={() => setColMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-[#24382c] bg-slate-50 dark:bg-[#050806] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b] transition-colors cursor-pointer"
              >
                <Columns3 className="w-3.5 h-3.5 text-emerald-500" />
                <span className="tabular-nums">
                  Columns ({visibleColumns.length}/{columns.length})
                </span>
              </button>

              {colMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] shadow-xl z-30 p-2.5 space-y-2">
                  <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-100 dark:border-[#1c2b22]">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      Visible Columns
                    </span>
                    {hiddenCols.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setHiddenCols([])}
                        className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Show all
                      </button>
                    )}
                  </div>
                  <div className="max-h-60 overflow-y-auto space-y-0.5 pr-1">
                    {columns.map((col) => {
                      const checked = visibleColumns.includes(col);
                      return (
                        <label
                          key={col}
                          className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-[#16231b]/70 cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleColumn(col)}
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          <span className="truncate">{col}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        {/* Contextual Batch Action Toolbar */}
        {selectedOrigIndices.size > 0 && (
          <div
            role="region"
            aria-label="Bulk row actions"
            className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2" aria-live="polite">
              <span className="font-bold text-emerald-800 dark:text-emerald-200 tabular-nums">
                {selectedOrigIndices.size.toLocaleString()} row(s) selected
              </span>
              {selectedOrigIndices.size < filteredIndexed.length && (
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer"
                >
                  Select all {filteredIndexed.length.toLocaleString()} matching
                </button>
              )}
              {batchFeedback && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]">
                  {batchFeedback}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {hasEmailCol && (
                <button
                  type="button"
                  onClick={handleCopySelectedEmails}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#0d1410] border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200 font-semibold hover:bg-emerald-50 dark:hover:bg-[#16231b] cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  Copy Emails
                </button>
              )}
              {canExport && !exportLocked && (
                <button
                  type="button"
                  onClick={handleExportSelectedCsv}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  Export Selected CSV
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedOrigIndices(new Set())}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-white/70 dark:hover:bg-[#16231b] font-medium cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="overflow-auto max-h-[580px]">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 z-10">
            <tr className="bg-slate-50/95 dark:bg-black/95 backdrop-blur-sm border-b border-slate-200 dark:border-[#1c2b22] shadow-[0_1px_0_0_rgba(0,0,0,0.03)]">
              <th scope="col" className="py-2.5 px-2.5 w-9 text-center">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allPageSelected}
                  onChange={toggleSelectPage}
                  aria-label="Select all rows on current page"
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
              </th>
              <th scope="col" className="py-2.5 px-2.5 font-semibold text-slate-500 dark:text-zinc-400 w-10 text-center">
                #
              </th>
              {rowOrigins && (
                <th scope="col" className="py-2.5 px-3 font-semibold text-slate-600 dark:text-zinc-300 whitespace-nowrap">
                  Origin
                </th>
              )}
              {visibleColumns.map((col) => {
                const isSorted = sortCol === col;
                return (
                  <th
                    key={col}
                    scope="col"
                    aria-sort={
                      isSorted
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                    className="py-2 px-2.5 font-semibold text-slate-700 dark:text-zinc-200 whitespace-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => handleSort(col)}
                      className="inline-flex items-center gap-1 px-1 py-0.5 rounded-md hover:bg-slate-100/80 dark:hover:bg-[#16231b]/50 transition-colors cursor-pointer select-none"
                    >
                      <span>{col}</span>
                      {isSorted ? (
                        sortDir === 'asc' ? (
                          <ArrowUp className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <ArrowDown className="w-3 h-3 text-emerald-500" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-300 dark:text-slate-600" />
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-[#1a291f]/70">
            {pageItems.length === 0 ? (
              <tr>
                <td
                  colSpan={visibleColumns.length + (rowOrigins ? 3 : 2)}
                  className="py-12 text-center"
                >
                  <div className="flex flex-col items-center gap-2 text-slate-500 dark:text-zinc-400">
                    <SearchX className="w-7 h-7 text-slate-400" />
                    <div className="text-sm font-medium">No matching records found.</div>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={clearAllFilters}
                        className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Clear active filters
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              pageItems.map(({ row, origIdx }, idx) => {
                const rowNumber = (safePage - 1) * pageSize + idx + 1;
                const email = row['Email'] ?? '';
                const domain = email.includes('@')
                  ? email.split('@').pop()?.toLowerCase() ?? ''
                  : '';
                const isSelected = selectedOrigIndices.has(origIdx);

                return (
                  <tr
                    key={`${origIdx}-${email}`}
                    aria-selected={isSelected}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/35'
                        : 'even:bg-slate-50/45 dark:even:bg-slate-900/35 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/25'
                    }`}
                  >
                    <td className="py-2 px-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectRow(origIdx)}
                        aria-label={`Select row ${rowNumber}`}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                    </td>
                    <td className={`${cellPad} text-center text-slate-400 font-mono tabular-nums`}>
                      {rowNumber}
                    </td>

                    {rowOrigins && (
                      <td className={`${cellPad} whitespace-nowrap`}>
                        {rowOrigins[origIdx] === 'phase2' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-300">
                            Phase 2 New
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 dark:bg-[#131d17] dark:text-zinc-300">
                            Phase 1
                          </span>
                        )}
                      </td>
                    )}

                    {visibleColumns.map((col) => {
                      const val = row[col] ?? '';
                      const isMonoField =
                        col === 'id' ||
                        col === 'crmEntityProfileId' ||
                        col === 'Quantity' ||
                        col === 'Order Count' ||
                        col === 'Total Order Count';
                      const isCopyable =
                        Boolean(val) &&
                        (col === 'Email' || col === 'id' || col === 'crmEntityProfileId');
                      const copyId = `${origIdx}-${col}`;

                      if (hasHyperlinks && col === 'Linked Emails') {
                        const url = buildClientCrmUrl(
                          baseCrmUrl,
                          row['id'] ?? '',
                          row['crmEntityProfileId'] ?? '',
                        );
                        return (
                          <td key={col} className={`${cellPad} whitespace-nowrap`}>
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
                              title={url}
                            >
                              <span>{val || email}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          </td>
                        );
                      }

                      if (col === 'Personal / Business') {
                        if (allowReclassify && onToggleEmailClassification) {
                          return (
                            <td key={col} className={`${cellPad} whitespace-nowrap`}>
                              <div className="inline-flex items-center gap-1.5">
                                <select
                                  value={val}
                                  onChange={(e) =>
                                    onToggleEmailClassification(
                                      email,
                                      e.target.value as EmailClassification,
                                    )
                                  }
                                  aria-label={`Classification for ${email}`}
                                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${classificationBadgeClass(
                                    val,
                                  )}`}
                                >
                                  {CLASSIFICATION_OPTIONS.map((opt) => (
                                    <option
                                      key={opt}
                                      value={opt}
                                      className="bg-white dark:bg-[#0d1410] text-slate-900 dark:text-zinc-100"
                                    >
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                                {val === 'Business - Business/Other domain' &&
                                  domain &&
                                  onAddDomainToPersonal && (
                                    <button
                                      type="button"
                                      onClick={() => onAddDomainToPersonal(domain)}
                                      title={`Mark all @${domain} emails as Personal ISP/ESP domain`}
                                      className="inline-flex items-center gap-0.5 text-[11px] font-medium text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                                    >
                                      <PlusCircle className="w-3 h-3" />
                                      ISP
                                    </button>
                                  )}
                              </div>
                            </td>
                          );
                        }
                        return (
                          <td key={col} className={`${cellPad} whitespace-nowrap`}>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${classificationBadgeClass(
                                val,
                              )}`}
                            >
                              {val}
                            </span>
                          </td>
                        );
                      }

                      if (col === 'Profile Segmentation') {
                        return (
                          <td key={col} className={`${cellPad} whitespace-nowrap`}>
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70">
                              {val || '—'}
                            </span>
                          </td>
                        );
                      }

                      return (
                        <td
                          key={col}
                          className={`${cellPad} whitespace-nowrap max-w-[260px] text-slate-700 dark:text-zinc-300 group ${
                            isMonoField ? 'font-mono tabular-nums text-[11px]' : ''
                          }`}
                          title={val}
                        >
                          {val ? (
                            <div className="inline-flex items-center gap-1.5 max-w-full">
                              <span className="truncate">{val}</span>
                              {isCopyable && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyCell(copyId, val)}
                                  aria-label={`Copy ${col}`}
                                  title="Copy value"
                                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-emerald-500 transition-opacity shrink-0 cursor-pointer"
                                >
                                  {copiedKey === copyId ? (
                                    <Check className="w-3 h-3 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-300 dark:text-slate-600">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="px-4 py-3 border-t border-slate-200 dark:border-[#1c2b22] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-zinc-400 bg-slate-50/50 dark:bg-black/30">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] text-slate-700 dark:text-zinc-200 tabular-nums"
            >
              {[15, 25, 50, 100].map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
          </div>
          {filteredIndexed.length > 0 && (
            <span className="hidden sm:inline tabular-nums text-slate-500 dark:text-zinc-400">
              Showing{' '}
              <strong className="text-slate-700 dark:text-zinc-200">
                {(pageStartIdx + 1).toLocaleString()}–
                {Math.min(pageStartIdx + pageSize, filteredIndexed.length).toLocaleString()}
              </strong>{' '}
              of{' '}
              <strong className="text-slate-700 dark:text-zinc-200">
                {filteredIndexed.length.toLocaleString()}
              </strong>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 tabular-nums">
          <span>
            Page <strong>{safePage}</strong> of <strong>{totalPages}</strong>
          </span>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#24382c] hover:bg-slate-100 dark:hover:bg-[#16231b] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="min-w-[28px] min-h-[28px] p-1.5 rounded-lg border border-slate-200 dark:border-[#24382c] hover:bg-slate-100 dark:hover:bg-[#16231b] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed inline-flex items-center justify-center"
            aria-label="Next page"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
};
