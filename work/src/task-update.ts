// A deliberate update to one task, independent of daily Main order, stage,
// project history and private writing. Older notes have no source or priority.
export type Priority = 'high' | 'normal' | 'low';
export type Checkpoint = {
  current: string;
  next: string;
  priority?: Priority;
  at: string;
  source?: 'bearing' | 'roadmap' | 'sample';
};

type Update = Pick<Checkpoint, 'current' | 'next' | 'priority'>;

export function taskUpdate(
  prior: Checkpoint | undefined,
  input: Update,
  source: 'bearing' | 'roadmap',
  now?: Date,
): Checkpoint | undefined {
  const current = input.current.trim();
  const next = input.next.trim();
  const { priority } = input;
  if (!current && !next && !priority) return;
  if (prior && prior.current === current && prior.next === next && prior.priority === priority) return prior;
  return { current, next, priority, at: (now ?? new Date()).toISOString(), source };
}

const localDate = new Intl.DateTimeFormat(undefined, {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
export function updateLabel(point: Checkpoint) {
  return localDate.format(Date.parse(point.at));
}
