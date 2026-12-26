import { taskMenu } from '../prototype/actions.ts'
import { bindDrag } from '../prototype/drag.ts'
import { anchorPanel, optionsAt } from '../prototype/floating.ts'
import { activeRequest, bindFollowUps, holdControls, resolveHold } from '../review/follow.ts'
import {
  boardOrder, dateLabel, deadlineConflict, escape, groupPath, hasFilters, inScope, matchingPaths,
  matchesStatus, moveTask, ownerName, pathText, prerequisiteHint, prerequisites, prerequisiteWarning, refresh, statuses, statusMark, statusName, windowLabel,
} from '../prototype/model.ts'
import type {Status, Work} from '../facts.ts'
import { route, type Selection } from '../prototype/session.ts'

// A gap counts the cards before it, excluding the card being moved.
interface Placement { to: Status; gap: number }
interface Move extends Placement {
  item: Work
  scope: string
  from: Status
  blocker: string | undefined
  paths: string
  filter: string
  order: string
  atDrop: boolean
  changed: boolean
  expanded: boolean
  reason: string
  focus: string
  range?: Selection
  left: number
  top?: number
}

// A proposal belongs to the original scope and card, not to whichever board
// the user switches to while a reason is still being written.
let pending: Move | undefined
const parked = new Map<string, Move>()

export function boardResume(): {id: string; scope: string; title: string} | undefined {
  if (!pending) return
  const { item, scope } = pending
  return { id: item.id, scope, title: item.title }
}

