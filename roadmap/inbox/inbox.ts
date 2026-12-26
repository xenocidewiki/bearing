import {
  addWork, attachmentText, escape, focusAfter, groups, notify, ownerName, pathText, people, planned, refresh,
  selected as weekSelections, statusMark, statusName, taskContext, replyRecords, weekLoad, work
} from '../prototype/model.ts'
import { recordReply } from '../review/follow.ts'
import type {Work} from '../facts.ts'
import { parseCapture, sourceReference } from './source.ts'
import { navigate, route, surfaceRoute, type Route } from '../prototype/session.ts'

type Request = {
  id: string
  title: string
  source: string
  received: string
  note: string
  url?: string
  timingQuote?: string
  decision?: { kind: 'Filed' | 'Attached'; task: Work } | { kind: 'Handled' | 'Declined' }
}

const messages = [
  ['Mira', '09:31', 'Can you review the proposed printer network change before Friday? We want to turn off direct printing from staff laptops. I need a recommendation on what to leave open for the two older label printers.'],
  ['Eli', '09:34', 'The new queues use IPPS on 631. The print server checks the device certificate against our internal CA. The label printers only accept raw jobs on TCP 9100, so the proposed allowlist still lets the print server reach them.'],
  ['Mira', '09:37', 'Does that also cover the warehouse kiosks? They retry locally if the queue is down. The diagram shows the queue path but not the retry.'],
  ['Eli', '09:42', 'I checked a kiosk config. The retry goes straight to the printer IP on 9100. It bypasses both the queue log and badge release. Discovery is separate; the kiosks have fixed addresses.'],
  ['Mira', '09:46', 'Right. Can you weigh the risk of keeping that fallback against disabling it during outages? A short decision with the exact source and destination exceptions would help. No rollout needed yet.'],
]
const threadText = messages.map(message => message.join(' ')).join(' ')
export const printerSource = { requester: 'Mira', timingQuote: 'Before Friday' } as const
const printer: Request = {
  id: 'printer', title: 'Printer security', source: `${printerSource.requester} in Slack #office-security`, received: 'Thu 09:46',
  timingQuote: printerSource.timingQuote,
  note: 'Before Friday, recommend whether warehouse kiosks should keep direct printing during outages. Specify which devices may reach the older printers on TCP 9100 and explain the risk of bypassing queue logs and badge release.',
}
const requests: Request[] = [
  printer,
  { id: 'pr-214', title: 'Add the missing reason to Relay alerts', source: 'Jo Chen on PR 214', received: 'Thu 09:42', note: 'The Kubernetes alert only shows the policy name. Include the denial reason in the alert body so the on-call engineer can distinguish a bad image from a missing signature.' },
  { id: 'sync', title: 'Who owns the Relay inventory?', source: 'Sam Lee at Platform sync', received: 'Thu 09:16', timingQuote: 'before the next sync', note: 'The runtime list has two maintainers, but neither owns the inventory export. Confirm who can approve changes to the feed before the next sync.' },
  { id: 'route', title: 'Check the Relay alert route', source: 'Alex in Slack #relay', received: 'Wed 7 Apr', note: 'Our test alert showed up in the general queue instead of the Kubernetes queue. Could you check whether the route still matches the old namespace label?' },
  { id: 'ops-63', title: 'Relay follow-up: Nomad rollout differs', source: 'Deployment review (OPS-63)', received: 'Tue 6 Apr', timingQuote: 'before enabling it everywhere', note: 'The Nomad canary runs in the tools namespace, not the app namespace. Check which jobs the detection will miss before enabling it everywhere.' },
  { id: 'review', title: 'Relay: collect open questions before the review', source: 'Quick capture', received: 'Mon 5 Apr', note: 'Bring the deployment diagram and the list of findings that still need an owner.' },
]
let reading: Work | undefined
let captureId = 0
const byReference = new Map<string, Request>()
type Filing = { query: string; owner: string; destination?: string; title?: string; due?: string; incompleteDate?: boolean }
type Target = Request | 'batch'
type Attachment = { query: string; task?: Work }
type Reader = {
  current?: Request
  source: boolean
  listOnly: boolean
  readingOnSmallScreen: boolean
  filter: string
  marked: Set<Request>
  unmarked: number
  filing?: Target
  attaching?: Attachment
}

// A single filing belongs to the request, even across reader visits. A batch
// belongs only to its own selection, never to a newly opened reader.
let drafts = new WeakMap<Request | Set<Request>, Filing>()
// Opening evidence is a separate visit, not a change of selection underneath
// the inspector. The session restores scroll, disclosures and focus per surface.
function newReader(source: boolean): Reader {
  return {
    current: source ? printer : requests.find(item => !item.decision), source, listOnly: false, readingOnSmallScreen: source,
    filter: '', marked: new Set(), unmarked: 0,
  }
}
let inbox = newReader(false)
// A decision replaces the reader in place. A double-click can straddle
// two DOM trees (the browser may restart its click count on the new node).
let processed: { time:number; x:number; y:number; item?: Request } | undefined
let conversations = new WeakMap<Route, Reader>()

export type SavedRequest = Omit<Request, 'decision'> & {
  decision?: { kind: 'Filed' | 'Attached'; taskId: string } | { kind: 'Handled' | 'Declined' }
  readingId?: string
}

export function snapshotInbox(): SavedRequest[] {
  return requests.map(item => {
    const { decision, ...facts } = item
    const saved: SavedRequest = facts
    if (decision) saved.decision = 'task' in decision ? { kind: decision.kind, taskId: decision.task.id } : { kind: decision.kind }
    if (item === printer && reading) saved.readingId = reading.id
    return saved
  })
}

function requestText(item: Request) {
  let text = `${item.title} ${item.source} ${item.received}`
  if (item.note !== item.title) text += ` ${item.note}`
  if (item.url) text += ` ${item.url}`
  return text
}

function indexAttachment(item: Request, task: Work) {
  const previous = attachmentText.get(task.id)
  const text = requestText(item)
  attachmentText.set(task.id, previous ? `${previous}\n${text}` : text)
}

// Restore after the canonical work array. A task reference must point at the
// live object, never an independent snapshot of its status, path or title.
export function restoreInbox(data: SavedRequest[]): void {
  requests.length = 0
  byReference.clear()
  attachmentText.clear()
  printer.decision = undefined
  reading = undefined
  captureId = 0
  const tasks = new Map(work.map(task => [task.id, task]))
  for (const { decision, readingId, ...facts } of data) {
    const item: Request = facts.id === printer.id ? printer : facts
    if (item.url) {
      const source = sourceReference(item.url)
      if (source) byReference.set(source.key, item)
      else delete item.url
    }
    if (item === printer && readingId) reading = tasks.get(readingId)
    if (decision && 'taskId' in decision) {
      const task = tasks.get(decision.taskId)
      if (task) {
        item.decision = { kind: decision.kind, task }
        if (decision.kind === 'Attached') indexAttachment(item, task)
      }
    } else item.decision = decision
    const number = /^note-(\d+)$/.exec(item.id)
    if (number) captureId = Math.max(captureId, Number(number[1]))
    requests.push(item)
  }
  drafts = new WeakMap()
  inbox = newReader(false)
  conversations = new WeakMap()
  processed = undefined
}

export function inboxCount(): number {
  return requests.reduce((count, item) => item.decision ? count : count + 1, 0)
}

export function sourceLink(url: string, focus = 'task-source-url'): string {
  const source = sourceReference(url)
  if (!source) return ''
  const label = source.provider.includes('.') ? `Open ${source.provider}` : `Open in ${source.provider}`
  return `<a class="ib-permalink" data-focus="${escape(focus)}" href="${escape(url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escape(label)} <span aria-hidden="true">↗</span><span class="sr-only"> (opens in a new tab)</span></a>`
}

