import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { SAMPLE_PASTE_INPUT } from './data/indianStates';
import {
  CustomAliasMap,
  DEFAULT_FORMAT_OPTIONS,
  FormatOptions,
  copyTextToClipboard,
  normalizeKey,
} from './utils/converter';
import { PasteWorkspace } from './components/PasteWorkspace';
import { SheetConverter } from './components/SheetConverter';
import { CodeDirectory } from './components/CodeDirectory';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

type ActiveTab = 'paste' | 'sheet' | 'directory';

const STORAGE_OPTIONS_KEY = 'statecode_format_options_v1';
const STORAGE_ALIASES_KEY = 'statecode_custom_aliases_v1';

function loadStoredOptions(): FormatOptions {
  try {
    const raw = localStorage.getItem(STORAGE_OPTIONS_KEY);
    if (!raw) return DEFAULT_FORMAT_OPTIONS;
    const parsed = JSON.parse(raw) as Partial<FormatOptions>;
    return {
      separator: typeof parsed.separator === 'string' ? parsed.separator : '-',
      caseMode:
        parsed.caseMode === 'original' ||
        parsed.caseMode === 'lower' ||
        parsed.caseMode === 'title' ||
        parsed.caseMode === 'upper'
          ? parsed.caseMode
          : 'original',
      padZero: typeof parsed.padZero === 'boolean' ? parsed.padZero : true,
      standardizeNames:
        typeof parsed.standardizeNames === 'boolean' ? parsed.standardizeNames : false,
      legacyDamanCode:
        typeof parsed.legacyDamanCode === 'boolean' ? parsed.legacyDamanCode : false,
    };
  } catch {
    return DEFAULT_FORMAT_OPTIONS;
  }
}

