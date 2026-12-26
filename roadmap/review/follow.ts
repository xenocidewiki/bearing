import {sample,restored} from '../prototype/data.ts';
import { printerSource } from '../inbox/inbox.ts';
import { selection, type Selection } from '../prototype/session.ts';
import {escape, focusAfter, go, notify, ownerName, people, planned, prerequisites, prerequisiteWarning, refresh, replyRecords, taskContext, work} from '../prototype/model.ts';
import type {Work} from '../facts.ts';

const { questions, asks } = sample;
const today = '2027-04-08';
const checks = new Map<string, string>();
const dates = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateLabel = (date: string) => dates.format(new Date(date + 'T00:00:00Z'));
let skip = false;
type AskDraft = { person: string; asked: string; check?: string; linkHold: boolean };
type HoldDraft = AskDraft & { condition: string; text: string; open: 'detail' | 'follow' | ''; caret?: Selection };
const holdDrafts = new Map<string, HoldDraft>();
let asking = '';
const newAsk = (): AskDraft => ({ person: '', asked: today, linkHold: false });
let questionAsk = newAsk();
let adding = false;
let question = '';
let subject = '';
let search = '';
let answering = '';
const drafts = new Map<string, string>();
const answerCarets = new Map<string, Selection>();
type Request = typeof asks[number];
export const answers: { request: Request; text: string }[] = restored?.answers ?? [];
const endOfWeek = '2027-04-11';
const byCheck = (a: Request, b: Request) => a.check.localeCompare(b.check);

function taskLink(id: string, key: string) {
  const item = work.find(w => w.id === id)!;
  return `<button class="link follow-task" data-nav data-open="${id}" data-focus="follow-${key}" title="${escape(taskContext(item))}">${escape(item.title)}${item.status==='done'?'<span class="text-done"> · Done</span>':''}</button>`;
}

function thirdWorkingDay(date: string) {
  const check = new Date(date + 'T00:00:00Z');
  for (let n = 0; n < 3;) {
    check.setUTCDate(check.getUTCDate() + 1);
    if (![0, 6].includes(check.getUTCDay())) n++;
  }
  return check.toISOString().slice(0, 10);
}

export function activeRequest(id: string) {
  return asks.find(a => a.taskId === id && a.required);
}

function unclaimedHold(taskId:string) {
  const item=work.find(t=>t.id===taskId);
  return item?.status==='waiting' && !activeRequest(taskId) ? item.blocker : undefined;
}

function checkLabel(a: Request) {
  const who = a.follower === 'me' ? 'Check' : `${escape(ownerName(a.follower))} checks`;
  const when = a.check === today ? ' today ·' : '';
  return `<span class="${a.check <= today ? 'text-waiting' : 'text-quiet'}">${who}${when} <time datetime="${a.check}">${dateLabel(a.check)}</time>${a.check < today ? ' · overdue' : ''}</span>`;
}