// The decision is the link. Undo removes it without rewriting task notes,
// replacing an earlier source, or losing other attached requests.
export function attachedSources(item: Work): string {
  let entries = ''
  for (const request of requests) {
    if (request.decision?.kind !== 'Attached' || request.decision.task.id !== item.id) continue
    const title = escape(request.title)
    const content = request.title === request.note ? `<p>${title}</p>` :
      `<details data-fold="ib-source-${escape(request.id)}"><summary>${title}</summary><p>${escape(request.note)}</p></details>`
    const thread = request === printer && item.source !== printer.id
      ? '<button type="button" class="link" data-thread data-focus="ib-source-thread">Open original conversation →</button>' : ''
    const link = request.url ? sourceLink(request.url, `ib-attached-${request.id}`) : ''
    entries += `<div class="ib-source">${byline(request)}${content}${thread}${link}</div>`
  }
  return entries ? `<section class="task-origin ib-sources"><h3>Attached requests</h3>${entries}</section>` : ''
}

type Receipt = { message: string; requestId?: string; taskId?: string; invalid?: boolean; undo?: ()=>void }

// Keep complete links in their original case for the same local identity
// lookup as capture. Partial links and ordinary text remain literal searches.
type Query = Request | RegExp | undefined
function searchQuery(value: string): Query {
  const text = value.trim()
  if (!text) return
  const source = sourceReference(text)
  const exact = source && byReference.get(source.key)
  return exact ?? new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu')
}

function openRequest(item: Request, explicit: boolean) {
  const current = conversations.get(surfaceRoute()) ?? inbox
  const view = current.source ? inbox : current
  const busy = view.filing || view.attaching || view.marked.size || (route.page === 'inbox' && route.detail)
  // A duplicate receipt must not close a picker or move an editor's caret.
  // An explicit visit can open over that work; Back restores the prior reader.
  if (!explicit && (busy || route.detail)) return
  const target = busy ? newReader(false) : view
  if (!visible(item, searchQuery(target.filter))) target.filter = ''
  inspect(target, item)
  focusAfter('ib-subject')
  if (route.page !== 'inbox' || route.detail || target !== current) {
    const next: Route = { ...route, page: 'inbox', detail: undefined, unavailable: undefined, peer: undefined }
    if (target !== inbox) conversations.set(next, target)
    navigate(next)
  } else if (explicit) refresh()
}

export function openCaptured(id: string): void {
  const item = requests.find(request => request.id === id)
  if (item && !item.decision) openRequest(item, true)
}

function priorCapture(item: Request): Receipt {
  const { decision } = item
  if (decision) {
    if ('task' in decision) {
      const verb = decision.kind === 'Filed' ? 'filed as' : 'attached to'
      return { message: `Already ${verb} “${decision.task.title}”.`, taskId: decision.task.id }
    }
    return { message: `Already ${decision.kind.toLowerCase()}: “${item.title}”.` }
  }
  openRequest(item, false)
  return { message: `Already in Inbox: “${item.title}”.`, requestId: item.id }
}

export function capture(text: string): Receipt | undefined {
  const parsed = parseCapture(text)
  if ('error' in parsed) return { message: parsed.error, invalid: true }
  const { title, source } = parsed
  if (!title) return
  if (source) {
    const prior = byReference.get(source.key)
    if (prior) return priorCapture(prior)
  }
  captureId++
  const note: Request = {
    id: `note-${captureId}`, title, source: source?.label ?? `Quick capture #${captureId}`,
    received: 'Now', note: title, url: source?.url,
  }
  requests.unshift(note)
  if (source) byReference.set(source.key, note)
  // Reflect a capture on entry or in an empty queue without interrupting a reader.
  if ((route.page !== 'inbox' || (!inbox.current && !inbox.listOnly)) && !inbox.filing && !inbox.attaching && !inbox.marked.size && !inbox.filter) {
    inbox.current = note
    inbox.listOnly = false
    inbox.readingOnSmallScreen = false
  }
  return {message: `Added to Inbox: ${source?.label ?? title}`, requestId: note.id, undo() {
    requests.splice(requests.indexOf(note),1)
    if (source) byReference.delete(source.key)
    // Other visits reconcile their selection on return, just as for a decision.
    if (inbox.marked.delete(note)) resetBatch(inbox)
    drafts.delete(note)
    if (inbox.current === note) advance(inbox, searchQuery(inbox.filter))
  }}
}

function matchesRequest(item: Request, query: Query) {
  return !query || query === item || (query instanceof RegExp && query.test(requestText(item)))
}

function visible(item: Request, query: Query): boolean {
  return !item.decision && matchesEvidence(item, query)
}

function matchesEvidence(item: Request, query: Query) {
  return matchesRequest(item, query) || (item === printer && query instanceof RegExp && query.test(threadText))
}

function inspect(view: Reader, item: Request) {
  view.filing = undefined
  view.attaching = undefined
  view.listOnly = false
  view.current = item
  view.source = false
  view.readingOnSmallScreen = true
}

export function showPrinter(): void {
  const next: Route = { ...route, page: 'inbox', detail: undefined }
  conversations.set(next, newReader(true))
  focusAfter('ib-latest')
  navigate(next)
}

function resetBatch(view: Reader, removed = 0) {
  drafts.delete(view.marked)
  if (view.filing === 'batch') view.filing = undefined
  view.unmarked = removed
}

function setFilter(view: Reader, value: string) {
  view.filter = value
  const query = searchQuery(value)
  const { marked, current } = view
  const previousCount = marked.size
  for (const item of marked) if (!visible(item, query)) marked.delete(item)
  if (previousCount !== marked.size) resetBatch(view, view.unmarked + previousCount - marked.size)
  if (!query) view.unmarked = 0
  if (!view.listOnly && (!current || !matchesEvidence(current, query) || (!query && current.decision))) {
    view.current = requests.find(item => visible(item, query))
      ?? (query ? requests.find(item => item.decision && matchesEvidence(item, query)) : undefined)
    if (view.filing !== 'batch') view.filing = undefined
    view.attaching = undefined
    view.source = false
  }
  view.readingOnSmallScreen = false
}

function clearSelection(view: Reader) {
  const [first] = view.marked
  view.marked.clear()
  resetBatch(view)
  focusAfter(`ib-mark-${first.id}`)
  refresh()
}

function undoCreation(task: Work) {
  work.splice(work.findIndex(item => item.id === task.id), 1)
}

function planReading() {
  const previous = reading
  const before = weekLoad().minutes
  const task = previous ?? addWork('Read Printer security thread', 'duty', {
    owner: 'me', minutes: 15, note: printer.note, source: printer.id,
  })
  reading = task
  const standalone = weekSelections.get('')!
  standalone.add(task.id)
  const pending = printer.decision ? '' : ' The request stays in Inbox.'
  notify(`Reading added to My week · ${before} → ${weekLoad().minutes} min for me.${pending}`, () => {
    standalone.delete(task.id)
    if (!previous) undoCreation(task)
    reading = previous
  }, task.id, 'Undo reading plan')
  focusAfter('ib-reading')
  refresh()
}

type Decision = { kind: 'Handled' | 'Declined' } | { kind: 'Filed'; groupId: string; owner: string } | { kind: 'Attached'; task: Work }

