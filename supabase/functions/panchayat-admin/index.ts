import { createClient } from "npm:@supabase/supabase-js@2";

const corsBaseHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
};

function isLocalDevelopmentOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.origin === origin
      && url.protocol === "http:"
      && ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}

function getCorsSettings(origin: string | null) {
  const allowLocalhost = Deno.env.get("PANCHAYAT_ADMIN_ALLOW_LOCALHOST") === "true";
  const configuredOrigins = (Deno.env.get("PANCHAYAT_ADMIN_ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => {
      try {
        const url = new URL(value);
        return url.origin === value
          && (url.protocol === "https:" || (allowLocalhost && isLocalDevelopmentOrigin(value)));
      } catch {
        return false;
      }
    });
  const allowed = origin === null
    || configuredOrigins.includes(origin)
    || (allowLocalhost && isLocalDevelopmentOrigin(origin));

  return {
    allowed,
    headers: {
      ...corsBaseHeaders,
      ...(origin && allowed ? { "Access-Control-Allow-Origin": origin } : {}),
    },
  };
}

function getDefaultApiKey(variableName: string): string | undefined {
  const rawKeys = Deno.env.get(variableName);
  if (!rawKeys) return undefined;
  const keys: unknown = JSON.parse(rawKeys);
  if (typeof keys !== "object" || keys === null || !("default" in keys)) return undefined;
  return typeof keys.default === "string" ? keys.default : undefined;
}

