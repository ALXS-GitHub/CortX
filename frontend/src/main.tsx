import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { getCurrentWindow } from '@tauri-apps/api/window'
import './index.css'
// Terminal styles are kept out of index.css (which the design system
// regenerates and truncates); importing here guarantees they load.
import './styles/terminal-window.css'
import './styles/terminal-block-view.css'
// The universal input editor's block (ticket #15) keeps its own file so it
// never has to share a stylesheet with the command blocks.
import './styles/terminal-input.css'
// No ligatures in code shown as text (`!=` stays `!=`, not `≠`).
import './styles/code-text.css'
// The agent view's surface colours (Settings > Agents > Agent view colours).
import './styles/agent-view-surfaces.css'
import './styles/streamdown-overlays.css'
import './styles/webkit-backdrop.css'
import App from './App.tsx'
import { watchPointerAway } from './lib/pointerAway'
import { TerminalWindow } from './windows/TerminalWindow.tsx'
// Its own chunk: only the screen tools' window loads it.
const ScreenOverlay = lazy(() =>
  import('./windows/screen-overlay/ScreenOverlay.tsx').then((m) => ({ default: m.ScreenOverlay })),
)

// What the orchestrator hears and answers, in a small window over the others.
const OrchestratorBubble = lazy(() =>
  import('./windows/OrchestratorBubble.tsx').then((m) => ({ default: m.OrchestratorBubble })),
)

// The dedicated Terminal window (DEV-13) loads the same bundle; the window
// label decides which root renders.
const isTerminalWindow = (() => {
  try {
    const label = getCurrentWindow().label;
    // `terminal`, plus `terminal-2`, `terminal-3`… for the windows a tab was
    // detached into (ticket #20).
    return label === 'terminal' || label.startsWith('terminal-');
  } catch {
    return false;
  }
})();

// The screen tools' window (pen, colour picker, ruler, capture), over the
// whole screen: `src-tauri/src/screen_tools.rs`.
const isScreenOverlay = (() => {
  try {
    return getCurrentWindow().label === 'screen-overlay';
  } catch {
    return false;
  }
})();

const isBubble = (() => {
  try {
    return getCurrentWindow().label === 'orchestrator-bubble';
  } catch {
    return false;
  }
})();

// WebKit's webview (macOS, Linux) needs its blurred surfaces on layers of
// their own (`styles/webkit-backdrop.css`); Chromium's (Windows) does not.
if (/AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent)) {
  document.documentElement.dataset.webkit = ''
}

// Buttons must not stay lit once the mouse is gone (`lib/pointerAway.ts`).
watchPointerAway()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isScreenOverlay ? (
      <Suspense fallback={null}>
        <ScreenOverlay />
      </Suspense>
    ) : isBubble ? (
      <Suspense fallback={null}>
        <OrchestratorBubble />
      </Suspense>
    ) : isTerminalWindow ? <TerminalWindow /> : <App />}
  </StrictMode>,
)
