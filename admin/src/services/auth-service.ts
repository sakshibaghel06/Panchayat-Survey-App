import type { AppRole, DemoUser } from "@/types/models";
import { updateDemoData } from "@/data/demo-store";

export type DemoSignInResult = {
  user: DemoUser;
  notice: "Demo identity selected. This is not production authentication.";
};

export function selectDemoIdentity(role: AppRole): DemoSignInResult {
  let selectedUser: DemoUser | undefined;
  updateDemoData((data) => {
    selectedUser = data.users.find((user) => user.role === role && user.isActive);
    if (!selectedUser) {
      throw new Error("There is no active demo account for this role.");
    }
    return data;
  });

  if (!selectedUser) throw new Error("Could not select the demo identity.");
  return {
    user: selectedUser,
    notice: "Demo identity selected. This is not production authentication.",
  };
}