function requestRow(a: Request, inDetail = false) {
  const changed = checks.has(a.id);
  const hold = !a.required && !drafts.has(a.id) && unclaimedHold(a.taskId);
  const name = escape(ownerName(a.person));
  const savedCheck = `<span><span class="check-draft">Saved: </span>${checkLabel(a)}</span>`;
  const rescheduleForm = `<form data-reschedule>
    <label><span>Next check<span class="check-draft text-waiting"> · Unsaved</span></span><input type="date" min="${a.asked}" max="2027-12-31" value="${checks.get(a.id) ?? a.check}" required data-next-check data-focus="${inDetail ? 'check' : 'next-check'}-${a.id}"></label>
    <button class="subtle" data-set-check data-focus="set-check-${a.id}" ${changed ? '' : 'disabled'}>Set check</button>
    ${a.id === 'sample' && a.check !== '2027-04-09' ? '<button type="button" class="text-accent" data-follow="friday" data-focus="follow-friday">Use Fri 9 Apr</button>' : ''}
  </form>`;
  const withdraw = `<button class="text-quiet" data-follow="withdraw" data-focus="withdraw-${a.id}">${a.required ? 'Withdraw · keep blocked' : 'Withdraw · keep question'}</button>`;
  const receive = `<button class="subtle" data-follow="receive" data-focus="received-${a.id}">${a.required ? (a.id === 'sample' ? 'Sample received' : 'Requirement met') : drafts.has(a.id) ? 'Resume answer…' : 'Answer received…'}</button>`;
  return `<div class="follow-line" data-request="${a.id}" data-reveal ${changed ? 'data-check-draft' : ''}>
    ${inDetail ? `<div class="follow-party">
      <details data-fold="request-${a.id}"><summary title="Show request text">Asked <strong>${name}</strong> · ${dateLabel(a.asked)}</summary>
        <p>${escape(a.text)}</p>
      </details>
      ${savedCheck}
    </div>${rescheduleForm}` : `<div class="follow-party"><strong>${name}</strong>${savedCheck}</div>
    <div class="follow-subject">${escape(a.text)}</div>
    <div class="follow-about">
      <span>${a.required ? 'Blocks' : 'Advice for'} ${taskLink(a.taskId, a.id)}</span>
      <span class="text-dim">Asked ${dateLabel(a.asked)}</span>
    </div>`}
    ${answering === a.id ? `<form class="grid gap-2 pt-2" data-answer>
      <label>Answer from ${name}<input name="answer" required maxlength="500" pattern=".*\\S.*" autocomplete="off" data-focus="answer-${a.id}" value="${escape(drafts.get(a.id) ?? '')}"></label>
      <div class="follow-actions"><button class="primary">Save answer</button><button type="button" class="text-quiet" data-follow="cancel-answer">Cancel</button></div>
    </form>` : ''}
    <div class="follow-actions">
      ${answering === a.id ? '' : receive}
      ${hold && answering !== a.id ? `<button type="button" class="text-accent" data-follow="link" data-focus="link-${a.id}">Link to hold: ${escape(hold)}</button>` : ''}
      ${inDetail ? withdraw : `<details class="follow-manage" data-fold="manage-${a.id}" ${changed ? 'open' : ''}>
        <summary data-focus="check-${a.id}" aria-label="Manage request to ${name}: ${escape(a.text)}" title="${answering === a.id ? 'Change the check date' : 'Change the check date or withdraw this request'}">Manage request<span class="check-draft text-waiting"> · Unsaved check</span></summary>
        <div class="flex flex-wrap items-end gap-x-4 gap-y-2 pt-2">${rescheduleForm}${answering === a.id ? '' : withdraw}</div>
      </details>`}
    </div>
  </div>`;
}

export function holdControls(item: Work) {
  const req = activeRequest(item.id);
  if (req) return requestRow(req, true);
  if (item.status !== 'waiting') return '';
  return `<div class="follow-actions" data-condition="${item.id}"><button class="subtle" data-follow="satisfy" data-focus="satisfy-${item.id}">Requirement met</button><button class="subtle" data-follow="waive" data-focus="waive-${item.id}">No longer required</button></div>`;
}

function suggestedCheck(id: string, asked: string) {
  if (!asked) return '';
  const due = work.find(item => item.id === id)?.due;
  const next = thirdWorkingDay(asked);
  return due && due < next ? (due < asked ? asked : due) : next;
}

function requestForm(taskId: string, draft: AskDraft | HoldDraft) {
  const direct = 'condition' in draft;
  const hold = !direct && unclaimedHold(taskId);
  const key = direct ? `record-${taskId}` : 'ask';
  return `<form data-ask="${taskId}" ${direct ? 'data-record' : ''}>
    ${direct ? `<p>Record a request you already made. Nothing will be sent.</p>` : ''}
    <label>Who did you ask?<select name="person" required autocomplete="off" data-focus="${key}-person">
      <option value="">Choose recipient</option>
      ${people.filter(p => p.id !== 'me').map(p => `<option ${draft.person === p.id ? 'selected' : ''} value="${p.id}">${escape(p.name)}</option>`).join('')}
    </select></label>
    ${direct ? `<label class="follow-request-text">What did you ask for?<input name="request" required pattern=".*\\S.*" autocomplete="off" data-focus="${key}-text" value="${escape(draft.text)}"></label>` : ''}
    <label>Asked on<input name="asked" data-focus="${key}-date" type="date" required value="${draft.asked}" min="2027-01-01" max="${today}"></label>
    <label>Check again<input name="check" data-focus="${key}-check" type="date" required value="${draft.check ?? suggestedCheck(taskId, draft.asked)}" min="${draft.asked}" max="2027-12-31"></label>
    ${direct ? `<p>Links to this hold: <strong>${escape(draft.condition)}</strong></p>` :
      hold ? `<label class="follow-link-hold"><input type="checkbox" name="linkHold" data-focus="ask-link" ${draft.linkHold ? 'checked' : ''}>This request is for the hold: ${escape(hold)}</label>` : ''}
    <div class="follow-actions"><button class="primary" data-save-ask data-focus="${key}-save" ${draft.person ? '' : 'disabled'}>Record request</button><button type="button" class="subtle" data-follow="cancel-ask" data-focus="${key}-cancel">Cancel</button></div>
  </form>`;
}