Deno.serve(async (req) => {
  const cors = getCorsSettings(req.headers.get("Origin"));
  if (!cors.allowed) {
    return new Response(JSON.stringify({ error: "Origin is not allowed" }), {
      status: 403,
      headers: { ...cors.headers, "Content-Type": "application/json" },
    });
  }

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors.headers });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || getDefaultApiKey("SUPABASE_PUBLISHABLE_KEYS");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || getDefaultApiKey("SUPABASE_SECRET_KEYS");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      throw new Error("Supabase server configuration is incomplete");
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Authentication required");

    const caller = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await caller.auth.getUser();
    if (userError || !userData.user) throw new Error("Invalid session");

    const admin = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role,panchayat_id,is_active")
      .eq("id", userData.user.id)
      .single();
    if (
      profileError ||
      profile?.is_active !== true ||
      !["super_admin", "panchayat_admin"].includes(profile?.role || "")
    ) {
      return new Response(JSON.stringify({ error: "Administrative access required" }), {
        status: 403,
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    const service = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json();
    const action = String(body.action || "");
    async function getAssignablePanchayat(panchayatId: string) {
      if (!panchayatId) throw new Error("Panchayat ID is required");
      if (profile.role === "super_admin") return true;
      if (profile.role === "panchayat_admin") {
        if (!profile.panchayat_id || profile.panchayat_id !== panchayatId) return false;
        const { data: panchayat, error: panchayatError } = await service
          .from("panchayats")
          .select("is_active")
          .eq("id", profile.panchayat_id)
          .maybeSingle();
        if (panchayatError) throw panchayatError;
        return panchayat?.is_active === true;
      }
      return false;
    }
    async function authorizePanchayatAccountManagement(panchayatId: string) {
      if (profile.role === "panchayat_admin") {
        throw new Error("Panchayat Administrators may manage Survey Operators only");
      }
      if (!(await getAssignablePanchayat(panchayatId))) {
        throw new Error("Panchayat is outside the caller's authorized scope");
      }
    }
    async function audit(actionName: string, entityType: string | null, entityId: string | null, metadata: unknown = {}) {
      const { error: auditError } = await service.from("admin_audit_logs").insert({
        actor_id: userData.user.id,
        action: actionName,
        entity_type: entityType,
        entity_id: entityId,
        metadata,
      });
      if (auditError) {
        console.error("The administrative action could not be recorded in the audit log", auditError);
        throw new Error("The action could not be fully confirmed because its audit record was not saved.");
      }
    }
    async function cleanupIncompleteAccount(
      accountId: string,
      panchayatId: string | null,
      removePanchayat: boolean,
    ) {
      const failures: { step: string; error: unknown }[] = [];
      if (panchayatId && removePanchayat) {
        const { error } = await service
          .from("panchayats")
          .update({ is_active: false })
          .eq("id", panchayatId);
        if (error) failures.push({ step: "disable_panchayat", error });
      }

      const { error: profileError } = await service
        .from("profiles")
        .update({ is_active: false })
        .eq("id", accountId);
      if (profileError) failures.push({ step: "deactivate_profile", error: profileError });

      const { error: banError } = await service.auth.admin.updateUserById(accountId, {
        ban_duration: "876000h",
      });
      if (banError) failures.push({ step: "ban_auth_user", error: banError });

      if (panchayatId && removePanchayat) {
        const { error } = await service
          .from("panchayats")
          .delete()
          .eq("id", panchayatId);
        if (error) failures.push({ step: "delete_panchayat", error });
      }

      const { error: deleteUserError } = await service.auth.admin.deleteUser(accountId);
      if (deleteUserError) failures.push({ step: "delete_auth_user", error: deleteUserError });
      return failures;
    }
    async function canManageTargetProfile(targetProfile: { role: string; panchayat_id: string | null }) {
      if (targetProfile.role === "super_admin") return profile.role === "super_admin";
      if (targetProfile.role === "admin") return profile.role === "super_admin";
      if (targetProfile.role === "panchayat_admin") {
        return profile.role === "super_admin";
      }
      if (targetProfile.role === "panchayat") {
        return targetProfile.panchayat_id
          ? await getAssignablePanchayat(targetProfile.panchayat_id)
          : false;
      }
      return false;
    }

    if (action === "list_registration_requests") {
      if (profile.role !== "super_admin") {
        throw new Error("Only a Super Admin may review registration requests");
      }
      const page = Number(body.page ?? 1);
      if (!Number.isInteger(page) || page < 1 || page > 10000) {
        throw new Error("A valid registration request page is required");
      }
      const { data: requests, count, error: requestError } = await service
        .from("registration_requests")
        .select("id,full_name,email,phone,requested_panchayat_name,message,created_at", { count: "exact" })
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .range((page - 1) * 50, page * 50 - 1);
      if (requestError) throw requestError;

      return new Response(JSON.stringify({
        requests: requests ?? [],
        page,
        page_size: 50,
        total: count ?? 0,
      }), {
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    if (action === "review_registration_request") {
      if (profile.role !== "super_admin") {
        throw new Error("Only a Super Admin may review registration requests");
      }
      const requestId = String(body.request_id || "");
      const decision = String(body.decision || "");
      const decisionNote = typeof body.decision_note === "string"
        ? body.decision_note.trim()
        : "";
      if (!requestId || !["approve", "reject"].includes(decision)) {
        throw new Error("A registration request and valid decision are required");
      }
      if (decisionNote.length > 1000) {
        throw new Error("Decision notes must be 1000 characters or fewer");
      }

      const { data: request, error: requestError } = await service
        .from("registration_requests")
        .select("id,full_name,email,status")
        .eq("id", requestId)
        .eq("status", "pending")
        .maybeSingle();
      if (requestError) throw requestError;
      if (!request) throw new Error("Registration request was not found or has already been reviewed");

      const role = String(body.role || "");
      const panchayatId = typeof body.panchayat_id === "string" && body.panchayat_id.trim()
        ? body.panchayat_id.trim()
        : null;
      if (decision === "approve") {
        if (!["super_admin", "panchayat_admin", "panchayat"].includes(role)) {
          throw new Error("Select one of the three authorized application roles");
        }
        if (role === "super_admin" && panchayatId !== null) {
          throw new Error("Super Admin accounts cannot be assigned to a Panchayat");
        }
        if (role !== "super_admin") {
          if (!panchayatId) throw new Error("Select an active Panchayat for this account");
          const { data: panchayat, error: panchayatError } = await service
            .from("panchayats")
            .select("id")
            .eq("id", panchayatId)
            .eq("is_active", true)
            .maybeSingle();
          if (panchayatError) throw panchayatError;
          if (!panchayat) throw new Error("Select an active Panchayat for this account");
        }
      }

      const { data: reviewClaimId, error: claimError } = await service.rpc(
        "claim_registration_request",
        { p_request_id: requestId },
      );
      if (claimError) throw claimError;
      if (typeof reviewClaimId !== "string" || !reviewClaimId) {
        throw new Error("The registration request could not be claimed for review");
      }

      if (decision === "reject") {
        const { error: reviewError } = await service.rpc("finalize_registration_request", {
          p_request_id: requestId,
          p_claim_id: reviewClaimId,
          p_reviewer_id: userData.user.id,
          p_account_id: null,
          p_decision: "rejected",
          p_assigned_role: null,
          p_assigned_panchayat_id: null,
          p_decision_note: decisionNote || null,
        });
        if (reviewError) {
          const { error: releaseError } = await service.rpc("release_registration_request_claim", {
            p_request_id: requestId,
            p_claim_id: reviewClaimId,
          });
          if (releaseError) {
            console.error("Could not release the registration review claim after rejection failed", releaseError);
            throw new Error("The rejection was not saved and the request could not be released for retry. Contact a Super Admin.");
          }
          throw reviewError;
        }
        return new Response(JSON.stringify({ success: true, request_id: requestId, decision }), {
          headers: { ...cors.headers, "Content-Type": "application/json" },
        });
      }

      const { data: priorInviteId, error: priorInviteError } = await service.rpc(
        "find_registration_invited_identity",
        { p_request_id: requestId },
      );
      if (priorInviteError) throw priorInviteError;

      let invitedUserId: string;
      let createdInvitedUser = false;
      if (typeof priorInviteId === "string" && priorInviteId) {
        const { data: priorInvite, error: priorInviteLookupError } = await service.auth.admin.getUserById(priorInviteId);
        if (priorInviteLookupError) throw priorInviteLookupError;
        if (
          !priorInvite.user
          || priorInvite.user.email?.toLowerCase() !== request.email.toLowerCase()
          || priorInvite.user.user_metadata?.registration_request_id !== requestId
        ) {
          throw new Error("The earlier registration invitation could not be verified; contact a Super Admin before retrying.");
        }
        invitedUserId = priorInvite.user.id;
      } else {
        const requestOrigin = req.headers.get("Origin");
        const inviteOptions: { data: Record<string, string>; redirectTo?: string } = {
          data: {
            full_name: request.full_name,
            registration_request_id: requestId,
          },
        };
        if (requestOrigin) inviteOptions.redirectTo = `${requestOrigin}/auth/update-password`;
        const { data: inviteData, error: inviteError } = await service.auth.admin.inviteUserByEmail(
          request.email,
          inviteOptions,
        );
        if (inviteError || !inviteData.user) {
          const { error: releaseError } = await service.rpc("release_registration_request_claim", {
            p_request_id: requestId,
            p_claim_id: reviewClaimId,
          });
          if (releaseError) {
            console.error("Could not release the registration review claim after invitation failed", releaseError);
            throw new Error("The invitation failed and the request could not be released for retry. Contact a Super Admin.");
          }
          throw inviteError || new Error("The registration invite could not be created");
        }
        invitedUserId = inviteData.user.id;
        createdInvitedUser = true;
      }

      const { error: reviewError } = await service.rpc("finalize_registration_request", {
        p_request_id: requestId,
        p_claim_id: reviewClaimId,
        p_reviewer_id: userData.user.id,
        p_account_id: invitedUserId,
        p_decision: "approved",
        p_assigned_role: role,
        p_assigned_panchayat_id: panchayatId,
        p_decision_note: decisionNote || null,
      });
      if (reviewError) {
        const { data: renewed, error: renewalError } = await service.rpc(
          "renew_registration_request_claim",
          { p_request_id: requestId, p_claim_id: reviewClaimId },
        );
        if (renewalError || renewed !== true) {
          if (renewalError) {
            console.error("Could not verify ownership of the registration claim after finalization failed", renewalError);
          }
          throw new Error("Approval was not finalized. The invited identity was left untouched because this request's claim is no longer active; a Super Admin must reconcile the Auth identity before retrying.");
        }

        if (createdInvitedUser) {
          const { error: cleanupError } = await service.auth.admin.deleteUser(invitedUserId);
          if (cleanupError) {
            console.error("Could not remove the invited identity after registration approval failed", cleanupError);
            throw new Error("Approval could not be finalized and the invited identity could not be removed. The claim will expire for recovery; a Super Admin must reconcile the Auth identity before retrying.");
          }
        }
        const { error: releaseError } = await service.rpc("release_registration_request_claim", {
          p_request_id: requestId,
          p_claim_id: reviewClaimId,
        });
        if (releaseError) {
          console.error("Could not release the registration review claim after finalization failed", releaseError);
          throw new Error("Approval failed and the request could not be released for retry. Its claim will expire; contact a Super Admin if it remains blocked.");
        }
        throw reviewError;
      }

      return new Response(JSON.stringify({
        success: true,
        request_id: requestId,
        account_id: invitedUserId,
        decision,
      }), {
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    if (action === "list_accounts") {
      const page = Number(body.page ?? 1);
      if (!Number.isInteger(page) || page < 1 || page > 10000) {
        throw new Error("A valid account page is required");
      }

      let accountQuery = service
        .from("profiles")
        .select("id,role,panchayat_id,is_active,created_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range((page - 1) * 50, page * 50 - 1);

      if (profile.role === "panchayat_admin") {
        if (!profile.panchayat_id || !(await getAssignablePanchayat(profile.panchayat_id))) {
          throw new Error("An active assigned Panchayat is required to manage operators");
        }
        accountQuery = accountQuery
          .eq("role", "panchayat")
          .eq("panchayat_id", profile.panchayat_id);
      } else {
        accountQuery = accountQuery.in("role", [
          "super_admin",
          "panchayat_admin",
          "panchayat",
          "admin",
        ]);
      }

      const { data: accounts, count, error: accountError } = await accountQuery;
      if (accountError) throw accountError;

      const listedAccounts: Array<{
        id: string;
        role: string;
        panchayat_id: string | null;
        is_active: boolean;
        created_at: string;
        username: string;
      }> = [];
      const accountRows = accounts ?? [];
      for (let offset = 0; offset < accountRows.length; offset += 10) {
        const batch = await Promise.all(accountRows.slice(offset, offset + 10).map(async (account) => {
          const { data: authData, error: authError } = await service.auth.admin.getUserById(account.id);
          if (authError) throw authError;
          const authUser = authData.user;
          const username = authUser.user_metadata?.username;
          return {
            ...account,
            username: typeof username === "string" && username.trim()
              ? username
              : authUser.email ?? account.id,
          };
        }));
        listedAccounts.push(...batch);
      }

      return new Response(JSON.stringify({
        accounts: listedAccounts,
        page,
        page_size: 50,
        total: count ?? 0,
      }), {
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    if (action === "create") {
      if (profile.role !== "super_admin") {
        throw new Error("Only a Super Admin may create a Panchayat");
      }
      const name = String(body.name || "").trim();
      const username = String(body.username || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (
        name.length < 2 ||
        !/^[a-z0-9._-]{3,100}$/.test(username) ||
        password.length < 8
      ) {
        throw new Error("Name, username and an 8-character password are required");
      }
      const email = `${username}@panchayat.local`;

      const { data: authData, error: createError } =
        await service.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { username },
        });
      if (createError || !authData.user) throw createError || new Error("Could not create auth user");

      let panchayatId: string | null = null;
      try {
        const { data: panchayat, error: panchayatError } = await service
          .from("panchayats")
          .insert({ name, username, auth_user_id: authData.user.id })
          .select()
          .single();
        if (panchayatError) throw panchayatError;
        panchayatId = panchayat.id;

        const { error: profileError } = await service
          .from("profiles")
          .insert({
            id: authData.user.id,
            role: "panchayat",
            panchayat_id: panchayat.id,
            is_active: true,
          });
        if (profileError) throw profileError;
        await audit("create_panchayat", "panchayat", panchayat.id, { name, username });

        return new Response(JSON.stringify({ panchayat }), {
          headers: { ...cors.headers, "Content-Type": "application/json" },
        });
      } catch (error) {
        try {
          const cleanupFailures = await cleanupIncompleteAccount(authData.user.id, panchayatId, true);
          if (cleanupFailures.length) {
            console.error("Incomplete Panchayat account cleanup was not fully successful", cleanupFailures);
          }
        } catch (cleanupError) {
          console.error("Incomplete Panchayat account cleanup could not be completed", cleanupError);
        }
        throw error;
      }
    }

    if (action === "create_account") {
      const role = String(body.role || "");
      const panchayatId = String(body.panchayat_id || "");
      const username = String(body.username || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!/^[a-z0-9._-]{3,100}$/.test(username) || password.length < 8) {
        throw new Error("A valid username and 8-character password are required");
      }
      if (!["super_admin", "panchayat_admin", "panchayat"].includes(role)) {
        throw new Error("Invalid account role");
      }
      if (role === "super_admin" && profile.role !== "super_admin") {
        throw new Error("Only a Super Admin may create another Super Admin");
      }
      if (role === "panchayat_admin" && profile.role !== "super_admin") {
        throw new Error("Panchayat Administrators cannot create other Panchayat Administrators");
      }
      if (role === "panchayat" || role === "panchayat_admin") {
        if (!(await getAssignablePanchayat(panchayatId))) {
          throw new Error("Panchayat is outside the caller's authorized scope");
        }
      }

      const email = `${username}@panchayat.local`;
      const { data: authData, error: createError } =
        await service.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { username, role },
        });
      if (createError || !authData.user) throw createError || new Error("Could not create auth user");

      try {
        const { error: profileInsertError } = await service
          .from("profiles")
          .insert({
            id: authData.user.id,
            role,
            panchayat_id: role === "panchayat" || role === "panchayat_admin" ? panchayatId : null,
            is_active: true,
          });
        if (profileInsertError) throw profileInsertError;

        if (role === "panchayat") {
          const { data: panchayat, error: panchayatError } = await service
            .from("panchayats")
            .select("auth_user_id")
            .eq("id", panchayatId)
            .maybeSingle();
          if (panchayatError) throw panchayatError;
          if (!panchayat) throw new Error("Assigned Panchayat was not found");
          if (panchayat && !panchayat.auth_user_id) {
            const { error: linkError } = await service
              .from("panchayats")
              .update({ auth_user_id: authData.user.id })
              .eq("id", panchayatId);
            if (linkError) throw linkError;
          }
        }

        await audit("create_account", "profile", authData.user.id, { role, panchayat_id: panchayatId || null });
        return new Response(JSON.stringify({ success: true, user_id: authData.user.id }), {
          headers: { ...cors.headers, "Content-Type": "application/json" },
        });
      } catch (error) {
        try {
          const cleanupFailures = await cleanupIncompleteAccount(
            authData.user.id,
            role === "panchayat" ? panchayatId : null,
            false,
          );
          if (cleanupFailures.length) {
            console.error("Incomplete account cleanup was not fully successful", cleanupFailures);
          }
        } catch (cleanupError) {
          console.error("Incomplete account cleanup could not be completed", cleanupError);
        }
        throw error;
      }
    }

    if (action === "reset_account_password") {
      const accountId = String(body.profile_id || "");
      const password = String(body.password || "");
      if (!accountId || password.length < 8) {
        throw new Error("Profile ID and an 8-character password are required");
      }
      const { data: targetProfile, error: targetError } = await service
        .from("profiles")
        .select("role,panchayat_id")
        .eq("id", accountId)
        .single();
      if (targetError || !targetProfile) throw targetError || new Error("Account not found");
      if (accountId === userData.user.id) throw new Error("Use the normal secure password-change flow for the current account");
      if (!(await canManageTargetProfile(targetProfile))) throw new Error("Account is outside the caller's authorized scope");
      const { error: updateError } = await service.auth.admin.updateUserById(accountId, { password });
      if (updateError) throw updateError;
      await audit("reset_account_password", "profile", accountId, {});
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    if (action === "set_account_active") {
      const accountId = String(body.profile_id || "");
      if (!accountId || typeof body.is_active !== "boolean") {
        throw new Error("Profile ID and boolean active status are required");
      }
      const { data: targetProfile, error: targetError } = await service
        .from("profiles")
        .select("role,panchayat_id")
        .eq("id", accountId)
        .single();
      if (targetError || !targetProfile) throw targetError || new Error("Account not found");
      if (accountId === userData.user.id) throw new Error("The current account cannot be changed through this action");
      if (targetProfile.role === "admin" && body.is_active) {
        throw new Error("Legacy administrator accounts cannot be reactivated without a separately reviewed role migration");
      }
      if (!(await canManageTargetProfile(targetProfile))) throw new Error("Account is outside the caller's authorized scope");

      if (body.is_active) {
        const { error: authError } = await service.auth.admin.updateUserById(accountId, {
          ban_duration: "none",
        });
        if (authError) throw authError;

        const { error: profileError } = await service
          .from("profiles")
          .update({ is_active: true })
          .eq("id", accountId)
          .select("id")
          .single();
        if (profileError) throw profileError;
      } else {
        const { error: profileError } = await service
          .from("profiles")
          .update({ is_active: false })
          .eq("id", accountId)
          .select("id")
          .single();
        if (profileError) throw profileError;

        const { error: authError } = await service.auth.admin.updateUserById(accountId, {
          ban_duration: "876000h",
        });
        if (authError) throw authError;
      }

      await audit("set_account_active", "profile", accountId, { is_active: body.is_active });
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    if (action === "assign_admin_panchayats") {
      if (profile.role !== "super_admin") {
        throw new Error("Only Super Admins may assign Admin Panchayats");
      }
      const adminProfileId = String(body.profile_id || "");
      const panchayatIds = Array.isArray(body.panchayat_ids)
        ? body.panchayat_ids.map((value: unknown) => String(value))
        : [];
      if (!adminProfileId) throw new Error("Admin profile ID is required");
      const { data: targetProfile, error: targetError } = await service
        .from("profiles")
        .select("role")
        .eq("id", adminProfileId)
        .single();
      if (targetError || targetProfile?.role !== "admin") {
        throw new Error("Target profile is not an Admin");
      }
      for (const panchayatId of panchayatIds) {
        if (!(await getAssignablePanchayat(panchayatId))) {
          throw new Error("Panchayat is outside the caller's authorized scope");
        }
      }
      await service
        .from("admin_panchayat_assignments")
        .delete()
        .eq("profile_id", adminProfileId);
      if (panchayatIds.length) {
        const { error: insertError } = await service
          .from("admin_panchayat_assignments")
          .insert(panchayatIds.map((panchayatId: string) => ({
            profile_id: adminProfileId,
            panchayat_id: panchayatId,
          })));
        if (insertError) throw insertError;
      }
      await audit("assign_admin_panchayats", "profile", adminProfileId, { panchayat_ids: panchayatIds });
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    if (action === "reset_password") {
      const panchayatId = String(body.panchayat_id || "");
      const password = String(body.password || "");
      if (!panchayatId || password.length < 8) {
        throw new Error("Panchayat ID and an 8-character password are required");
      }
      await authorizePanchayatAccountManagement(panchayatId);
      const { data: panchayat, error } = await service
        .from("panchayats")
        .select("auth_user_id")
        .eq("id", panchayatId)
        .single();
      if (error || !panchayat?.auth_user_id) throw error || new Error("Panchayat not found");

      const { error: updateError } = await service.auth.admin.updateUserById(
        panchayat.auth_user_id,
        { password },
      );
      if (updateError) throw updateError;
      await audit("reset_password", "panchayat", panchayatId, {});
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    if (action === "update") {
      const panchayatId = String(body.panchayat_id || "");
      const name = String(body.name || "").trim();
      const username = String(body.username || "").trim().toLowerCase();
      if (!panchayatId || name.length < 2 || !/^[a-z0-9._-]{3,100}$/.test(username)) {
        throw new Error("Panchayat ID, name and a valid username are required");
      }
      await authorizePanchayatAccountManagement(panchayatId);
      const { data: panchayat, error } = await service
        .from("panchayats")
        .update({ name, username })
        .eq("id", panchayatId)
        .select()
        .single();
      if (error) throw error;
      if (panchayat?.auth_user_id) {
        const { error: authError } = await service.auth.admin.updateUserById(panchayat.auth_user_id, {
          email: `${username}@panchayat.local`,
          user_metadata: { username },
        });
        if (authError) throw authError;
      }
      await audit("update_panchayat", "panchayat", panchayatId, { name, username });
      return new Response(JSON.stringify({ panchayat }), {
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    if (action === "set_active") {
      const panchayatId = String(body.panchayat_id || "");
      if (!panchayatId || typeof body.is_active !== "boolean") {
        throw new Error("Panchayat ID and a boolean active status are required");
      }
      await authorizePanchayatAccountManagement(panchayatId);
      const isActive = body.is_active;
      // This organization-wide switch must not change any profile's individual activity flag.
      const { data: panchayat, error: panchayatError } = await service
        .from("panchayats")
        .select("auth_user_id")
        .eq("id", panchayatId)
        .single();
      if (panchayatError) throw panchayatError;

      if (isActive) {
        if (panchayat.auth_user_id) {
          const { data: linkedProfile, error: linkedProfileError } = await service
            .from("profiles")
            .select("is_active")
            .eq("id", panchayat.auth_user_id)
            .maybeSingle();
          if (linkedProfileError) throw linkedProfileError;
          if (!linkedProfile) throw new Error("Linked Panchayat profile was not found");

          if (linkedProfile.is_active) {
            const { error: authUpdateError } = await service.auth.admin.updateUserById(panchayat.auth_user_id, {
              ban_duration: "none",
            });
            if (authUpdateError) throw authUpdateError;
          }
        }

        const { error: panchayatUpdateError } = await service
          .from("panchayats")
          .update({ is_active: true })
          .eq("id", panchayatId)
          .select("id")
          .single();
        if (panchayatUpdateError) throw panchayatUpdateError;
      } else {
        const { error: panchayatUpdateError } = await service
          .from("panchayats")
          .update({ is_active: false })
          .eq("id", panchayatId)
          .select("id")
          .single();
        if (panchayatUpdateError) throw panchayatUpdateError;

        if (panchayat.auth_user_id) {
          const { error: authUpdateError } = await service.auth.admin.updateUserById(panchayat.auth_user_id, {
            ban_duration: "876000h",
          });
          if (authUpdateError) {
            console.error("Panchayat remains inactive because its linked Auth account could not be banned", authUpdateError);
            throw authUpdateError;
          }
        }
      }
      await audit("set_panchayat_active", "panchayat", panchayatId, { is_active: isActive });
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    throw new Error("Unknown action");
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }),
      { status: 400, headers: { ...cors.headers, "Content-Type": "application/json" } },
    );
  }
});
