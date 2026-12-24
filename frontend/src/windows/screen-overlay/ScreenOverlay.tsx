import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { resolveLocale, setLocale } from '@/i18n';
import { closeScreenTool, screenToolSession, type ScreenSession } from '@/lib/screenTools';

import { CaptureTool } from './CaptureTool';
import { DrawTool } from './DrawTool';
import { PickerTool } from './PickerTool';
import { RulerTool } from './RulerTool';
import { TextTool } from './TextTool';
import { ZoomTool } from './ZoomTool';
import './screen-overlay.css';

/**
 * The `screen-overlay` window's root: one screen tool at a time, over the
 * whole monitor (`src-tauri/src/screen_tools.rs` places and shows it). The
 * window stays alive once built; each opening sends a new session and the
 * tool starts afresh (keyed by its nonce).
 */
export function ScreenOverlay() {
  const [session, setSession] = useState<ScreenSession | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('screen-overlay');
    void invoke<{ language?: string | null }>('get_settings')
      .then((s) => setLocale(resolveLocale(s.language)))
      .catch(() => {});
    void screenToolSession().then((s) => {
      if (s) setSession(s);
    });
    const unlisten = listen<ScreenSession>('screen-tool-session', (e) => setSession(e.payload));
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  if (!session) return null;
  // Emptied first, so the next opening never shows this one's last frame.
  const close = () => {
    setSession(null);
    void closeScreenTool();
  };
  const props = { session, onClose: close };
  switch (session.tool) {
    case 'draw':
      return <DrawTool key={session.nonce} {...props} />;
    case 'picker':
      return <PickerTool key={session.nonce} {...props} />;
    case 'ruler':
      return <RulerTool key={session.nonce} {...props} />;
    case 'capture':
      return <CaptureTool key={session.nonce} {...props} />;
    case 'text':
      return <TextTool key={session.nonce} {...props} />;
    case 'zoom':
      return <ZoomTool key={session.nonce} {...props} />;
  }
}

export interface ToolProps {
  session: ScreenSession;
  onClose: () => void;
}
