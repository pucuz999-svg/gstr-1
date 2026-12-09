import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  ArrowRight,
  BookmarkPlus,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import {
  ALL_PICKABLE_STATES,
  CustomAliasMap,
  FormatOptions,
  convertStateValue,
  detectStateColumnIndex,
  downloadBlob,
  getColumnLetter,
  normalizeKey,
} from '../utils/converter';
import { FormatToolbar } from './FormatToolbar';

interface SheetConverterProps {
  options: FormatOptions;
  onOptionsChange: (next: FormatOptions) => void;
  customAliases: CustomAliasMap;
  onSaveAlias: (rawText: string, stateCode: string) => void;
  downloadHandlerRef: React.MutableRefObject<(() => void) | null>;
  onFileLoadedChange: (loaded: boolean) => void;
}

interface LoadedWorkbook {
  fileName: string;
  sheetNames: string[];
  sheets: Record<string, string[][]>;
  workbook: XLSX.WorkBook;
}

const SAMPLE_SHEET_ROWS: string[][] = [
  ['Invoice No', 'Date', 'Party Name', 'Place of Supply', 'Taxable Value (INR)'],
  ['INV-2026-001', '2026-04-02', 'Sen Hardware & Co.', 'west bengal', '48500'],
  ['INV-2026-002', '2026-04-04', 'Deshmukh Traders', 'Maharashtra', '124000'],
  ['INV-2026-003', '2026-04-06', 'Capital Office Needs', 'new delhi', '31200'],
  ['INV-2026-004', '2026-04-09', 'Deccan Precision Pvt Ltd', 'Karnataka', '87650'],
  ['INV-2026-005', '2026-04-11', 'Kaveri Textiles', 'tamilnadu', '64000'],
  ['INV-2026-006', '2026-04-14', 'Hooghly Packaging', 'WB', '19800'],
  ['INV-2026-007', '2026-04-17', 'Patel Agro Exports', 'gujrat', '152300'],
  ['INV-2026-008', '2026-04-19', 'Kalinga Metals', 'orissa', '73400'],
  ['INV-2026-009', '2026-04-21', 'Ballygunge Electronics', 'Kolkata', '28900'],
  ['INV-2026-010', '2026-04-24', 'Charminar Logistics', 'Telangana', '54100'],
];

const PREVIEW_LIMIT = 150;