function icon(path: string) {
  return `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
}
const ownerIcon = icon('M10.8 5a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0ZM3 14v-1a5 3 0 0 1 10 0v1')
const calendarIcon = icon('M2 3.5h12V14H2zM2 7h12M5 2v3m6-3v3')
const moveIcon = icon('M2 5h12l-3-3M14 11H2l3 3')
const menuIcon = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="13" cy="8" r="1.3"/></svg>'

function moveLabel(item: Work, canOrder: boolean) {
  if (item.status === 'waiting') return canOrder ? 'Resolve or reorder' : 'Resolve hold'
  return canOrder ? 'Change status or position' : 'Change status'
}

function hold(item: Work) {
  const request = activeRequest(item.id)
  const detail = request
    ? `<span class="flex flex-wrap justify-between gap-x-2 font-medium text-waiting"><span>${escape(ownerName(request.person))}</span><span>Check ${escape(dateLabel(request.check))}</span></span>${escape(request.text)}`
    : escape(item.blocker!)
  return `<p class="flow-hold mt-2 rounded px-2 py-1.5 text-[13px]" id="flow-hold-${item.id}">${detail}</p>`
}

function card(item: Work, scope: string, canOrder: boolean): string {
  const placement = matchingPaths(item)[0]!
  const path = groupPath(placement).slice(groupPath(scope).length)
  const location = path.map(group => group.title).join(' / ') || (scope ? '' : 'Unfiled')
  const context = item.alsoIn?.length ? (location ? `${location} · Shared` : 'Shared task') : location
  const title = escape(item.title)
  const owner = escape(ownerName(item.owner))
  const saved = parked.has(`${scope}:${item.id}`)
  const label = saved ? 'Resume move' : moveLabel(item, canOrder)
  const held = item.status === 'waiting'
  const dependency = prerequisiteHint(item)
  const next = !dependency && !held && item.status !== 'done' && item.checkpoint?.next
  const priority = item.checkpoint?.priority
  const conflict = deadlineConflict(item)
  return `<li class="flow-card relative min-w-0 rounded-[5px] border border-solid border-edge bg-pane px-3 pt-2.5 pb-1.5" data-card="${item.id}">
    <button class="flow-name block w-full min-h-0 p-0 text-left text-[15px] font-semibold leading-snug text-ink" data-nav data-open="${item.id}" data-placement="${escape(placement)}" data-focus="board-${item.id}" ${context ? `aria-describedby="flow-path-${item.id}"` : ''}>${title}</button>
    ${context ? `<p id="flow-path-${item.id}" class="flow-path mt-0.5 text-[12px] text-dim">${escape(context)}</p>` : ''}
    ${held ? hold(item) : ''}
    ${dependency}
    ${next ? `<p class="mt-2 line-clamp-2 text-[13px] text-quiet"><span class="mr-1 font-medium text-accent">Next</span>${escape(next)}</p>` : ''}
    ${priority || item.due ? `<p class="mt-1.5 flex flex-wrap gap-x-3 text-[12px] font-medium">
      ${priority ? `<span class="capitalize ${priority === 'high' ? 'text-waiting' : 'text-quiet'}">${escape(priority)} <span class="normal-case">priority</span></span>` : ''}
      ${item.due ? `<span class="${conflict ? 'text-waiting' : 'text-quiet'}">Due ${escape(dateLabel(item.due))}${conflict ? ` · Target ${conflict}` : ''}</span>` : ''}
    </p>` : ''}
    <div class="flow-foot mt-1.5 -mr-1.5 flex items-center text-[12px] text-quiet">
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
        <button class="-ml-1" data-open="${item.id}" data-placement="${escape(placement)}" data-field="owner" data-focus="board-owner-${item.id}" aria-label="Owner: ${owner} for ${title}">${ownerIcon}${owner}</button>
        ${item.window ? `<span class="inline-flex items-center gap-1"><span class="sr-only">Target: </span>${calendarIcon}${escape(windowLabel(item))}</span>` : ''}
        ${item.minutes !== undefined ? `<span class="tabular-nums">${item.minutes} min</span>` : ''}
      </div>
      <button data-move data-focus="move-${item.id}" title="${label} (M)" aria-label="${label}: ${title}" aria-expanded="false" ${held ? `data-resolve aria-describedby="flow-hold-${item.id}"` : ''}>${saved ? 'Resume' : held ? 'Resolve' : moveIcon}</button>
      <button data-board-actions data-focus="board-actions-${item.id}" title="Task actions (Shift+F10)" aria-label="Actions for ${title}" aria-haspopup="dialog" aria-expanded="false">${menuIcon}</button>
    </div>
  </li>`
}

function blocked(item: Work, to: Status, filtered: boolean) {
  if (to === item.status) return filtered ? 'Clear filters to reorder.' : ''
  if (prerequisites.prevents(item,to)) return prerequisiteWarning(item)
  if (item.status === 'done' && to === 'waiting') return `Reopen in ${statusName('ready')} or ${statusName('doing')} before adding a hold.`
  return ''
}

// A cross-lane proposal reserves a gap, not the order of the lane it came
// from. For reorders and filtered appends the complete destination matters.
function order(scope: string, from: Status, to: Status, gap: number) {
  const dest = boardOrder(scope, to)
  if (from === to || hasFilters(route.filter)) return dest.join(':')
  return `${dest[gap - 1] ?? ''}:${dest[gap] ?? ''}`
}

function conflict(draft: Move) {
  const { item, from, scope, to } = draft
  if (!inScope(item, scope)) return 'The original placement is no longer in this scope.'
  if (item.status !== from) return `Status changed from ${statusName(from)} to ${statusName(item.status)}.`
  if (item.blocker !== draft.blocker) return 'The hold changed.'
  if (prerequisites.prevents(item,to)) return prerequisiteWarning(item)
  if (JSON.stringify(route.filter) !== draft.filter) return 'The filters changed.'
  if (matchingPaths(item).join(':') !== draft.paths) return 'The matching placement changed.'
  if (order(scope, from, to, draft.gap) !== draft.order) return 'The destination order changed.'
  return ''
}

export function renderBoard(root: HTMLElement, scope: string, items: Work[], filtered: boolean): void {
  const visible = new Map(items.map(item => [item.id, item]))
  const columns = new Map<Status, Work[]>()
  const totals = new Map<Status, number>()
  const place = route.filter.categories.length === 1 ? route.filter.categories[0]! : scope === 'unfiled' ? '' : scope
  const create = `data-create-in="${escape(place)}" data-focus="board-create"`
  const path = escape(pathText(place))
  const createLabel = `New task in ${statusName('ready')} · ${path}`
  const lanes = statuses.map(status => {
    const tasks: Work[] = []
    const ids = boardOrder(scope, status)
    totals.set(status, ids.length)
    for (const id of ids) {
      const task = visible.get(id)
      if (task) tasks.push(task)
    }
    columns.set(status, tasks)
    return `<section class="flow-column drop-well min-w-0" data-column="${status}" aria-labelledby="flow-${status}">
      <h3 id="flow-${status}" tabindex="-1" class="sticky z-2 mb-2.5 flex min-h-[42px] items-center gap-1.5 border-b border-edge bg-canvas text-[15px] font-semibold">
        ${statusMark(status)}${statusName(status)}
        <span class="ml-1 font-mono text-[12px] font-medium text-dim">${tasks.length}${filtered && ids.length !== tasks.length ? ` / ${ids.length}` : ''}</span>
        ${status === 'ready' ? `<button ${create} class="ml-auto grid size-7 place-items-center rounded text-quiet" title="${createLabel}" aria-label="${createLabel}">${icon('M8 2v12M2 8h12')}</button>` : ''}
      </h3>
      <ol class="relative m-0 grid list-none grid-cols-1 gap-2 p-0">${tasks.map(item => card(item, scope, !filtered && tasks.length > 1)).join('')}</ol>
      ${tasks.length ? '' : `<p class="flow-empty py-5 text-center text-[13px] text-dim">${filtered && ids.length ? 'No matches' : 'No tasks'}</p>`}
    </section>`
  })
  root.innerHTML = `<div class="flow-board">
    <div class="flow-columns grid grid-cols-4" data-pan="board">${lanes.join('')}</div>
  </div>`
  const board = root.querySelector<HTMLElement>('.flow-board')!
  const strip = board.querySelector<HTMLElement>('.flow-columns')!
  const first = strip.querySelector<HTMLElement>('[data-card]')?.closest<HTMLElement>('[data-column]')
  if (filtered && first) {
    // Preserve the workflow order and the empty landing lanes. On small
    // screens enter at the matches, not a screenful of empty columns.
    const reveal = new ResizeObserver(() => {
      if (!strip.isConnected) return reveal.disconnect()
      if (strip.scrollWidth <= strip.clientWidth) return
      const active = strip.contains(document.activeElement) ? document.activeElement!.closest<HTMLElement>('[data-column]') : null
      const lane = active ?? first
      const bounds = strip.getBoundingClientRect(), rect = lane.getBoundingClientRect()
      if (rect.left < bounds.left || rect.right > bounds.right) strip.scrollLeft += rect.left - bounds.left
    })
    reveal.observe(strip)
  }
  const cards = new Map<string, HTMLElement>()
  for (const node of board.querySelectorAll<HTMLElement>('[data-card]')) cards.set(node.dataset.card!, node)
  let editing: HTMLElement | undefined
  let editor: HTMLElement | undefined
  let dismiss: (() => void) | undefined

  function preview(item: Work, to: Status, gap: number) {
    const same = item.status === to
    const action = same ? 'Reorder' : item.status === 'waiting' ? 'Resolve hold →' : item.status === 'done' ? 'Reopen in' : to === 'waiting' ? 'Add reason →' : 'Move to'
    const total = totals.get(to)! + (same ? 0 : 1)
    const position = filtered ? `${total} of ${total} (end)` : `${gap + 1} of ${total}`
    const shared = !same && item.alsoIn?.length ? ' · all placements' : ''
    return `${action} ${statusName(to)} · ${position}${shared}`
  }

  function close(cancel: boolean) {
    if (!pending) return
    const { item, scope: origin } = pending
    const save = !cancel && (pending.changed || pending.reason)
    if (save) parked.set(`${origin}:${item.id}`, pending)
    pending = undefined
    if (editing) {
      const button = editing.querySelector<HTMLButtonElement>('[data-move]')!
      button.setAttribute('aria-expanded', 'false')
      button.removeAttribute('aria-controls')
      const label = save ? 'Resume move' : moveLabel(item, !filtered && columns.get(item.status)!.length > 1)
      button.innerHTML = save ? 'Resume' : item.status === 'waiting' ? 'Resolve' : moveIcon
      button.title = `${label} (M)`
      button.setAttribute('aria-label', `${label}: ${item.title}`)
      dismiss?.()
      dismiss = undefined
      editor!.remove()
      editing = editor = undefined
      if (cancel) button.focus()
    } else {
      board.querySelector('.flow-away')?.remove()
      if (cancel) board.querySelector('h3')!.focus()
    }
  }

  function edit(node: HTMLElement, drop?: Placement, resume = false) {
    const item = visible.get(node.dataset.card!)!
    const key = `${scope}:${item.id}`
    const existing = pending?.scope === scope && pending.item === item ? pending : parked.get(key)
    if (!resume && pending) close(false)
    parked.delete(key)
    const source = columns.get(item.status)!
    const original = source.indexOf(item)
    const others = source.filter(task => task !== item)
    const queue = (to: Status) => to === item.status ? others : columns.get(to)!
    const held = item.status === 'waiting'
    const initial = drop?.to ?? (held ? prerequisites.prevents(item,item.prior!) ? 'ready' : item.prior! : item.status)
    const gap = drop?.gap ?? (initial === item.status ? original : queue(initial).length)
    const draft: Move = existing && !drop ? existing : {
      item, scope, from: item.status, blocker: item.blocker, paths: matchingPaths(item).join(':'),
      filter: JSON.stringify(route.filter), order: order(scope, item.status, initial, gap),
      to: initial, gap, atDrop: !!drop && initial !== item.status && (initial === 'waiting' || held),
      changed: !!drop, expanded: false, reason: existing?.reason ?? '', focus: '', left: 0,
    }
    pending = draft
    editing = node
    const button = node.querySelector<HTMLButtonElement>('[data-move]')!
    const stale = conflict(draft)
    const atDrop = draft.atDrop && !stale
    const locked = held && (filtered || !others.length)
    const prefix = `board-move-${item.id}-`
    const panel: HTMLElement = document.createElement(atDrop ? 'li' : 'div')
    editor = panel
    panel.id = 'flow-editor'
    panel.className = 'flow-editor'
    if (atDrop) {
      // Only a proposal occupies this gap. The card, counts and rank remain
      // authoritative in their original lane until a reason is accepted.
      panel.classList.add('flow-proposal')
      panel.setAttribute('role', 'none')
      panel.dataset.proposal = item.id
      const next = queue(draft.to)[draft.gap]
      const list = board.querySelector(`[data-column=${draft.to}] ol`)!
      list.insertBefore(panel, next ? cards.get(next.id)! : null)
    } else node.append(panel)
    const label = atDrop ? 'Review move' : moveLabel(item, !filtered && !!others.length)
    button.innerHTML = atDrop ? 'Review' : held ? 'Resolve' : moveIcon
    button.title = `${label} (M)`
    button.setAttribute('aria-label', `${label}: ${item.title}`)
    button.setAttribute('aria-controls', panel.id)
    button.setAttribute('aria-expanded', 'true')
    panel.innerHTML = `
      <strong class="text-[15px] leading-snug text-ink">${escape(item.title)}</strong>
      ${atDrop ? `<p>Still in ${statusName(item.status)} until you confirm${item.alsoIn?.length ? ' for all placements' : ''}.</p>` : ''}
      ${stale ? `<p class="text-waiting" role="alert">${escape(stale)} Pending: ${statusName(draft.from)} → ${statusName(draft.to)}.</p>` : ''}
      <div class="flow-choices" ${stale || atDrop ? 'hidden' : ''}>
        <fieldset class="flow-destinations m-0 grid min-w-0 grid-cols-2 gap-1 border-0 p-0">
          <legend class="pb-1">${held ? 'Move after resolving' : 'Move to'}</legend>
          ${statuses.map(status => `<label><input type="radio" name="column" value="${status}" data-focus="${prefix}column-${status}"
            ${status === draft.to ? 'checked' : ''} ${(status === 'waiting' && (locked || item.status === 'done')) || prerequisites.prevents(item,status) ? 'disabled' : ''}>${statusName(status)}</label>`).join('')}
        </fieldset>
        ${prerequisites.blocked(item.id) ? `<p class="text-waiting">${escape(prerequisiteWarning(item))}</p>` : ''}
        ${item.status === 'done' ? `<p>${escape(blocked(item, 'waiting', filtered))}</p>` : ''}
        <details data-order ${draft.expanded ? 'open' : ''}><summary data-focus="${prefix}order"></summary>
          <select aria-label="Position" name="position" data-focus="${prefix}position"></select>
        </details>
      </div>
      ${held && !stale ? `<div class="flow-release">${holdControls(item)}</div>` : ''}
      <form class="flow-fields" aria-label="Move ${escape(item.title)}">
        <div class="flow-reason flex flex-wrap items-center justify-between gap-x-1.5 gap-y-0.5">
          <label for="flow-reason">What’s missing?</label>
          <input id="flow-reason" name="reason" autocomplete="off" placeholder="Waiting for…" aria-required="true" aria-describedby="flow-error" data-focus="${prefix}reason" value="${escape(draft.reason)}">
          <button type="button" data-action="capture" data-local-capture class="link" title="Capture a separate idea without leaving this edit" data-focus="${prefix}capture">Inbox note</button>
        </div>
        <p id="flow-error" class="text-waiting" role="alert"></p>
        <p role="status" class="text-[13px]"></p>
        <div class="flow-actions flex flex-wrap items-center gap-1.5">
          ${stale ? `<button type="button" data-reconsider class="subtle" data-focus="${prefix}review">Choose again</button>` : ''}
          <button type="submit" class="primary" data-focus="${prefix}apply">Apply move</button>
          <button type="button" class="subtle" data-cancel data-focus="${prefix}cancel">Cancel</button>
        </div>
      </form>`
    const release = panel.querySelector<HTMLElement>('.flow-release')
    const actions = panel.querySelectorAll<HTMLButtonElement>('[data-follow=receive], [data-follow=satisfy], [data-follow=waive]')
    for (const action of actions) action.dataset.verb = action.textContent!
    const form = panel.querySelector<HTMLFormElement>('.flow-fields')!
    const choices = panel.querySelector<HTMLFieldSetElement>('.flow-destinations')!
    const rank = panel.querySelector<HTMLDetailsElement>('[data-order]')!
    const place = rank.querySelector('select')!
    const condition = form.querySelector<HTMLElement>('.flow-reason')!
    const reason = form.querySelector<HTMLInputElement>('[name=reason]')!
    const capture = form.querySelector<HTMLButtonElement>('[data-local-capture]')!
    const error = form.querySelector<HTMLElement>('#flow-error')!
    const summary = form.querySelector<HTMLElement>('[role=status]')!
    const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!
    function describe() {
      const { to, gap } = draft
      const resolving = held && to !== 'waiting'
      submit.hidden = !!stale || resolving
      submit.disabled = submit.hidden || !!blocked(item, to, filtered) || (to === item.status && gap === original)
      submit.textContent = item.status === 'done' && to !== 'done' ? 'Reopen' : to === item.status ? 'Reorder' : 'Apply move'
      if (stale) return
      if (release) {
        release.hidden = !resolving
        for (const action of actions) action.textContent = `${action.dataset.verb} → ${statusName(to)}`
      }
      rank.querySelector('summary')!.textContent = `${to === item.status ? 'Reorder' : 'Position'}: ${gap + 1} of ${queue(to).length + 1}`
      summary.textContent = resolving && to === 'done' ? 'This also marks the task Done.' :
        filtered ? (to === item.status ? 'Clear filters to reorder.' : `Goes to the end of ${statusName(to)}${matchesStatus({...item,status:to},route.filter.status) ? '' : ' and leaves this filter'}.`) :
        !atDrop && item.alsoIn?.length && to !== item.status ? 'Changes status in all placements.' : ''
    }
    function populatePositions() {
      const targets = queue(draft.to)
      place.innerHTML = targets.map((task, i) => `<option>${i + 1}. Before ${escape(task.title)}</option>`).join('') + `<option>${targets.length + 1}. End</option>`
      place.selectedIndex = draft.gap
    }
    function choose() {
      rank.hidden = !!stale || atDrop || filtered || !queue(draft.to).length
      if (!rank.hidden && rank.open) populatePositions()
      condition.hidden = stale ? !draft.reason : draft.to !== 'waiting' || held
      reason.removeAttribute('aria-invalid')
      error.textContent = ''
      describe()
    }
    choose()
    choices.onchange = event => {
      if (conflict(draft)) return refresh()
      draft.to = (event.target as HTMLInputElement).value as Status
      draft.gap = draft.to === item.status ? original : queue(draft.to).length
      draft.order = order(scope, draft.from, draft.to, draft.gap)
      draft.changed = true
      choose()
    }
    rank.ontoggle = () => {
      draft.expanded = rank.open
      if (rank.open && !rank.hidden) populatePositions()
    }
    place.onchange = () => {
      if (conflict(draft)) return refresh()
      draft.gap = place.selectedIndex
      draft.order = order(scope, draft.from, draft.to, draft.gap)
      draft.changed = true
      describe()
    }
    if (release) {
      // Withdrawal is not a release. Only an explicit receipt, satisfaction or
      // waiver can be combined with a ranked move in the same Undo record.
      release.dataset.followReturn = `move-${item.id}`
      release.addEventListener('click', event => {
        const action = (event.target as Element).closest<HTMLElement>('[data-follow]')?.dataset.follow
        if (action === 'withdraw') {
          pending = undefined
          return
        }
        if (action !== 'receive' && action !== 'satisfy' && action !== 'waive') return
        event.preventDefault()
        if (conflict(draft)) return refresh()
        const before = filtered ? undefined : queue(draft.to)[draft.gap]?.id
        pending = undefined
        if (!moveTask(item.id, draft.to, before, undefined, () => resolveHold(item, action))) {
          pending = draft
          error.textContent = 'Hold not resolved. Check the destination and position.'
        }
      })
      bindFollowUps(release)
    }
    function rememberRange() {
      draft.range = [reason.selectionStart!, reason.selectionEnd!, reason.selectionDirection!]
      draft.left = reason.scrollLeft
    }
    reason.oninput = () => {
      draft.reason = reason.value
      rememberRange()
      reason.removeAttribute('aria-invalid')
      error.textContent = ''
    }
    reason.addEventListener('selectionchange', rememberRange)
    reason.onselect = reason.onblur = rememberRange
    panel.addEventListener('focusin', event => {
      const target = event.target as HTMLElement
      if (target !== capture && target.dataset.focus) draft.focus = target.dataset.focus
    })
    panel.addEventListener('focusout', () => {
      const pane = root.closest('.work-pane')
      if (pane) draft.top = pane.scrollTop
    })
    form.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick = () => close(true)
    form.querySelector('[data-reconsider]')?.addEventListener('click', () => {
      const to = blocked(item, draft.to, filtered) || (locked && draft.to === 'waiting') ? initial : draft.to
      edit(node, { to, gap: to === item.status ? original : queue(to).length })
    })
    form.onsubmit = event => {
      event.preventDefault()
      if (submit.disabled) return
      if (conflict(draft)) return refresh()
      const hold = condition.hidden ? undefined : draft.reason.trim()
      if (!condition.hidden && !hold) {
        error.textContent = 'Name what you need before this can resume.'
        reason.setAttribute('aria-invalid', 'true')
        reason.focus()
        if (atDrop) panel.scrollIntoView({ block: 'nearest' })
        return
      }
      const before = filtered ? undefined : queue(draft.to)[draft.gap]?.id
      // moveTask repaints synchronously. A committed proposal must not reopen.
      pending = undefined
      if (!moveTask(item.id, draft.to, before, hold)) {
        pending = draft
        error.textContent = 'Move not applied. Check the column and position.'
      }
    }

    if (!atDrop) dismiss = anchorPanel(button, panel)
    const { focus, range, left, top } = draft
    const restore = () => {
      const saved = focus && panel.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]:not(:disabled)`)
      const first = stale ? form.querySelector<HTMLButtonElement>('[data-reconsider]')! :
        atDrop && held ? actions[0]! : !condition.hidden ? reason : choices.querySelector<HTMLInputElement>(':checked')!
      const target = saved && saved.getClientRects().length ? saved : first
      if (top !== undefined && resume) root.closest('.work-pane')!.scrollTop = top
      target.focus({ preventScroll: true })
      if (range) reason.setSelectionRange(...range)
      reason.scrollLeft = left
      if (atDrop) {
        panel.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
    }
    if (!resume) restore()
    else queueMicrotask(() => {
      const active = document.activeElement
      if (!panel.isConnected || pending !== draft) return
      if (active === document.body || active === button || panel.contains(active) || active?.matches('[data-focus="page"]')) restore()
    })
  }

  if (pending?.scope === scope) {
    const { item, reason, to } = pending
    const target = cards.get(item.id)
    if (target) edit(target, undefined, true)
    else {
      const why = inScope(item, scope) ? 'Hidden by filters. Clear filters to resume.' : 'The original placement is no longer in this scope.'
      board.insertAdjacentHTML('afterbegin', `<div class="flow-away" role="status">Move <button class="link" data-open="${item.id}" data-focus="board-away-${item.id}">${escape(item.title)}</button> to ${statusName(to)}. ${why}
        ${reason ? `<span>Waiting for: ${escape(reason)}</span>` : ''}
        <button class="subtle" type="button" data-cancel>Cancel move</button></div>`)
      board.querySelector('.flow-away [data-cancel]')!.addEventListener('click', () => close(true))
    }
  }
  board.addEventListener('pointerdown', event => {
    const target = event.target as Element
    if (dismiss && !editor!.contains(target) && !target.closest('[data-move]')) close(false)
  })
  function menu(event: MouseEvent | KeyboardEvent) {
    const element = event.target as Element
    if (event.defaultPrevented || element.closest('.flow-editor')) return
    const lane = element.closest<HTMLElement>('[data-column]')
    if (!lane) return
    if (dismiss) close(false)
    const node = element.closest<HTMLElement>('[data-card]')
    if (node) {
      const task = node.querySelector<HTMLButtonElement>('[data-nav]')!
      const trigger = element.closest<HTMLButtonElement>('button[data-focus]:not([data-move][aria-controls])') ?? task
      taskMenu(trigger, visible.get(node.dataset.card!)!, task.dataset.placement!, event, {run: () => edit(node), label: 'Move on board…'})
      return
    }
    event.preventDefault()
    const trigger = board.querySelector<HTMLButtonElement>('[data-create-in]')!
    if (trigger.popoverTargetElement) return
    const box = optionsAt(trigger, `${statusName(lane.dataset.column as Status)} column`,
      `<div class="item-actions"><button ${create}>New task in ${statusName('ready')}<span>${path}</span></button></div>`, 'bottom-start', event)
    box.querySelector('[data-create-in]')!.addEventListener('click', () => box.hidePopover())
  }
  board.addEventListener('contextmenu', menu)
  board.addEventListener('task-move', event => {
    const element = event.target as Element
    const node = element.closest<HTMLElement>('[data-card]')
    if (!node || element.closest('.flow-editor')) return
    event.preventDefault()
    edit(node)
  })
  board.addEventListener('click', event => {
    const element = event.target as Element
    if (element.closest('[data-board-actions]')) return menu(event)
    const node = element.closest('[data-move]')?.closest<HTMLElement>('[data-card]')
    if (!node) return
    if (editing !== node) edit(node)
    else if (editor?.hasAttribute('data-proposal')) editor.querySelector<HTMLElement>('[data-follow=receive], [data-follow=satisfy], .flow-reason:not([hidden]) input')!.focus()
    else close(false)
  })

  bindDrag<Placement>(board, {
    source: '[data-card]', pan: '.flow-columns',
    ignore: '.flow-editor, form, input, textarea, select, a, [contenteditable], [data-board-actions]',
    label: node => visible.get(node.dataset.card!)!.title,
    locate(node, hit, _x, y) {
      const lane = hit.closest<HTMLElement>('[data-column]')
      if (!lane || !board.contains(lane)) return
      const item = visible.get(node.dataset.card!)!
      const to = lane.dataset.column as Status
      const error = blocked(item, to, filtered)
      if (error) return { target: lane, label: error }

      // All of a card's upper/lower halves and the space around it count.
      // Search centers without moving any rows under the pointer.
      const tasks = columns.get(to)!
      let gap = filtered ? tasks.length : 0
      let end = tasks.length
      while (gap < end) {
        const middle = Math.floor((gap + end) / 2)
        const rect = cards.get(tasks[middle]!.id)!.getBoundingClientRect()
        if (y < rect.top + rect.height / 2) end = middle
        else gap = middle + 1
      }
      if (to === item.status) {
        const original = tasks.indexOf(item)
        if (gap > original) gap--
        if (gap === original) return { target: lane, label: `Current position · ${gap + 1} of ${tasks.length}` }
      }
      return { target: lane, label: preview(item, to, gap), value: { to, gap } }
    },
    drop(node, placement) {
      const item = visible.get(node.dataset.card!)!
      const { to, gap } = placement
      if (editing === node || parked.has(`${scope}:${item.id}`) || (to !== item.status && (to === 'waiting' || item.status === 'done' || item.status === 'waiting'))) {
        edit(node, placement)
        return
      }
      const tasks = columns.get(to)!
      const index = to === item.status && tasks.indexOf(item) < gap ? gap + 1 : gap
      moveTask(item.id, to, tasks[index]?.id)
    },
  })
  board.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented) return
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) return menu(event)
    if (event.key !== 'Escape') return
    if (!(event.target as Element).closest('.flow-editor, .flow-away, [data-move][aria-expanded=true]')) return
    event.preventDefault()
    event.stopPropagation()
    close(true)
  })
}