// Board placement uses the same release actions, but is only about moving the card.
function offerRequests(root: HTMLElement) {
  for (const actions of root.querySelectorAll<HTMLElement>('.follow [data-condition], .task-requirement [data-condition]')) {
    const id = actions.dataset.condition!;
    const draft = holdDrafts.get(id);
    if (draft && draft.condition !== unclaimedHold(id)) holdDrafts.delete(id);
    else if (draft?.open === (actions.closest('.follow') ? 'follow' : 'detail')) {
      actions.className = 'follow-line';
      actions.innerHTML = requestForm(id, draft);
      continue;
    }
    actions.insertAdjacentHTML('afterbegin', `<button class="subtle" data-follow="record" data-focus="record-${id}">${holdDrafts.has(id) ? 'Resume request' : 'Record request'}</button>`);
  }
}

function questionRow(q: typeof questions[number]) {
  return `<div class="follow-line" data-question="${q.id}" data-reveal ${asking === q.id ? `tabindex="-1" data-focus="ask-${q.id}"` : ''}>
    <div class="text-[14px] font-medium">${escape(q.text)}</div>
    ${taskLink(q.taskId, q.id)}
    ${asking === q.id ? requestForm(q.taskId, questionAsk) : `<div class="follow-actions"><button class="text-accent" data-follow="ask" data-focus="ask-${q.id}">I asked…</button><button class="text-quiet" data-follow="retire" data-focus="retire-${q.id}">Resolve question</button></div>`}
  </div>`;
}

function subjects() {
  const terms = search.trim().toLowerCase().split(/\s+/);
  return work.map(item => {
    const path = taskContext(item);
    const name = `${item.title} ${path}`.toLowerCase();
    if (!terms.every(part => name.includes(part))) return '';
    return `<label><input type="radio" name="subject" value="${item.id}" data-focus="subject-${item.id}" required ${subject === item.id ? 'checked' : ''}>
      <span>${escape(item.title)}<span>${escape(path)}</span></span></label>`;
  }).join('') || '<p>No matching tasks</p>';
}

function addQuestion() {
  if (!adding) return `<button class="subtle text-[13px]" data-follow="new" data-focus="new-question">${question || subject ? 'Resume question' : 'Add question'}</button>`;
  return `<form class="follow-add" data-new-question>
    <label>Question<input name="question" value="${escape(question)}" data-focus="question-text" placeholder="What do you need to know?" required pattern=".*\\S.*" maxlength="280"></label>
    <label>About which task?<input name="search" value="${escape(search)}" data-focus="question-search" autocomplete="off" placeholder="Find by title or path"></label>
    <div class="follow-choices" role="radiogroup" aria-label="Task for this question" data-pan="question-tasks">${subjects()}</div>
    <div class="follow-actions"><button class="primary" data-save-question ${subject ? '' : 'disabled'}>Save question</button><button type="button" class="text-quiet" data-follow="cancel-new">Cancel</button></div>
  </form>`;
}

function replyName(source: string) {
  return source === 'printer' ? printerSource.requester : source;
}

export function recordReply(source: string, replied: boolean, focus = 'follow-replies') {
  const reply = replyRecords.find(r => r.source === source)!;
  reply.resolution = replied ? 'Replied elsewhere' : 'No reply needed';
  const message = replied ? 'Reply recorded. No message sent by Roadmap.' : 'Reply no longer needed.';
  notify(`${replyName(source)} · ${message}`, () => {
    delete reply.resolution;
    focusAfter('reply-' + source);
  });
  focusAfter(focus);
}

