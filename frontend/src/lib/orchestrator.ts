/**
 * The orchestrator (alpha), seen from the windows: its settings and the
 * commands of `src-tauri/src/orchestrator.rs` and `ear.rs`. What the windows
 * do for it is in `orchestratorHost.ts`.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect } from 'react';
import { create } from 'zustand';
import type { AppSettings, OrchestratorSettings, TerminalConfig } from '@/types';

/** The same as Rust's (`cortx_core::orchestrator`), for settings written before it existed. */
export const DEFAULT_ORCHESTRATOR: OrchestratorSettings = {
  enabled: false,
  replyMode: 'short',
  speak: true,
  delegateOnly: true,
  followUp: true,
  directSpeech: 'off',
  readingBubble: 'always',
  interrupt: true,
  hotkeyMode: 'both',
  wake: false,
  wakeSensitivity: 50,
  engine: 'local',
  ownVoice: false,
  quickWriteKey: 'rightCtrl',
  quickWriteCapture: 'auto',
  localFallback: true,
  pauseMs: 2000,
  continueMs: 2500,
  confirm: false,
  sendWord: '',
  cancelWord: 'annule',
};

/** What Agents > Voice sets that it can have its own of (`VOICE_KEYS` in Rust). */
export const ORCHESTRATOR_VOICE_KEYS = [
  'voiceInput',
  'voiceLanguage',
  'voiceOutputFrench',
  'voiceOutputEnglish',
  'voiceOutputRate',
  'voiceLocalModel',
  'voiceRealtimeModel',
  'voiceOfflineModel',
  'voicePreview',
  'voiceLocalProcessor',
  'voiceLocalUnloadMinutes',
  'voiceLocalReplacements',
  'voiceCleanup',
  'voiceCleanupModel',
  'voiceCleanupInstructions',
  'voiceContext',
  'voiceVocabulary',
  'voiceTagDictated',
] as const satisfies readonly (keyof TerminalConfig)[];

/** The voice settings it goes by: its own, or Agents > Voice's. */
export function orchestratorVoice(settings: AppSettings | null | undefined): TerminalConfig | null {
  if (!settings) return null;
  const o = settings.orchestrator;
  if (!o?.ownVoice || !o.voice) return settings.terminal;
  const own = Object.fromEntries(ORCHESTRATOR_VOICE_KEYS.map((k) => [k, o.voice?.[k]]));
  return { ...settings.terminal, ...own };
}

export interface SessionView {
  id: string;
  title: string;
  agent?: string;
  state: string;
  lastPrompt?: string;
  leafId: string;
  orchestrator?: boolean;
}

export interface ProjectSessions {
  projectId?: string;
  project: string;
  sessions: SessionView[];
}

export interface OrchestratorOverview {
  defaultInstructions: string;
  fullInstructions: string;
  sessions: ProjectSessions[];
}

export type WordKind = 'wake' | 'send';

export interface EarStatus {
  installed: boolean;
  downloadBytes: number;
  quickWrite: boolean;
  wake: { recorded: boolean; usable: boolean };
  send: { recorded: boolean; usable: boolean };
  listening: boolean;
  error: string | null;
}

export const orchestratorOverview = () => invoke<OrchestratorOverview>('orchestrator_overview');
export const applyOrchestrator = () => invoke<void>('orchestrator_apply');
export const sayToOrchestrator = (text: string) => invoke<void>('orchestrator_say', { text });

/** The session your voice goes to for now, without the orchestrator. */
export interface HeldSession {
  leaf: string;
  title: string;
}
export const voiceHeld = () => invoke<HeldSession | null>('voice_held');
export const holdVoice = (leaf: string | null) => invoke<void>('voice_hold', { leaf });

/** The session your voice goes straight to now, kept up to date. */
const useHeldStore = create<{ held: HeldSession | null }>()(() => ({ held: null }));
let watchingHeld = false;
export const voiceHeldNow = () => useHeldStore.getState().held;
export function useVoiceHeld(): HeldSession | null {
  // Each row of the rail asks: one listener for them all.
  useEffect(() => {
    if (watchingHeld) return;
    watchingHeld = true;
    void voiceHeld().then((h) => useHeldStore.setState({ held: h ?? null })).catch(() => {});
    void listen<HeldSession | null>('voice-held', (e) => useHeldStore.setState({ held: e.payload })).catch(() => {});
  }, []);
  return useHeldStore((s) => s.held);
}

export const earStatus = () => invoke<EarStatus>('ear_status');
export const installEar = () => invoke<void>('ear_install');
export const recordWord = (kind: WordKind, first: boolean) => invoke<number>('ear_record_word', { kind, first });
export const recordSpeech = () => invoke<void>('ear_record_speech');
export const saveWord = (kind: WordKind) => invoke<boolean>('ear_save_word', { kind });
export const forgetWord = (kind: WordKind) => invoke<void>('ear_forget_word', { kind });
export const watchEar = (on: boolean) => invoke<void>('ear_watch', { on });
export const listenNow = () => invoke<void>('ear_listen');
export const cancelListening = () => invoke<void>('ear_cancel');
export const sendNow = () => invoke<void>('ear_send_now');
