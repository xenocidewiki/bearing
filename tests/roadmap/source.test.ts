import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCapture, sourceReference } from '../../roadmap/inbox/source.ts'

const message = 'https://relay.slack.com/archives/C0193A/p1703230234123456'

test('Slack deduplicates one reply without collapsing siblings, channels or workspaces', () => {
  const query = '?thread_ts=1703230233.000100&cid=C0193A'
  const pasted = message + query
  const reply = sourceReference(pasted)!
  assert.equal(reply.url, pasted)
  assert.equal(reply.key, sourceReference(message + '?ref=mobile')?.key)
  for (const other of [message.replace('relay.', 'core.'), message.replace('C0193A', 'G0193A'), message.replace(/6$/, '7')]) {
    assert.notEqual(reply.key, sourceReference(other + query)?.key)
  }
  assert.match(reply.label, /Slack.*relay.*C0193A.*p1703230234123456/)
  assert.notEqual(sourceReference(message.replace('slack.com', 'slack.com.example'))?.provider, 'Slack')
})

test('a short action stays editable independently of its exact permalink', () => {
  const url = `${message}?thread_ts=1703230233.000100&cid=C0193A`
  const source = sourceReference(url)
  assert.deepEqual(parseCapture(`  Check  printer access (${url}).  `), { title: 'Check  printer access', source })
  assert.deepEqual(parseCapture(`<${url}> Ask Mira, then reply`), { title: 'Ask Mira, then reply', source })
  assert.deepEqual(parseCapture(url), { title: source!.label, source })
})

test('GitHub and Jira identities retain the repository or site, not view parameters', () => {
  const pr = sourceReference('https://github.com/Org/Relay/pull/214/files?diff=split')!
  assert.match(pr.label, /Org\/Relay PR #214/)
  assert.equal(pr.key, sourceReference('https://github.com/org/relay/pull/214')?.key)
  assert.notEqual(pr.key, sourceReference('https://github.com/org/core/pull/214')?.key)
  const issue = sourceReference('https://github.com/org/relay/issues/63#issuecomment-213')!
  assert.match(issue.label, /Issue #63/)
  assert.equal(issue.key, sourceReference('https://github.com/org/relay/issues/63')?.key)
  const ticket = sourceReference('https://tools.atlassian.net/browse/OPS-63?focusedCommentId=21')!
  assert.match(ticket.label, /Jira.*OPS-63/)
  assert.equal(ticket.key, sourceReference('https://tools.atlassian.net/browse/ops-63')?.key)
  assert.notEqual(ticket.key, sourceReference('https://jira.example.org/browse/OPS-63')?.key)
})

test('ordinary HTTPS keeps meaningful destinations and balanced path punctuation', () => {
  const url = 'https://docs.example.org/Guide_(Team)?v=1&view=all#setup'
  const source = sourceReference(url)!
  assert.equal(source.url, url)
  assert.notEqual(source.key, sourceReference(url.replace('#setup', '#build'))?.key)
  assert.deepEqual(parseCapture(`Read ${url}.`), { title: 'Read', source })
  assert.equal(sourceReference('https://docs.example.org/Guide_(Team)')?.url, 'https://docs.example.org/Guide_(Team)')
})

test('vague text and punctuation are notes, not integrations', () => {
  for (const title of ['…?!', 'Ask Jo: Slack #relay / PR #214', 'OPS-63 before Friday?', 'Review example.org, later']) {
    assert.deepEqual(parseCapture(title), { title })
  }
})

test('unsafe or ambiguous links do not become clickable or survive as note text', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,bad', 'file:///etc/hosts', 'http://example.org',
    'https://me:pw@example.org', 'https://relay.slack.com@example.org/path', 'https:///example.org',
    'https://example.org\\@evil.org', 'https://...', 'https://example.org/?access_%74oken=private',
    'https://example.org/#access_token=private', 'https://hooks.slack.com/services/private']) {
    assert.equal(sourceReference(url), undefined)
    const capture = parseCapture(`Review ${url}`)
    assert.ok('error' in capture)
    assert.ok(!capture.error.includes(url))
  }
  assert.ok('error' in parseCapture(`${message} https://example.org`))
})