function replyRow(r: typeof replyRecords[number]) {
  const key = escape(r.source);
  const person = escape(replyName(r.source));
  return `<div class="follow-line" data-reply="${key}" data-focus="reply-${key}" tabindex="-1" role="group" aria-label="Reply owed to ${person}">
    <div class="follow-party"><strong>${person}</strong>${r.source === 'printer' ? `<span class="text-waiting">${escape(printerSource.timingQuote)}</span>` : ''}</div>
    <div class="follow-subject">${escape(r.text)}</div>
    ${r.source === 'printer' ? `<button class="follow-task" data-nav data-thread data-focus="reply-source-${key}">Printer security conversation</button>` : ''}
    <div class="follow-actions" role="group" aria-label="Record reply status">
      <button class="subtle" data-follow="reply" data-focus="replied-${key}" title="Record a reply sent elsewhere">I replied</button>
      <button class="subtle" data-follow="release" data-focus="release-${key}">No reply needed</button>
    </div>
  </div>`;
}

export function repliesSection() {
  const replies = replyRecords.filter(r => !r.resolution);
  return `<section class="wk-replies">
    <div class="follow-head"><h2 tabindex="-1" data-focus="follow-replies">Replies I owe <span>${replies.length}</span></h2></div>
    ${replies.map(replyRow).join('') || '<p class="follow-empty">No outstanding replies.</p>'}
  </section>`;
}

export function weekFollowUps() {
  const thisWeek = asks.filter(a => a.check <= endOfWeek).sort(byCheck);
  const later = asks.length - thisWeek.length;
  return `<section class="wk-chases">
    <div class="follow-head"><h2>Waiting on others</h2><button class="text-[13px] text-accent" data-global="followups">All follow-ups</button></div>
    ${thisWeek.map(a => {
      const task = work.find(w => w.id === a.taskId)!;
      return `<button class="follow-line w-full text-left" data-nav data-focus="week-check-${a.id}" data-conversation="check-${escape(a.id)}">
        <span class="follow-party"><strong>${escape(ownerName(a.person))}</strong>${checkLabel(a)}</span>
        <span class="follow-open">${escape(a.text)}</span>
        <span class="text-[13px] text-dim">${a.required ? 'Blocks' : 'Advice for'} ${escape(task.title)}${task.status==='done'?' · Done':''}</span>
      </button>`;
    }).join('') || '<p class="follow-empty">No checks this week.</p>'}
    <div class="flex flex-wrap gap-x-4 text-[13px] text-accent">
      ${later ? `<button data-global="followups">${later} later</button>` : ''}
      ${questions.length ? `<button data-conversation="follow-questions">Questions to ask · ${questions.length}</button>` : ''}
    </div>
  </section>`;
}

export function taskExchanges(item: Work) {
  const open = asks.filter(a => a.taskId === item.id && !a.required);
  const related = questions.filter(q => q.taskId === item.id);
  const received = answers.filter(a => a.request.taskId === item.id);
  return `<section class="task-exchanges grid min-w-0 gap-2">
    ${open.map(a => `<button class="grid gap-1" data-conversation="check-${a.id}">
      <span class="follow-party"><strong>${escape(ownerName(a.person))}</strong>${checkLabel(a)}</span>
      <span class="follow-open">${escape(a.text)}</span></button>`).join('')}
    ${related.map(q => `<button data-conversation="ask-${q.id}"><span class="mr-2 text-[13px] text-dim">To ask</span><span class="follow-open">${escape(q.text)}</span></button>`).join('')}
    ${received.map(({request, text}) => `<div class="grid gap-1">
      <p class="text-[13px] text-quiet">${escape(request.text)}</p>
      <p><strong>${escape(ownerName(request.person))}:</strong> ${escape(text)}</p></div>`).join('')}
    <button class="justify-self-start text-[13px] text-accent" data-question-about="${item.id}" data-focus="ask-about">${question || subject ? 'Resume open question' : 'Add a question'}</button>
  </section>`;
}

