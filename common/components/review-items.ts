import type { ReviewCard } from './review-deck.ts';
import type { ReviewAction } from '../priorities/triage.ts';
import type { Change, Errand } from '../models/library.ts';

// Retain the displayed revision, not whatever arrives in a later poll.
export function taskCard(task: Errand, connected = true): ReviewCard {
  const { id, revision, title, project, waiting, waitingSince, triage, checkpoint, due, week, later, done, archived } = task;
  return { id, revision, title, project: project || 'Unfiled', source: connected ? 'Shared library' : 'Upcoming',
    waiting, waitingSince, triage, checkpoint, next: checkpoint?.next, due, week, later, done, archived };
}

export function taskDecision(card: ReviewCard, decision: ReviewAction): Change {
  return { op: 'tasks.review', input: { id: card.id, revision: card.revision!, decision } };
}
