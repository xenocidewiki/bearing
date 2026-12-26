// Keep the pasted destination separate from the identity used to find prior
// captures. Nothing about a link requires looking up its contents.
type Source = { url: string; key: string; provider: string; label: string }

function hasCredentials(url: URL): boolean {
  if (url.hostname === 'hooks.slack.com' || url.hostname === 'join.slack.com') return true
  // Check decoded names, including OAuth fields carried in the fragment.
  const sensitive = /(?:token|secret|password|passwd|signature|credential|auth|api[-_]?key)$|^(?:key|sig|code|session|jwt)$/i
  for (const key of url.searchParams.keys()) if (sensitive.test(key)) return true
  if (url.hash) {
    const fields = new URLSearchParams(url.hash.slice(1).replace('?', '&'))
    for (const key of fields.keys()) if (sensitive.test(key)) return true
  }
  return false
}

export function sourceReference(url: string): Source | undefined {
  // Require an explicit DNS authority. Don't let the URL parser repair extra
  // slashes, userinfo, embedded controls or backslashes into a different host.
  if (!/^https:\/\/[a-z\d.-]+(?::\d{1,5})?(?:[/?#]|$)/i.test(url) ||
      /[\s\x00-\x1f\x7f<>"\\\u202a-\u202e\u2066-\u2069]|%(?![a-f\d]{2})/i.test(url)) return
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch (error) {
    if (error instanceof TypeError) return
    throw error
  }
  const { hostname, host, pathname, origin } = parsed
  if (!/^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/.test(hostname) || hasCredentials(parsed)) return

  const workspace = /^([a-z\d-]+)(?:\.enterprise)?\.slack\.com$/.exec(host)
  const message = workspace && /^\/archives\/([CDG][A-Z\d]+)\/(p\d{16})\/?$/.exec(pathname)
  if (workspace && message) {
    // thread_ts points at the parent. The path identifies this exact reply.
    const [, channel, id] = message
    return { url, key: `slack:${host}/${channel}/${id}`, provider: 'Slack', label: `Slack · ${workspace[1]} / ${channel} / ${id}` }
  }
  const github = host === 'github.com' && /^\/([\w.-]+)\/([\w.-]+)\/(pull|issues)\/([1-9]\d*)(?:\/|$)/.exec(pathname)
  if (github) {
    const [, owner, repo, kind, number] = github
    const name = `${owner}/${repo}`
    return { url, key: `github:${name.toLowerCase()}/${kind}/${number}`, provider: 'GitHub',
      label: `GitHub · ${name} ${kind === 'pull' ? 'PR' : 'Issue'} #${number}` }
  }
  const jira = /^(.*)\/browse\/([a-z][a-z\d_]+-[1-9]\d*)\/?$/i.exec(pathname)
  if (jira) {
    const ticket = jira[2].toUpperCase()
    return { url, key: `jira:${origin}${jira[1]}/${ticket}`, provider: 'Jira', label: `Jira · ${ticket} · ${host}` }
  }
  // Query and fragment may identify the document, section or conversation.
  return { url, key: parsed.href, provider: host, label: host + (pathname === '/' ? '' : pathname) }
}

const wrappers: Record<string, string> = { '(': ')', '[': ']', '<': '>', '“': '”', '‘': '’', '"': '"', "'": "'" }

type Capture = { title: string; source?: Source } | { error: string }

export function parseCapture(text: string): Capture {
  const line = text.trim()
  // Only consider a standalone, explicitly addressed link, never ticket-like
  // words, email addresses, #channels or bare domains in somebody's note.
  const link = /(?:^|\s)([([<“‘"']?)((?:[a-z][a-z\d+.-]*:\/\/|(?:https?|javascript|vbscript|data|file|blob|mailto):)\S+)/gi
  const match = link.exec(line)
  if (!match) return { title: line }
  const end = link.lastIndex
  if (link.test(line)) return { error: 'Not saved. Capture one link at a time.' }
  const [, opener, token] = match
  let url = token
  if (opener) {
    const close = token.lastIndexOf(wrappers[opener])
    if (close >= 0 && /^[.,;:!?]*$/.test(token.slice(close + 1))) url = token.slice(0, close)
  } else if (match.index > 0 || end < line.length) {
    url = token.replace(/[.,;:!?]+$/, '')
  }
  const source = sourceReference(url)
  if (!source) return { error: 'Not saved. Use a complete HTTPS link without credentials or tokens.' }
  const action = [line.slice(0, match.index).trimEnd(), line.slice(end).trimStart()].filter(Boolean).join(' ')
  return { title: action || source.label, source }
}
