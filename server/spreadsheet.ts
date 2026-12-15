import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import {
  EDS_REQUIRED_COLUMNS,
  RDS_INPUT_COLUMNS,
  type TabularRow,
} from '../shared/pipelineTypes.js';
import { buildCrmUrl, type ParsedTable } from './pipeline.js';
import { sanitizeCsvFormulaInjection } from './security.js';

const CANONICAL_HEADER_MAP = new Map<string, string>();
for (const col of [...RDS_INPUT_COLUMNS, ...EDS_REQUIRED_COLUMNS]) {
  CANONICAL_HEADER_MAP.set(col.toLowerCase(), col);
}
// Common aliases in incomplete/exported sheets
CANONICAL_HEADER_MAP.set('e-mail', 'Email');
CANONICAL_HEADER_MAP.set('email address', 'Email');
CANONICAL_HEADER_MAP.set('company', 'Company Name');
CANONICAL_HEADER_MAP.set('customer', 'Customer Name');
CANONICAL_HEADER_MAP.set('crmentityprofileid', 'crmEntityProfileId');

function canonicalizeHeader(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  return CANONICAL_HEADER_MAP.get(trimmed.toLowerCase()) ?? trimmed;
}

function cleanCellValue(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .trim();
}

function escapeCsvCell(val: string): string {
  if (
    val.includes(',') ||
    val.includes('"') ||
    val.includes('\n') ||
    val.includes('\r')
  ) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

function escapeExcelFormulaString(val: string): string {
  return val.replace(/"/g, '""');
}

export function parseSpreadsheetBuffer(
  buffer: Buffer,
  fileName: string,
): ParsedTable {
  const lower = fileName.toLowerCase();
  const isCsv = lower.endsWith('.csv') || lower.endsWith('.txt');

  const workbook = XLSX.read(buffer, {
    type: 'buffer',
    raw: isCsv,
    cellDates: false,
    codepage: 65001,
  });

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Uploaded file contains no worksheets or data.');
  }

  let selectedSheetName = firstSheetName;
  if (workbook.SheetNames.length > 1) {
    for (const name of workbook.SheetNames) {
      const candidate = workbook.Sheets[name];
      const preview = XLSX.utils.sheet_to_json<unknown[]>(candidate, {
        header: 1,
        raw: true,
        defval: '',
        blankrows: false,
      });
      const firstRow = (preview[0] ?? []).map((h) =>
        canonicalizeHeader(String(h ?? '')).toLowerCase(),
      );
      if (firstRow.includes('email')) {
        selectedSheetName = name;
        break;
      }
    }
  }

  const sheet = workbook.Sheets[selectedSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: false,
  });

  if (!matrix || matrix.length === 0) {
    throw new Error('Uploaded file is empty.');
  }

  const rawHeaders = matrix[0] ?? [];
  let lastNonEmptyHeaderIdx = rawHeaders.length - 1;
  while (
    lastNonEmptyHeaderIdx >= 0 &&
    String(rawHeaders[lastNonEmptyHeaderIdx] ?? '').trim() === ''
  ) {
    lastNonEmptyHeaderIdx--;
  }

  const headers = rawHeaders
    .slice(0, lastNonEmptyHeaderIdx + 1)
    .map((h) => canonicalizeHeader(String(h ?? '')));

  if (headers.length === 0 || headers.every((h) => !h)) {
    throw new Error('No column headers found in row 1.');
  }

  const rows: TabularRow[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const rawRow = matrix[r] ?? [];
    const rowObj: TabularRow = {};
    let hasAnyValue = false;

    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) continue;
      const cellVal = cleanCellValue(rawRow[c]);
      if (cellVal !== '') hasAnyValue = true;
      rowObj[header] = cellVal;
    }

    if (hasAnyValue) {
      rows.push(rowObj);
    }
  }

  return { headers, rows };
}

export interface ExportOptions {
  columns: readonly string[];
  rows: TabularRow[];
  sheetName: string;
  hyperlinkColumn?: string;
  baseCrmUrl?: string;
}

export function generateCsvBuffer(options: ExportOptions): Buffer {
  const { columns, rows, hyperlinkColumn, baseCrmUrl } = options;
  const lines: string[] = [];

  lines.push(columns.map((c) => escapeCsvCell(c)).join(','));

  for (const row of rows) {
    const cells = columns.map((col) => {
      if (hyperlinkColumn && col === hyperlinkColumn && baseCrmUrl) {
        const email = (row['Email'] ?? row[col] ?? '').trim();
        const id = (row['id'] ?? '').trim();
        const crmId = (row['crmEntityProfileId'] ?? '').trim();
        const url = buildCrmUrl(baseCrmUrl, id, crmId);
        const formula = `=HYPERLINK("${escapeExcelFormulaString(
          url,
        )}", "${escapeExcelFormulaString(email)}")`;
        return escapeCsvCell(formula);
      }
      return escapeCsvCell(sanitizeCsvFormulaInjection((row[col] ?? '').trim()));
    });
    lines.push(cells.join(','));
  }

  return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
}

export async function generateXlsxBuffer(
  options: ExportOptions,
): Promise<Buffer> {
  const { columns, rows, sheetName, hyperlinkColumn, baseCrmUrl } = options;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CRM Data Enrichment & Segmentation Pipeline';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const colWidths = columns.map((c) => Math.max(c.length + 4, 14));

  const headerRow = sheet.addRow([...columns]);
  headerRow.font = { bold: true, color: { argb: 'FF0F172A' }, size: 11 };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
  headerRow.height = 24;

  const sampleLimit = Math.min(rows.length, 200);

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    const rowValues: ExcelJS.CellValue[] = columns.map((col, cIdx) => {
      if (hyperlinkColumn && col === hyperlinkColumn && baseCrmUrl) {
        const email = (row['Email'] ?? row[col] ?? '').trim();
        const id = (row['id'] ?? '').trim();
        const crmId = (row['crmEntityProfileId'] ?? '').trim();
        const url = buildCrmUrl(baseCrmUrl, id, crmId);
        if (rIdx < sampleLimit) {
          colWidths[cIdx] = Math.min(
            48,
            Math.max(colWidths[cIdx], email.length + 4),
          );
        }
        return {
          formula: `HYPERLINK("${escapeExcelFormulaString(
            url,
          )}","${escapeExcelFormulaString(email)}")`,
          result: email,
        };
      }

      const val = (row[col] ?? '').trim();
      if (rIdx < sampleLimit) {
        colWidths[cIdx] = Math.min(
          44,
          Math.max(colWidths[cIdx], val.length + 3),
        );
      }
      return val;
    });

    const addedRow = sheet.addRow(rowValues);
    if (hyperlinkColumn) {
      const linkColIdx = columns.indexOf(hyperlinkColumn);
      if (linkColIdx !== -1) {
        const cell = addedRow.getCell(linkColIdx + 1);
        cell.font = { color: { argb: 'FF2563EB' }, underline: true };
      }
    }
  }

  for (let cIdx = 0; cIdx < columns.length; cIdx++) {
    const col = sheet.getColumn(cIdx + 1);
    col.width = colWidths[cIdx];
    col.numFmt = '@';
  }

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}