export function renderFollowUps(root: HTMLElement) {
  const held = work.filter(t => t.status === 'waiting' && !activeRequest(t.id));
  if (subject && !work.some(t => t.id === subject)) subject = '';
  const due = asks.filter(a => a.check <= endOfWeek).length;
  const later = asks.length - due;
  root.innerHTML = `<div class="follow grid pb-7" data-focus="followups" tabindex="-1">
    <div class="follow-contacts grid min-w-0 content-start gap-5">
      ${repliesSection()}
      <section>
        <div class="follow-head">
          <h2 data-focus="follow-waiting" tabindex="-1">Waiting on others <span>${asks.length}</span></h2>
          ${asks.length ? `<span class="text-[13px] text-quiet">${due || 'No checks'} this week${later ? ` · ${later} later` : ''}</span>` : ''}
        </div>
        ${[...asks].sort(byCheck).map(a => requestRow(a)).join('') || '<p class="follow-empty">No open requests.</p>'}
      </section>
      ${held.length ? `<details class="follow-log" data-fold="held" ${held.length <= 3 || held.some(t => holdDrafts.get(t.id)?.open === 'follow') ? 'open' : ''}><summary data-focus="follow-held">On hold without a request · ${held.length}</summary>
        ${held.map(t => `<div class="follow-line">${taskLink(t.id, 'hold-' + t.id)}<div class="warn">${escape(t.blocker!)}</div>${holdControls(t)}</div>`).join('')}
      </details>` : ''}
      ${answers.length ? `<details class="follow-log" data-fold="answers"><summary>Answers · ${answers.length}</summary>${answers.map(({request: a, text}) => `<div class="follow-line">
        <div class="text-[13px] text-quiet">${escape(a.text)}</div>
        <div><strong>${escape(ownerName(a.person))}:</strong> ${escape(text)}</div>${taskLink(a.taskId, a.id)}</div>`).join('')}</details>` : ''}
    </div>
    <aside class="min-w-0 self-start">
      <div class="follow-head"><h2 data-focus="follow-questions" tabindex="-1">Questions to ask <span>${questions.length}</span></h2>${adding ? '' : addQuestion()}</div>
      ${adding ? addQuestion() : ''}
      <div class="follow-agenda flex flex-wrap items-center justify-between gap-x-3 py-1.5 text-[13px] text-quiet">
        <span>${skip ? 'Check-in skipped' : 'Next check-in'}</span>
        <button class="text-accent" data-follow="skip" data-focus="skip-check">${skip ? 'Restore check-in' : 'Skip this check-in'}</button>
      </div>
      ${questions.map(questionRow).join('') || '<p class="follow-empty">No open questions.</p>'}
    </aside>
  </div>`;
  bindFollowUps(root);
}

function remove<T>(items: T[], entry: T) {
  const index = items.indexOf(entry);
  items.splice(index, 1);
  return () => { items.splice(index, 0, entry); };
}

// Board may apply an explicit lane/rank after release; the same Undo must
// reinstate the blocker, request and check date, not just the old lane.
export function resolveHold(item: Work, action: 'receive' | 'satisfy' | 'waive'): () => void {
  const held = { status: item.status, prior: item.prior, blocker: item.blocker };
  const draft = holdDrafts.get(item.id);
  holdDrafts.delete(item.id);
  const request = action === 'receive' ? activeRequest(item.id)! : undefined;
  const restoreRequest = request && remove(asks, request);
  const pendingCheck = request && checks.get(request.id);
  if (request) checks.delete(request.id);
  item.status = prerequisites.prevents(item,item.prior!) ? 'ready' : item.prior!;
  delete item.prior;
  delete item.blocker;
  return () => {
    Object.assign(item, held);
    if (draft) holdDrafts.set(item.id, draft);
    restoreRequest?.();
    if (request && pendingCheck !== undefined) checks.set(request.id, pendingCheck);
  };
}

