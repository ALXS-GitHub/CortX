/**
 * The orchestrator (alpha), seen from the windows: its settings and the
 * commands of `src-tauri/src/orchestrator.rs` and `ear.rs`. What the windows
 * do for it is in `orchestratorHost.ts`.
 */
import { invoke } from '@tauri-apps/api/core';
import type { OrchestratorSettings } from '@/types';

/** The same as Rust's (`cortx_core::orchestrator`), for settings written before it existed. */
export const DEFAULT_ORCHESTRATOR: OrchestratorSettings = {
  enabled: false,
  replyMode: 'short',
  speak: true,
  delegateOnly: true,
  followUp: true,
  wake: false,
  wakeSensitivity: 50,
  engine: 'quickWrite',
  quickWriteKey: 'rightCtrl',
  quickWriteCapture: 'auto',
  localFallback: true,
  pauseMs: 2000,
  continueMs: 2500,
  sendWord: 'envoie',
  cancelWord: 'annule',
};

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