function loadStoredAliases(): CustomAliasMap {
  try {
    const raw = localStorage.getItem(STORAGE_ALIASES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: CustomAliasMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && /^\d{2}$/.test(v)) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'paste', label: 'Paste Rows' },
  { id: 'sheet', label: 'Excel / CSV' },
  { id: 'directory', label: 'Code Directory' },
];

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('paste');
  const [rawInput, setRawInput] = useState<string>(SAMPLE_PASTE_INPUT);
  const [options, setOptions] = useState<FormatOptions>(loadStoredOptions);
  const [customAliases, setCustomAliases] = useState<CustomAliasMap>(loadStoredAliases);
  const [manualOverrides, setManualOverrides] = useState<Record<number, string>>({});
  const [sheetLoaded, setSheetLoaded] = useState<boolean>(false);
  const [copiedBanner, setCopiedBanner] = useState<string | null>(null);

  const outputTextRef = useRef<string>('');
  const downloadSheetRef = useRef<(() => void) | null>(null);
  const copyDirectoryRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OPTIONS_KEY, JSON.stringify(options));
    } catch {
      // Ignore storage quota errors
    }
  }, [options]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ALIASES_KEY, JSON.stringify(customAliases));
    } catch {
      // Ignore storage quota errors
    }
  }, [customAliases]);

  const triggerCopiedBanner = useCallback((count: number) => {
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    setCopiedBanner(`Copied ${count} ${count === 1 ? 'row' : 'rows'}`);
    bannerTimerRef.current = window.setTimeout(() => {
      setCopiedBanner(null);
    }, 2000);
  }, []);

  const handleSaveAlias = useCallback((rawText: string, stateCode: string) => {
    const key = normalizeKey(rawText);
    if (!key || !stateCode) return;
    setCustomAliases((prev) => ({ ...prev, [key]: stateCode }));
  }, []);

  const handleRemoveAlias = useCallback((normKey: string) => {
    setCustomAliases((prev) => {
      const next = { ...prev };
      delete next[normKey];
      return next;
    });
  }, []);

  const handleSetManualOverride = useCallback((rowIndex: number, stateCode: string) => {
    setManualOverrides((prev) => {
      const next = { ...prev };
      if (stateCode) next[rowIndex] = stateCode;
      else delete next[rowIndex];
      return next;
    });
  }, []);

  const handleClearManualOverrides = useCallback(() => {
    setManualOverrides({});
  }, []);

  const handleHeaderPrimaryAction = async () => {
    if (activeTab === 'paste') {
      const text = outputTextRef.current;
      if (!text.trim()) return;
      const nonEmptyCount = text.split('\n').filter((line) => line.trim().length > 0).length;
      const ok = await copyTextToClipboard(text);
      if (ok) triggerCopiedBanner(nonEmptyCount);
      return;
    }

    if (activeTab === 'sheet') {
      downloadSheetRef.current?.();
      return;
    }

    copyDirectoryRef.current?.();
  };

  const hasPasteContent = rawInput.trim().length > 0;
  const primaryDisabled =
    (activeTab === 'paste' && !hasPasteContent) ||
    (activeTab === 'sheet' && !sheetLoaded);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FB] text-[#111827]">
      {/* Top Bar: strict 3-zone contract */}
      <header className="sticky top-0 z-20 border-b border-[#E4E7EC] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('paste')}
            className="font-display text-[17px] font-bold tracking-[-0.025em] text-[#111827] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1E3A5F] rounded"
          >
            StateCode
          </button>

          {/* Zone 2: Clean single-line nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden sm:flex items-center gap-7 h-full"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex h-full items-center text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1E3A5F] ${
                    active ? 'text-[#111827]' : 'text-[#525B6B] hover:text-[#111827]'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-[#1E3A5F]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              disabled={primaryDisabled}
              onClick={handleHeaderPrimaryAction}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-[13px] font-medium text-white hover:bg-[#162D4A] disabled:opacity-40 disabled:pointer-events-none transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F]"
            >
              {copiedBanner ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="tabular-nums">{copiedBanner}</span>
                </>
              ) : activeTab === 'sheet' ? (
                <>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download .xlsx</span>
                </>
              ) : activeTab === 'directory' ? (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy list</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy output</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {/* Non-sticky mobile tab bar */}
        <nav
          aria-label="Mobile navigation"
          className="flex sm:hidden items-center gap-1 rounded-lg bg-[#EFF1F5] p-1 mb-5"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex-1 py-2 px-2 text-[12.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#111827] shadow-[0_1px_2px_rgba(16,24,40,0.06)]'
                    : 'text-[#525B6B]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {activeTab === 'paste' && (
          <PasteWorkspace
            rawInput={rawInput}
            onRawInputChange={setRawInput}
            options={options}
            onOptionsChange={setOptions}
            customAliases={customAliases}
            onSaveAlias={handleSaveAlias}
            manualOverrides={manualOverrides}
            onSetManualOverride={handleSetManualOverride}
            onClearManualOverrides={handleClearManualOverrides}
            outputTextRef={outputTextRef}
            onCopySuccess={triggerCopiedBanner}
          />
        )}

        {activeTab === 'sheet' && (
          <SheetConverter
            options={options}
            onOptionsChange={setOptions}
            customAliases={customAliases}
            onSaveAlias={handleSaveAlias}
            downloadHandlerRef={downloadSheetRef}
            onFileLoadedChange={setSheetLoaded}
          />
        )}

        {activeTab === 'directory' && (
          <CodeDirectory
            options={options}
            onOptionsChange={setOptions}
            customAliases={customAliases}
            onAddAlias={handleSaveAlias}
            onRemoveAlias={handleRemoveAlias}
            copyDirectoryRef={copyDirectoryRef}
            onCopySuccess={triggerCopiedBanner}
          />
        )}
      </main>

      {/* Quiet minimal footer */}
      <footer className="border-t border-[#EAECF0] bg-[#F8F9FB]">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 py-4 text-[12.5px] text-[#667085]">
          <p>Official Indian GST State &amp; UT codes (CBIC). All conversions run locally in your browser.</p>
          <div className="flex items-center gap-3">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setActiveTab('directory')}
              className="hover:text-[#111827] transition-colors whitespace-nowrap"
            >
              View all codes
            </button>
            <span aria-hidden="true" className="text-[#CBD2DC]">·</span>
            <button
              type="button"
              onClick={() => setOptions(DEFAULT_FORMAT_OPTIONS)}
              className="hover:text-[#111827] transition-colors whitespace-nowrap"
            >
              Reset format
            </button>
          </div>
        </div>
      </footer>
      <OfflineIndicator />
    </div>
  );
}

export default App;