function advance(view: Reader, query: Query) {
  const at = requests.indexOf(view.current!)
  view.current = requests.find((item, index) => index > at && visible(item, query))
    ?? requests.find(item => visible(item, query))
  view.readingOnSmallScreen = false
  view.source = false
  if (view.filing !== 'batch') view.filing = undefined
  view.attaching = undefined
}

function decide(view: Reader, target: Target, decision: Decision) {
  const { marked } = view
  const batch = target === 'batch'
  const items = batch ? [...marked] : [target]
  const proposal = drafts.get(batch ? marked : target)
  const action = decision.kind === 'Filed' ? proposal?.title?.trim() : undefined
  const subject = items.length === 1 ? `“${action ?? items[0].title}”` : `${items.length} requests`
  const result = decision.kind === 'Filed'
    ? `Filed ${subject} in ${pathText(decision.groupId)}. ${decision.owner ? `Assigned to ${ownerName(decision.owner)}` : 'Unassigned'}.`
    : decision.kind === 'Attached' ? `Attached ${subject} to “${decision.task.title}” · ${taskContext(decision.task)}.` : `${decision.kind} ${subject}.`
  const checked = batch || marked.has(items[0]) ? items : []
  const before = view.current
  const from = view.source
  const wasReading = view.readingOnSmallScreen
  const paused = new Map<Request, Filing>()
  for (const item of items) {
    const draft = drafts.get(item)
    if (draft) paused.set(item, draft)
    if (decision.kind === 'Filed') {
      const task = addWork(action ?? item.title, decision.groupId, {
        source: item === printer ? printer.id : `${item.source}, ${item.received}`,
        intake: { from: item.source, title: item.title, url: item.url },
        note: item.url && (!action || action === item.title) ? undefined :
          item.title === item.note ? item.note : `Original request: ${item.title}\n\n${item.note}`,
        owner: decision.owner, due: proposal?.due || undefined,
      })
      item.decision = { kind: 'Filed', task }
    } else {
      item.decision = decision
      if (decision.kind === 'Attached') indexAttachment(item, decision.task)
    }
    drafts.delete(item)
    marked.delete(item)
  }
  if (checked.length) resetBatch(view)
  if (batch) view.readingOnSmallScreen = false
  if (before && items.includes(before)) advance(view, searchQuery(view.filter))
  const after = view.current
  const first = items[0].decision
  const show = items.length === 1 && first && 'task' in first ? first.task.id : undefined
  const pending = []
  if (items.includes(printer)) {
    if (replyRecords.some(r => r.source === printer.id && !r.resolution)) pending.push(`Reply to ${printerSource.requester} still owed.`)
    if (reading && reading.status !== 'done' && planned(reading.id)) pending.push('Reading still planned.')
  }
  notify([result, ...pending].join(' '), () => {
    for (const item of items) {
      if (item.decision?.kind === 'Filed') undoCreation(item.decision.task)
      item.decision = undefined
    }
    if (decision.kind === 'Attached') {
      attachmentText.delete(decision.task.id)
      for (const request of requests) {
        if (request.decision?.kind === 'Attached' && request.decision.task === decision.task) indexAttachment(request, decision.task)
      }
    }
    for (const [item, draft] of paused) drafts.set(item, draft)
    // Recover the interrupted decision, but never add hidden requests or
    // silently grow a new batch the person started after this action.
    const query = searchQuery(view.filter)
    const busy = view.filing || view.attaching
    if (!marked.size && !busy) {
      for (const item of checked) if (visible(item, query)) marked.add(item)
      if (proposal && batch && marked.size === items.length) drafts.set(marked, proposal)
    }
    if (!busy && !view.listOnly && view.current === after && before && items.includes(before) && (visible(before, query) || from)) {
      view.current = before
      view.source = from
      view.readingOnSmallScreen = !batch && wasReading
      if (proposal && !batch && decision.kind === 'Filed') {
        view.filing = target
        view.readingOnSmallScreen = true
      }
    }
    if (route.page !== 'inbox' || (conversations.get(surfaceRoute()) ?? inbox) !== view || route.detail) return
    // 'ib-file' is reused by the next request. Never return a repeated Enter
    // to someone else's commit button when undoing a previous filing.
    if (busy) return focusAfter('ib-processing')
    const { current } = view
    focusAfter(view.filing ? 'ib-title' : batch && marked.size ? 'ib-batch' : current && view.readingOnSmallScreen ? 'ib-subject'
      : current && visible(current, query) ? `ib-row-${current.id}` : 'ib-filter')
  }, show ?? (items.includes(printer) && reading && planned(reading.id) ? reading.id : undefined), decision.kind === 'Filed' ? 'Undo filing' : decision.kind === 'Attached' ? 'Undo attachment'
    : decision.kind === 'Declined' ? 'Undo decline' : 'Undo handling')
  focusAfter(after && visible(after, searchQuery(view.filter)) ? `ib-row-${after.id}` : 'ib-filter')
  refresh()
}

const glyphs = {
  search: 'M14 8.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 1 1 11 0ZM13 13l4 4',
  note: 'M10 3H3v14h14v-7M8 12l.5-3 7-7L18 4.5l-7 7z',
  file: 'M3 3h14v14H3zM6.5 10H14M10 6.5V14',
  attach: 'm9 10 5-5a2 2 0 0 1 2.8 2.8L9 15.6A4 4 0 0 1 3.4 10l8-8M6.5 12.5l3-3',
  reply: 'M8 4 2 9l6 5V9c5 0 8 1 10 6-1-7-4-9-10-9z',
  close: 'M2 3h16v14H2zM9 3v14',
  previous: 'm12 5-5 5 5 5',
  next: 'm8 5 5 5-5 5',
  clock: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM10 5v5l3 2',
}
function icon(name: keyof typeof glyphs) {
  return `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${glyphs[name]}"/></svg>`
}

function readingAction() {
  if (!reading && printer.decision) return ''
  if (!reading) return `<button class="subtle" data-ib="read" data-focus="ib-read" title="Add a 15-minute reading task to My week without filing this request">${icon('clock')}Plan 15 min in My week</button>`
  const onWeek = planned(reading.id)
  return `<div class="ib-line ib-reading"><button class="link inline-flex items-center gap-1.5" data-open="${escape(reading.id)}" data-focus="ib-reading">${statusMark(reading.status)}${reading.status === 'done' ? 'Reading done' : onWeek ? 'Reading planned' : 'Reading task'}</button>
    ${onWeek ? `<button class="link" data-week-link="${escape(reading.id)}" data-focus="ib-week">My week →</button>` : reading.status !== 'done' ? '<button class="subtle" data-ib="read" data-focus="ib-read">Plan reading</button>' : ''}
  </div>`
}

function replyState(item: Request, editing: boolean) {
  const reply = replyRecords.find(r => r.source === item.id)
  if (!reply) return ''
  const id = escape(item.id)
  const who = item === printer ? ` to ${escape(printerSource.requester)}` : ''
  const follow = `data-conversation="reply-${id}" data-focus="ib-reply-${id}"`
  if (editing) return reply.resolution ? `<span class="text-quiet">${escape(reply.resolution)}</span>` :
    `<button class="link text-waiting" ${follow}>Reply owed${who}</button>`
  return `<section class="ib-reply" data-focus="reply-${id}" tabindex="-1" aria-label="Reply status">
    ${reply.resolution ? `<p class="flex items-center gap-2 text-quiet">${icon('reply')}${escape(reply.resolution)}</p>` : `
      <div class="ib-line justify-between">
        <h3 class="flex items-center gap-2 text-waiting">${icon('reply')}Reply owed${who}</h3>
        <button class="ib-follow text-[13px] text-accent" ${follow}>Follow-ups →</button>
      </div>
      <div class="ib-line" role="group" aria-label="Record reply status">
        <button class="subtle" data-ib="replied" data-focus="ib-replied-${id}" title="Record a reply sent elsewhere">I replied</button>
        <button class="subtle" data-ib="release" data-focus="ib-release-${id}">No reply needed</button>
      </div>`}
  </section>`
}

