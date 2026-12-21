import { describe, expect, test } from 'bun:test'

import { parseMessengerConfig, slackBindings, type SlackAccountConfig } from './config'

const config = {
  version: 1 as const,
  accounts: [
    {
      id: 'agent_a',
      platform: 'telegram' as const,
      session: 'global:research',
      botToken: '123456:secret_token',
      userName: '@agent_a_bot',
      allowedUserIds: ['123'],
      allowedChatIds: ['-100456'],
    },
  ],
}

describe('messenger config', () => {
  test('allows Slack identities that follow the bot channels alongside Telegram', () => {
    const slack = {
      id: 'triumph', platform: 'slack', session: 'project:triumph',
      botToken: 'xoxb-test', appToken: 'xapp-test', teamId: 'TWORKSPACE',
      allowChannelPosts: false,
    }
    expect(parseMessengerConfig({ version: 1, accounts: [...config.accounts, slack] }).accounts).toHaveLength(2)
    for (const invalid of [
      { ...slack, session: '' },
      { ...slack, teamId: 'triage' },
      { ...slack, botToken: 'owner-bearer' },
      { ...slack, channelId: 'CPARTNER' },
      { ...slack, allowChannelPosts: undefined },
    ]) expect(() => parseMessengerConfig({ version: 1, accounts: [invalid] })).toThrow()
  })

  test('a Slack channel bound to its own agent reaches only that agent', () => {
    const slack = {
      id: 'partners', platform: 'slack', session: 'global:triage',
      botToken: 'xoxb-test', appToken: 'xapp-test', teamId: 'TWORKSPACE',
      allowChannelPosts: false, channelAgents: {
        CSUNSAMA: [{ session: 'global:triage-sunsama' }, { session: 'r100', postFrom: 'mc-test', allowChannelPosts: true }],
        COTHER: [{ session: 'r101', postFrom: 'mc-test', allowChannelPosts: true }],
      },
    }
    const [account] = parseMessengerConfig({ version: 1, accounts: [slack] }).accounts as SlackAccountConfig[]
    expect(slackBindings(account!, 'CSUNSAMA').map(b => b.session)).toEqual(['global:triage-sunsama'])
    expect(slackBindings(account!, 'COTHER')[0]?.session).toBe('global:triage')
    expect(slackBindings(account!, undefined)[0]?.session).toBe('global:triage')
    for (const channelAgents of [{ DDIRECT: 'global:triage-sunsama' }, { CSUNSAMA: 'unpinned-slug' }, ['global:x']]) {
      expect(() => parseMessengerConfig({ version: 1, accounts: [{ ...slack, channelAgents }] })).toThrow()
    }
  })

  test('normalizes a private Telegram account', () => {
    expect(parseMessengerConfig(config)).toEqual({
      ...config,
      accounts: [{ ...config.accounts[0], userName: 'agent_a_bot' }],
    })
  })

  test('rejects duplicate identities and open allowlists', () => {
    expect(() =>
      parseMessengerConfig({ ...config, accounts: [...config.accounts, config.accounts[0]] }),
    ).toThrow('duplicate messenger account id')
    expect(() =>
      parseMessengerConfig({
        ...config,
        accounts: [{ ...config.accounts[0], allowedChatIds: [] }],
      }),
    ).toThrow('needs numeric allowedChatIds')
  })

  test('requires a distinct Telegram identity for every account', () => {
    expect(() =>
      parseMessengerConfig({
        ...config,
        accounts: [config.accounts[0], { ...config.accounts[0], id: 'agent_b' }],
      }),
    ).toThrow('distinct bot token')
  })
})