function release(item: Work, action: 'receive' | 'satisfy' | 'waive') {
  const sampleReceived = action === 'receive' && activeRequest(item.id)?.id === 'sample';
  const undo = resolveHold(item, action);
  const reason = prerequisites.blocked(item.id) ? `Hold cleared. ${prerequisiteWarning(item)}` :
    sampleReceived ? 'Sample received. Verification is ready.' :
    `${action === 'waive' ? 'Requirement waived' : 'Requirement met'}. ${item.title} can resume.`;
  notify(`${reason} ${planned(item.id) ? 'Already in your weekly plan.' : 'Open to plan it.'}`, undo, item.id);
}

function syncCheckDraft(id: string, value?: string) {
  const saved = asks.find(a => a.id === id)!.check;
  const date = value ?? saved;
  const changed = date !== saved;
  if (changed) checks.set(id, date);
  else checks.delete(id);

  // The inspector can open and close without redrawing the underlying row.
  // Never rewrite the field being typed into: that resets its active date segment.
  for (const row of document.querySelectorAll(`.follow-line[data-request="${CSS.escape(id)}"]`)) {
    const input = row.querySelector<HTMLInputElement>('[data-next-check]')!;
    if (input.value !== date) input.value = date;
    row.toggleAttribute('data-check-draft', changed);
    row.querySelector<HTMLButtonElement>('[data-set-check]')!.disabled = !changed;
  }
}

function reschedule(ask: typeof asks[number], date: string) {
  const old = ask.check;
  ask.check = date;
  checks.delete(ask.id);
  focusAfter('check-' + ask.id);
  notify(`Check with ${ownerName(ask.person)} on ${dateLabel(date)}. Still waiting.`, () => {
    ask.check = old;
    checks.delete(ask.id);
    focusAfter('check-' + ask.id);
  });
  refresh();
}

function resetQuestion() {
  question = subject = search = '';
  adding = false;
}