// The index joins fields with one space. Project its first literal match
// back onto the individual fields, including searches like “Eli 09:42”.
function highlighter(match: RegExpExecArray | null) {
  if (!match) return escape
  let offset = 0
  return (text: string) => {
    const start = match.index - offset
    const end = start + match[0].length
    offset += text.length + 1
    if (end <= 0 || start >= text.length) return escape(text)
    const from = Math.max(0, start)
    return `${escape(text.slice(0, from))}<mark>${escape(text.slice(from, end))}</mark>${escape(text.slice(end))}`
  }
}

function byline(item: Request, format = escape) {
  const source = format(item.source)
  const label = item.url && item.title === item.source ? 'Captured link' : source
  return `<span class="ib-byline flex items-baseline justify-between gap-x-3 text-[13px] font-normal text-quiet"><span>${label}</span><span class="shrink-0 font-mono text-[12px] text-dim">${format(item.received)}</span></span>`
}

function row(view: Reader, item: Request, threadMatch: boolean) {
  const { current, filing, marked } = view
  const checked = marked.has(item)
  const id = escape(item.id)
  const title = escape(item.title)
  let flags = item.decision ? `<span class="text-quiet">${escape(item.decision.kind)}</span>` : ''
  if (replyRecords.some(r => r.source === item.id && !r.resolution)) {
    flags += `<span class="inline-flex items-center gap-1.5 text-waiting">${icon('reply')}Reply owed</span>`
  }
  if (item === printer && threadMatch) flags += '<span>Match in original thread</span>'
  if (item === printer && reading) {
    flags += `<span class="inline-flex items-center gap-1.5">${statusMark(reading.status)}Reading: ${escape(statusName(reading.status))}</span>`
  }
  if (drafts.has(item) && filing !== item) flags += '<span>Filing draft</span>'
  return `<div class="ib-row${checked ? ' ib-marked' : ''}${item.decision ? ' ib-readonly' : ''}">
    ${item.decision ? '' : `<label class="flex cursor-pointer justify-center pt-3"><input type="checkbox" data-ib-mark="${id}" data-focus="ib-mark-${id}" ${checked ? 'checked' : ''} aria-label="Select ${title} from ${escape(item.source)}"></label>`}
    <button class="ib-title" data-nav data-ib="toggle" data-request="${id}" data-focus="ib-row-${id}" aria-current="${current === item && filing !== 'batch'}">
      <span class="line-clamp-2 whitespace-pre-wrap font-medium">${title}</span>
      ${byline(item)}
      ${flags ? `<span class="ib-flags flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-accent">${flags}</span>` : ''}
    </button>
  </div>`
}

function queue(view: Reader, items: Request[], decided: Request[], threadMatch: boolean) {
  const { filter, marked, unmarked } = view
  const reply = printer.decision && replyRecords.some(r => r.source === printer.id && !r.resolution)
  const plannedReading = printer.decision && reading && reading.status !== 'done' && planned(reading.id) ? reading : undefined
  const searching = !!filter.trim()
  const count = searching ? `${items.length} of ${inboxCount()} pending` : `${items.length} pending`
  return `<div class="ib-line ib-batch">
      ${items.length ? `<label class="inline-flex cursor-pointer items-center">
        <input type="checkbox" data-ib-all data-focus="ib-all" aria-label="Select all ${items.length} visible requests" ${marked.size === items.length ? 'checked' : ''}>
        <span role="status">${marked.size ? `${marked.size} selected` : searching ? 'Select matches' : 'Select all'}</span></label>` : ''}
      ${marked.size ? `<button class="subtle" data-ib="review" data-focus="ib-batch">${drafts.has(marked) ? 'Resume' : 'File'} ${marked.size}…</button>
        <button class="subtle" data-ib="decline-batch" data-focus="ib-decline-batch">Decline ${marked.size}</button>
        <button class="text-quiet" data-ib="cancel" data-focus="ib-cancel" aria-label="Clear selection">Clear</button>` : ''}
      <span class="${marked.size ? 'sr-only' : 'ml-auto'}" role="status">${count}</span>
    </div>
    ${unmarked ? `<p class="ib-unmarked border-b border-line px-3 py-2 text-[13px] text-waiting" role="status">Search removed ${unmarked} from the selection.</p>` : ''}
    ${reply || plannedReading ? `<div class="ib-pending grid gap-1 border-b border-line px-3 py-2 text-[13px]">
      <strong>Still to do · ${escape(printer.title)}</strong>
      ${reply ? `<button class="link" data-conversation="reply-${printer.id}" data-focus="ib-reply-owed">Reply to ${escape(printerSource.requester)} · Follow-ups</button>` : ''}
      ${plannedReading ? `<button class="link" data-week-link="${escape(plannedReading.id)}" data-focus="ib-reading-plan">Planned reading · My week</button>` : ''}
    </div>` : ''}
    <div data-pan="ib-list" class="ib-list">
      ${items.map(item => row(view, item, threadMatch)).join('') || (decided.length ? '' : `<p class="ib-empty px-4 py-6 text-quiet">${searching ? 'No matching requests.' : 'No pending requests.'}</p>`)}
      ${decided.length ? `<h3 class="ib-decisions border-y border-line bg-pane px-3 py-2 text-[13px] font-medium text-quiet">Already decided · ${decided.length}</h3>${decided.map(item => row(view, item, threadMatch)).join('')}` : ''}
    </div>`
}

function message([name, time, text]: string[], latest: boolean, preview = false, format = escape) {
  return `<div class="ib-message"${latest && !preview ? ' data-focus="ib-latest" tabindex="-1"' : ''}>
    <div class="flex items-baseline gap-2"><strong>${format(name)}</strong><span class="font-mono text-[12px] text-dim">${format(time)}</span>${latest ? '<span class="text-[12px] text-quiet">Latest</span>' : ''}</div>
    <p class="mt-1">${format(text)}</p>
  </div>`
}

function thread(source: boolean, threadMatch: RegExpExecArray | null, editing: boolean) {
  const format = highlighter(threadMatch)
  const log = `<div class="ib-thread" data-pan="ib-thread" data-stick-end role="region" aria-label="Printer security messages" tabindex="0" data-focus="ib-messages">
    ${messages.map((entry, i) => message(entry, i === messages.length - 1, false, format)).join('')}
  </div>`
  if (source) return log
  return `<section class="ib-original" aria-label="Original conversation">
    <details data-fold="ib-thread-${threadMatch ? 'match' : 'request'}" ${threadMatch ? 'open' : ''}>
      <summary data-focus="ib-thread">Original thread <span class="ml-1.5 text-[13px] font-normal text-quiet">${messages.length} messages</span></summary>
      ${log}
    </details>
    ${editing ? '' : readingAction()}
    <div class="ib-excerpt">${message(messages[messages.length - 1], true, true)}</div>
  </section>`
}

