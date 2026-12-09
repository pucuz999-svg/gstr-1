import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  ALL_PICKABLE_STATES,
  ConversionResult,
  CustomAliasMap,
  FormatOptions,
  convertStateValue,
  copyTextToClipboard,
  detectStateColumnIndex,
  downloadBlob,
  getColumnLetter,
  normalizeKey,
} from '../utils/converter';
import { SAMPLE_MESSY_INPUT, SAMPLE_PASTE_INPUT } from '../data/indianStates';
import { FormatToolbar } from './FormatToolbar';

type OutputView = 'lines' | 'review';
type ReviewFilter = 'all' | 'matched' | 'adjusted' | 'duplicates' | 'unmatched';

interface PasteWorkspaceProps {
  rawInput: string;
  onRawInputChange: (val: string) => void;
  options: FormatOptions;
  onOptionsChange: (next: FormatOptions) => void;
  customAliases: CustomAliasMap;
  onSaveAlias: (rawText: string, stateCode: string) => void;
  manualOverrides: Record<number, string>;
  onSetManualOverride: (rowIndex: number, stateCode: string) => void;
  onClearManualOverrides: () => void;
  outputTextRef: React.MutableRefObject<string>;
  onCopySuccess: (count: number) => void;
}

interface ParsedRow {
  rowIndex: number;
  rawLine: string;
  cells: string[];
  targetCell: string;
  result: ConversionResult;
  fullOutputLine: string;
  dedupeKey: string | null;
}

