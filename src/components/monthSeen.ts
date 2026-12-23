"use client";

import { useSyncExternalStore } from "react";

/** The last finished month this person has said they saw, on this device. */
const keyFor = (userId: string) => `moneyos_month_seen:${userId}`;

export function markMonthSeen(userId: string, month: string) {
  try {
    const seen = localStorage.getItem(keyFor(userId));
    // Looking back at an older month does not bring the reminder of the last one back.
    if (!seen || seen < month) localStorage.setItem(keyFor(userId), month);
  } catch { /* No storage: the reminder ends by itself in a few days. */ }
}

const subscribe = (changed: () => void) => {
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
};

/** True on the server too, so the reminder appears once rather than flashing for someone who dismissed it. */
export function useMonthSeen(userId: string, month: string): boolean {
  return useSyncExternalStore(subscribe, () => {
    try { return (localStorage.getItem(keyFor(userId)) ?? "") >= month; } catch { return false; }
  }, () => true);
}
