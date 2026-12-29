import { useEffect, useState } from 'react';
import { Check, ChevronDown, Globe, Trash2 } from 'lucide-react';
import { getMessages, useI18n } from '@/i18n';
import { Button } from '@/ui/shadcn/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/shadcn/popover';
import { DEV_UI_VISIBLE, VERSION_HASH } from '@/dev';
import { cn } from '@/lib/utils';
import type { Locale } from '@/types';

const LOCALES: { value: Locale; short: string; name: string }[] = [
  { value: 'en', short: 'EN', name: getMessages('en').localeName },
  { value: 'zh-CN', short: '中文', name: getMessages('zh-CN').localeName },
];

/** Top-right language menu — replaces the old floating bottom-right pill. */
export function LocaleMenu({
  disabled = false,
  onClearLocalData,
}: {
  disabled?: boolean;
  onClearLocalData?: () => Promise<void>;
}) {
  const { locale, setLocale, m } = useI18n();
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmClear) return;
    const timer = setTimeout(() => setConfirmClear(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmClear]);

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      setClearError(null);
    }
  }, [open]);

  const current = LOCALES.find((entry) => entry.value === locale) ?? LOCALES[0];

  const clearLocalData = async () => {
    if (disabled) return;
    if (!confirmClear) {
      setClearError(null);
      setConfirmClear(true);
      return;
    }
    setClearing(true);
    setClearError(null);
    try {
      await onClearLocalData?.();
      window.setTimeout(() => window.location.reload(), 150);
    } catch (error) {
      setClearError(error instanceof Error ? error.message : String(error));
    } finally {
      setClearing(false);
      setConfirmClear(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className="h-8 shrink-0 gap-1.5 px-2.5 text-xs"
          data-toolbar-locale
          aria-label={m.options.languageLabel}
          title={m.options.languageLabel}
        >
          <Globe className="size-3.5" aria-hidden="true" />
          <span className="font-medium">{current.short}</span>
          <ChevronDown className="size-3.5 opacity-60" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-56 p-1.5">
        <div className="px-2 pb-1 pt-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {m.options.languageLabel}
        </div>
        <div role="group" aria-label={m.options.languageLabel} className="flex flex-col gap-0.5">
          {LOCALES.map((entry) => {
            const active = locale === entry.value;
            return (
              <button
                key={entry.value}
                type="button"
                aria-pressed={active}
                title={active ? m.common.current(entry.name) : entry.name}
                onClick={() => {
                  if (!active) void setLocale(entry.value);
                  setOpen(false);
                }}
                className={cn(
                  'flex h-8 items-center justify-between rounded-md px-2 text-left text-[13px] transition-colors',
                  {
                    'bg-muted font-medium text-foreground': active,
                    'text-muted-foreground hover:bg-muted/60 hover:text-foreground': !active,
                  },
                )}
              >
                <span>{entry.name}</span>
                {active && <Check className="size-3.5" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        {DEV_UI_VISIBLE && onClearLocalData && (
          <div className="mt-1.5 border-t border-border px-1 pb-0.5 pt-2">
            <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>{m.dev.version(VERSION_HASH)}</span>
            </div>
            <button
              type="button"
              disabled={clearing || disabled}
              onClick={() => void clearLocalData()}
              className={cn(
                'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs font-medium transition-colors disabled:opacity-60',
                {
                  'bg-destructive text-destructive-foreground hover:bg-destructive/90': confirmClear,
                  'bg-destructive/10 text-destructive hover:bg-destructive/15': clearError !== null && !confirmClear,
                  'text-muted-foreground hover:bg-destructive/10 hover:text-destructive': !confirmClear && clearError === null,
                },
              )}
              title={clearError ? m.dev.clearLocalDataFailed(clearError) : confirmClear ? m.dev.confirmClearLocalData : m.dev.clearLocalData}
            >
              <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {clearing
                  ? m.dev.clearingLocalData
                  : clearError
                    ? m.dev.clearLocalDataFailed(clearError)
                    : confirmClear
                      ? m.dev.confirmClearLocalData
                      : m.dev.clearLocalData}
              </span>
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