export function bindFollowUps(root: HTMLElement) {
  offerRequests(root);
  root.addEventListener('input', event => {
    const input = event.target as HTMLInputElement;
    const form = input.form;
    if (!form) return;
    if (form.matches('[data-new-question]')) {
      if (input.name === 'question') question = input.value;
      if (input.name === 'subject') subject = input.value;
      if (input.name === 'search') {
        search = input.value;
        const list = form.querySelector<HTMLElement>('.follow-choices')!;
        list.innerHTML = subjects();
        if (!list.querySelector(':checked')) subject = '';
      }
      form.querySelector<HTMLButtonElement>('[data-save-question]')!.disabled = !subject;
    } else if (form.matches('[data-answer]')) {
      drafts.set(form.closest<HTMLElement>('[data-request]')!.dataset.request!, input.value);
    } else if (form.matches('[data-ask]')) {
      const taskId = form.dataset.ask!;
      const direct = form.hasAttribute('data-record') && holdDrafts.get(taskId);
      const draft = direct || questionAsk;
      if (input.name === 'person') {
        draft.person = input.value;
        form.querySelector<HTMLButtonElement>('[data-save-ask]')!.disabled = !draft.person;
      }
      if (input.name === 'request' && direct) direct.text = input.value;
      if (input.name === 'linkHold') draft.linkHold = input.checked;
      if (input.name === 'check') draft.check = input.value;
      if (input.name === 'asked') {
        draft.asked = input.value;
        const check = form.querySelector<HTMLInputElement>('[name=check]')!;
        check.min = draft.asked;
        if (input.validity.valid && draft.check === undefined) check.value = suggestedCheck(taskId, draft.asked);
      }
    } else if (form.matches('[data-reschedule]')) {
      const id = form.closest<HTMLElement>('[data-request]')!.dataset.request!;
      syncCheckDraft(id, input.value);
    }
  });
  root.addEventListener('submit', event => {
    const form = event.target as HTMLFormElement;
    if (form.matches('[data-reschedule]')) {
      // A native date field can dispatch change after each typed digit.
      event.preventDefault();
      const a = asks.find(x => x.id === form.closest<HTMLElement>('[data-request]')!.dataset.request)!;
      return reschedule(a, form.querySelector('input')!.value);
    }
    if (form.matches('[data-answer]')) {
      event.preventDefault();
      const request = asks.find(a => a.id === answering)!;
      const draft = drafts.get(request.id)!;
      const caret = selection(form.querySelector('input'));
      const answer = {request, text: draft.trim()};
      const restore = remove(asks, request);
      const pending = checks.get(request.id);
      answers.push(answer);
      drafts.delete(request.id);
      checks.delete(request.id);
      answering = '';
      const waiting = work.find(t => t.id === request.taskId)?.status === 'waiting';
      notify(waiting ? 'Answer saved. Task still waiting — open it to confirm the requirement is met.' : 'Answer saved on the task.', () => {
        remove(answers, answer);
        restore();
        drafts.set(request.id,draft);
        if (caret) answerCarets.set(request.id,caret);
        if (pending !== undefined) checks.set(request.id, pending);
        focusAfter('received-' + request.id);
      }, request.taskId);
      focusAfter('follow-waiting');
    } else if (form.matches('[data-new-question]')) {
      event.preventDefault();
      if (!subject || !question.trim()) return;
      const q = { id: crypto.randomUUID(), taskId: subject, text: question.trim() };
      questions.push(q);
      resetQuestion();
      notify('Question saved. No request sent.', () => { remove(questions, q); focusAfter('new-question'); });
      focusAfter('ask-' + q.id);
    } else if (form.matches('[data-ask]')) {
      event.preventDefault();
      const taskId = form.dataset.ask!;
      const direct = form.hasAttribute('data-record');
      const q = direct ? undefined : questions.find(x => x.id === asking)!;
      const holdDraft = holdDrafts.get(taskId);
      const {person, asked} = direct ? holdDraft! : questionAsk;
      const text = q ? q.text : holdDraft!.text.trim();
      const required = direct || !!form.querySelector('[name=linkHold]:checked');
      const a = { id: crypto.randomUUID(), taskId, text, person, follower: 'me', asked, check: form.querySelector<HTMLInputElement>('[name=check]')!.value, required };
      const restore = q && remove(questions, q);
      if (q) asking = '';
      if (required) holdDrafts.delete(taskId);
      asks.push(a);
      notify(`${a.required?'Blocking request recorded':'Request recorded'} privately. Check ${dateLabel(a.check)}.`, () => {
        remove(asks, a);
        checks.delete(a.id);
        restore?.();
        if (required && holdDraft) holdDrafts.set(taskId, holdDraft);
        focusAfter(q ? 'ask-' + q.id : `record-${taskId}-person`);
      });
      focusAfter('check-' + a.id);
    } else return;
    refresh();
  });
  root.addEventListener('click', event => {
    if (event.defaultPrevented) return;
    const about = (event.target as Element).closest<HTMLElement>('[data-question-about]');
    if (about) {
      if (!question && !subject) {
        subject = about.dataset.questionAbout!;
        search = work.find(t => t.id === subject)!.title;
      }
      adding = true;
      focusAfter('question-text');
      go('followups', '');
      return;
    }
    const b = (event.target as Element).closest<HTMLButtonElement>('[data-follow]');
    if (!b) return;
    const action = b.dataset.follow;
    const req = asks.find(x => x.id === b.closest<HTMLElement>('[data-request]')?.dataset.request);
    const q = questions.find(x => x.id === b.closest<HTMLElement>('[data-question]')?.dataset.question);
    if (action === 'skip') {
      skip = !skip;
      notify(skip ? 'Check-in skipped. Your questions are still here.' : 'Check-in restored.', () => { skip = !skip; });
      focusAfter('skip-check');
    } else if (action === 'new' || action === 'cancel-new') {
      if (action === 'new') adding = true;
      else resetQuestion();
      focusAfter(adding ? 'question-text' : 'new-question');
    } else if (action === 'record') {
      const taskId = b.closest<HTMLElement>('[data-condition]')!.dataset.condition!;
      const condition = unclaimedHold(taskId)!;
      const draft: HoldDraft = holdDrafts.get(taskId) ?? { condition, text: condition, person: '', asked: today, linkHold: true, open: '' };
      draft.open = b.closest('.follow') ? 'follow' : 'detail';
      holdDrafts.set(taskId, draft);
      focusAfter(`record-${taskId}-${draft.caret ? 'text' : 'person'}`, draft.caret);
      draft.caret = undefined;
    } else if (!q && action === 'cancel-ask') {
      const taskId = b.form!.dataset.ask!;
      holdDrafts.delete(taskId);
      focusAfter('record-' + taskId);
    } else if (q && (action === 'ask' || action === 'cancel-ask')) {
      asking = action === 'ask' ? q.id : '';
      questionAsk = newAsk();
      focusAfter(asking ? 'ask-person' : `ask-${q.id}`);
    } else if (q && action === 'retire') {
      notify('Question resolved.', remove(questions, q));
      focusAfter('follow-questions');
    } else if (action === 'reply' || action === 'release') {
      const source = b.closest<HTMLElement>('[data-reply]')!.dataset.reply!;
      recordReply(source, action === 'reply');
    } else if (req) {
      if (action === 'friday') {
        const input = b.closest('form')!.querySelector('input')!;
        input.value = '2027-04-09';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
        return;
      }
      if (action === 'cancel-answer' || (action === 'receive' && !req.required)) {
        answering = action === 'receive' ? req.id : '';
        if (!answering) drafts.delete(req.id);
        focusAfter((answering ? 'answer-' : 'received-') + req.id,answerCarets.get(req.id));
        answerCarets.delete(req.id);
        return refresh();
      }
      if (action === 'link') {
        const draft = holdDrafts.get(req.taskId);
        holdDrafts.delete(req.taskId);
        req.required = true;
        notify('Linked to the hold. The task is still waiting.', () => {
          req.required=false;
          if (draft) holdDrafts.set(req.taskId, draft);
          focusAfter('link-'+req.id);
        });
        focusAfter('check-'+req.id);
        return refresh();
      }
      const received = action === 'receive';
      const task = work.find(t => t.id === req.taskId)!;
      if (received) {
        release(task, 'receive');
      } else {
        const restore = remove(asks, req);
        const reopened = req.required ? undefined : { id: req.id, taskId: req.taskId, text: req.text };
        if (reopened) questions.push(reopened);
        const pending = checks.get(req.id);
        checks.delete(req.id);
        const original = task.blocker;
        const sample = req.id === 'sample';
        if (sample) task.blocker = 'A sample rollout event is still required.';
        const message = sample ? 'Ask withdrawn. Verification still needs the sample.' :
          req.required ? 'Request withdrawn. The task is still on hold.' : 'Request withdrawn. Returned to Questions to ask.';
        notify(message, () => {
          if (reopened) {
            remove(questions, reopened);
            if (asking===reopened.id) asking='';
          }
          restore();
          if (pending !== undefined) checks.set(req.id, pending);
          if (req.required) task.blocker = original;
        });
      }
      const destination=received?'follow-waiting':req.required?'follow-held':'ask-'+req.id;
      focusAfter(b.closest('.follow') ? destination : root.dataset.followReturn ?? 'page');
    } else if (action === 'satisfy' || action === 'waive') {
      const task = work.find(t => t.id === b.closest<HTMLElement>('[data-condition]')!.dataset.condition)!;
      release(task, action);
      focusAfter(b.closest('.follow') ? 'followups' : root.dataset.followReturn ?? 'page');
    } else return;
    refresh();
  });
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
    const form = (event.target as Element).closest<HTMLFormElement>('[data-new-question], [data-ask], [data-answer], [data-reschedule]');
    if (!form) return;
    if (form.matches('[data-reschedule]')) {
      const id = form.closest<HTMLElement>('[data-request]')!.dataset.request!;
      if (!checks.has(id)) return;
      syncCheckDraft(id);
      form.querySelector('input')!.focus();
    } else {
      if (form.matches('[data-answer]')) {
        const range = selection(form.querySelector('input'));
        if (range && drafts.has(answering)) answerCarets.set(answering, range);
        focusAfter('received-' + answering);
        answering = '';
      } else if (form.matches('[data-new-question]')) {
        adding = false;
        focusAfter('new-question');
      } else if (form.matches('[data-record]')) {
        const taskId = form.dataset.ask!;
        const draft = holdDrafts.get(taskId)!;
        draft.open = '';
        draft.caret = selection(form.querySelector('[name=request]'));
        focusAfter('record-' + taskId);
      } else {
        focusAfter(`ask-${asking}`);
        asking = '';
      }
      refresh();
    }
    event.preventDefault();
    event.stopPropagation();
  });
}
