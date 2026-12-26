import type { Project } from '../desk/workspace.ts';

export interface ProjectTree {
  byId: ReadonlyMap<string, Project>;
  ordered: readonly Project[];
  title(p: Project): string;
  name(p: Project): string;
  label(item: { project?: string; title: string }): string;
  parent(p: Project): Project | undefined;
  children(p: Project): readonly Project[];
  depth(p: Project): number;
  canParent(project: Project, candidate: Project): boolean;
}

// A branch owns its own tasks, time and completion. The tree only answers
// where work belongs. Siblings keep insertion order even when parents move.
export function projectTree(projects: Project[]): ProjectTree {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const parent = (p: Project) => (p.parentId ? byId.get(p.parentId) : undefined);
  const branches = new Map<Project | undefined, Project[]>();
  for (const p of projects) {
    const owner = parent(p);
    const siblings = branches.get(owner);
    if (siblings) siblings.push(p);
    else branches.set(owner, [p]);
  }
  const empty: readonly Project[] = [];
  const children = (p: Project): readonly Project[] => branches.get(p) ?? empty;
  const ordered: Project[] = [];
  const paths = new Map<Project, string>();
  const depths = new Map<Project, number>();
  const used = new Map<string, number>();
  const aliases = new Map<Project, string>();
  // Give duplicate destinations a stable display suffix in insertion order.
  // Project names and the IDs attached to bookings and tasks stay untouched.
  function visit(p: Project, prefix: string, depth: number) {
    ordered.push(p);
    const base = prefix + p.title;
    let path = base;
    let n = used.get(base);
    if (n !== undefined) {
      do path = `${base} (${++n})`; while (used.has(path));
      used.set(base, n);
      aliases.set(p, path.slice(prefix.length));
    }
    used.set(path, 1);
    paths.set(p, path);
    depths.set(p, depth);
    for (const child of children(p)) visit(child, path + ' › ', depth + 1);
  }
  for (const root of branches.get(undefined) ?? empty) visit(root, '', 0);
  const title = (p: Project) => paths.get(p)!;
  const depth = (p: Project) => depths.get(p)!;
  function canParent(project: Project, candidate: Project) {
    for (let node: Project | undefined = candidate; node; node = parent(node)) {
      if (node === project) return false;
    }
    return true;
  }
  function label(item: { project?: string; title: string }) {
    const project = item.project && byId.get(item.project);
    return project ? title(project) : item.title;
  }
  const name = (p: Project) => aliases.get(p) ?? p.title;
  return { byId, ordered, title, name, label, depth, parent, children, canParent };
}
