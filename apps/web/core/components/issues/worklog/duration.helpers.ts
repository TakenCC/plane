/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 *
 * Shared helpers for time-tracking duration values stored as integer minutes.
 */

export const minutesToHoursString = (minutes: number | null | undefined): string => {
  if (minutes == null) return "";
  return (minutes / 60).toFixed(2).replace(/\.?0+$/, "");
};

export const hoursStringToMinutes = (raw: string): number | null => {
  if (raw == null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 60);
};

export const formatMinutes = (minutes: number | null | undefined): string => {
  if (minutes == null || minutes <= 0) return "0m";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
};

export const formatMinutesCompact = (minutes: number | null | undefined): string => {
  if (minutes == null || minutes <= 0) return "—";
  return formatMinutes(minutes);
};