function actions(item: Request, draft: boolean, selected: boolean) {
  const id = escape(item.id)
  if (item.decision) {
    if (!('task' in item.decision)) return ''
    const task = item.decision.task
    return `<div class="ib-record grid gap-1">
      <h3>${item.decision.kind === 'Filed' ? 'Filed as' : 'Attached to'}</h3>
      <button class="link" data-open="${escape(task.id)}" data-focus="ib-filed">${escape(task.title)}</button>
      <p class="muted">${escape(pathText(task.groupId))} · ${escape(ownerName(task.owner))}</p>
    </div>`
  }
  return `<section class="ib-actions" aria-label="Process request">
    <h3>Decision</h3>
    <div class="ib-line ib-task-actions">
      <button class="primary" data-ib="start" data-focus="ib-start-${id}">${icon('file')}${draft ? 'Resume filing…' : 'File as task…'}</button>
      <button class="subtle" data-ib="attach" data-focus="ib-attach-${id}">${icon('attach')}Attach to task…</button>
    </div>
    <div class="ib-line ib-close-actions" role="group" aria-label="Close without a task">
      <button data-ib="handle" data-focus="ib-handle-${id}" title="Close without creating a task or sending a reply">Mark handled</button>
      <button data-ib="decline" data-focus="ib-decline-${id}" title="Remove from Inbox without sending a reply">${selected ? 'Decline this request' : 'Decline'}</button>
    </div>
  </section>`
}

// A query only narrows the list. Even a unique match needs an explicit
// selection, followed by a separate commit of the displayed path and owner.
function pathResults(query: string) {
  const words = query.toLowerCase().trim().split(/\s+/)
  // Titles and available parents can change while a filing draft is parked.
  const options = ['', ...groups.map(group => group.id)].map(id => ({id, label:pathText(id)})).filter(({label}) => {
    const search = label.toLowerCase()
    return words.every(word => search.includes(word))
  })
  return options.map(({ id, label }) => `<button type="button" id="ib-option-${escape(id || 'unfiled')}" role="option" tabindex="-1" aria-selected="false"
    data-ib="stage" data-ib-group="${escape(id)}" data-focus="ib-path-${escape(id || 'unfiled')}">${escape(label)}</button>`).join('')
    || '<p role="status" class="muted">No matching paths. Try a project or category.</p>'
}

function taskLabel(task: Work, pinned = false) {
  return `<span class="ib-task-label grid min-w-0 gap-0.5"><span>${pinned ? '<span class="text-accent">Pinned · </span>' : ''}${escape(task.title)}</span>
    <span class="muted">${escape(taskContext(task))} · ${escape(ownerName(task.owner))} · <span class="inline-flex items-center gap-1.5">${statusMark(task.status)}${escape(statusName(task.status))}</span></span>
    ${(task.alsoIn ?? []).map(id => `<span class="muted">Shared · ${escape(pathText(id))}</span>`).join('')}</span>`
}

function taskResults(query: string, item: Request) {
  const pinned = document.querySelector<HTMLElement>('#comparison:not([hidden]) [data-pinned-id]')?.dataset.pinnedId
  const words = query.toLowerCase().trim().split(/\s+/)
  let options = ''
  for (const task of work) {
    if (item === printer && task === reading) continue
    if (words[0]) {
      const text = `${task.title} ${task.intake?.from ?? ''} ${task.intake?.title ?? ''} ${task.intake?.url ?? ''} ${attachmentText.get(task.id) ?? ''} ${pathText(task.groupId)} ${task.alsoIn?.map(pathText).join(' ') ?? ''} ${ownerName(task.owner)} ${task.tags.join(' ')}`.toLowerCase()
      if (!words.every(word => text.includes(word))) continue
    }
    const id = escape(task.id)
    const option = `<button type="button" id="ib-task-${id}" role="option" tabindex="-1" aria-selected="false"
      data-ib="stage" data-ib-work="${id}" data-focus="ib-task-${id}">${taskLabel(task, task.id === pinned)}</button>`
    options = task.id === pinned ? option + options : options + option
  }
  return options || '<p role="status" class="muted">No matching tasks. Try a title, project or owner.</p>'
}

function attachmentPicker(item: Request, state: Attachment) {
  return `<section class="ib-file" data-reveal aria-label="Attach to task">
    <div class="ib-line ib-file-head"><h3 tabindex="-1" data-focus="ib-processing">Attach to task</h3>
      <button class="subtle" data-ib="cancel-attach" data-focus="ib-cancel-attach">Cancel</button></div>
    ${state.task ? `<button class="ib-destination" data-ib="change-task" data-focus="ib-change-task">${taskLabel(state.task)}<span class="link">Change</span></button>
      <div class="ib-line" data-focus="ib-attach-review" tabindex="-1" role="group" aria-label="Attach to ${escape(state.task.title)}?"><button class="primary" data-ib="confirm-attach" data-focus="ib-confirm-attach">Attach request</button>
        <span class="muted">Keeps the source. No new task or change to My week.</span></div>`
      : `<div class="ib-line ib-search">
        <input type="search" role="combobox" aria-label="Search existing tasks" aria-autocomplete="list" aria-expanded="true" aria-controls="ib-tasks" aria-describedby="ib-task-keys"
          autocomplete="off" data-ib-task-search data-focus="ib-task-search" placeholder="Title, project or owner" value="${escape(state.query)}">
        <button ${inboxNote} data-focus="ib-capture-task">Inbox note</button>
      </div>
      <span class="ib-keys" id="ib-task-keys">↑ ↓ Choose a task · Enter to review</span>
      <div role="listbox" aria-label="Existing tasks" id="ib-tasks" class="ib-paths" data-pan="ib-tasks-${item.id}">${taskResults(state.query, item)}</div>`}
  </section>`
}

function edited(target: Target, state: Filing) {
  return !!state.owner || !!state.due || !!state.incompleteDate || (target !== 'batch' && state.title !== target.title)
}

