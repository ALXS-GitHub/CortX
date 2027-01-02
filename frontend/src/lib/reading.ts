/** Something is read aloud, in this window or another, and how to stop it. */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect } from 'react';
import { create } from 'zustand';

const useReadingStore = create<{ on: boolean }>()(() => ({ on: false }));
let watching = false;

export function useReadingAloud(): boolean {
  useEffect(() => {
    if (watching) return;
    watching = true;
    void listen<boolean>('voice-speaking', (e) => useReadingStore.setState({ on: e.payload })).catch(() => {});
    void invoke<boolean>('ear_is_speaking').then((on) => useReadingStore.setState({ on: on === true })).catch(() => {});
  }, []);
  return useReadingStore((s) => s.on);
}

export const stopReading = () => invoke<void>('ear_stop_reading').catch(() => {});
