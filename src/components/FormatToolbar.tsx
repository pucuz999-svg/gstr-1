import React from 'react';
import { CaseMode, FormatOptions } from '../utils/converter';

interface FormatToolbarProps {
  options: FormatOptions;
  onChange: (next: FormatOptions) => void;
  rightSlot?: React.ReactNode;
}

const CASE_MODES: Array<{ value: CaseMode; label: string; title: string }> = [
  { value: 'original', label: 'Original', title: 'Preserve the letter casing from your input' },
  { value: 'lower', label: 'lower', title: 'Convert all state names to lowercase (19-west bengal)' },
  { value: 'title', label: 'Title', title: 'Convert state names to Title Case (19-West Bengal)' },
  { value: 'upper', label: 'UPPER', title: 'Convert state names to UPPERCASE (19-WEST BENGAL)' },
];

const SEPARATORS: Array<{ value: string; label: string }> = [
  { value: '-', label: 'Hyphen (19-west bengal)' },
  { value: ' - ', label: 'Spaced (19 - west bengal)' },
  { value: ': ', label: 'Colon (19: west bengal)' },
  { value: ' ', label: 'Space (19 west bengal)' },
  { value: '_', label: 'Underscore (19_west bengal)' },
];

export const FormatToolbar: React.FC<FormatToolbarProps> = ({ options, onChange, rightSlot }) => {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
        {/* Case selector */}
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-[#475467] whitespace-nowrap">Case</span>
          <div
            className="inline-flex items-center rounded-lg bg-[#EFF1F5] p-0.5"
            role="group"
            aria-label="Output letter casing"
          >
            {CASE_MODES.map((mode) => {
              const active = options.caseMode === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  title={mode.title}
                  onClick={() => onChange({ ...options, caseMode: mode.value })}
                  className={`px-2.5 py-1 text-[12.5px] font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1E3A5F] ${
                    active
                      ? 'bg-white text-[#111827] shadow-[0_1px_2px_rgba(16,24,40,0.06)]'
                      : 'text-[#525B6B] hover:text-[#111827]'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Separator selector */}
        <div className="flex items-center gap-2">
          <label
            htmlFor="separator-select"
            className="text-[13px] font-medium text-[#475467] whitespace-nowrap"
          >
            Separator
          </label>
          <select
            id="separator-select"
            value={options.separator}
            onChange={(e) => onChange({ ...options, separator: e.target.value })}
            className="h-8 rounded-lg border border-[#DCE1E8] bg-white px-2.5 text-[12.5px] font-medium text-[#111827] transition-colors hover:border-[#BCC5D1] focus-visible:outline-2 focus-visible:outline-[#1E3A5F]"
          >
            {SEPARATORS.map((sep) => (
              <option key={sep.value} value={sep.value}>
                {sep.label}
              </option>
            ))}
          </select>
        </div>

        {/* Leading zero toggle */}
        <label className="inline-flex items-center gap-2 text-[13px] text-[#475467] hover:text-[#111827] cursor-pointer select-none whitespace-nowrap">
          <input
            type="checkbox"
            checked={options.padZero}
            onChange={(e) => onChange({ ...options, padZero: e.target.checked })}
            className="h-4 w-4 rounded border-[#CFD5DF] accent-[#1E3A5F] cursor-pointer"
          />
          <span>
            2-digit codes <span className="font-mono text-[12px] text-[#667085] tabular-nums">(07)</span>
          </span>
        </label>
      </div>

      {rightSlot && <div className="flex items-center gap-4 shrink-0">{rightSlot}</div>}
    </div>
  );
};
