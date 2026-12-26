import type { Change, Context, Library, Result, Subject } from '../../../common/models/library.ts';

export type Tab = 'today' | 'later' | 'repeats';
export interface PersonalHost {
  readonly data: Library;
  readonly time: Context;
  readonly still: boolean;
  readonly quiet: boolean;
  readonly sample: boolean;
  readonly connected: boolean;
  handleSOC(): void;
  /** Keep the current editor and display a safe error if the write is rejected. */
  commit(change: Change, success: (result: Result) => void): void;
  show(tab?: Tab): void;
  plan(items: Subject[], date: string, start?: number, minutes?: number, back?: () => void): void;
  /** Render a quiet, dismiss-free completion acknowledgement inside Today. */
  celebrate(title: string): void;
  /** Calendar and already booked work are known only for the current day. */
  conflict(date: string, start: number, minutes: number): string | undefined;
}
