import { describe, expect, it } from 'vitest'
import {
  assertPluginGitSourceAllowed,
  isPluginGitSourceAllowed,
  isValidPluginGitHost,
  parsePluginGitHosts,
  pluginGitSourceBlockedMessage,
  pluginGitUrlHost
} from './plugin-git-host-allowlist'

const COMPANY = new Set(['gitlab.example.com'])

describe('pluginGitUrlHost', () => {
  it('reads the host of an scp-style SSH remote', () => {
    expect(pluginGitUrlHost('git@GitLab.Example.com:team/plugin.git')).toBe('gitlab.example.com')
  })

  it('reads the hostname of HTTPS and ssh:// URLs, without port or user', () => {
    expect(pluginGitUrlHost('https://gitlab.example.com/team/plugin')).toBe('gitlab.example.com')
    expect(pluginGitUrlHost('ssh://git@gitlab.example.com:2222/team/plugin.git')).toBe(
      'gitlab.example.com'
    )
  })

  it('returns null for something that is not a URL', () => {
    expect(pluginGitUrlHost('team/plugin')).toBeNull()
  })
})

describe('parsePluginGitHosts', () => {
  it('reads the comma-separated constant, lowercasing and dropping invalid entries', () => {
    expect([...parsePluginGitHosts(' GitLab.example.com , git@x.com, *.y.com,a.b ')]).toEqual([
      'gitlab.example.com',
      'a.b'
    ])
  })

  it('treats an empty constant as no hosts', () => {
    expect(parsePluginGitHosts('').size).toBe(0)
  })
})

describe('isValidPluginGitHost', () => {
  it('accepts a bare DNS name and rejects ports, paths and single labels', () => {
    expect(isValidPluginGitHost('gitlab.example.com')).toBe(true)
    expect(isValidPluginGitHost('gitlab.example.com:22')).toBe(false)
    expect(isValidPluginGitHost('gitlab.example.com/team')).toBe(false)
    expect(isValidPluginGitHost('localhost')).toBe(false)
  })
})

describe('isPluginGitSourceAllowed', () => {
  const disabled = { pluginsDisabled: true, hosts: COMPANY }

  it('allows every source when the build ships plugins', () => {
    expect(
      isPluginGitSourceAllowed('https://github.com/stablyai/orca-plugins', {
        pluginsDisabled: false,
        hosts: new Set()
      })
    ).toBe(true)
  })

  it('allows a listed host over SSH and HTTPS when plugins are disabled', () => {
    expect(isPluginGitSourceAllowed('git@gitlab.example.com:team/plugin.git', disabled)).toBe(true)
    expect(isPluginGitSourceAllowed('https://gitlab.example.com/team/plugin', disabled)).toBe(true)
  })

  it('blocks the github.com marketplaces and look-alike hosts', () => {
    expect(isPluginGitSourceAllowed('https://github.com/stablyai/orca-plugins', disabled)).toBe(
      false
    )
    expect(isPluginGitSourceAllowed('https://gitlab.example.com.evil.io/x/y', disabled)).toBe(false)
    expect(isPluginGitSourceAllowed('git@sub.gitlab.example.com:x/y.git', disabled)).toBe(false)
  })

  it('blocks everything when plugins are disabled and no host is listed', () => {
    expect(
      isPluginGitSourceAllowed('git@gitlab.example.com:team/plugin.git', {
        pluginsDisabled: true,
        hosts: new Set()
      })
    ).toBe(false)
  })
})

describe('pluginGitSourceBlockedMessage', () => {
  it('names the hosts that would work', () => {
    expect(pluginGitSourceBlockedMessage(COMPANY)).toBe(
      'plugins is not available in this build, except from Git hosts: gitlab.example.com.'
    )
  })

  it('keeps the plain capability message when no host is listed', () => {
    expect(pluginGitSourceBlockedMessage(new Set())).toBe('plugins is not available in this build.')
  })
})

describe('assertPluginGitSourceAllowed', () => {
  it('lets every source through in a bundle with no define block', () => {
    expect(() => assertPluginGitSourceAllowed('https://github.com/stablyai/x')).not.toThrow()
  })
})
