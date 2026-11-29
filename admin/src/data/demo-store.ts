"use client";

import { useSyncExternalStore } from "react";
import { createDemoSeed } from "@/data/demo-seed";
import type { DemoData } from "@/types/models";

const STORAGE_KEY = "panchayat-survey-demo-v1";

export type DemoSnapshot = {
  data: DemoData;
  hydrated: boolean;
  loadError: string | null;
};

const serverSnapshot: DemoSnapshot = {
  data: createDemoSeed(),
  hydrated: false,
  loadError: null,
};

let snapshot = serverSnapshot;
const listeners = new Set<() => void>();

function publish(nextSnapshot: DemoSnapshot): void {
  snapshot = nextSnapshot;
  listeners.forEach((listener) => listener());
}

function isDemoData(value: unknown): value is DemoData {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Partial<DemoData>;
  return Array.isArray(data.panchayats)
    && Array.isArray(data.users)
    && Array.isArray(data.questions)
    && Array.isArray(data.surveys);
}

export function subscribeToDemoStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getDemoSnapshot(): DemoSnapshot {
  return snapshot;
}

export function hydrateDemoStore(): void {
  if (typeof window === "undefined" || snapshot.hydrated) return;

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed: unknown = JSON.parse(stored);
      if (!isDemoData(parsed)) throw new Error("The saved demo data has an unexpected shape.");
      publish({ data: parsed, hydrated: true, loadError: null });
      return;
    }
    publish({ ...snapshot, hydrated: true });
  } catch (error) {
    console.error("Could not load browser-local demo data:", error);
    publish({
      ...snapshot,
      hydrated: true,
      loadError: "Saved demo data could not be read. You can continue with fresh sample data or reset the demo.",
    });
  }
}

export function updateDemoData(updater: (current: DemoData) => DemoData): DemoData {
  const nextData = updater(snapshot.data);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextData));
    } catch (error) {
      console.error("Could not persist the demo data:", error);
      throw new Error("The change was not saved. Check browser storage space and privacy settings.");
    }
  }
  publish({ data: nextData, hydrated: true, loadError: null });
  return nextData;
}

export function resetDemoStore(): void {
  const freshData = createDemoSeed();
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      console.error("Could not reset browser-local demo data:", error);
      throw new Error("Demo data could not be reset because browser storage is unavailable.");
    }
  }
  publish({ data: freshData, hydrated: true, loadError: null });
}

export function useDemoSnapshot(): DemoSnapshot {
  return useSyncExternalStore(subscribeToDemoStore, getDemoSnapshot, () => serverSnapshot);
}
