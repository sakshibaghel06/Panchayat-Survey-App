import { updateDemoData } from "@/data/demo-store";
import type { Panchayat } from "@/types/models";

export type PanchayatInput = Pick<Panchayat, "name" | "district" | "block">;

function createId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `panchayat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function cleanInput(input: PanchayatInput): PanchayatInput {
  const cleaned = {
    name: input.name.trim(),
    district: input.district.trim(),
    block: input.block.trim(),
  };
  if (cleaned.name.length < 2 || !cleaned.district || !cleaned.block) {
    throw new Error("Enter a Panchayat name, district, and block.");
  }
  return cleaned;
}

export function createPanchayat(input: PanchayatInput, operatorIds: string[] = []): Panchayat {
  const cleaned = cleanInput(input);
  const assigned = new Set(operatorIds);
  const panchayat: Panchayat = {
    id: createId(),
    ...cleaned,
    code: `DEMO-${Date.now().toString().slice(-6)}`,
    status: "active",
    createdAt: new Date().toISOString(),
  };
  updateDemoData((data) => {
    if (data.panchayats.some((item) => item.name.toLowerCase() === cleaned.name.toLowerCase())) {
      throw new Error("A Panchayat with this name already exists.");
    }
    if (data.users.some((user) => assigned.has(user.id) && user.role !== "survey_operator")) {
      throw new Error("Only survey operator accounts can be assigned here.");
    }
    return {
      ...data,
      panchayats: [panchayat, ...data.panchayats],
      users: data.users.map((user) => assigned.has(user.id) ? { ...user, panchayatId: panchayat.id } : user),
    };
  });
  return panchayat;
}

export function updatePanchayat(
  id: string,
  input: PanchayatInput,
  operatorIds: string[],
): void {
  const cleaned = cleanInput(input);
  updateDemoData((data) => {
    if (data.panchayats.some((item) => item.id !== id && item.name.toLowerCase() === cleaned.name.toLowerCase())) {
      throw new Error("A Panchayat with this name already exists.");
    }
    if (!data.panchayats.some((item) => item.id === id)) {
      throw new Error("This Panchayat could not be found.");
    }
    const assigned = new Set(operatorIds);
    const panchayats = data.panchayats.map((item) => item.id === id ? { ...item, ...cleaned } : item);
    const users = data.users.map((user) => user.role === "survey_operator" && (
      user.panchayatId === id || assigned.has(user.id)
    )
      ? { ...user, panchayatId: assigned.has(user.id) ? id : null }
      : user);
    return { ...data, panchayats, users };
  });
}

export function setPanchayatActive(id: string, active: boolean): void {
  updateDemoData((data) => {
    if (!data.panchayats.some((item) => item.id === id)) {
      throw new Error("This Panchayat could not be found.");
    }
    return {
      ...data,
      panchayats: data.panchayats.map((item) => item.id === id
        ? { ...item, status: active ? "active" : "inactive" }
        : item),
    };
  });
}
