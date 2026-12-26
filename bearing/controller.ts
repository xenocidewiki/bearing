import type { Workspace } from './desk/workspace.ts';
import type { Library } from '../common/models/library.ts';

export interface Controller {
  readonly state: Workspace;
  readonly library: Library;
  upcoming(): void;
  inspectBlock(id: string): void;
  readonly sample: boolean;
  now: () => number;
  refresh: () => void;
  persist: () => void;
  jump: (projectId: string) => void;
  inbox: () => void;
  capture: () => void;
  handleSOC: () => void;
}
