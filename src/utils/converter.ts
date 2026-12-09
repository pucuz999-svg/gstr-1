import { ACTIVE_STATES, INDIAN_STATES, STATE_BY_CODE, StateEntry } from '../data/indianStates';

export type CaseMode = 'original' | 'lower' | 'title' | 'upper';

export type MatchStatus =
  | 'empty'
  | 'exact'
  | 'alias'
  | 'fuzzy'
  | 'normalized'
  | 'code'
  | 'custom'
  | 'manual'
  | 'unmatched';

export interface FormatOptions {
  separator: string;
  caseMode: CaseMode;
  padZero: boolean;
  standardizeNames: boolean;
  legacyDamanCode: boolean;
}

export const DEFAULT_FORMAT_OPTIONS: FormatOptions = {
  separator: '-',
  caseMode: 'original',
  padZero: true,
  standardizeNames: false,
  legacyDamanCode: false,
};

export interface ConversionResult {
  original: string;
  output: string;
  code: string | null;
  displayCode: string | null;
  stateName: string | null;
  entry: StateEntry | null;
  status: MatchStatus;
  hint?: string;
}

export type CustomAliasMap = Record<string, string>; // normalized raw text -> state code

export function normalizeKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/\u00a0/g, ' ')
    .replace(/\((.*?)\)/g, ' $1 ')
    .replace(/&/g, ' and ')
    .replace(/[.,'"/\\|_*+]+/g, ' ')
    .replace(/[-–—]+/g, ' ')
    .replace(/\b(state of|ut of|union territory of|india)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactKey(input: string): string {
  return normalizeKey(input).replace(/\s+/g, '');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function detectInputCase(sample: string): 'lower' | 'upper' | 'title' {
  const letters = sample.replace(/[^a-zA-Z]/g, '');
  if (!letters) return 'lower';
  if (letters === letters.toLowerCase()) return 'lower';
  if (letters === letters.toUpperCase() && letters.length > 1) return 'upper';
  return 'title';
}

function formatCode(code: string, padZero: boolean): string {
  if (padZero) return code.padStart(2, '0');
  const num = parseInt(code, 10);
  return Number.isNaN(num) ? code : String(num);
}

function applyCasing(
  canonicalName: string,
  originalText: string,
  caseMode: CaseMode,
  preserveRawText: boolean
): string {
  const trimmed = originalText.trim().replace(/\s+/g, ' ');

  if (caseMode === 'lower') {
    return (preserveRawText ? trimmed : canonicalName).toLowerCase();
  }
  if (caseMode === 'upper') {
    return (preserveRawText ? trimmed : canonicalName).toUpperCase();
  }
  if (caseMode === 'title') {
    return canonicalName;
  }

  // 'original' mode
  if (preserveRawText) {
    return trimmed;
  }

  const detected = detectInputCase(trimmed);
  if (detected === 'lower') return canonicalName.toLowerCase();
  if (detected === 'upper') return canonicalName.toUpperCase();
  return canonicalName;
}

export function formatEntryWithOptions(entry: StateEntry, options: FormatOptions): string {
  const displayCode = formatCode(entry.code, options.padZero);
  let label = entry.name;
  if (options.caseMode === 'lower') label = entry.name.toLowerCase();
  else if (options.caseMode === 'upper') label = entry.name.toUpperCase();
  return `${displayCode}${options.separator}${label}`;
}

interface LookupIndexes {
  exactName: Map<string, StateEntry>;
  aliasMap: Map<string, StateEntry>;
  compactMap: Map<string, StateEntry>;
  fuzzyPool: Array<{ key: string; entry: StateEntry }>;
}

const INDEXES: LookupIndexes = (() => {
  const exactName = new Map<string, StateEntry>();
  const aliasMap = new Map<string, StateEntry>();
  const compactMap = new Map<string, StateEntry>();
  const fuzzyPool: Array<{ key: string; entry: StateEntry }> = [];

  for (const entry of ACTIVE_STATES) {
    const normName = normalizeKey(entry.name);
    exactName.set(normName, entry);
    compactMap.set(normName.replace(/\s+/g, ''), entry);
    fuzzyPool.push({ key: normName, entry });

    for (const alias of entry.aliases) {
      const normAlias = normalizeKey(alias);
      if (normAlias && !aliasMap.has(normAlias) && !exactName.has(normAlias)) {
        aliasMap.set(normAlias, entry);
      }
      if (normAlias.length >= 4) {
        compactMap.set(normAlias.replace(/\s+/g, ''), entry);
        fuzzyPool.push({ key: normAlias, entry });
      }
    }
  }

  return { exactName, aliasMap, compactMap, fuzzyPool };
})();

function resolveDamanOverride(rawNorm: string, entry: StateEntry, options: FormatOptions): StateEntry {
  if (
    options.legacyDamanCode &&
    entry.code === '26' &&
    (rawNorm === 'daman and diu' || rawNorm === 'daman diu' || rawNorm === 'daman' || rawNorm === 'diu' || rawNorm === 'dd')
  ) {
    return STATE_BY_CODE['25'] ?? entry;
  }
  return entry;
}

export function convertStateValue(
  rawInput: string,
  options: FormatOptions = DEFAULT_FORMAT_OPTIONS,
  customAliases: CustomAliasMap = {},
  manualOverrideCode?: string
): ConversionResult {
  const trimmed = rawInput.trim();

  if (!trimmed) {
    return {
      original: rawInput,
      output: '',
      code: null,
      displayCode: null,
      stateName: null,
      entry: null,
      status: 'empty',
    };
  }

  // 0. Per-row manual override
  if (manualOverrideCode && STATE_BY_CODE[manualOverrideCode]) {
    const entry = STATE_BY_CODE[manualOverrideCode];
    const displayCode = formatCode(entry.code, options.padZero);
    const label = applyCasing(entry.name, trimmed, options.caseMode, false);
    return {
      original: rawInput,
      output: `${displayCode}${options.separator}${label}`,
      code: entry.code,
      displayCode,
      stateName: entry.name,
      entry,
      status: 'manual',
      hint: 'Manually assigned',
    };
  }

  const norm = normalizeKey(trimmed);

  // 1. User custom alias map (checked early so users can override anything)
  if (norm && customAliases[norm] && STATE_BY_CODE[customAliases[norm]]) {
    const entry = STATE_BY_CODE[customAliases[norm]];
    const displayCode = formatCode(entry.code, options.padZero);
    const label = applyCasing(entry.name, trimmed, options.caseMode, false);
    return {
      original: rawInput,
      output: `${displayCode}${options.separator}${label}`,
      code: entry.code,
      displayCode,
      stateName: entry.name,
      entry,
      status: 'custom',
      hint: `Saved alias → ${entry.name}`,
    };
  }

  // 2. Pure numeric GST code (e.g. "19" or "7" or "07")
  if (/^\d{1,2}$/.test(trimmed)) {
    const padded = trimmed.padStart(2, '0');
    const entry = STATE_BY_CODE[padded];
    if (entry) {
      const displayCode = formatCode(entry.code, options.padZero);
      const label =
        options.caseMode === 'lower'
          ? entry.name.toLowerCase()
          : options.caseMode === 'upper'
            ? entry.name.toUpperCase()
            : entry.name;
      return {
        original: rawInput,
        output: `${displayCode}${options.separator}${label}`,
        code: entry.code,
        displayCode,
        stateName: entry.name,
        entry,
        status: 'code',
        hint: `Expanded from code ${padded}`,
      };
    }
  }

  // 3. Already prefixed with a code (e.g. "19-west bengal", "19 - West Bengal", "07: Delhi", "27 Maharashtra")
  const prefixedMatch = trimmed.match(/^(\d{1,2})\s*[-–—:._/|\s]\s*(.+)$/);
  if (prefixedMatch) {
    const prefixCode = prefixedMatch[1].padStart(2, '0');
    const restText = prefixedMatch[2].trim();
    const restNorm = normalizeKey(restText);
    const innerResult = matchPlainState(restNorm, options);

    if (innerResult) {
      const entry = innerResult.entry;
      const displayCode = formatCode(entry.code, options.padZero);
      const keepRawRest = !options.standardizeNames && innerResult.kind === 'exact';
      const label = applyCasing(entry.name, restText, options.caseMode, keepRawRest);
      const codeMismatch = prefixCode !== entry.code && !(prefixCode === '25' && entry.code === '26');
      return {
        original: rawInput,
        output: `${displayCode}${options.separator}${label}`,
        code: entry.code,
        displayCode,
        stateName: entry.name,
        entry,
        status: 'normalized',
        hint: codeMismatch
          ? `Fixed code ${prefixCode} → ${entry.code}`
          : 'Already had code (normalized)',
      };
    }

    // Check if prefix itself is valid GST code and trailing text matches legacy note
    const byPrefix = STATE_BY_CODE[prefixCode];
    if (byPrefix && restNorm.length > 0 && byPrefix.category === 'legacy') {
      const displayCode = formatCode(byPrefix.code, options.padZero);
      const label = applyCasing(byPrefix.name, restText, options.caseMode, !options.standardizeNames);
      return {
        original: rawInput,
        output: `${displayCode}${options.separator}${label}`,
        code: byPrefix.code,
        displayCode,
        stateName: byPrefix.name,
        entry: byPrefix,
        status: 'normalized',
        hint: byPrefix.note,
      };
    }
  }

  // 4. Suffix code format (e.g. "west bengal - 19" or "West Bengal (19)")
  const suffixMatch = trimmed.match(/^(.+?)\s*(?:[-–—:]|\()\s*(\d{1,2})\)?$/);
  if (suffixMatch) {
    const baseText = suffixMatch[1].trim();
    const baseNorm = normalizeKey(baseText);
    const innerResult = matchPlainState(baseNorm, options);
    if (innerResult) {
      const entry = innerResult.entry;
      const displayCode = formatCode(entry.code, options.padZero);
      const keepRawBase = !options.standardizeNames && innerResult.kind === 'exact';
      const label = applyCasing(entry.name, baseText, options.caseMode, keepRawBase);
      return {
        original: rawInput,
        output: `${displayCode}${options.separator}${label}`,
        code: entry.code,
        displayCode,
        stateName: entry.name,
        entry,
        status: 'normalized',
        hint: 'Moved trailing code to front',
      };
    }
  }

  // 5. Standard state name / alias / fuzzy lookup
  const plainMatch = matchPlainState(norm, options);
  if (plainMatch) {
    const { entry, kind } = plainMatch;
    const displayCode = formatCode(entry.code, options.padZero);
    const isExactText = kind === 'exact' && !/[&()]/.test(trimmed);
    const preserveRaw = !options.standardizeNames && isExactText;
    const label = applyCasing(entry.name, trimmed, options.caseMode, preserveRaw);

    const hint =
      kind === 'alias'
        ? `Matched alias → ${entry.name}`
        : kind === 'fuzzy'
          ? `Auto-corrected spelling → ${entry.name}`
          : undefined;

    return {
      original: rawInput,
      output: `${displayCode}${options.separator}${label}`,
      code: entry.code,
      displayCode,
      stateName: entry.name,
      entry,
      status: kind,
      hint,
    };
  }

  // 6. Unmatched — keep original cell text untouched so user never loses data
  return {
    original: rawInput,
    output: trimmed,
    code: null,
    displayCode: null,
    stateName: null,
    entry: null,
    status: 'unmatched',
    hint: 'Not recognized as an Indian state or UT',
  };
}

function matchPlainState(
  norm: string,
  options: FormatOptions
): { entry: StateEntry; kind: 'exact' | 'alias' | 'fuzzy' } | null {
  if (!norm) return null;

  // Exact canonical name
  const exact = INDEXES.exactName.get(norm);
  if (exact) {
    return { entry: resolveDamanOverride(norm, exact, options), kind: 'exact' };
  }

  // Built-in alias (abbreviations, legacy names like Orissa/Pondicherry, short names like J&K)
  const alias = INDEXES.aliasMap.get(norm);
  if (alias) {
    return { entry: resolveDamanOverride(norm, alias, options), kind: 'alias' };
  }

  // Compact match (missing spaces like "westbengal" or "madhyapradesh")
  const compact = compactKey(norm);
  if (compact.length >= 4) {
    const compactHit = INDEXES.compactMap.get(compact);
    if (compactHit) {
      return { entry: resolveDamanOverride(norm, compactHit, options), kind: 'alias' };
    }
  }

  // Conservative fuzzy matching for genuine spelling typos (skip very short strings to avoid false positives)
  if (norm.length >= 4) {
    let bestEntry: StateEntry | null = null;
    let bestScore = 0;
    let bestDist = Infinity;

    for (const candidate of INDEXES.fuzzyPool) {
      // Avoid matching huge length gaps
      const maxLen = Math.max(norm.length, candidate.key.length);
      if (Math.abs(norm.length - candidate.key.length) > 3) continue;

      const dist = levenshtein(norm, candidate.key);
      const maxAllowedDist = maxLen <= 6 ? 1 : maxLen <= 11 ? 2 : 3;
      if (dist > maxAllowedDist) continue;

      const similarity = 1 - dist / maxLen;
      if (similarity >= 0.74 && (similarity > bestScore || (similarity === bestScore && dist < bestDist))) {
        bestScore = similarity;
        bestDist = dist;
        bestEntry = candidate.entry;
      }
    }

    if (bestEntry) {
      return { entry: resolveDamanOverride(norm, bestEntry, options), kind: 'fuzzy' };
    }
  }

  return null;
}

export function detectStateColumnIndex(rows: string[][], hasHeader: boolean): number {
  if (!rows.length) return 0;
  const colCount = Math.max(...rows.map((r) => r.length), 0);
  if (colCount <= 1) return 0;

  const headerRow = hasHeader ? rows[0] : [];
  const dataRows = (hasHeader ? rows.slice(1) : rows).slice(0, 80);

  let bestCol = 0;
  let bestScore = -1;

  for (let col = 0; col < colCount; col++) {
    let score = 0;

    if (hasHeader && headerRow[col]) {
      const h = headerRow[col].toLowerCase().trim();
      if (/(place of supply|^pos$|^state$|state name|supply state|gst state|destination state)/.test(h)) {
        score += 5;
      } else if (/(state|region|territory|location)/.test(h)) {
        score += 2;
      }
    }

    let nonEmpty = 0;
    let matched = 0;
    for (const row of dataRows) {
      const cell = (row[col] ?? '').trim();
      if (!cell) continue;
      nonEmpty++;
      // Ignore pure numbers during auto-detection (invoice numbers / quantities / GST rates)
      if (/^\d+(\.\d+)?$/.test(cell)) continue;
      const res = convertStateValue(cell, DEFAULT_FORMAT_OPTIONS);
      if (res.status === 'exact' || res.status === 'alias' || res.status === 'normalized') {
        matched += 1;
      } else if (res.status === 'fuzzy') {
        matched += 0.6;
      }
    }

    if (nonEmpty > 0) {
      score += (matched / nonEmpty) * 10;
    }

    if (score > bestScore) {
      bestScore = score;
      bestCol = col;
    }
  }

  return bestCol;
}

export function getColumnLetter(index: number): string {
  let result = '';
  let n = index;
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below (common in sandboxed iframes)
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    textarea.setAttribute('readonly', '');
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

export const ALL_PICKABLE_STATES: StateEntry[] = INDIAN_STATES.filter(
  (s) => s.category !== 'legacy'
);