export const SheetConverter: React.FC<SheetConverterProps> = ({
  options,
  onOptionsChange,
  customAliases,
  onSaveAlias,
  downloadHandlerRef,
  onFileLoadedChange,
}) => {
  const [loaded, setLoaded] = useState<LoadedWorkbook | null>(null);
  const [activeSheet, setActiveSheet] = useState<string>('');
  const [hasHeader, setHasHeader] = useState<boolean>(true);
  const [targetCol, setTargetCol] = useState<number>(0);
  const [outputMode, setOutputMode] = useState<'replace' | 'insert'>('replace');
  const [onlyUnmatched, setOnlyUnmatched] = useState<boolean>(false);
  const [onlyDuplicates, setOnlyDuplicates] = useState<boolean>(false);
  const [highlightDuplicates, setHighlightDuplicates] = useState<boolean>(true);
  const [valueOverrides, setValueOverrides] = useState<Record<string, string>>({});
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isReading, setIsReading] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadWorkbookObject = (fileName: string, wb: XLSX.WorkBook) => {
    const sheets: Record<string, string[][]> = {};
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: '',
        raw: false,
      });
      sheets[name] = rawRows.map((row) =>
        Array.isArray(row) ? row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))) : []
      );
    }

    const firstSheet = wb.SheetNames[0] ?? 'Sheet1';
    const firstRows = sheets[firstSheet] ?? [];
    const detected = detectStateColumnIndex(firstRows, true);

    setLoaded({ fileName, sheetNames: wb.SheetNames, sheets, workbook: wb });
    setActiveSheet(firstSheet);
    setHasHeader(true);
    setTargetCol(detected);
    setValueOverrides({});
    setOnlyUnmatched(false);
    setErrorMessage(null);
    onFileLoadedChange(true);
  };

  const handleFile = async (file: File) => {
    const validExt = /\.(xlsx|xls|csv|tsv|ods)$/i.test(file.name);
    if (!validExt) {
      setErrorMessage('Please upload an Excel (.xlsx, .xls) or CSV (.csv, .tsv) file.');
      return;
    }

    setIsReading(true);
    setErrorMessage(null);
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      if (!wb.SheetNames.length) {
        setErrorMessage('This file does not contain any readable sheets.');
        setIsReading(false);
        return;
      }
      loadWorkbookObject(file.name, wb);
    } catch {
      setErrorMessage('Could not read this file. Make sure it is a valid, unencrypted Excel or CSV file.');
    } finally {
      setIsReading(false);
    }
  };

  const handleLoadSampleSheet = () => {
    const ws = XLSX.utils.aoa_to_sheet(SAMPLE_SHEET_ROWS);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'GSTR1_B2B');
    loadWorkbookObject('sample-gst-invoices.xlsx', wb);
  };

  const handleClearFile = () => {
    setLoaded(null);
    setActiveSheet('');
    setValueOverrides({});
    setErrorMessage(null);
    onFileLoadedChange(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSheetChange = (sheetName: string) => {
    setActiveSheet(sheetName);
    if (loaded) {
      const rows = loaded.sheets[sheetName] ?? [];
      setTargetCol(detectStateColumnIndex(rows, hasHeader));
      setValueOverrides({});
      setOnlyUnmatched(false);
    }
  };

  const rawRows = useMemo(() => {
    if (!loaded || !activeSheet) return [];
    return loaded.sheets[activeSheet] ?? [];
  }, [loaded, activeSheet]);

  const colCount = useMemo(() => {
    return rawRows.reduce((max, r) => Math.max(max, r.length), 0);
  }, [rawRows]);

  const headerLabels = useMemo(() => {
    const first = rawRows[0] ?? [];
    return Array.from({ length: colCount }).map((_, idx) => {
      const letter = getColumnLetter(idx);
      const text = hasHeader && first[idx]?.trim() ? first[idx].trim() : `Column ${letter}`;
      return { idx, letter, text };
    });
  }, [rawRows, colCount, hasHeader]);

  const startRow = hasHeader ? 1 : 0;

  const processed = useMemo(() => {
    let total = 0;
    let matched = 0;
    let adjusted = 0;
    let unmatched = 0;
    const uniqueUnmatchedMap = new Map<string, { sample: string; count: number }>();
    const dedupeCounts = new Map<string, number>();
    const rowDedupeKeys: Array<string | null> = [];

    const conversions = rawRows.map((row, rIdx) => {
      if (rIdx < startRow) {
        rowDedupeKeys.push(null);
        return null;
      }
      const cell = row[targetCol] ?? '';
      const norm = normalizeKey(cell);
      const override = norm ? valueOverrides[norm] : undefined;
      const res = convertStateValue(cell, options, customAliases, override);

      let dedupeKey: string | null = null;
      if (res.status !== 'empty') {
        total++;
        if (res.code) {
          dedupeKey = `code:${res.code}`;
        } else {
          const rawNorm = norm || cell.trim().toLowerCase();
          dedupeKey = rawNorm ? `raw:${rawNorm}` : null;
        }
        if (dedupeKey) {
          dedupeCounts.set(dedupeKey, (dedupeCounts.get(dedupeKey) ?? 0) + 1);
        }

        if (res.status === 'exact') {
          matched++;
        } else if (res.status === 'unmatched') {
          unmatched++;
          if (norm) {
            const existing = uniqueUnmatchedMap.get(norm);
            if (existing) existing.count++;
            else uniqueUnmatchedMap.set(norm, { sample: cell.trim(), count: 1 });
          }
        } else {
          matched++;
          adjusted++;
        }
      }
      rowDedupeKeys.push(dedupeKey);
      return res;
    });

    let duplicateRows = 0;
    for (const key of rowDedupeKeys) {
      if (key && (dedupeCounts.get(key) ?? 0) > 1) {
        duplicateRows++;
      }
    }

    const uniqueUnmatched = Array.from(uniqueUnmatchedMap.entries()).map(([normKey, info]) => ({
      normKey,
      sample: info.sample,
      count: info.count,
    }));

    return {
      conversions,
      rowDedupeKeys,
      dedupeCounts,
      duplicateRows,
      total,
      matched,
      adjusted,
      unmatched,
      uniqueUnmatched,
    };
  }, [rawRows, startRow, targetCol, options, customAliases, valueOverrides]);

  const buildOutputRows = (): string[][] => {
    return rawRows.map((row, rIdx) => {
      const padded = Array.from({ length: colCount }, (_, c) => row[c] ?? '');
      if (rIdx < startRow) {
        if (outputMode === 'insert') {
          const baseHeader = padded[targetCol]?.trim() || `Column ${getColumnLetter(targetCol)}`;
          return [
            ...padded.slice(0, targetCol + 1),
            `${baseHeader} (Coded)`,
            ...padded.slice(targetCol + 1),
          ];
        }
        return padded;
      }

      const conv = processed.conversions[rIdx];
      const nextVal = conv ? conv.output : padded[targetCol];
      if (outputMode === 'insert') {
        return [...padded.slice(0, targetCol + 1), nextVal, ...padded.slice(targetCol + 1)];
      }
      const nextRow = [...padded];
      nextRow[targetCol] = nextVal;
      return nextRow;
    });
  };

  const handleExport = (format: 'xlsx' | 'csv') => {
    if (!loaded || !activeSheet) return;
    const baseName = loaded.fileName.replace(/\.(xlsx|xls|csv|tsv|ods)$/i, '');
    const outRows = buildOutputRows();
    const outSheet = XLSX.utils.aoa_to_sheet(outRows);

    if (format === 'csv') {
      const csv = XLSX.utils.sheet_to_csv(outSheet);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      downloadBlob(blob, `${baseName}-coded.csv`);
      return;
    }

    const newWb = XLSX.utils.book_new();
    for (const sheetName of loaded.sheetNames) {
      if (sheetName === activeSheet) {
        XLSX.utils.book_append_sheet(newWb, outSheet, sheetName);
      } else {
        const originalWs = loaded.workbook.Sheets[sheetName];
        XLSX.utils.book_append_sheet(newWb, originalWs, sheetName);
      }
    }
    const out = XLSX.write(newWb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const blob = new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    downloadBlob(blob, `${baseName}-coded.xlsx`);
  };

  downloadHandlerRef.current = loaded ? () => handleExport('xlsx') : null;

  const previewRowIndices = useMemo(() => {
    const indices: number[] = [];
    for (let r = startRow; r < rawRows.length; r++) {
      if (onlyUnmatched && processed.conversions[r]?.status !== 'unmatched') continue;
      if (onlyDuplicates) {
        const key = processed.rowDedupeKeys[r];
        if (!key || (processed.dedupeCounts.get(key) ?? 0) <= 1) continue;
      }
      indices.push(r);
      if (indices.length >= PREVIEW_LIMIT) break;
    }
    return indices;
  }, [rawRows.length, startRow, onlyUnmatched, onlyDuplicates, processed]);

  return (
    <section aria-label="Excel and CSV state column converter" className="space-y-4">
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-[24px] sm:text-[28px] font-semibold tracking-[-0.02em] text-[#111827] leading-tight text-balance">
            Convert a column in Excel or CSV
          </h1>
          <p className="mt-1 text-[14.5px] text-[#525B6B] leading-relaxed">
            Runs entirely in your browser. All other columns and sheets stay untouched.
          </p>
        </div>
        {loaded && (
          <button
            type="button"
            onClick={handleClearFile}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#525B6B] hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Change file</span>
          </button>
        )}
      </div>

      <FormatToolbar
        options={options}
        onChange={onOptionsChange}
        rightSlot={
          loaded ? (
            <label className="inline-flex items-center gap-2 text-[13px] text-[#475467] hover:text-[#111827] cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={highlightDuplicates}
                onChange={(e) => setHighlightDuplicates(e.target.checked)}
                className="h-4 w-4 rounded border-[#CFD5DF] accent-[#B45309] cursor-pointer"
              />
              <span>
                Highlight duplicates
                {processed.duplicateRows > 0 && (
                  <span className="ml-1 font-mono text-[12px] text-[#92400E] tabular-nums">
                    ({processed.duplicateRows})
                  </span>
                )}
              </span>
            </label>
          ) : undefined
        }
      />

      {!loaded ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) handleFile(file);
          }}
          className={`flex min-h-[380px] flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center transition-colors ${
            isDragging
              ? 'border-[#1E3A5F] bg-[#F2F6FA]'
              : 'border-[#CBD2DC] bg-white hover:border-[#9AA5B4]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv,.ods"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
            }}
          />

          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#F2F4F7] text-[#1E3A5F]">
            <FileSpreadsheet className="h-6 w-6" aria-hidden="true" />
          </div>

          <h2 className="mt-4 font-display text-[17px] font-semibold text-[#111827]">
            {isReading ? 'Reading spreadsheet…' : 'Drop an Excel or CSV file here'}
          </h2>
          <p className="mt-1.5 max-w-md text-[13.5px] text-[#525B6B] leading-relaxed">
            Supports <span className="font-mono text-[12.5px]">.xlsx</span>,{' '}
            <span className="font-mono text-[12.5px]">.xls</span>, and{' '}
            <span className="font-mono text-[12.5px]">.csv</span>. State columns are detected automatically and no data leaves your computer.
          </p>

          {errorMessage && (
            <p className="mt-3 text-[13px] font-medium text-[#B91C1C]" role="alert">
              {errorMessage}
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={isReading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-[#162D4A] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F]"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Choose file</span>
            </button>
            <button
              type="button"
              disabled={isReading}
              onClick={handleLoadSampleSheet}
              className="inline-flex items-center rounded-lg border border-[#D5DBE3] bg-white px-4 py-2.5 text-[13.5px] font-medium text-[#344054] hover:bg-[#F4F6F9] hover:text-[#111827] transition-colors whitespace-nowrap"
            >
              Try sample invoice sheet
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          {/* File & Column Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EAECF0] bg-[#FAFBFD] px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 text-[13px]">
              <div className="flex items-center gap-2 font-medium text-[#111827]">
                <FileSpreadsheet className="h-4 w-4 text-[#1E3A5F] shrink-0" aria-hidden="true" />
                <span className="max-w-[200px] truncate" title={loaded.fileName}>
                  {loaded.fileName}
                </span>
              </div>

              {loaded.sheetNames.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <label htmlFor="sheet-select" className="text-[#525B6B]">
                    Sheet
                  </label>
                  <select
                    id="sheet-select"
                    value={activeSheet}
                    onChange={(e) => handleSheetChange(e.target.value)}
                    className="h-8 rounded-md border border-[#DCE1E8] bg-white px-2 text-[12.5px] font-medium text-[#111827]"
                  >
                    {loaded.sheetNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center gap-1.5">
                <label htmlFor="column-select" className="text-[#525B6B]">
                  State column
                </label>
                <select
                  id="column-select"
                  value={targetCol}
                  onChange={(e) => {
                    setTargetCol(Number(e.target.value));
                    setValueOverrides({});
                  }}
                  className="h-8 rounded-md border border-[#DCE1E8] bg-white px-2.5 text-[12.5px] font-medium text-[#111827]"
                >
                  {headerLabels.map((col) => (
                    <option key={col.idx} value={col.idx}>
                      {col.letter}: {col.text}
                    </option>
                  ))}
                </select>
              </div>

              <div className="inline-flex items-center rounded-md bg-[#EAECEF] p-0.5">
                <button
                  type="button"
                  onClick={() => setOutputMode('replace')}
                  className={`px-2.5 py-1 text-[12px] font-medium rounded transition-colors whitespace-nowrap ${
                    outputMode === 'replace'
                      ? 'bg-white text-[#111827] shadow-[0_1px_1px_rgba(0,0,0,0.06)]'
                      : 'text-[#525B6B] hover:text-[#111827]'
                  }`}
                >
                  Replace column
                </button>
                <button
                  type="button"
                  onClick={() => setOutputMode('insert')}
                  className={`px-2.5 py-1 text-[12px] font-medium rounded transition-colors whitespace-nowrap ${
                    outputMode === 'insert'
                      ? 'bg-white text-[#111827] shadow-[0_1px_1px_rgba(0,0,0,0.06)]'
                      : 'text-[#525B6B] hover:text-[#111827]'
                  }`}
                >
                  Add new column
                </button>
              </div>

              <label className="inline-flex items-center gap-1.5 text-[12.5px] text-[#475467] cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={hasHeader}
                  onChange={(e) => setHasHeader(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#1E3A5F]"
                />
                <span>Header row</span>
              </label>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleExport('csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5DBE3] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#344054] hover:bg-[#F2F4F7] transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() => handleExport('xlsx')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#162D4A] transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download .xlsx</span>
              </button>
            </div>
          </div>

          {/* Inline Batch Fix Strip for Unique Unmatched Values */}
          {processed.uniqueUnmatched.length > 0 && (
            <div className="border-b border-[#FECACA] bg-[#FEF2F2]/70 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {processed.uniqueUnmatched.length} unrecognized{' '}
                    {processed.uniqueUnmatched.length === 1 ? 'value' : 'values'} ({processed.unmatched}{' '}
                    {processed.unmatched === 1 ? 'row' : 'rows'}) — assign once to update all matching rows:
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {processed.uniqueUnmatched.slice(0, 8).map((item) => (
                  <div key={item.normKey} className="inline-flex items-center gap-2 text-[12.5px]">
                    <span className="font-mono font-medium text-[#7F1D1D]">
                      {item.sample}
                    </span>
                    <span className="text-[11.5px] text-[#991B1B]/75 tabular-nums">
                      ({item.count})
                    </span>
                    <ArrowRight className="h-3 w-3 text-[#B91C1C]" aria-hidden="true" />
                    <select
                      aria-label={`Assign state for ${item.sample}`}
                      value={valueOverrides[item.normKey] ?? ''}
                      onChange={(e) => {
                        const code = e.target.value;
                        setValueOverrides((prev) => {
                          const next = { ...prev };
                          if (code) next[item.normKey] = code;
                          else delete next[item.normKey];
                          return next;
                        });
                      }}
                      className="h-7 rounded-md border border-[#FCA5A5] bg-white px-2 text-[12px] text-[#111827]"
                    >
                      <option value="">Leave unchanged</option>
                      {ALL_PICKABLE_STATES.map((st) => (
                        <option key={st.code} value={st.code}>
                          {st.code}-{st.name}
                        </option>
                      ))}
                    </select>
                    {valueOverrides[item.normKey] && (
                      <button
                        type="button"
                        onClick={() => onSaveAlias(item.sample, valueOverrides[item.normKey])}
                        title="Save this alias for future files"
                        className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#1E3A5F] hover:underline"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Save alias</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Spreadsheet Preview Table */}
          <div className="ledger-scroll max-h-[460px] overflow-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead className="sticky top-0 z-10 bg-[#FAFBFD] border-b border-[#EAECF0] text-[12px] font-medium text-[#525B6B]">
                <tr>
                  <th className="py-2.5 pl-4 pr-3 w-12 font-mono text-[#98A2B3] tabular-nums border-r border-[#F0F2F5]">
                    #
                  </th>
                  {headerLabels.map((col) => {
                    const isTarget = col.idx === targetCol;
                    return (
                      <React.Fragment key={col.idx}>
                        <th
                          onClick={() => {
                            setTargetCol(col.idx);
                            setValueOverrides({});
                          }}
                          title="Click to select as state column"
                          className={`py-2.5 px-3 whitespace-nowrap cursor-pointer select-none transition-colors ${
                            isTarget
                              ? 'bg-[#EEF3F8] text-[#1E3A5F] font-semibold'
                              : 'hover:bg-[#F2F4F7]'
                          }`}
                        >
                          <span className="font-mono text-[11px] text-[#8592A6] mr-1.5">
                            {col.letter}
                          </span>
                          <span>{col.text}</span>
                          {isTarget && outputMode === 'replace' && (
                            <span className="ml-1.5 text-[11px] font-normal text-[#486588]">
                              (converting)
                            </span>
                          )}
                        </th>
                        {isTarget && outputMode === 'insert' && (
                          <th className="py-2.5 px-3 whitespace-nowrap bg-[#EEF3F8] text-[#1E3A5F] font-semibold border-l border-[#DCE4EE]">
                            {col.text} (Coded)
                          </th>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F5]">
                {previewRowIndices.map((rIdx) => {
                  const row = rawRows[rIdx];
                  const conv = processed.conversions[rIdx];
                  const isUnmatched = conv?.status === 'unmatched';
                  const dKey = processed.rowDedupeKeys[rIdx];
                  const dupCount = dKey ? processed.dedupeCounts.get(dKey) ?? 0 : 0;
                  const isDupHighlighted = highlightDuplicates && dupCount > 1;
                  const isAdjusted =
                    conv &&
                    conv.status !== 'empty' &&
                    conv.status !== 'exact' &&
                    conv.status !== 'unmatched';

                  return (
                    <tr key={rIdx} className={isDupHighlighted ? 'bg-[#FEF3C7]/35 hover:bg-[#FEF3C7]/55' : 'hover:bg-[#FAFBFD]'}>
                      <td
                        className={`py-2 pl-4 pr-3 font-mono text-[11.5px] tabular-nums border-r border-[#F0F2F5] ${
                          isDupHighlighted ? 'font-medium text-[#92400E] bg-[#FEF3C7]/60' : 'text-[#98A2B3]'
                        }`}
                      >
                        {rIdx + 1}
                      </td>
                      {headerLabels.map((col) => {
                        const cellVal = row[col.idx] ?? '';
                        const isTarget = col.idx === targetCol;
                        const isNumeric = !isTarget && /^[\d,]+(\.\d+)?$/.test(cellVal.trim());

                        if (!isTarget) {
                          return (
                            <td
                              key={col.idx}
                              className={`py-2 px-3 whitespace-nowrap text-[#344054] ${
                                isNumeric ? 'font-mono text-[12.5px] tabular-nums text-right' : ''
                              }`}
                            >
                              {cellVal}
                            </td>
                          );
                        }

                        if (outputMode === 'insert') {
                          return (
                            <React.Fragment key={col.idx}>
                              <td
                                className={`py-2 px-3 whitespace-nowrap ${
                                  isDupHighlighted
                                    ? 'bg-[#FEF3C7]/75 text-[#78350F]'
                                    : 'bg-[#F8FAFC] text-[#525B6B]'
                                }`}
                              >
                                {cellVal}
                              </td>
                              <td
                                className={`py-2 px-3 whitespace-nowrap font-mono text-[12.5px] border-l border-[#EAEEF4] ${
                                  isDupHighlighted
                                    ? 'bg-[#FEF3C7]/85 text-[#111827]'
                                    : isUnmatched
                                      ? 'bg-[#FEF2F2] text-[#991B1B]'
                                      : 'bg-[#F4F7FB] text-[#111827]'
                                }`}
                              >
                                {conv?.displayCode ? (
                                  <>
                                    <span className="font-medium text-[#1E3A5F] tabular-nums">
                                      {conv.displayCode}
                                    </span>
                                    <span className="text-[#98A2B3]">{options.separator}</span>
                                    <span>
                                      {conv.output.slice(
                                        conv.displayCode.length + options.separator.length
                                      )}
                                    </span>
                                  </>
                                ) : (
                                  conv?.output
                                )}
                                {isDupHighlighted && (
                                  <span className="ml-2 font-sans text-[11px] font-medium text-[#92400E] tabular-nums">
                                    {dupCount}×
                                  </span>
                                )}
                              </td>
                            </React.Fragment>
                          );
                        }

                        return (
                          <td
                            key={col.idx}
                            className={`py-2 px-3 whitespace-nowrap ${
                              isDupHighlighted
                                ? 'bg-[#FEF3C7]/85'
                                : isUnmatched
                                  ? 'bg-[#FEF2F2]'
                                  : 'bg-[#F4F7FB]/75'
                            }`}
                          >
                            {conv?.status === 'empty' ? (
                              <span className="text-[#98A2B3]">—</span>
                            ) : isUnmatched ? (
                              <span className="font-mono text-[12.5px] text-[#991B1B]">
                                {cellVal}
                                <span className="ml-2 font-sans text-[11px] font-medium text-[#B91C1C]">
                                  unmatched
                                </span>
                                {isDupHighlighted && (
                                  <span className="ml-2 font-sans text-[11px] font-medium text-[#92400E] tabular-nums">
                                    {dupCount}×
                                  </span>
                                )}
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-2">
                                <span className="text-[12px] text-[#8592A6] line-through decoration-[#CBD2DC]">
                                  {cellVal.trim()}
                                </span>
                                <span className="font-mono text-[12.5px] text-[#111827]">
                                  <span className="font-medium text-[#1E3A5F] tabular-nums">
                                    {conv?.displayCode}
                                  </span>
                                  <span className="text-[#98A2B3]">{options.separator}</span>
                                  <span>
                                    {conv?.output.slice(
                                      (conv.displayCode?.length ?? 0) + options.separator.length
                                    )}
                                  </span>
                                </span>
                                {isDupHighlighted && (
                                  <span
                                    title={`Appears ${dupCount} times in this column`}
                                    className="text-[11px] font-medium text-[#92400E] tabular-nums"
                                  >
                                    {dupCount}×
                                  </span>
                                )}
                                {isAdjusted && (
                                  <span
                                    className="text-[11px] text-[#9A5B13]"
                                    title={conv.hint}
                                  >
                                    {conv.status === 'fuzzy' ? 'typo' : conv.status}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Summary Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EAECF0] bg-[#FAFBFD] px-4 py-2.5 text-[12.5px] text-[#525B6B]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums">
              <span>
                <strong className="font-medium text-[#111827]">{processed.total}</strong> cells
              </span>
              <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
              <span className="text-[#15803D]">
                <strong className="font-medium">{processed.matched}</strong> matched
              </span>
              {processed.adjusted > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
                  <span className="text-[#9A5B13]">{processed.adjusted} adjusted</span>
                </>
              )}
              {processed.duplicateRows > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setOnlyDuplicates((v) => !v);
                      setOnlyUnmatched(false);
                    }}
                    className="font-medium text-[#92400E] hover:underline underline-offset-2"
                  >
                    {onlyDuplicates
                      ? 'Show all rows'
                      : `${processed.duplicateRows} duplicates — filter`}
                  </button>
                </>
              )}
              {processed.unmatched > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setOnlyUnmatched((v) => !v);
                      setOnlyDuplicates(false);
                    }}
                    className="font-medium text-[#B91C1C] hover:underline underline-offset-2"
                  >
                    {onlyUnmatched
                      ? 'Show all rows'
                      : `${processed.unmatched} unmatched — filter`}
                  </button>
                </>
              )}
            </div>

            <div className="text-[12px] text-[#667085] tabular-nums">
              {rawRows.length - startRow > PREVIEW_LIMIT
                ? `Showing first ${PREVIEW_LIMIT} of ${rawRows.length - startRow} rows (download exports all)`
                : `Tip: Click any column header to convert it`}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
