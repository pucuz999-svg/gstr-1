import React, { useMemo, useState } from 'react';
import { Check, Copy, Plus, Search, Trash2 } from 'lucide-react';
import { INDIAN_STATES, STATE_BY_CODE, StateCategory } from '../data/indianStates';
import {
  ALL_PICKABLE_STATES,
  CustomAliasMap,
  FormatOptions,
  copyTextToClipboard,
  formatEntryWithOptions,
} from '../utils/converter';

type DirectoryFilter = 'all' | 'state' | 'ut' | 'other';

interface CodeDirectoryProps {
  options: FormatOptions;
  onOptionsChange: (next: FormatOptions) => void;
  customAliases: CustomAliasMap;
  onAddAlias: (rawText: string, stateCode: string) => void;
  onRemoveAlias: (normKey: string) => void;
  copyDirectoryRef: React.MutableRefObject<(() => void) | null>;
  onCopySuccess: (count: number) => void;
}

const CATEGORY_LABEL: Record<StateCategory, string> = {
  state: 'State',
  ut: 'Union Territory',
  special: 'Special GST',
  legacy: 'Legacy',
};

export const CodeDirectory: React.FC<CodeDirectoryProps> = ({
  options,
  onOptionsChange,
  customAliases,
  onAddAlias,
  onRemoveAlias,
  copyDirectoryRef,
  onCopySuccess,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<DirectoryFilter>('all');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [aliasInput, setAliasInput] = useState('');
  const [aliasStateCode, setAliasStateCode] = useState('19');

  const counts = useMemo(() => {
    const state = INDIAN_STATES.filter((s) => s.category === 'state').length;
    const ut = INDIAN_STATES.filter((s) => s.category === 'ut').length;
    const other = INDIAN_STATES.filter((s) => s.category === 'special' || s.category === 'legacy').length;
    return { all: INDIAN_STATES.length, state, ut, other };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return INDIAN_STATES.filter((entry) => {
      if (filter === 'state' && entry.category !== 'state') return false;
      if (filter === 'ut' && entry.category !== 'ut') return false;
      if (filter === 'other' && entry.category !== 'special' && entry.category !== 'legacy') {
        return false;
      }
      if (!q) return true;
      return (
        entry.code.includes(q) ||
        String(parseInt(entry.code, 10)) === q ||
        entry.name.toLowerCase().includes(q) ||
        entry.shortCode.toLowerCase().includes(q) ||
        entry.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [query, filter]);

  const handleCopyRow = async (code: string, formatted: string) => {
    const ok = await copyTextToClipboard(formatted);
    if (ok) {
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1400);
    }
  };

  copyDirectoryRef.current = async () => {
    const text = filtered.map((entry) => formatEntryWithOptions(entry, options)).join('\n');
    const ok = await copyTextToClipboard(text);
    if (ok) onCopySuccess(filtered.length);
  };

  const handleAddAliasSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!aliasInput.trim()) return;
    onAddAlias(aliasInput.trim(), aliasStateCode);
    setAliasInput('');
  };

  const aliasEntries = Object.entries(customAliases);

  return (
    <section aria-label="Indian GST state code directory" className="space-y-8">
      <div className="space-y-4">
        <div>
          <h1 className="font-display text-[24px] sm:text-[28px] font-semibold tracking-[-0.02em] text-[#111827] leading-tight text-balance">
            Official GST state code directory
          </h1>
          <p className="mt-1 text-[14.5px] text-[#525B6B] leading-relaxed">
            28 States, 8 Union Territories, plus special and legacy GST jurisdiction codes. Click any formatted entry to copy.
          </p>
        </div>

        {/* Search & Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8592A6]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search state, code, or alias (e.g. WB, 19)…"
              aria-label="Search GST state codes"
              className="h-9 w-full rounded-lg border border-[#DCE1E8] bg-white pl-9 pr-3 text-[13.5px] text-[#111827] placeholder:text-[#98A2B3] focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
            />
          </div>

          <div
            className="inline-flex items-center rounded-lg bg-[#EFF1F5] p-0.5 overflow-x-auto max-w-full"
            role="group"
            aria-label="Filter jurisdictions"
          >
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'state', label: `States (${counts.state})` },
                { id: 'ut', label: `UTs (${counts.ut})` },
                { id: 'other', label: `Special & Legacy (${counts.other})` },
              ] as Array<{ id: DirectoryFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-[12.5px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  filter === tab.id
                    ? 'bg-white text-[#111827] shadow-[0_1px_2px_rgba(16,24,40,0.06)]'
                    : 'text-[#525B6B] hover:text-[#111827]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Directory Table */}
        <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          <div className="ledger-scroll overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13.5px]">
              <thead className="border-b border-[#EAECF0] bg-[#FAFBFD] text-[12px] font-medium text-[#525B6B]">
                <tr>
                  <th className="py-2.5 pl-4 pr-3 w-16 font-mono">Code</th>
                  <th className="py-2.5 px-3">State / Territory</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Formatted output</th>
                  <th className="py-2.5 px-3 hidden md:table-cell">Recognized aliases</th>
                  <th className="py-2.5 pl-3 pr-4 text-right w-20">Copy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F5]">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-[13.5px] text-[#667085]">
                      No state matching “{query}”.
                    </td>
                  </tr>
                ) : (
                  filtered.map((entry) => {
                    const formatted = formatEntryWithOptions(entry, options);
                    const isLegacy = entry.category === 'legacy';
                    const aliasPreview = entry.aliases.slice(0, 4).join(', ');

                    return (
                      <tr
                        key={entry.code}
                        className={`transition-colors hover:bg-[#FAFBFD] ${
                          isLegacy ? 'text-[#667085]' : ''
                        }`}
                      >
                        <td className="py-2.5 pl-4 pr-3 font-mono text-[13px] font-medium text-[#1E3A5F] tabular-nums">
                          {entry.code}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-[#111827]">{entry.name}</div>
                          {entry.note && (
                            <div className="text-[11.5px] text-[#667085] mt-0.5">{entry.note}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[12.5px] text-[#525B6B] whitespace-nowrap">
                          {CATEGORY_LABEL[entry.category]}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[12.5px] whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleCopyRow(entry.code, formatted)}
                            className="text-left hover:text-[#1E3A5F] transition-colors"
                            title={`Copy ${formatted}`}
                          >
                            {formatted}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 text-[12px] text-[#667085] hidden md:table-cell max-w-[240px] truncate" title={entry.aliases.join(', ')}>
                          {aliasPreview}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleCopyRow(entry.code, formatted)}
                            aria-label={`Copy ${formatted}`}
                            className="inline-flex items-center justify-center rounded-md p-1.5 text-[#525B6B] hover:bg-[#EEF1F5] hover:text-[#111827] transition-colors"
                          >
                            {copiedCode === entry.code ? (
                              <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Custom Aliases & Legacy Code Preference */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-2 border-t border-[#E4E7EC]">
        <div className="lg:col-span-2 space-y-3">
          <div>
            <h2 className="font-display text-[16px] font-semibold text-[#111827]">
              Custom aliases
            </h2>
            <p className="mt-0.5 text-[13px] text-[#525B6B]">
              Map recurring city names or shorthand from your sheets (like <span className="font-mono text-[12px]">kolkata</span> → <span className="font-mono text-[12px]">19-west bengal</span>). Saved in this browser.
            </p>
          </div>

          <form onSubmit={handleAddAliasSubmit} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={aliasInput}
              onChange={(e) => setAliasInput(e.target.value)}
              placeholder="Alias text (e.g. Kolkata, Bombay)"
              aria-label="Custom alias text"
              className="h-9 flex-1 min-w-[180px] rounded-lg border border-[#DCE1E8] bg-white px-3 text-[13px] text-[#111827] placeholder:text-[#98A2B3] focus:border-[#1E3A5F] focus:outline-none"
            />
            <select
              value={aliasStateCode}
              onChange={(e) => setAliasStateCode(e.target.value)}
              aria-label="Target state for custom alias"
              className="h-9 rounded-lg border border-[#DCE1E8] bg-white px-2.5 text-[13px] text-[#111827]"
            >
              {ALL_PICKABLE_STATES.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.code}-{st.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={!aliasInput.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-[13px] font-medium text-white hover:bg-[#162D4A] disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add alias</span>
            </button>
          </form>

          {aliasEntries.length > 0 ? (
            <div className="divide-y divide-[#EAECF0] rounded-xl border border-[#E4E7EC] bg-white">
              {aliasEntries.map(([key, code]) => {
                const st = STATE_BY_CODE[code];
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between px-4 py-2 text-[13px]"
                  >
                    <div className="flex items-center gap-2 font-mono text-[12.5px]">
                      <span className="text-[#344054]">{key}</span>
                      <span className="text-[#98A2B3]">→</span>
                      <span className="font-medium text-[#111827]">
                        {code}-{st?.name ?? code}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveAlias(key)}
                      aria-label={`Remove alias ${key}`}
                      className="text-[#667085] hover:text-[#B91C1C] p-1 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[12.5px] text-[#667085]">
              No custom aliases saved yet. You can also save them directly while fixing unmatched rows.
            </p>
          )}
        </div>

        <div className="space-y-3">
          <div>
            <h2 className="font-display text-[16px] font-semibold text-[#111827]">
              Matching options
            </h2>
            <p className="mt-0.5 text-[13px] text-[#525B6B]">
              Fine-tune edge cases for older tax filings.
            </p>
          </div>

          <div className="space-y-3 rounded-xl border border-[#E4E7EC] bg-white p-4 text-[13px]">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={options.standardizeNames}
                onChange={(e) =>
                  onOptionsChange({ ...options, standardizeNames: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-[#1E3A5F]"
              />
              <span>
                <span className="block font-medium text-[#111827]">
                  Always use official spelling
                </span>
                <span className="block text-[12px] text-[#667085] mt-0.5">
                  Replaces informal spacing or punctuation with the official GST portal name.
                </span>
              </span>
            </label>

            <div className="border-t border-[#F0F2F5]" />

            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={options.legacyDamanCode}
                onChange={(e) =>
                  onOptionsChange({ ...options, legacyDamanCode: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-[#1E3A5F]"
              />
              <span>
                <span className="block font-medium text-[#111827]">
                  Legacy code 25 for Daman &amp; Diu
                </span>
                <span className="block text-[12px] text-[#667085] mt-0.5">
                  Uses pre-2020 code 25 instead of merged code 26.
                </span>
              </span>
            </label>
          </div>
        </div>
      </div>
    </section>
  );
};
