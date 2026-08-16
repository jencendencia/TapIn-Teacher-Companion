/// <reference types="vite/client" />
import type { TeacherApi } from '../shared/types';

declare global {
  interface Window {
    /** Exposed by electron/preload.ts (absent in plain-browser mock mode). */
    tapinTeacher?: TeacherApi;
    /** Set by the portal server (or ?portal in dev) — switches the API client
     *  from the desktop mock to the HTTP portal client. */
    __TAPIN_PORTAL__?: boolean;
  }
}

export {};
