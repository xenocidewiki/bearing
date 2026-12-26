import { Effort, type Log } from '../focus/effort.ts';
import { Itinerary, type Plan, type Item, type Meeting, type Block } from '../planning/itinerary.ts';
import { resetRound, rhythm, type Rhythm } from '../focus/pomodoro.ts';
import { dailyWorld, type WorldName } from '../worlds/catalog.ts';
import type { Envelope } from '../../common/models/record.ts';
import type { Library } from '../../common/models/library.ts';
import { blockPrefix } from '../planning/personal/schedule.ts';
import type { Duty } from '../interruptions/duty.ts';
import type { DutyKeys } from '../interruptions/duty-keys.ts';
import type { Handoff } from './handoff.ts';
import type { Checkpoint } from '../../common/models/task-update.ts';
import type { Triage } from '../../common/priorities/triage.ts';

// The archive owns the original object, not a snapshot of the day or its bookings.
export interface Archived<T> {
  item: T;
  archived: string;
  position: number;
}

export interface Step {
  /** Stable through renames, reordering, moving to another project and reopening. */
  id: string;
  /** An inbox item filed here, independent of any project-level source. */
  trace?: Trace;
  /** Today's main work, ordered independently of its project and calendar. */
  rank?: number;
  /** The latest task update, independent of today's rank and the project's daily notes. */
  checkpoint?: Checkpoint;
  /** Private reminder. It is neither a hold nor evidence that anyone was contacted. */
  followUp?: { kind: 'contact' | 'check'; detail: string; since?: string };
  /** Hold just this step, including overnight. Other steps remain available. */
  waiting?: string;
  waitingSince?: string;
  triage?: Triage;
  label: string;
  action: string;
  finish: string;
  hint: string;
  starter?: 'active' | 'done';
  text: string;
  selection: [number, number, ('forward' | 'backward' | 'none')?];
  scroll: number;
  done?: string;
}
export interface Project {
  id: string;
  /** Organization only. Completing a project never completes its children. */
  parentId?: string;
  title: string;
  aim: string;
  steps: Step[];
  archivedSteps?: Archived<Step>[];
  current: number;
  /** All visible steps are done. Finishing the work is a separate decision. */
  awaitingNext?: true;
  handoffs?: Record<string, Handoff & { earlier?: string }>;
  trace?: Trace;
}
export interface Trace {
  due?: string;
  description?: string;
  via?: string;
  link?: string;
  received?: string;
  estimateMinutes?: number;
  remote?: Envelope;
}
export interface Capture {
  id: string;
  text: string;
  origin?: string;
  shelf: 'inbox' | 'later' | 'archive';
  trace?: Trace;
  project?: string;
}
export interface Reflection {
  good: string;
  hard: string;
  next: string;
}
export interface Workspace {
  personal?: Library;
  day: string;
  projects: Project[];
  archivedProjects?: Archived<Project>[];
  active: string;
  history: string[];
  inbox: Capture[];
  plan: Plan;
  log: Log;
  pace: number;
  timer: Rhythm;
  hidden: boolean;
  still: boolean;
  noKeys: boolean;
  world: WorldName;
  fixedWorld?: WorldName;
  quiet?: boolean;
  noBlockerScenes?: boolean;
  noTea?: boolean;
  dutyKeys?: DutyKeys;
  onQueue?: boolean;
  covered?: boolean;
  duty?: Duty;
  regroup?: true;
  savePoint?: { project: string; step: string; at: number; day: string };
  reflections?: Record<string, Reflection>;
  endingSeen?: true;
  closed?: boolean;
}

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function clock(t: number): string {
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
}
export function minutes(value: string): number {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
}
export function step(label: string, action: string, finish = '', hint = ''): Step {
  return { id: crypto.randomUUID(), label, action, finish, hint, text: '', selection: [0, 0], scroll: 0 };
}

