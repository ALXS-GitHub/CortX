import { useState, useEffect, type ReactNode } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { ChevronDown, EyeOff, LogOut, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { quitApp } from '@/lib/tauri';
import { useAppStore } from '@/stores/appStore';

import { appWindow, isMac } from './windowChrome';
import { useT } from '@/i18n';

/* --- 10px glyphs, pixel-aligned, stroke = currentColor --- */
export function IconMinimize() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M1 5h8" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}
export function IconMaximize() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}
export function IconRestore() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path
        d="M3 3V2.4A1.4 1.4 0 0 1 4.4 1h4.2A1.4 1.4 0 0 1 10 2.4v4.2A1.4 1.4 0 0 1 8.6 8H8"
        stroke="currentColor"
        strokeWidth="1"
      />
      <rect x="0" y="3" width="7" height="6" rx="1.4" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}
export function IconClose() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

export function WinButton({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'grid h-full w-[46px] place-items-center text-muted-foreground transition-colors focus:outline-none',
        danger
          ? 'hover:bg-destructive hover:text-destructive-foreground'
          : 'hover:bg-surface-muted hover:text-foreground'
      )}
    >
      {children}
    </button>
  );
}

/**
 * The Terminal window's title bar. Same grammar as the main window's
 * `AppTopBar` (Zinc shapes, sizes and menu) but its own plane: it sits on the
 * terminal theme's chrome colour (`glass-strong`, whose opacity and blur are
 * the user's chrome settings) with a hairline under it, because the content
 * below is a terminal, not a panel. The whole strip drags the window; "Quit"
 * lives in the app menu.
 */
interface TitleBarProps {
  onOpenPalette?: () => void;
  /** Text after the logo (default "CortX"). */
  title?: string;
  /** Pill rendered right after the title (the Terminal window flags itself beta). */
  badge?: ReactNode;
  /** Rendered in the middle of the bar (the Terminal window puts its scope switcher here). */
  center?: ReactNode;
  /** Rendered just before the app menu. */
  trailing?: ReactNode;
  /** What the X button does: hide to tray (main window) or close this window. */
  closeLabel?: string;
  onClose?: () => void;
}

export function TitleBar({ onOpenPalette, title = 'CortX', badge, center, trailing, closeLabel: closeLabelProp, onClose }: TitleBarProps) {
  const t = useT();
  const tw = t.main.layout.window;
  const closeLabel = closeLabelProp ?? tw.hideToTray;
  const [isMaximized, setIsMaximized] = useState(false);
  const [appVersion, setAppVersion] = useState<string>('');
  const paletteShortcut = useAppStore((s) => s.settings?.globalHotkey);

  useEffect(() => {
    appWindow.isMaximized().then(setIsMaximized);
    const unlisten = appWindow.onResized(() => {
      appWindow.isMaximized().then(setIsMaximized);
    });
    getVersion().then(setAppVersion).catch(() => setAppVersion(''));
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  const handleHide = () => {
    if (onClose) onClose();
    else appWindow.close();
  };

  const handleQuit = () => {
    quitApp().catch((err) => console.error('Failed to quit:', err));
  };

  return (
    <header
      data-tauri-drag-region
      className="glass-strong relative z-40 flex h-10 shrink-0 select-none items-center border-b border-border"
    >
      {/* Branding */}
      <div
        data-tauri-drag-region
        className={cn('flex h-full min-w-0 flex-1 items-center gap-2 pr-3', center && 'basis-0', isMac ? 'pl-[76px]' : 'pl-3.5')}
      >
        <img src="/cortx-logo.png" alt="" className="size-[18px] shrink-0 rounded-[4px]" draggable={false} />
        <span data-tauri-drag-region className="truncate font-display text-[13.5px] font-semibold text-foreground">
          {title}
        </span>
        {badge}
        {appVersion && (
          <span data-tauri-drag-region className="shrink-0 font-mono text-[11px] text-faint">
            {appVersion}
          </span>
        )}
      </div>
      {/* In the flow, not on top: between two equal flexible sides it sits in
          the middle while there is room, and is squeezed (never laid over the
          buttons) once there is not. */}
      {center && (
        <div data-tauri-drag-region className="flex h-full min-w-0 shrink items-center justify-center">
          {center}
        </div>
      )}

      {/* Right: app menu + window controls. Its empty part drags the window
          too (a drag region counts only where it is itself under the pointer). */}
      <div data-tauri-drag-region className={cn('flex h-full items-stretch', center && 'flex-1 basis-0 justify-end')}>
        {trailing && (
          <div data-tauri-drag-region className="flex items-center pr-1">
            {trailing}
          </div>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            className="grid h-full w-10 place-items-center text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus:outline-none"
            aria-label={tw.appMenu}
            title={tw.appMenu}
          >
            <ChevronDown className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            {onOpenPalette && (
              <>
                <DropdownMenuItem onClick={onOpenPalette}>
                  <Search />
                  {tw.commandPalette}
                  {paletteShortcut && <span className="ml-auto text-xs text-faint">{paletteShortcut}</span>}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onClick={handleHide}>
              <EyeOff />
              {closeLabel}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleQuit} variant="destructive">
              <LogOut />
              {tw.quit}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {!isMac && (
          <>
            <WinButton label={tw.minimize} onClick={() => appWindow.minimize()}>
              <IconMinimize />
            </WinButton>
            <WinButton label={isMaximized ? tw.restore : tw.maximize} onClick={() => appWindow.toggleMaximize()}>
              {isMaximized ? <IconRestore /> : <IconMaximize />}
            </WinButton>
            <WinButton label={closeLabel} danger onClick={handleHide}>
              <IconClose />
            </WinButton>
          </>
        )}
      </div>
    </header>
  );
}
