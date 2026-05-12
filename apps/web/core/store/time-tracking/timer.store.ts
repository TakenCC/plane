/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 *
 * Singleton timer store for time tracking. The running state is persisted in
 * localStorage so that:
 *   - Navigating between routes never loses the timer.
 *   - A page reload restores the timer at its real elapsed minutes.
 *   - Other tabs of the same user see the same state via the `storage` event.
 *
 * Only one timer can be active at a time per browser. Starting a new timer
 * implicitly stops any other.
 */

import { action, computed, makeObservable, observable, runInAction } from "mobx";

const STORAGE_KEY = "plane:active-timer";

export type TActiveTimer = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  identifier?: string | null;
  /** Wall-clock epoch ms when the timer was started. */
  startedAt: number;
};

export interface ITimerStore {
  active: TActiveTimer | null;
  now: number;
  readonly elapsedMinutes: number;
  readonly isRunning: boolean;
  isRunningFor(issueId: string): boolean;
  start(timer: Omit<TActiveTimer, "startedAt"> & { startedAt?: number }): void;
  stop(): TActiveTimer | null;
  reset(): void;
  hydrate(): void;
}

const readFromStorage = (): TActiveTimer | null => {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TActiveTimer;
    if (!parsed?.workspaceSlug || !parsed?.issueId || typeof parsed.startedAt !== "number") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const writeToStorage = (value: TActiveTimer | null): void => {
  if (typeof window === "undefined") return;
  try {
    if (value == null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* ignore quota / disabled storage */
  }
};

export class TimerStore implements ITimerStore {
  active: TActiveTimer | null = null;
  now: number = Date.now();

  private tickHandle: number | null = null;

  constructor() {
    makeObservable(this, {
      active: observable.ref,
      now: observable,
      elapsedMinutes: computed,
      isRunning: computed,
      start: action,
      stop: action,
      reset: action,
      hydrate: action,
    });

    if (typeof window !== "undefined") {
      this.hydrate();
      window.addEventListener("storage", this.handleStorageEvent);
    }
  }

  get isRunning(): boolean {
    return this.active != null;
  }

  get elapsedMinutes(): number {
    if (!this.active) return 0;
    return Math.max(0, Math.floor((this.now - this.active.startedAt) / 60_000));
  }

  isRunningFor(issueId: string): boolean {
    return this.active?.issueId === issueId;
  }

  hydrate(): void {
    const stored = readFromStorage();
    if (stored) {
      this.active = stored;
      this.startTick();
    } else {
      this.active = null;
      this.stopTick();
    }
  }

  start(timer: Omit<TActiveTimer, "startedAt"> & { startedAt?: number }): void {
    const next: TActiveTimer = {
      ...timer,
      startedAt: timer.startedAt ?? Date.now(),
    };
    this.active = next;
    this.now = Date.now();
    writeToStorage(next);
    this.startTick();
  }

  stop(): TActiveTimer | null {
    const finished = this.active;
    this.active = null;
    writeToStorage(null);
    this.stopTick();
    return finished;
  }

  reset(): void {
    this.active = null;
    writeToStorage(null);
    this.stopTick();
  }

  private startTick(): void {
    if (typeof window === "undefined") return;
    if (this.tickHandle != null) return;
    this.tickHandle = window.setInterval(() => {
      runInAction(() => {
        this.now = Date.now();
      });
    }, 1000);
  }

  private stopTick(): void {
    if (typeof window === "undefined") return;
    if (this.tickHandle == null) return;
    window.clearInterval(this.tickHandle);
    this.tickHandle = null;
  }

  private handleStorageEvent = (event: StorageEvent): void => {
    if (event.key !== STORAGE_KEY) return;
    runInAction(() => {
      this.hydrate();
    });
  };
}