// Stages are editable examples. A project can just as well start with a single unknown.
type Template = 'writing' | 'review' | 'help' | 'explore' | 'model';
const starters: Record<Template, () => Step[]> = {
  writing: () => [
    step(
      'List two options',
      'List two ways to do it.',
      'Choose approaches the team would actually consider.',
      'Name just one approach.',
    ),
    step(
      'Explain the cost',
      'Explain the cost of your preferred option.',
      'What do we gain, and what do we give up?',
      'Name one downside in a few words.',
    ),
    step(
      'Ask for sign-off',
      'Ask the reviewer for a decision.',
      'Send the recommendation and the question they need to answer.',
      'Name the person who can decide.',
    ),
  ],
  review: () => [
    step(
      'Check intent',
      'Describe what should change.',
      'Describe the effect a caller should notice.',
      'Finish this line: “After this change, the caller can…”',
    ),
    step(
      'Check the diff',
      'Check the main change.',
      'Does the changed behavior match the stated intent?',
      'Find the part that actually changes the result. Leave one observation.',
    ),
    step(
      'Send feedback',
      'Send useful feedback.',
      'Check remaining coverage and distinguish blockers from suggestions.',
      'Draft one question you would ask the author in person.',
    ),
  ],
  help: () => [
    step(
      'Find the blocker',
      'Find out what’s blocked.',
      'What can’t they do, and when does it matter?',
      'Write a one-line clarification, not a solution.',
    ),
    step(
      'Reply or hand off',
      'Make the handoff clear.',
      'Give them an answer or an owner and a next check-in.',
      'Write: “The next person to ask is ___ because ___.”',
    ),
  ],
  explore: () => [
    step(
      'Name the unknown',
      'Name the missing piece.',
      'What would you need to know to move forward?',
      'Finish “I could decide this if I knew ___.”',
    ),
    step(
      'Test an assumption',
      'Get one piece of evidence.',
      'Try the smallest check that could change your mind.',
      'Who could disprove your assumption? Draft a question for them.',
    ),
    step(
      'Decide what’s next',
      'Decide what to do with the result.',
      'Keep, change or drop the next move based on what you learned.',
      'Complete “I thought ___, but now ___.”',
    ),
  ],
  model: () => [
    step(
      'List threats',
      'List what could go wrong in the agreed scope.',
      'Check the scope with the people who know the system.',
      'Name one part of the agreed scope the model still needs to cover.',
    ),
    step(
      'Explain how',
      'Explain how it could happen.',
      'Connect the modeled threats to conditions and consequences.',
      'In the approved model, finish “This could happen if ___.” A missing assumption is useful too.',
    ),
    step(
      'Agree on responses',
      'Agree on the response.',
      'Bring the team together on severity, mitigations and what remains open.',
      'Draft the decision the team needs to make. A proposal isn’t agreement.',
    ),
    step(
      'Assign and deliver',
      'Turn decisions into work.',
      'Separate our tools and alerts from other teams’ work. Agree owners and follow through.',
      'Draft a handoff that says what needs to exist and who can confirm it.',
    ),
    step(
      'Check safeguards',
      'Check what actually shipped.',
      'Review the evidence and outstanding risks with the team.',
      'Name what would show that the agreed response works.',
    ),
  ],
};
export type { Template };
export const templates: Record<Template, string> = {
  writing: 'Write a design',
  review: 'Review code',
  help: 'Help someone',
  explore: 'Figure something out',
  model: 'Threat modeling',
};

export function newProject(title: string, template?: Template, first?: string): Project {
  const steps = template ? starters[template]() : [step('', first || title)];
  if (template && first) Object.assign(steps[0], { label: '', action: first, finish: '', hint: '' });
  return { id: crypto.randomUUID(), title, aim: '', steps, current: 0 };
}
export function fresh(day: string, project: Project, start: number, end: number): Workspace {
  return {
    day,
    projects: [project],
    active: project.id,
    history: [],
    inbox: [],
    plan: { start, end, pad: 5, items: closing(end) },
    log: Effort.empty(),
    pace: 25,
    hidden: false,
    still: false,
    timer: rhythm(),
    world: dailyWorld(day),
    noKeys: false,
  };
}
function closing(end: number): Item[] {
  return [{ id: 'close', kind: 'close', title: 'Wrap up', start: end - 10, end }];
}
export function nextDay(state: Workspace, day: string) {
  Effort.stop(state.log, day, 0, 'recovered');
  state.day = day;
  delete state.savePoint;
  for (const p of state.projects) for (const step of p.steps) delete step.rank;
  delete state.endingSeen;
  state.world = state.fixedWorld ?? dailyWorld(day);
  state.plan.items = closing(state.plan.end);
  resetRound(state);
  state.timer.rounds = 0;
  state.onQueue = false;
  state.covered = false;
  state.closed = false;
}
export const sampleMeetings: readonly Meeting[] = [
  { id: 'meet', kind: 'meeting', start: 600, end: 620, title: 'Team sync' },
  { id: 'afternoon', kind: 'meeting', start: 840, end: 870, title: 'Design review' },
];

