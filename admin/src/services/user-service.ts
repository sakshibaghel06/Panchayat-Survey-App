import { updateDemoData } from "@/data/demo-store";
import type { AppRole, DemoUser } from "@/types/models";

export type UserInput = Pick<DemoUser, "fullName" | "email" | "role" | "panchayatId">;

function createId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function validateInput(input: UserInput): UserInput {
  const cleaned = {
    ...input,
    fullName: input.fullName.trim(),
    email: input.email.trim().toLowerCase(),
  };
  if (cleaned.fullName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned.email)) {
    throw new Error("Enter the user's full name and a valid email address.");
  }
  if (cleaned.role !== "super_admin" && !cleaned.panchayatId) {
    throw new Error("Assign this account to a Panchayat.");
  }
  return cleaned;
}

export function createUser(input: UserInput): DemoUser {
  const cleaned = validateInput(input);
  const user: DemoUser = {
    id: createId(),
    ...cleaned,
    isActive: true,
    lastActiveAt: null,
    accessResetRequestedAt: null,
  };
  updateDemoData((data) => {
    if (data.users.some((item) => item.email.toLowerCase() === cleaned.email)) {
      throw new Error("An account already uses this email address.");
    }
    if (cleaned.panchayatId && !data.panchayats.some((item) => item.id === cleaned.panchayatId)) {
      throw new Error("Select an existing Panchayat.");
    }
    return { ...data, users: [user, ...data.users] };
  });
  return user;
}

export function updateUser(id: string, input: UserInput): void {
  const cleaned = validateInput(input);
  updateDemoData((data) => {
    if (data.users.some((item) => item.id !== id && item.email.toLowerCase() === cleaned.email)) {
      throw new Error("An account already uses this email address.");
    }
    if (cleaned.panchayatId && !data.panchayats.some((item) => item.id === cleaned.panchayatId)) {
      throw new Error("Select an existing Panchayat.");
    }
    if (!data.users.some((item) => item.id === id)) throw new Error("This account could not be found.");
    return {
      ...data,
      users: data.users.map((item) => item.id === id ? { ...item, ...cleaned } : item),
    };
  });
}

export function setUserActive(id: string, active: boolean): void {
  updateDemoData((data) => {
    if (!data.users.some((item) => item.id === id)) throw new Error("This account could not be found.");
    return { ...data, users: data.users.map((item) => item.id === id ? { ...item, isActive: active } : item) };
  });
}

export function requestAccessReset(id: string): void {
  updateDemoData((data) => {
    if (!data.users.some((item) => item.id === id)) throw new Error("This account could not be found.");
    return {
      ...data,
      users: data.users.map((item) => item.id === id
        ? { ...item, accessResetRequestedAt: new Date().toISOString() }
        : item),
    };
  });
}

export function assignUserToPanchayat(id: string, panchayatId: string | null, role: AppRole): void {
  updateDemoData((data) => {
    if (panchayatId && !data.panchayats.some((item) => item.id === panchayatId)) {
      throw new Error("Select an existing Panchayat.");
    }
    if (!data.users.some((item) => item.id === id)) throw new Error("This account could not be found.");
    return {
      ...data,
      users: data.users.map((item) => item.id === id ? { ...item, panchayatId, role } : item),
    };
  });
}