export const PasteWorkspace: React.FC<PasteWorkspaceProps> = ({
  rawInput,
  onRawInputChange,
  options,
  onOptionsChange,
  customAliases,
  onSaveAlias,
  manualOverrides,
  onSetManualOverride,
  onClearManualOverrides,
  outputTextRef,
  onCopySuccess,
}) => {
  const [outputView, setOutputView] = useState<OutputView>('lines');
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [highlightDuplicates, setHighlightDuplicates] = useState<boolean>(true);
  const [copiedRow, setCopiedRow] = useState<number | null>(null);
  const [paneCopied, setPaneCopied] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [savedAliasRow, setSavedAliasRow] = useState<number | null>(null);

  // Multi-column TSV paste controls (only activated if tabs exist in pasted text)
  const [selectedTsvCol, setSelectedTsvCol] = useState<number | null>(null);
  const [tsvOutputMode, setTsvOutputMode] = useState<'all' | 'column'>('all');

  const inputScrollRef = useRef<HTMLTextAreaElement | null>(null);
  const inputGutterRef = useRef<HTMLDivElement | null>(null);
  const inputBackdropRef = useRef<HTMLDivElement | null>(null);
  const outputScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingRef = useRef(false);

  const lines = useMemo(() => {
    if (rawInput === '') return [];
    return rawInput.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  }, [rawInput]);

  // Detect tab-separated multi-column paste from Excel/Google Sheets
  const tsvInfo = useMemo(() => {
    const hasTabs = lines.some((line) => line.includes('\t'));
    if (!hasTabs) return { isMultiCol: false, colCount: 1, autoCol: 0, grid: [] as string[][] };
    const grid = lines.map((line) => line.split('\t'));
    const colCount = Math.max(...grid.map((r) => r.length), 1);
    const autoCol = detectStateColumnIndex(grid, false);
    return { isMultiCol: colCount > 1, colCount, autoCol, grid };
  }, [lines]);

  const activeTsvCol =
    tsvInfo.isMultiCol && selectedTsvCol !== null && selectedTsvCol < tsvInfo.colCount
      ? selectedTsvCol
      : tsvInfo.autoCol;

  const parsedRows: ParsedRow[] = useMemo(() => {
    const getDedupeKey = (targetCell: string, result: ConversionResult): string | null => {
      if (result.status === 'empty') return null;
      if (result.code) return `code:${result.code}`;
      const norm = normalizeKey(targetCell) || targetCell.trim().toLowerCase();
      return norm ? `raw:${norm}` : null;
    };

    return lines.map((rawLine, rowIndex) => {
      if (tsvInfo.isMultiCol) {
        const cells = rawLine.split('\t');
        const targetCell = cells[activeTsvCol] ?? '';
        const result = convertStateValue(targetCell, options, customAliases, manualOverrides[rowIndex]);
        const updatedCells = [...cells];
        if (activeTsvCol < updatedCells.length) {
          updatedCells[activeTsvCol] = result.output;
        }
        return {
          rowIndex,
          rawLine,
          cells,
          targetCell,
          result,
          fullOutputLine: tsvOutputMode === 'all' ? updatedCells.join('\t') : result.output,
          dedupeKey: getDedupeKey(targetCell, result),
        };
      }

      const result = convertStateValue(rawLine, options, customAliases, manualOverrides[rowIndex]);
      return {
        rowIndex,
        rawLine,
        cells: [rawLine],
        targetCell: rawLine,
        result,
        fullOutputLine: result.output,
        dedupeKey: getDedupeKey(rawLine, result),
      };
    });
  }, [lines, tsvInfo.isMultiCol, activeTsvCol, tsvOutputMode, options, customAliases, manualOverrides]);

  const duplicateMap = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const row of parsedRows) {
      if (!row.dedupeKey) continue;
      const list = map.get(row.dedupeKey);
      if (list) list.push(row.rowIndex);
      else map.set(row.dedupeKey, [row.rowIndex]);
    }
    return map;
  }, [parsedRows]);

  const getRowDuplicateInfo = (row: ParsedRow) => {
    if (!row.dedupeKey) return { isDuplicate: false, count: 0, rowNumbers: [] as number[] };
    const indices = duplicateMap.get(row.dedupeKey) ?? [];
    return {
      isDuplicate: indices.length > 1,
      count: indices.length,
      rowNumbers: indices.map((i) => i + 1),
    };
  };

  const plainOutput = useMemo(
    () => parsedRows.map((r) => r.fullOutputLine).join('\n'),
    [parsedRows]
  );

  // Keep header CTA ref in sync
  outputTextRef.current = plainOutput;

  const stats = useMemo(() => {
    let total = 0;
    let exact = 0;
    let adjusted = 0;
    let unmatched = 0;
    let duplicateRows = 0;
    let duplicateGroups = 0;

    for (const indices of duplicateMap.values()) {
      if (indices.length > 1) {
        duplicateGroups++;
        duplicateRows += indices.length;
      }
    }

    for (const row of parsedRows) {
      const s = row.result.status;
      if (s === 'empty') continue;
      total++;
      if (s === 'exact') exact++;
      else if (s === 'unmatched') unmatched++;
      else adjusted++;
    }

    return {
      totalLines: parsedRows.length,
      nonEmpty: total,
      matched: exact + adjusted,
      exact,
      adjusted,
      unmatched,
      duplicateRows,
      duplicateGroups,
    };
  }, [parsedRows, duplicateMap]);

  const filteredReviewRows = useMemo(() => {
    return parsedRows.filter((row) => {
      if (row.result.status === 'empty') return false;
      if (reviewFilter === 'all') return true;
      if (reviewFilter === 'matched') return row.result.status === 'exact';
      if (reviewFilter === 'adjusted') {
        return row.result.status !== 'exact' && row.result.status !== 'unmatched';
      }
      if (reviewFilter === 'duplicates') {
        return row.dedupeKey ? (duplicateMap.get(row.dedupeKey)?.length ?? 0) > 1 : false;
      }
      return row.result.status === 'unmatched';
    });
  }, [parsedRows, reviewFilter, duplicateMap]);

  const handleInputScroll = () => {
    const ta = inputScrollRef.current;
    if (!ta) return;
    if (inputGutterRef.current) {
      inputGutterRef.current.scrollTop = ta.scrollTop;
    }
    if (inputBackdropRef.current) {
      inputBackdropRef.current.scrollTop = ta.scrollTop;
    }
    if (outputView === 'lines' && outputScrollRef.current && !syncingRef.current) {
      syncingRef.current = true;
      outputScrollRef.current.scrollTop = ta.scrollTop;
      requestAnimationFrame(() => {
        syncingRef.current = false;
      });
    }
  };

  const handleOutputScroll = () => {
    const out = outputScrollRef.current;
    if (!out || syncingRef.current) return;
    if (inputScrollRef.current) {
      syncingRef.current = true;
      inputScrollRef.current.scrollTop = out.scrollTop;
      if (inputGutterRef.current) {
        inputGutterRef.current.scrollTop = out.scrollTop;
      }
      if (inputBackdropRef.current) {
        inputBackdropRef.current.scrollTop = out.scrollTop;
      }
      requestAnimationFrame(() => {
        syncingRef.current = false;
      });
    }
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        onClearManualOverrides();
        setSelectedTsvCol(null);
        onRawInputChange(text.replace(/\r\n/g, '\n'));
        setPasteNotice(null);
      } else {
        setPasteNotice('Clipboard is empty. Press Ctrl+V inside the box.');
        setTimeout(() => setPasteNotice(null), 2600);
      }
    } catch {
      inputScrollRef.current?.focus();
      setPasteNotice('Press Ctrl+V (or ⌘+V) to paste directly.');
      setTimeout(() => setPasteNotice(null), 2600);
    }
  };

  const handleCopyAll = async () => {
    if (!plainOutput.trim()) return;
    const ok = await copyTextToClipboard(plainOutput);
    if (ok) {
      setPaneCopied(true);
      onCopySuccess(stats.nonEmpty);
      setTimeout(() => setPaneCopied(false), 1800);
    }
  };

  const handleCopySingleRow = async (rowIndex: number, value: string) => {
    if (!value) return;
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedRow(rowIndex);
      setTimeout(() => setCopiedRow(null), 1300);
    }
  };

  const handleExportFile = (format: 'csv' | 'xlsx') => {
    if (parsedRows.length === 0) return;

    const sheetData: string[][] = tsvInfo.isMultiCol
      ? parsedRows.map((r) =>
          tsvOutputMode === 'all' ? r.fullOutputLine.split('\t') : [r.result.output]
        )
      : [
          ['Original State', 'Converted State', 'GST Code', 'Status'],
          ...parsedRows.map((r) => [
            r.targetCell.trim(),
            r.result.output,
            r.result.displayCode ?? '',
            r.result.status === 'empty' ? '' : r.result.status,
          ]),
        ];

    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Converted States');

    if (format === 'csv') {
      const csvContent = XLSX.utils.sheet_to_csv(ws);
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      downloadBlob(blob, 'converted-states.csv');
    } else {
      const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
      const blob = new Blob([out], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      downloadBlob(blob, 'converted-states.xlsx');
    }
  };

  const handleLoadSample = (messy: boolean) => {
    onClearManualOverrides();
    setSelectedTsvCol(null);
    onRawInputChange(messy ? SAMPLE_MESSY_INPUT : SAMPLE_PASTE_INPUT);
    if (messy) {
      setOutputView('review');
      setReviewFilter('all');
    } else {
      setOutputView('lines');
    }
  };

  const handleClear = () => {
    onClearManualOverrides();
    setSelectedTsvCol(null);
    onRawInputChange('');
    setOutputView('lines');
    inputScrollRef.current?.focus();
  };

  const jumpToReview = (filter: ReviewFilter) => {
    setOutputView('review');
    setReviewFilter(filter);
  };

  const visibleRowCount = Math.max(parsedRows.length, 10);

  return (
    <section aria-label="Paste rows state code converter" className="space-y-4">
      {/* Page Intro */}
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-[24px] sm:text-[28px] font-semibold tracking-[-0.02em] text-[#111827] leading-tight text-balance">
            Convert state names to GST code format
          </h1>
          <p className="mt-1 text-[14.5px] text-[#525B6B] leading-relaxed">
            Paste rows directly from Excel or Google Sheets.{' '}
            <span className="font-mono text-[13px] text-[#344054]">west bengal</span> becomes{' '}
            <span className="font-mono text-[13px] font-medium text-[#111827]">
              {convertStateValue('west bengal', options).output}
            </span>
            .
          </p>
        </div>

        <div className="flex items-center gap-3 text-[13px] text-[#525B6B] pt-1 sm:pt-0">
          <button
            type="button"
            onClick={() => handleLoadSample(false)}
            className="hover:text-[#111827] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0"
          >
            Clean sample
          </button>
          <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
          <button
            type="button"
            onClick={() => handleLoadSample(true)}
            className="hover:text-[#111827] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0"
          >
            Sample with typos
          </button>
        </div>
      </div>

      {/* Format Toolbar */}
      <FormatToolbar
        options={options}
        onChange={onOptionsChange}
        rightSlot={
          <label className="inline-flex items-center gap-2 text-[13px] text-[#475467] hover:text-[#111827] cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={highlightDuplicates}
              onChange={(e) => setHighlightDuplicates(e.target.checked)}
              className="h-4 w-4 rounded border-[#CFD5DF] accent-[#B45309] cursor-pointer"
            />
            <span>
              Highlight duplicates
              {stats.duplicateRows > 0 && (
                <span className="ml-1 font-mono text-[12px] text-[#92400E] tabular-nums">
                  ({stats.duplicateRows})
                </span>
              )}
            </span>
          </label>
        }
      />

      {/* Multi-column TSV bar (only shown when tab-separated Excel columns are pasted) */}
      {tsvInfo.isMultiCol && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#D4DEEA] bg-[#F2F6FA] px-4 py-2.5 text-[13px] text-[#1E3A5F]">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-medium">
              Detected {tsvInfo.colCount} columns from spreadsheet.
            </span>
            <label htmlFor="tsv-col-select" className="text-[#3A5272]">
              Convert column:
            </label>
            <select
              id="tsv-col-select"
              value={activeTsvCol}
              onChange={(e) => setSelectedTsvCol(Number(e.target.value))}
              className="h-7 rounded-md border border-[#C3D0E0] bg-white px-2 text-[12.5px] font-medium text-[#111827]"
            >
              {Array.from({ length: tsvInfo.colCount }).map((_, idx) => {
                const sample = tsvInfo.grid.find((r) => r[idx]?.trim())?.[idx]?.trim() ?? '';
                const preview = sample.length > 22 ? `${sample.slice(0, 22)}…` : sample;
                return (
                  <option key={idx} value={idx}>
                    Column {getColumnLetter(idx)}
                    {preview ? ` (${preview})` : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div className="flex items-center gap-1 rounded-md bg-white/80 p-0.5 border border-[#D4DEEA]">
            <button
              type="button"
              onClick={() => setTsvOutputMode('all')}
              className={`px-2.5 py-1 text-[12px] font-medium rounded transition-colors whitespace-nowrap ${
                tsvOutputMode === 'all'
                  ? 'bg-[#1E3A5F] text-white'
                  : 'text-[#3A5272] hover:text-[#111827]'
              }`}
            >
              Keep all columns
            </button>
            <button
              type="button"
              onClick={() => setTsvOutputMode('column')}
              className={`px-2.5 py-1 text-[12px] font-medium rounded transition-colors whitespace-nowrap ${
                tsvOutputMode === 'column'
                  ? 'bg-[#1E3A5F] text-white'
                  : 'text-[#3A5272] hover:text-[#111827]'
              }`}
            >
              State column only
            </button>
          </div>
        </div>
      )}

      {/* Unified Split Workspace (Single elevation, flat 1px border, internal hairline dividers) */}
      <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#E4E7EC]">
          {/* LEFT PANE: Input Column */}
          <div className="flex flex-col min-w-0">
            <div className="flex items-center justify-between gap-3 border-b border-[#EAECF0] bg-[#FAFBFD] px-4 h-11">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[13px] font-semibold text-[#111827] whitespace-nowrap">
                  Input rows
                </span>
                {stats.nonEmpty > 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
                    <span className="text-[12.5px] text-[#667085] tabular-nums whitespace-nowrap">
                      {stats.nonEmpty} {stats.nonEmpty === 1 ? 'row' : 'rows'}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {pasteNotice && (
                  <span className="text-[11.5px] text-[#525B6B] mr-1 max-w-[160px] truncate sm:max-w-none">
                    {pasteNotice}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12.5px] font-medium text-[#344054] hover:bg-[#ECEFF4] hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1E3A5F]"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Paste</span>
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={!rawInput}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12.5px] font-medium text-[#525B6B] hover:bg-[#ECEFF4] hover:text-[#111827] disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1E3A5F]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            {/* Synchronized Line Number Gutter + Highlight Backdrop + Textarea */}
            <div className="relative flex h-[300px] sm:h-[460px] bg-white">
              <div
                ref={inputGutterRef}
                aria-hidden="true"
                className="w-11 shrink-0 overflow-hidden border-r border-[#F0F2F5] bg-[#FAFBFD] pt-3 pb-8 text-right select-none"
              >
                {Array.from({ length: visibleRowCount }).map((_, idx) => {
                  const row = parsedRows[idx];
                  const dupInfo = row ? getRowDuplicateInfo(row) : null;
                  const isDupHighlighted = Boolean(highlightDuplicates && dupInfo?.isDuplicate);
                  return (
                    <div
                      key={idx}
                      className={`h-[32px] leading-[32px] pr-2.5 font-mono text-[11.5px] tabular-nums ${
                        isDupHighlighted
                          ? 'bg-[#FEF3C7]/85 font-medium text-[#92400E]'
                          : 'text-[#98A2B3]'
                      }`}
                    >
                      {idx + 1}
                    </div>
                  );
                })}
              </div>

              <div className="relative flex-1 min-w-0 h-full overflow-hidden bg-white">
                <div
                  ref={inputBackdropRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 overflow-hidden pt-3 pb-8"
                >
                  {parsedRows.map((row) => {
                    const dupInfo = getRowDuplicateInfo(row);
                    const isDupHighlighted = highlightDuplicates && dupInfo.isDuplicate;
                    const isUnmatched = row.result.status === 'unmatched';
                    return (
                      <div
                        key={row.rowIndex}
                        className={`h-[32px] w-full ${
                          isDupHighlighted
                            ? 'bg-[#FEF3C7]/85'
                            : isUnmatched
                              ? 'bg-[#FEF2F2]/75'
                              : ''
                        }`}
                      />
                    );
                  })}
                </div>

                <textarea
                  ref={inputScrollRef}
                  value={rawInput}
                  onChange={(e) => {
                    onRawInputChange(e.target.value);
                    if (Object.keys(manualOverrides).length > 0) {
                      onClearManualOverrides();
                    }
                  }}
                  onScroll={handleInputScroll}
                  spellCheck={false}
                  wrap="off"
                  aria-label="Input state names, one per row"
                  placeholder={`west bengal\nmaharashtra\ndelhi\nkarnataka\ntamil nadu\ngujarat\nuttar pradesh\nodisha`}
                  className="ledger-scroll relative z-10 h-full w-full resize-none bg-transparent px-4 py-3 font-mono text-[13.5px] leading-[32px] text-[#111827] placeholder:text-[#98A2B3]/70 focus:outline-none overflow-auto whitespace-pre"
                />
              </div>
            </div>
          </div>

          {/* RIGHT PANE: Converted Output */}
          <div className="flex flex-col min-w-0">
            <div className="flex items-center justify-between gap-2 border-b border-[#EAECF0] bg-[#FAFBFD] px-4 h-11">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-[13px] font-semibold text-[#111827] whitespace-nowrap">
                  Converted output
                </span>

                {/* Interactive Lines | Review view switch */}
                <div className="inline-flex items-center rounded-md bg-[#EAECEF] p-0.5">
                  <button
                    type="button"
                    onClick={() => setOutputView('lines')}
                    className={`px-2 py-0.5 text-[12px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      outputView === 'lines'
                        ? 'bg-white text-[#111827] shadow-[0_1px_1px_rgba(0,0,0,0.06)]'
                        : 'text-[#525B6B] hover:text-[#111827]'
                    }`}
                  >
                    Lines
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutputView('review')}
                    className={`px-2 py-0.5 text-[12px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      outputView === 'review'
                        ? 'bg-white text-[#111827] shadow-[0_1px_1px_rgba(0,0,0,0.06)]'
                        : 'text-[#525B6B] hover:text-[#111827]'
                    }`}
                  >
                    Review
                    {stats.unmatched > 0 && (
                      <span className="ml-1 font-mono text-[11px] text-[#B91C1C] tabular-nums">
                        ({stats.unmatched})
                      </span>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyAll}
                  disabled={stats.nonEmpty === 0}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12.5px] font-medium text-[#1E3A5F] hover:bg-[#E9EFF6] disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1E3A5F]"
                >
                  {paneCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                      <span className="text-[#15803D]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy all</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Output Body */}
            {stats.totalLines === 0 ? (
              <div className="flex h-[300px] sm:h-[460px] flex-col items-center justify-center px-6 text-center bg-[#FCFDFE]">
                <p className="text-[14.5px] font-medium text-[#344054]">
                  Converted rows appear here automatically
                </p>
                <p className="mt-1.5 max-w-xs text-[13px] text-[#667085] leading-relaxed">
                  Type or paste a column of Indian state names on the left. Blank lines stay aligned so you can paste straight back into Excel.
                </p>
                <button
                  type="button"
                  onClick={() => handleLoadSample(false)}
                  className="mt-5 inline-flex items-center rounded-lg border border-[#D5DBE3] bg-white px-4 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F4F6F9] transition-colors whitespace-nowrap"
                >
                  Insert sample rows
                </button>
              </div>
            ) : outputView === 'lines' ? (
              <div
                ref={outputScrollRef}
                onScroll={handleOutputScroll}
                className="ledger-scroll h-[300px] sm:h-[460px] overflow-auto bg-[#FCFDFE]"
                aria-label="Converted state names output"
              >
                <div className="flex min-h-full min-w-max">
                  {/* Row gutter */}
                  <div
                    aria-hidden="true"
                    className="w-11 shrink-0 border-r border-[#F0F2F5] bg-[#FAFBFD] py-3 text-right select-none"
                  >
                    {Array.from({ length: visibleRowCount }).map((_, idx) => {
                      const row = parsedRows[idx];
                      const dupInfo = row ? getRowDuplicateInfo(row) : null;
                      const isDupHighlighted = Boolean(highlightDuplicates && dupInfo?.isDuplicate);
                      return (
                        <div
                          key={idx}
                          className={`h-[32px] leading-[32px] pr-2.5 font-mono text-[11.5px] tabular-nums ${
                            isDupHighlighted
                              ? 'bg-[#FEF3C7]/85 font-medium text-[#92400E]'
                              : 'text-[#98A2B3]'
                          }`}
                        >
                          {idx + 1}
                        </div>
                      );
                    })}
                  </div>

                  {/* Converted lines */}
                  <div className="flex-1 py-3 min-w-0">
                    {parsedRows.map((row) => {
                      const { result, rowIndex, fullOutputLine } = row;
                      const isEmpty = result.status === 'empty';
                      const isUnmatched = result.status === 'unmatched';
                      const dupInfo = getRowDuplicateInfo(row);
                      const isDupHighlighted = highlightDuplicates && dupInfo.isDuplicate;
                      const isAdjusted =
                        result.status === 'fuzzy' ||
                        result.status === 'alias' ||
                        result.status === 'normalized' ||
                        result.status === 'code' ||
                        result.status === 'custom' ||
                        result.status === 'manual';

                      const prefixLen =
                        !tsvInfo.isMultiCol && result.displayCode
                          ? result.displayCode.length + options.separator.length
                          : 0;

                      return (
                        <div
                          key={rowIndex}
                          className={`group flex items-center justify-between h-[32px] leading-[32px] px-4 font-mono text-[13.5px] transition-colors ${
                            isDupHighlighted
                              ? 'bg-[#FEF3C7]/85 hover:bg-[#FDE68A]/70'
                              : isUnmatched
                                ? 'bg-[#FEF2F2]/75 hover:bg-[#FEE2E2]/60'
                                : 'hover:bg-[#F2F4F7]/80'
                          }`}
                        >
                          <div className="whitespace-pre pr-4">
                            {isEmpty ? (
                              <span className="select-none text-transparent">·</span>
                            ) : isUnmatched ? (
                              <span className="text-[#991B1B]">{fullOutputLine}</span>
                            ) : !tsvInfo.isMultiCol && prefixLen > 0 ? (
                              <>
                                <span className="font-medium text-[#1E3A5F] tabular-nums">
                                  {result.displayCode}
                                </span>
                                <span className="text-[#98A2B3]">{options.separator}</span>
                                <span className="text-[#111827]">
                                  {fullOutputLine.slice(prefixLen)}
                                </span>
                              </>
                            ) : (
                              <span className="text-[#111827]">{fullOutputLine}</span>
                            )}
                          </div>

                          {!isEmpty && (
                            <div className="flex items-center gap-2.5 shrink-0 font-sans">
                              {isDupHighlighted && (
                                <button
                                  type="button"
                                  onClick={() => jumpToReview('duplicates')}
                                  title={`Duplicate state: appears ${dupInfo.count} times (rows ${dupInfo.rowNumbers.join(', ')})`}
                                  className="text-[11.5px] font-medium text-[#92400E] hover:underline whitespace-nowrap tabular-nums"
                                >
                                  {dupInfo.count}×
                                </button>
                              )}
                              {isUnmatched && (
                                <button
                                  type="button"
                                  onClick={() => jumpToReview('unmatched')}
                                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#B91C1C] hover:underline whitespace-nowrap"
                                >
                                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Fix</span>
                                </button>
                              )}
                              {isAdjusted && result.hint && (
                                <span
                                  title={result.hint}
                                  className="hidden sm:inline text-[11.5px] text-[#9A5B13] whitespace-nowrap"
                                >
                                  {result.status === 'fuzzy'
                                    ? 'typo fixed'
                                    : result.status === 'alias'
                                      ? 'alias'
                                      : result.status === 'normalized'
                                        ? 'normalized'
                                        : result.status === 'code'
                                          ? 'from code'
                                          : 'assigned'}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleCopySingleRow(rowIndex, fullOutputLine)}
                                aria-label={`Copy row ${rowIndex + 1}`}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[#667085] hover:text-[#111827] transition-opacity p-1 rounded"
                              >
                                {copiedRow === rowIndex ? (
                                  <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              /* REVIEW TABLE VIEW */
              <div className="flex flex-col h-[300px] sm:h-[460px] bg-white">
                {/* Inline filter tabs */}
                <div className="flex items-center gap-1 border-b border-[#F0F2F5] px-4 py-2 overflow-x-auto">
                  {(
                    [
                      { id: 'all', label: `All (${stats.nonEmpty})` },
                      { id: 'matched', label: `Exact (${stats.exact})` },
                      { id: 'adjusted', label: `Adjusted (${stats.adjusted})` },
                      { id: 'duplicates', label: `Duplicates (${stats.duplicateRows})` },
                      { id: 'unmatched', label: `Unmatched (${stats.unmatched})` },
                    ] as Array<{ id: ReviewFilter; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setReviewFilter(tab.id)}
                      className={`px-2.5 py-1 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                        reviewFilter === tab.id
                          ? 'bg-[#EEF1F5] text-[#111827]'
                          : 'text-[#667085] hover:text-[#111827]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="ledger-scroll flex-1 overflow-auto">
                  {filteredReviewRows.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center px-6 text-center text-[13px] text-[#667085]">
                      <p>No rows in this filter.</p>
                      <button
                        type="button"
                        onClick={() => setReviewFilter('all')}
                        className="mt-2 text-[#1E3A5F] font-medium hover:underline"
                      >
                        Show all rows
                      </button>
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse text-[13px]">
                      <thead className="sticky top-0 bg-[#FAFBFD] border-b border-[#EAECF0] text-[12px] font-medium text-[#525B6B]">
                        <tr>
                          <th className="py-2 pl-4 pr-2 w-10 font-mono tabular-nums">#</th>
                          <th className="py-2 px-2">Input</th>
                          <th className="py-2 px-2">Output / Assign State</th>
                          <th className="py-2 pl-2 pr-4 text-right">Note</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F2F4F7]">
                        {filteredReviewRows.map((row) => {
                          const { rowIndex, targetCell, result } = row;
                          const isUnmatched = result.status === 'unmatched';
                          const dupInfo = getRowDuplicateInfo(row);
                          const isDupHighlighted = highlightDuplicates && dupInfo.isDuplicate;
                          const hasOverride = Boolean(manualOverrides[rowIndex]);
                          const norm = normalizeKey(targetCell);
                          const canSaveAlias =
                            hasOverride &&
                            norm.length >= 2 &&
                            customAliases[norm] !== manualOverrides[rowIndex];

                          return (
                            <tr
                              key={rowIndex}
                              className={
                                isDupHighlighted
                                  ? 'bg-[#FEF3C7]/60 hover:bg-[#FDE68A]/50'
                                  : isUnmatched
                                    ? 'bg-[#FEF2F2]/60'
                                    : 'hover:bg-[#FAFBFD]'
                              }
                            >
                              <td
                                className={`py-2.5 pl-4 pr-2 font-mono text-[12px] tabular-nums align-middle ${
                                  isDupHighlighted ? 'font-medium text-[#92400E]' : 'text-[#98A2B3]'
                                }`}
                              >
                                {rowIndex + 1}
                              </td>
                              <td className="py-2.5 px-2 font-mono text-[12.5px] text-[#344054] align-middle max-w-[140px] truncate" title={targetCell}>
                                {targetCell.trim()}
                              </td>
                              <td className="py-2.5 px-2 align-middle">
                                {isUnmatched || hasOverride ? (
                                  <div className="flex items-center gap-1.5">
                                    <select
                                      aria-label={`Assign state for row ${rowIndex + 1}`}
                                      value={manualOverrides[rowIndex] ?? ''}
                                      onChange={(e) => onSetManualOverride(rowIndex, e.target.value)}
                                      className={`h-7 max-w-[190px] rounded-md border px-2 text-[12px] font-medium bg-white focus-visible:outline-2 focus-visible:outline-[#1E3A5F] ${
                                        isUnmatched
                                          ? 'border-[#FCA5A5] text-[#991B1B]'
                                          : 'border-[#CFD5DF] text-[#111827]'
                                      }`}
                                    >
                                      <option value="">Select state…</option>
                                      {ALL_PICKABLE_STATES.map((st) => (
                                        <option key={st.code} value={st.code}>
                                          {st.code}-{st.name}
                                        </option>
                                      ))}
                                    </select>
                                    {canSaveAlias && (
                                      <button
                                        type="button"
                                        title={`Remember "${targetCell.trim()}" for future conversions`}
                                        onClick={() => {
                                          onSaveAlias(targetCell.trim(), manualOverrides[rowIndex]);
                                          setSavedAliasRow(rowIndex);
                                          setTimeout(() => setSavedAliasRow(null), 1600);
                                        }}
                                        className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11.5px] font-medium text-[#1E3A5F] hover:bg-[#E9EFF6] whitespace-nowrap"
                                      >
                                        <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>{savedAliasRow === rowIndex ? 'Saved' : 'Save'}</span>
                                      </button>
                                    )}
                                    {hasOverride && (
                                      <button
                                        type="button"
                                        title="Reset manual assignment"
                                        onClick={() => onSetManualOverride(rowIndex, '')}
                                        className="text-[#667085] hover:text-[#111827] p-1"
                                      >
                                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <span className="font-mono text-[12.5px] text-[#111827]">
                                    <span className="font-medium text-[#1E3A5F] tabular-nums">
                                      {result.displayCode}
                                    </span>
                                    <span className="text-[#98A2B3]">{options.separator}</span>
                                    <span>
                                      {result.output.slice(
                                        (result.displayCode?.length ?? 0) + options.separator.length
                                      )}
                                    </span>
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 pl-2 pr-4 text-right text-[12px] align-middle whitespace-nowrap">
                                {isDupHighlighted && (
                                  <span
                                    title={`Appears ${dupInfo.count} times (rows ${dupInfo.rowNumbers.join(', ')})`}
                                    className="mr-2 font-mono font-medium text-[#92400E] tabular-nums"
                                  >
                                    {dupInfo.count}×
                                  </span>
                                )}
                                {result.status === 'exact' && (
                                  <span className="text-[#15803D]">Matched</span>
                                )}
                                {result.status === 'alias' && (
                                  <span className="text-[#9A5B13]" title={result.hint}>
                                    Alias
                                  </span>
                                )}
                                {result.status === 'fuzzy' && (
                                  <span className="text-[#9A5B13]" title={result.hint}>
                                    Typo fixed
                                  </span>
                                )}
                                {result.status === 'normalized' && (
                                  <span className="text-[#475467]" title={result.hint}>
                                    Normalized
                                  </span>
                                )}
                                {result.status === 'code' && (
                                  <span className="text-[#475467]" title={result.hint}>
                                    From code
                                  </span>
                                )}
                                {result.status === 'custom' && (
                                  <span className="text-[#1E3A5F]" title={result.hint}>
                                    Saved alias
                                  </span>
                                )}
                                {result.status === 'manual' && (
                                  <span className="text-[#1E3A5F]">Assigned</span>
                                )}
                                {result.status === 'unmatched' && (
                                  <span className="text-[#B91C1C] font-medium">Unmatched</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Clean Unboxed Summary & Export Footer Bar */}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[#EAECF0] bg-[#FAFBFD] px-4 py-2.5 text-[12.5px] text-[#525B6B]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums">
            <span>
              <strong className="font-medium text-[#111827]">{stats.nonEmpty}</strong>{' '}
              {stats.nonEmpty === 1 ? 'entry' : 'entries'}
            </span>
            <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
            <span className="text-[#15803D]">
              <strong className="font-medium">{stats.matched}</strong> matched
            </span>
            {stats.adjusted > 0 && (
              <>
                <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
                <button
                  type="button"
                  onClick={() => jumpToReview('adjusted')}
                  className="text-[#9A5B13] hover:underline underline-offset-2"
                >
                  {stats.adjusted} adjusted
                </button>
              </>
            )}
            {stats.duplicateRows > 0 && (
              <>
                <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
                <button
                  type="button"
                  onClick={() => jumpToReview('duplicates')}
                  className="font-medium text-[#92400E] hover:underline underline-offset-2"
                >
                  {stats.duplicateRows} duplicate {stats.duplicateRows === 1 ? 'row' : 'rows'} ({stats.duplicateGroups}{' '}
                  {stats.duplicateGroups === 1 ? 'state' : 'states'})
                </button>
              </>
            )}
            {stats.unmatched > 0 && (
              <>
                <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
                <button
                  type="button"
                  onClick={() => jumpToReview('unmatched')}
                  className="font-medium text-[#B91C1C] hover:underline underline-offset-2"
                >
                  {stats.unmatched} unmatched — review
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-[#667085]">Blank rows preserved</span>
            {stats.nonEmpty > 0 && (
              <>
                <span aria-hidden="true" className="hidden md:inline text-[#CBD2DC]">·</span>
                <button
                  type="button"
                  onClick={() => handleExportFile('csv')}
                  className="inline-flex items-center gap-1 font-medium text-[#344054] hover:text-[#111827] whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>CSV</span>
                </button>
                <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
                <button
                  type="button"
                  onClick={() => handleExportFile('xlsx')}
                  className="inline-flex items-center gap-1 font-medium text-[#344054] hover:text-[#111827] whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Excel</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