export function sample(day: string): Workspace {
  const brief = newProject('Rollout brief', 'writing');
  brief.aim = 'A rollout plan the team can sign off';
  brief.handoffs = {
    [day]: { now: 'Leaning toward stages', next: 'A reviewable trade-off' },
  };
  brief.steps[0].action = 'List two ways to roll out the release.';
  brief.steps[0].text = 'Release all at once, or roll out in stages.';
  brief.steps[0].done = day;
  brief.steps[1].action = 'Explain the cost of a staged rollout.';
  brief.steps[1].finish = 'Finish one line: “We’ll roll out in stages because ___, even though ___.”';
  brief.steps[1].hint = 'Name one thing that takes longer in stages.';
  brief.steps[2].action = 'Ask the team to approve the rollout.';
  brief.steps[2].finish = 'Send the brief with one question: “Can we start with the first group?”';
  brief.steps[2].hint = 'Open the team’s review thread.';
  brief.current = 1;
  const review = newProject('Code review', 'review');
  review.aim = 'An actionable review for the author';
  const help = newProject('Help requests', 'help');
  help.aim = 'A colleague can carry on';
  const security = newProject('Infrastructure model', 'model');
  security.aim = 'Agreed safeguards delivered and checked';
  security.handoffs = {
    [day]: {
      now: 'Threats listed, most scenarios still missing',
      next: 'Match the open questions to the scenarios they change',
    },
  };
  security.current = 1;
  security.steps[0].done = day;
  brief.steps[0].rank = 1;
  security.steps[0].rank = 2;
  brief.steps[1].rank = 3;
  review.steps[0].rank = 4;
  const state = fresh(day, brief, 540, 1020);
  state.projects.push(review, help, security);
  state.plan.items.push(
    {
      id: 'write',
      kind: 'work',
      flexible: true,
      start: 555,
      end: 595,
      title: brief.title,
      project: brief.id,
    },
    {
      id: 'review',
      kind: 'work',
      flexible: true,
      start: 625,
      end: 650,
      title: review.title,
      project: review.id,
    },
    { id: 'walk', kind: 'break', start: 650, end: 665, title: 'Walk' },
    { id: 'help', kind: 'work', flexible: true, start: 665, end: 690, title: help.title, project: help.id },
    { id: 'lunch', kind: 'break', start: 750, end: 795, title: 'Lunch' },
  );
  state.inbox = [
    {
      id: 'ask',
      shelf: 'inbox',
      text: 'Review Jo’s handover notes before lunch',
      trace: {
        via: 'Team inbox / OPS-317',
        description:
          'Check the escalation steps and flag anything missing before Jo hands over the shift. Reply in the handover thread.',
        estimateMinutes: 20,
      },
    },
    {
      id: 'idea',
      shelf: 'inbox',
      text: 'Build a tiny rollout simulator',
      origin: brief.id,
      trace: {
        via: 'Personal idea',
        description:
          'Sketch how a bad release moves through the first two cohorts. Would it actually change our decision?',
      },
    },
  ];
  return state;
}

export function changeProject(state: Workspace, id: string, t: number) {
  if (id === state.active) return;
  Effort.stop(state.log, state.day, t, 'switch');
  state.history = state.history.filter((p) => p !== id && p !== state.active);
  state.history.unshift(state.active);
  state.active = id;
  resetRound(state);
  state.closed = false;
}

export function boundary(blocks: Block[], t: number): { until: number; label: string; detail: string } {
  const active = blocks.find((b) => b.start <= t && b.end > t);
  if (!active) {
    const first = blocks[0];
    return {
      until: t,
      label: 'Outside work hours',
      detail: t < first.start ? `Start at ${clock(first.start)}` : 'The day is yours.',
    };
  }
  const free = active.ids[0]?.startsWith(blockPrefix) ? t : Itinerary.room(blocks, t);
  const upcoming = blocks.find((b) => b.start >= active.end && b.kind === 'work');
  const until = Math.min(free, upcoming?.start ?? free);
  if (until === t) {
    const next = blocks.find((b) => b.start === active.end);
    return {
      until,
      label: active.title,
      detail: `Until ${clock(active.end)}${next?.kind === 'meeting' ? ' · ' + next.title : ''}`,
    };
  }
  const stop = blocks.find((b) => b.start === until);
  const fixed = stop?.kind === 'pad' ? blocks.find((b) => b.start === stop.end) : stop;
  const margin = stop?.kind === 'pad' ? `${stop.end - stop.start} min to switch · ` : '';
  const detail = fixed ? `${margin}${fixed.title} at ${clock(fixed.start)}` : `Finish by ${clock(until)}`;
  return {
    until,
    label: `${Math.ceil(until - t)} min ${active.kind === 'work' ? 'to focus' : 'open'}`,
    detail,
  };
}

// Keep original requested times intact for reversible previews.
export function revise(plan: Plan, updated: Item | undefined, id: string): Plan {
  const items = plan.items.filter((item) => item.id !== id);
  if (updated) items.push(updated);
  return { ...plan, items };
}