function preview(count: number, state: Filing) {
  const tasks = count === 1 ? '1 task' : `${count} tasks`
  const assignment = state.owner ? ` for ${ownerName(state.owner)}` : ', unassigned'
  if (state.title === undefined) return `${tasks}${assignment}. No date or estimate.`
  if (!state.title.trim()) return 'Enter a task title before filing.'
  if (state.incompleteDate) return 'Complete the deadline or clear it.'
  if (state.due && !state.due.startsWith('2027-')) return 'Choose a deadline in 2027 or clear it.'
  const deadline = state.due ? `Due ${new Date(`${state.due}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  })}` : 'No deadline'
  return `${tasks}${assignment}. ${deadline}. Not added to My week.`
}

const inboxNote = `class="link shrink-0 text-[13px]" type="button" data-action="capture" data-local-capture aria-expanded="false" title="Capture a separate idea without leaving this edit"`

function picker(view: Reader, target: Target) {
  const { marked } = view
  const batch = target === 'batch'
  const state = drafts.get(batch ? marked : target)!
  const count = batch ? marked.size : 1
  const dirty = edited(target, state)
  return `<section class="ib-file" data-reveal aria-label="Filing destination">
    <div class="ib-line ib-file-head"><h3 tabindex="-1" data-focus="ib-processing">${batch ? `File ${count} selected` : 'File this request'}</h3>
      <button class="subtle" data-ib="discard" data-focus="ib-discard" ${dirty ? '' : 'hidden'}>Discard</button>
      <button class="subtle" data-ib="stop" data-focus="ib-stop">${dirty ? 'Keep draft' : 'Cancel'}</button></div>
    ${batch ? `<ol data-pan="ib-review">${[...marked].map(request => `<li>${escape(request.title)}${byline(request)}</li>`).join('')}</ol>` : ''}
    ${state.destination === undefined ? `<label for="ib-place">Destination</label>
      <div class="ib-line ib-search">
        <input id="ib-place" type="search" role="combobox" aria-label="Search filing destinations" aria-autocomplete="list" aria-expanded="true" aria-controls="ib-paths" aria-describedby="ib-path-keys"
          autocomplete="off" data-ib-path data-focus="ib-path" placeholder="Project or category" value="${escape(state.query)}">
        <button ${inboxNote} data-focus="ib-capture-path">Inbox note</button>
      </div>
      <span class="ib-keys" id="ib-path-keys">↑ ↓ Choose a destination · Enter to review</span>
      <div role="listbox" aria-label="Filing destinations" id="ib-paths" class="ib-paths" data-pan="ib-paths">${pathResults(state.query)}</div>`
      : `<span class="muted">Destination</span>
        <button class="ib-destination" data-ib="change" data-focus="ib-destination"><span>${escape(pathText(state.destination))}</span><span class="link">Change</span></button>
        ${batch ? '' : `<div class="ib-action-title">
          <label for="ib-title">Task title</label>
          <input id="ib-title" data-ib-title data-focus="ib-title" required maxlength="440" autocomplete="off" value="${escape(state.title!)}">
          <button ${inboxNote} data-focus="ib-capture-title">Inbox note</button>
        </div>`}
        <div class="ib-fields">
          <label class="ib-owner">Owner<select data-ib-owner data-focus="ib-owner">
            <option value="">Unassigned</option>${people.map(person => `<option value="${escape(person.id)}" ${state.owner === person.id ? 'selected' : ''}>${escape(person.name)}</option>`).join('')}
          </select></label>
          ${batch ? `<button ${inboxNote} data-focus="ib-capture-owner">Inbox note</button>` : `<div class="ib-deadline">
            <label for="ib-due">Requested deadline (optional)</label>
            <span class="date-entry"><input id="ib-due" type="date" data-ib-due data-focus="ib-due" ${state.due?'':'data-empty'} min="2027-01-01" max="2027-12-31" value="${escape(state.due ?? '')}"></span>
            <button class="link" data-ib="clear-date" data-focus="ib-clear-date" ${state.due || state.incompleteDate ? '' : 'hidden'}>Clear</button>
            ${target.timingQuote ? `<span class="ib-quote">Request: “${escape(target.timingQuote)}”</span>` : ''}
          </div>`}
        </div>
        <p class="ib-preview" role="status" data-ib-preview>${escape(preview(count, state))}</p>
        <div class="ib-line"><button class="primary" data-ib="file" data-focus="ib-file">File ${count} ${count === 1 ? 'task' : 'tasks'}</button>
          <span class="muted">Saves the source. Does not send a reply.</span></div>`}
  </section>`
}

function reader(view: Reader, item: Request, items: Request[], query: Query, threadMatch: RegExpExecArray | null) {
  const { attaching, filing, source } = view
  const match = query instanceof RegExp && !threadMatch ? query.exec(requestText(item)) : null
  const format = highlighter(match)
  // Identify a matching destination without printing its query or fragment.
  const linkMatch = item.url && (query === item || (match && match.index >= match.input.length - item.url.length))
  const index = items.indexOf(item)
  const editing = filing === item || !!attaching
  const navigation = source ? '<button class="link" data-back data-focus="ib-back">← Back</button>' : `
    <button class="inline-flex items-center gap-2" data-ib="close" data-focus="ib-close"><span class="ib-wide">${icon('close')}Hide reader</span><span class="ib-narrow">← Inbox</span></button>
    ${index < 0 ? '' : `<div class="flex items-center gap-1">
      <button data-ib="previous" data-focus="ib-previous" title="Previous request" aria-label="Previous request" aria-disabled="${index === 0}">${icon('previous')}</button>
      <span class="tabular-nums">${index + 1} of ${items.length}</span>
      <button data-ib="next" data-focus="ib-next" title="Next request" aria-label="Next request" aria-disabled="${index === items.length - 1}">${icon('next')}</button>
    </div>`}`
  const reply = replyState(item, editing)
  const decision = editing || (source && !item.decision) ? '' : actions(item, drafts.has(item), !!view.marked.size)
  return `<section class="ib-reader${editing ? ' is-editing' : ''}" aria-label="Current request">
    <div class="ib-line ib-traverse justify-between">${navigation}</div>
    <div class="ib-content">
      <article class="ib-letter min-w-0">
        <header class="ib-subject">
          <h2 class="whitespace-pre-wrap" tabindex="-1" data-focus="ib-subject">${format(item.title)}</h2>
          <div class="ib-line mt-2">${byline(item, format)}${editing ? reply : ''}</div>
          ${!source && index < 0 && !item.decision ? '<p class="muted">Pending outside search</p>' : ''}
          ${item.decision && !('task' in item.decision) ? `<p class="mt-2 text-quiet">${item.decision.kind}</p>` : ''}
        </header>
        ${item.title === item.note || source ? '' : `<section class="ib-evidence" aria-label="Request"><h3>Request</h3><p class="mt-1.5 whitespace-pre-wrap">${format(item.note)}</p></section>`}
        ${item.url ? `<section class="ib-line ib-origin${linkMatch ? ' ib-link-match' : ''}" aria-label="Original link">${sourceLink(item.url, `ib-url-${item.id}`)}<span class="muted">Link only · No content imported</span></section>` : ''}
        ${item === printer ? thread(source, threadMatch, editing) : ''}
      </article>
      ${filing === item ? picker(view, item) : attaching ? attachmentPicker(item, attaching) :
        decision || reply ? `<aside class="ib-tools">${decision}${reply}</aside>` : ''}
    </div>
  </section>`
}

// Only reveal on a new search or selection. Ordinary refreshes must respect
// the reader's manual scrolling and the session's remembered disclosures.
function revealMatch() {
  const hit = document.querySelector<HTMLElement>('#canvas .ib-letter :is(mark,.ib-link-match)')
  if (!hit) return
  const details = hit.closest('details')
  if (details) details.open = true
  hit.scrollIntoView({block: 'nearest', inline: 'nearest'})
}

export function renderInbox(root: HTMLElement): void {
  const view = conversations.get(surfaceRoute()) ?? inbox
  const { filter, marked } = view
  const query = searchQuery(filter)
  // Another visit may have resolved or undone a capture while this one was away.
  const checked = marked.size
  for (const item of marked) if (item.decision || (view !== inbox && !requests.includes(item))) marked.delete(item)
  if (view !== inbox && view.current && !requests.includes(view.current)) {
    drafts.delete(view.current)
    advance(view, query)
  }
  if (checked !== marked.size) resetBatch(view)
  // Search also retrieves evidence for a resolved request, but such rows
  // never enter the pending selection, batch actions or queue count.
  const decided = query ? requests.filter(item => item.decision && matchesEvidence(item, query)) : []
  if (view.current?.decision) {
    if (!view.source && !decided.includes(view.current)) advance(view, query)
    else {
      if (view.filing === view.current) view.filing = undefined
      view.attaching = undefined
    }
  }
  if (view.attaching?.task && !work.includes(view.attaching.task)) view.attaching.task = undefined
  const { current, readingOnSmallScreen, filing, attaching } = view
  const filingKey = filing === 'batch' ? marked : filing
  const items = requests.filter(item => visible(item, query))
  const threadMatch = query instanceof RegExp && !matchesRequest(printer, query) ? query.exec(threadText) : null
  // Keep the search control connected during edits so native Undo and
  // composition stay with the query. Only the results and reader change.
  const first = !root.firstElementChild
  if (first) {
    root.innerHTML = `<div class="ib"><div class="ib-layout">${view.source ? '' : `
      <section class="ib-queue min-w-0 bg-sheet" aria-label="Inbox requests">
        <div class="ib-line ib-search">
          <label class="relative min-w-0 flex-1">${icon('search')}
            <input type="search" data-search data-focus="ib-filter" autocomplete="off" aria-label="Search inbox" placeholder="Search Inbox" value="${escape(filter)}">
          </label>
          <button class="link text-[13px]" data-ib="clear" data-focus="ib-clear">Clear</button>
          <button class="subtle" type="button" data-action="capture" data-local-capture data-focus="ib-capture" aria-expanded="false" title="Capture a note or link">${icon('note')}New note</button>
        </div>
        <div class="ib-results contents"></div>
      </section>`}</div></div>`
  }
  const layout = root.querySelector<HTMLElement>('.ib-layout')!
  layout.classList.toggle('ib-source-only', view.source)
  layout.classList.toggle('ib-inspecting', !view.source && (readingOnSmallScreen || filing === 'batch'))
  if (!view.source) {
    layout.querySelector<HTMLElement>('[data-ib=clear]')!.hidden = !filter
    layout.querySelector('.ib-results')!.innerHTML = queue(view, items, decided, !!threadMatch)
  }
  layout.querySelector('.ib-reader')?.remove()
  if (filing === 'batch') layout.insertAdjacentHTML('beforeend', `<section class="ib-reader">${picker(view, 'batch')}</section>`)
  else if (current) layout.insertAdjacentHTML('beforeend', reader(view, current, items, query, current === printer ? threadMatch : null))

  const all = root.querySelector<HTMLInputElement>('[data-ib-all]')
  if (all) all.indeterminate = marked.size > 0 && marked.size < items.length
  const search = root.querySelector<HTMLInputElement>('[data-search]')!
  const path = root.querySelector<HTMLInputElement>('[data-ib-path],[data-ib-task-search]')
  const results = root.querySelector<HTMLElement>('.ib-paths')
  function showMatches() {
    const viewport = root.closest<HTMLElement>('.work-pane')!
    const selected=results!.querySelector<HTMLElement>('[aria-selected=true]')
    selected?.scrollIntoView({block:'nearest',inline:'nearest'})
    const top = path!.getBoundingClientRect().top
    const limit = Math.min(results!.getBoundingClientRect().bottom, top + viewport.clientHeight - 16)
    const delta = limit - viewport.getBoundingClientRect().bottom + 8
    if (delta > 0) viewport.scrollTop += delta
  }
  function enableResultTab() {
    const first=results!.querySelector<HTMLElement>('[role=option]')
    if (first) first.tabIndex=0
  }
  if (path && results) {
    enableResultTab()
    const resize=new ResizeObserver(()=>{
      if (!path.isConnected) return resize.disconnect()
      if (document.activeElement===path || results.contains(document.activeElement)) showMatches()
    })
    resize.observe(root.closest('.work-pane')!)
    path.addEventListener('focus',showMatches)
    results.addEventListener('focusin',event=>{
      const option=(event.target as Element).closest<HTMLElement>('[role=option]')
      if (!option) return
      results.querySelector('[aria-selected=true]')?.setAttribute('aria-selected','false')
      option.setAttribute('aria-selected','true')
      path.setAttribute('aria-activedescendant',option.id)
    })
  }
  function clearSearch() {
    setFilter(view, '')
    focusAfter('ib-filter')
    refresh()
  }
  function updateSearch(event: Event) {
    if (event instanceof InputEvent && event.isComposing) return
    if (event.target === search) {
      if (view.filter !== search.value) {
        setFilter(view, search.value)
        renderInbox(root)
        if (view.filter.trim()) revealMatch()
      }
      return
    }
    const state = attaching ?? drafts.get(filingKey!)!
    state.query = path!.value
    path!.removeAttribute('aria-activedescendant')
    results!.innerHTML = attaching ? taskResults(state.query, current!) : pathResults(state.query)
    results!.scrollTop = 0
    enableResultTab()
    showMatches()
  }
  for (const field of [first ? search : null, path]) {
    field?.addEventListener('input', updateSearch)
    field?.addEventListener('compositionend', updateSearch)
  }
  const title = root.querySelector<HTMLInputElement>('[data-ib-title]')
  const due = root.querySelector<HTMLInputElement>('[data-ib-due]')
  const owner = root.querySelector<HTMLSelectElement>('[data-ib-owner]')
  function updateProposal(event?: Event) {
    const state = drafts.get(filingKey!)!
    const wasEdited = edited(filing!, state)
    let updatePreview = true
    if (title && event?.target === title) {
      updatePreview = !state.title?.trim() !== !title.value.trim()
      state.title = title.value
    } else if (owner && event?.target === owner) {
      state.owner = owner.value
    } else if (due) {
      state.due = due.value
      state.incompleteDate = due.validity.badInput
      due.toggleAttribute('data-empty',!state.due && !state.incompleteDate)
      root.querySelector<HTMLButtonElement>('[data-ib=clear-date]')!.hidden = !state.due && !state.incompleteDate
    }
    const dirty = edited(filing!, state)
    if (dirty !== wasEdited) {
      root.querySelector<HTMLButtonElement>('[data-ib=discard]')!.hidden = !dirty
      root.querySelector<HTMLButtonElement>('[data-ib=stop]')!.textContent = dirty ? 'Keep draft' : 'Cancel'
    }
    if (updatePreview) root.querySelector<HTMLElement>('[data-ib-preview]')!.textContent = preview(filing === 'batch' ? marked.size : 1, state)
  }
  title?.addEventListener('input', updateProposal)
  due?.addEventListener('input', updateProposal)
  owner?.addEventListener('change', updateProposal)
  root.onchange = event => {
    const input = event.target
    if (!(input instanceof HTMLInputElement)) return
    if (input === all) {
      if (input.checked) for (const item of items) marked.add(item)
      else marked.clear()
    } else if (input.dataset.ibMark) {
      const item = items.find(item => item.id === input.dataset.ibMark)!
      if (input.checked) marked.add(item)
      else marked.delete(item)
    } else return
    resetBatch(view)
    focusAfter(input.dataset.focus!)
    refresh()
  }
  function close() {
    focusAfter(current && (items.includes(current) || decided.includes(current)) ? `ib-row-${current.id}` : 'ib-filter')
    view.listOnly = true
    view.current = undefined
    view.source = false
    view.filing = undefined
    view.attaching = undefined
    view.readingOnSmallScreen = false
    refresh()
  }
  function step(direction: 'previous' | 'next', anchor: string) {
    const next = items[items.indexOf(current!) + (direction === 'previous' ? -1 : 1)]
    if (!next) return
    inspect(view, next)
    focusAfter(anchor)
    refresh()
    if (query) revealMatch()
    // Keep the queue in sync without moving focus or scrolling the reader.
    const list = document.querySelector<HTMLElement>('#canvas .ib-list')!
    if (list.scrollHeight <= list.clientHeight) return
    const selected = list.querySelector<HTMLElement>('[aria-current=true]')!
    const top = selected.offsetTop
    const bottom = top + selected.offsetHeight
    if (top < list.scrollTop) list.scrollTop = top
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
  }
  function stopFiling(discard = false) {
    if (filing === 'batch') view.readingOnSmallScreen = false
    focusAfter(filing === 'batch' ? 'ib-batch' : `ib-start-${current!.id}`)
    if (discard || !edited(filing!, drafts.get(filingKey!)!)) drafts.delete(filingKey!)
    view.filing = undefined
    refresh()
  }
  function stopAttaching() {
    view.attaching = undefined
    focusAfter(`ib-attach-${current!.id}`)
    refresh()
  }
  function stage(option: HTMLElement) {
    if (attaching) {
      attaching.task = work.find(task => task.id === option.dataset.ibWork)
      focusAfter('ib-attach-review')
    } else {
      drafts.get(filingKey!)!.destination = option.dataset.ibGroup!
      focusAfter(filing === 'batch' ? 'ib-owner' : 'ib-title')
    }
    refresh()
  }
  // Desktop pointer selection can reveal a result without leaving the live
  // search editor. Keyboard and single-pane navigation still enter the reader.
  root.onmousedown = event => {
    if (query && event.button === 0 && document.activeElement === search &&
        (event.target as Element).closest('.ib-title') && layout.querySelector<HTMLElement>('.ib-reader')?.offsetWidth) {
      event.preventDefault()
    }
  }
  root.onclick = event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-ib]')
    if (!button) return
    if (event.detail && button.matches('[data-ib=handle],[data-ib=decline],[data-ib=file],[data-ib=decline-batch],[data-ib=confirm-attach]')) {
      if (processed && processed.item !== current && event.timeStamp - processed.time < 450 &&
          Math.abs(event.clientX - processed.x) <= 5 && Math.abs(event.clientY - processed.y) <= 5) return
      processed = { time:event.timeStamp, x:event.clientX, y:event.clientY, item:current }
    } else processed = undefined
    switch (button.dataset.ib) {
      case 'read': return planReading()
      case 'replied':
      case 'release':
        recordReply(current!.id, button.dataset.ib === 'replied', `reply-${current!.id}`)
        break
      case 'handle': return decide(view, current!, { kind: 'Handled' })
      case 'decline': return decide(view, current!, { kind: 'Declined' })
      case 'decline-batch': return decide(view, 'batch', { kind: 'Declined' })
      case 'attach':
        view.attaching = { query: '' }
        view.readingOnSmallScreen = true
        focusAfter('ib-task-search')
        break
      case 'cancel-attach': return stopAttaching()
      case 'change-task':
        attaching!.task = undefined
        focusAfter('ib-task-search')
        break
      case 'confirm-attach': return decide(view, current!, { kind: 'Attached', task: attaching!.task! })
      case 'close': return close()
      case 'clear-date':
        due!.value = ''
        updateProposal()
        due!.focus()
        return
      case 'file': {
        const state = drafts.get(filingKey!)!
        if (title && due) {
          title.setCustomValidity(title.value.trim() ? '' : 'Enter a task title.')
          if (!title.reportValidity() || !due.reportValidity()) return
          if (state.incompleteDate) return due.focus()
        }
        return decide(view, filing!, { kind: 'Filed', groupId: state.destination!, owner: state.owner })
      }
      case 'clear': return clearSearch()
      case 'cancel': return clearSelection(view)
      case 'review':
      case 'start': {
        const target = button.dataset.ib === 'review' ? 'batch' : current!
        view.filing = target
        view.attaching = undefined
        if (target !== 'batch') view.readingOnSmallScreen = true
        const key = target === 'batch' ? marked : target
        if (!drafts.has(key)) drafts.set(key, { query: '', owner: '', title: target === 'batch' ? undefined : target.title })
        focusAfter(drafts.get(key)!.destination === undefined ? 'ib-path' : target === 'batch' ? 'ib-owner' : 'ib-title')
        break
      }
      case 'stage': return stage(button)
      case 'change':
        drafts.get(filingKey!)!.destination = undefined
        focusAfter('ib-path')
        break
      case 'discard': return stopFiling(true)
      case 'stop': return stopFiling()
      case 'toggle':
        inspect(view, requests.find(item => item.id === button.dataset.request)!)
        if (query && document.activeElement === search) {
          const top = button.closest<HTMLElement>('.ib-list')!.scrollTop
          renderInbox(root)
          if (top) layout.querySelector<HTMLElement>('.ib-list')!.scrollTop = top
          if (!search.offsetWidth) layout.querySelector<HTMLElement>('[data-focus=ib-subject]')!.focus()
          return revealMatch()
        }
        focusAfter('ib-subject')
        refresh()
        if (query) revealMatch()
        return
      case 'previous':
      case 'next': return step(button.dataset.ib, `ib-${button.dataset.ib}`)
    }
    refresh()
  }
  root.onkeydown = event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    const target = event.target as HTMLElement
    if (event.key === 'Escape') {
      if (route.detail || (!filing && !current && !marked.size && !filter)) return
      event.preventDefault()
      event.stopPropagation()
      if (target === search && filter) return clearSearch()
      if (view.source) return root.querySelector<HTMLButtonElement>('.ib [data-back]')!.click()
      const thread = target.closest<HTMLDetailsElement>('details[open]')
      if (thread) {
        thread.open = false
        thread.querySelector('summary')!.focus()
        return
      }
      if (filing) return stopFiling()
      if (attaching) return stopAttaching()
      if (marked.size && target.closest('.ib-queue')) return clearSelection(view)
      if (current) return close()
      return clearSearch()
    }
    if (!view.source && !route.detail && !filing && !attaching && target.closest('.ib-reader') && !target.closest('input,textarea,select,[contenteditable],.no-shortcuts')) {
      if (event.key === '/' && !search.getClientRects().length) {
        event.preventDefault()
        view.readingOnSmallScreen = false
        focusAfter('ib-filter')
        return refresh()
      }
      if (current && !current.decision && (event.key === 'j' || event.key === 'k')) {
        event.preventDefault()
        return step(event.key === 'j' ? 'next' : 'previous', 'ib-subject')
      }
    }
    const down = event.key === 'ArrowDown'
    const up = event.key === 'ArrowUp'
    if ((down || up) && !view.source && !filing && !attaching && current && !current.decision && target.dataset.focus === 'ib-subject') {
      event.preventDefault()
      return step(down ? 'next' : 'previous', 'ib-subject')
    }
    if ((down || up) && !view.source && (items.length || decided.length) && (target === search || target.matches('.ib-title,[data-ib-mark]'))) {
      event.preventDefault()
      const matches = root.querySelectorAll<HTMLElement>(target.hasAttribute('data-ib-mark') ? '[data-ib-mark]' : '.ib-title')
      if (target === search) matches[down ? 0 : matches.length - 1].focus()
      else {
        const next = Array.prototype.indexOf.call(matches, target) + (down ? 1 : -1)
        if (next < 0) search.focus()
        else matches[next]?.focus()
      }
      return
    }
    if (event.key === 'Enter' && event.repeat && target.matches('[data-ib=confirm-attach]')) event.preventDefault()
    if (!path) return
    if (results?.contains(target) && (up || down)) {
      event.preventDefault()
      const next=down?target.nextElementSibling:target.previousElementSibling
      if (next instanceof HTMLElement) next.focus()
      else if (up) path.focus()
      return
    }
    if (target !== path) return
    const active = results!.querySelector<HTMLElement>('[aria-selected=true]')
    if (active && event.key==='Tab') {
      event.preventDefault()
      active.focus()
      return
    }
    if (active && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      active.setAttribute('aria-selected', 'false')
      path.removeAttribute('aria-activedescendant')
    }
    if (!down && !up && event.key !== 'Enter') return
    event.preventDefault()
    const choices = results!.querySelectorAll<HTMLButtonElement>('[role=option]')
    if (!choices.length) return
    if (event.key === 'Enter') {
      if (active) return stage(active)
      if (choices.length === 1) return stage(choices[0])
    }
    const next = (down ? active?.nextElementSibling : active?.previousElementSibling)
      ?? choices[up ? choices.length - 1 : 0]
    active?.setAttribute('aria-selected', 'false')
    next.setAttribute('aria-selected', 'true')
    path.setAttribute('aria-activedescendant', next.id)
    next.scrollIntoView({ block: 'nearest' })
  }
}
