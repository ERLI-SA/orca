// Git hosts a build without the `plugins` capability may still install plugins from.
// ERLI's build compiles out the marketplace and every call to orca.dev, but plugins
// the company hosts itself are not what that rule was protecting against: cloning
// from its own GitLab publishes nothing outside the company. (ERLI fork)
// The host names live only in the build constant, so the release workflow can tell
// from the packaged bundle that they were compiled in.
//
// Substituted at build time from ORCA_PLUGIN_GIT_HOSTS (see
// `src/types/build-constants.d.ts`), for the same reason as the capability list: a
// user must not be able to widen what the build shipped with.

import { isCapabilityDisabled } from './disabled-capabilities'

const HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/

/** A lowercase DNS name with at least one dot: no port, user or wildcard. */
export function isValidPluginGitHost(value: string): boolean {
  return value.length <= 253 && HOSTNAME_PATTERN.test(value)
}

/** Parses the build constant's comma-separated form. Invalid entries are rejected by
 *  `config/build-plugins/erli-defines.ts` at build time, so they are dropped here. */
export function parsePluginGitHosts(value: string): ReadonlySet<string> {
  const hosts = new Set<string>()
  for (const entry of value.split(',')) {
    const host = entry.trim().toLowerCase()
    if (isValidPluginGitHost(host)) {
      hosts.add(host)
    }
  }
  return hosts
}

/** The host a plugin Git URL connects to: `user@host:path` or any URL's hostname. */
export function pluginGitUrlHost(url: string): string | null {
  const value = url.trim()
  const scp = /^[^\s@/:]+@([A-Za-z0-9.-]+):[^\s]+$/.exec(value)
  if (scp) {
    return scp[1]!.toLowerCase()
  }
  try {
    return new URL(value).hostname.toLowerCase() || null
  } catch {
    return null
  }
}

/** Whether a plugin Git source may be contacted, given what the build ships. */
export function isPluginGitSourceAllowed(
  url: string,
  build: { pluginsDisabled: boolean; hosts: ReadonlySet<string> }
): boolean {
  if (!build.pluginsDisabled) {
    return true
  }
  const host = pluginGitUrlHost(url)
  return host !== null && build.hosts.has(host)
}

/** Why a blocked source was refused, naming the hosts that would have worked. */
export function pluginGitSourceBlockedMessage(hosts: ReadonlySet<string>): string {
  return hosts.size > 0
    ? `plugins is not available in this build, except from Git hosts: ${[...hosts].join(', ')}.`
    : 'plugins is not available in this build.'
}

// The `typeof` guard keeps this usable from bundles with no define block (tests, the CLI).
const BUILD_HOSTS = parsePluginGitHosts(
  typeof ORCA_PLUGIN_GIT_HOSTS !== 'undefined' ? ORCA_PLUGIN_GIT_HOSTS : ''
)

/** Throws unless this build may clone or list `url`. Gates every plugin Git network call:
 *  the marketplaces seeded on launch live on github.com, so they stay blocked. */
export function assertPluginGitSourceAllowed(url: string): void {
  if (
    !isPluginGitSourceAllowed(url, {
      pluginsDisabled: isCapabilityDisabled('plugins'),
      hosts: BUILD_HOSTS
    })
  ) {
    throw new Error(pluginGitSourceBlockedMessage(BUILD_HOSTS))
  }
}
