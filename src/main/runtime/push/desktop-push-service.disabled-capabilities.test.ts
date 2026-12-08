import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../orca-runtime'
import type { OrcaRuntimeRpcServer } from '../rpc/server/runtime-rpc'

// Why this test exists: upstream added background push (push.onorca.dev) after the
// fork compiled out Orca Mobile, and started it on both the desktop and the orcad
// path without any relation to the mobile capability. A build without mobile must
// never construct the gateway client. Since 1.4.286 the gate sits in the two
// starters: desktop-push-service.ts is at its max-lines budget upstream.
const { create } = vi.hoisted(() => ({
  create: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() }))
}))

vi.mock('./desktop-push-service', () => ({ DesktopPushService: { create } }))
vi.mock('../../../shared/app-lifecycle/app-environment', () => ({
  getAppEnvironment: () => ({ isPackaged: () => true, onWillQuit: vi.fn() })
}))
vi.mock('../../notifications/execution-host-push-coverage', () => ({
  executionHostPushCoverage: {}
}))
vi.mock('../../orca-profiles/cloud-auth/profile-cloud-auth-config', () => ({
  getOrcaPushGatewayUrl: () => 'https://push.onorca.dev'
}))
vi.mock('../../startup/main-process-state', () => ({
  mainProcessState: { isQuitting: false, core: { runtime: {} } }
}))

// The starters hand both through to create(), which the mock replaces; nothing reads a member.
const runtime: OrcaRuntimeService = Object.create(null)
const runtimeRpc: OrcaRuntimeRpcServer = Object.create(null)

async function loadWithDisabled(disabled: string) {
  vi.resetModules()
  vi.stubGlobal('ORCA_DISABLED_CAPABILITIES', disabled)
  const orcad = await import('../../orcad/host-runtime/orcad-desktop-push')
  const desktop = await import('../../startup/cloud-startup/main-process-push-startup')
  return { ...orcad, ...desktop }
}

describe('background push in a build without mobile', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    create.mockClear()
  })

  it('creates no push service on the orcad path', async () => {
    const { startOrcadDesktopPushService } = await loadWithDisabled('mobile')
    startOrcadDesktopPushService(runtime, runtimeRpc)
    expect(create).not.toHaveBeenCalled()
  })

  it('creates no push service on the desktop path', async () => {
    const { startDesktopPushService } = await loadWithDisabled('mobile')
    startDesktopPushService(runtimeRpc)
    await vi.dynamicImportSettled()
    expect(create).not.toHaveBeenCalled()
  })

  it('still creates it when mobile ships', async () => {
    const { startOrcadDesktopPushService, startDesktopPushService } = await loadWithDisabled('')
    startOrcadDesktopPushService(runtime, runtimeRpc)
    startDesktopPushService(runtimeRpc)
    await vi.dynamicImportSettled()
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2))
  })
})
