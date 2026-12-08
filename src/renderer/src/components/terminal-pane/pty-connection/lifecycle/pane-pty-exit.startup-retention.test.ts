// ERLI fork regression tests for `fix(terminal): tear down failed local exits after
// input`. A tab's sole pane keeps a dead terminal only when it was freshly spawned and
// nobody typed into it; a shell the user typed into is a finished session and closes.
// Kept in their own file so upstream's suites stay byte-comparable on a sync. Upstream
// deleted the pty-connection harness these used to run on (#46786), so they drive the
// exit and spawn handlers directly.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConnectPanePtySession } from '../connect-pane-pty-session'
import { bindPanePtyExit, initializePanePtyExit } from './pane-pty-exit'
import { installActivePanePtyBinding } from './active-pane-pty-binding'

vi.mock('@/store', () => ({
  useAppStore: {
    getState: () => ({
      terminalLayoutsByTabId: {},
      retireAgentStatusProcess: vi.fn(),
      clearPaneForegroundAgent: vi.fn()
    })
  }
}))
vi.mock('@/runtime/sync-runtime-graph/graph-sync-scheduler', () => ({
  scheduleRuntimeGraphSync: vi.fn()
}))
vi.mock('@/lib/agent-session/resume/sleeping-agent-pane-ownership', () => ({}))
vi.mock('@/lib/agent-session/accounts/codex/codex-stale-pane-sweep', () => ({
  notifyCodexPaneBoundForStaleSweep: vi.fn()
}))
vi.mock('../../pty-transport/shutdown/pty-shutdown-exit-deferral', () => ({
  consumeCommittedPtyShutdownExit: () => false,
  deferPtyShutdownExit: vi.fn(),
  isHostPtySleepPending: () => false
}))
vi.mock('../../pty-transport/delivery/pty-exit-delivery', () => ({
  isPtyExitReplacedByRestart: () => false
}))
vi.mock('../../pty-transport/delivery/pty-renderer-delivery-claims', () => ({
  setRendererPtyVisibilityClaim: vi.fn()
}))
vi.mock('../../provider-notices/terminal-notice-lifetime', () => ({
  getTerminalNoticeLifetime: () => undefined,
  retireTerminalNoticeLifetime: vi.fn()
}))
vi.mock('../spawn/hidden-agent-resume-deferral', () => ({
  noteHiddenAgentResumePtyEnded: vi.fn()
}))
vi.mock('../spawn/restart-replacement-on-show', () => ({ armRestartReplacement: vi.fn() }))
vi.mock('./hibernated-pane-wake', () => ({ noteArmsHibernatedPaneWake: () => false }))
vi.mock('./exited-split-pane-close', () => ({ expectExitedSplitPaneClose: () => false }))

type ExitState = { inputAttempt: { attempted: boolean } }

function createSession(ptyId: string): {
  session: ConnectPanePtySession
  onPtyExit: ReturnType<typeof vi.fn<(ptyId: string, exitCode?: number) => void>>
  closePane: ReturnType<typeof vi.fn<(paneId: number) => void>>
  exitState: ExitState
} {
  const onPtyExit = vi.fn<(ptyId: string, exitCode?: number) => void>()
  const closePane = vi.fn<(paneId: number) => void>()
  const pane = { id: 1 }
  const fields = {
    pane,
    cacheKey: 'tab-1:1',
    runtimeEnvironmentId: null,
    isNativeWindowsConpty: false,
    lastTerminalInputAt: Number.NEGATIVE_INFINITY,
    transport: { getPtyId: () => ptyId },
    processExitStateByPtyId: new Map(),
    currentProcessExitState: {
      inputAttempt: { attempted: false },
      detector: { detected: () => false }
    },
    deps: {
      tabId: 'tab-1',
      paneTransportsRef: { current: new Map() },
      isVisibleRef: { current: true },
      isActiveRef: { current: true },
      onPtyExitRef: { current: onPtyExit },
      isPtyShutdownPending: () => false,
      consumeSuppressedPtyExit: () => false,
      clearTabPtyId: vi.fn(),
      clearRuntimePaneTitle: vi.fn(),
      setCacheTimerStartedAt: vi.fn()
    },
    manager: {
      getPanes: () => [pane],
      getActivePane: () => pane,
      setPaneGpuRendering: vi.fn(),
      closePane
    },
    agentCompletionCoordinator: { dispose: vi.fn(), startProcessTracking: vi.fn() },
    resetRendererOrderedSeqForPtyExit: vi.fn(),
    dropSideEffectFactConsumer: vi.fn(),
    releaseHiddenRendererPtyDelivery: vi.fn(),
    clearPanePtyFitBinding: vi.fn(),
    clearExitedPanePtyLayoutBinding: vi.fn()
  }
  // Only the fields the exit and spawn handlers read are real; the rest of the session stays absent.
  const session: ConnectPanePtySession = Object.assign(Object.create(null), fields)
  initializePanePtyExit(session)
  bindPanePtyExit(session)
  return { session, onPtyExit, closePane, exitState: fields.currentProcessExitState }
}

describe('sole-pane startup retention (ERLI)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('tears down a failed fresh terminal after acknowledged user input', () => {
    const { session, onPtyExit, closePane } = createSession('tab-pty')
    session.spawnedFreshPtyId = 'tab-pty'
    session.lastTerminalInputAt = 1

    session.onExit('tab-pty', 1)

    expect(onPtyExit).toHaveBeenCalledWith('tab-pty', 1)
    expect(closePane).not.toHaveBeenCalled()
  })

  it('tears down when the exit races the acknowledgement of an interrupt', () => {
    const { session, onPtyExit, exitState } = createSession('tab-pty')
    session.spawnedFreshPtyId = 'tab-pty'
    exitState.inputAttempt.attempted = true

    session.onExit('tab-pty', 1)

    expect(onPtyExit).toHaveBeenCalledWith('tab-pty', 1)
  })

  it('keeps an untouched fresh PTY that fails', () => {
    const { session, onPtyExit } = createSession('tab-pty')
    session.spawnedFreshPtyId = 'tab-pty'

    session.onExit('tab-pty', 1)

    expect(onPtyExit).not.toHaveBeenCalled()
  })

  it('does not credit a previous PTY input to a replacement fresh PTY', () => {
    const { session, onPtyExit } = createSession('replacement-pty')
    installActivePanePtyBinding(session)
    // A stale bind stops the spawn handler right after it has reset the per-PTY state.
    session.bindActivePanePty = () => false
    session.lastTerminalInputAt = 1

    session.onPtySpawn('replacement-pty')
    session.onExit('replacement-pty', 1)

    expect(session.lastTerminalInputAt).toBe(Number.NEGATIVE_INFINITY)
    expect(onPtyExit).not.toHaveBeenCalled()
  })
})
