export interface Entry {
  day: string;
  project: string;
  since?: number;
  minutes: number | null;
  reason: string;
  confirmed: boolean;
}
export interface Log {
  running: { day: string; t: number; project: string; goal: number } | null;
  entries: Entry[];
}
interface Total {
  minutes: number;
  unreviewed: number;
  unknown: number;
}

export const Effort = (() => {
  function empty(): Log {
    return { running: null, entries: [] };
  }

  function start(log: Log, day: string, t: number, project: string, goal: number) {
    stop(log, day, t, 'switch');
    log.running = { day, t, project, goal };
  }

  function stop(log: Log, day: string, t: number, reason: string) {
    const session = log.running;
    if (!session) return;
    log.running = null;

    const elapsed = t - session.t;
    // Decide uncertainty before rounding or discarding short sessions.
    const uncertain =
      day !== session.day || reason === 'recovered' || elapsed < 0 || elapsed > session.goal + 15;
    const minutes = uncertain ? null : Math.round(elapsed);
    if (minutes === 0) return;
    log.entries.push({
      day: session.day,
      project: session.project,
      since: session.t,
      minutes,
      reason,
      confirmed: false,
    });
  }

  function check(log: Log, index: number, minutes: number | null) {
    const entry = log.entries[index];
    entry.minutes = minutes;
    entry.confirmed = true;
  }

  function total(log: Log, first: string, last: string) {
    const projects = new Map<string, Total>();
    for (const entry of log.entries) {
      if (entry.day < first || entry.day > last) continue;
      let sum = projects.get(entry.project);
      if (!sum) {
        sum = { minutes: 0, unreviewed: 0, unknown: 0 };
        projects.set(entry.project, sum);
      }
      if (!entry.confirmed) sum.unreviewed++;
      else if (entry.minutes === null) sum.unknown++;
      else sum.minutes += entry.minutes;
    }
    return Object.fromEntries(projects);
  }

  function forget(log: Log, index: number) {
    log.entries.splice(index, 1);
  }

  return { empty, start, stop, check, total, forget };
})();
