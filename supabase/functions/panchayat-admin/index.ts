import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function getDefaultApiKey(variableName: string): string | undefined {
  const rawKeys = Deno.env.get(variableName);
  if (!rawKeys) return undefined;
  const keys: unknown = JSON.parse(rawKeys);
  if (typeof keys !== "object" || keys === null || !("default" in keys)) return undefined;
  return typeof keys.default === "string" ? keys.default : undefined;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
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
      .select("role,panchayat_id")
      .eq("id", userData.user.id)
      .single();
    if (profileError || !["super_admin", "admin", "panchayat_admin"].includes(profile?.role || "")) {
      return new Response(JSON.stringify({ error: "Administrative access required" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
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
        return profile.panchayat_id === panchayatId;
      }
      if (profile.role === "admin") {
        const { data: assignment, error: assignmentError } = await service
          .from("admin_panchayat_assignments")
          .select("panchayat_id")
          .eq("profile_id", userData.user.id)
          .eq("panchayat_id", panchayatId)
          .maybeSingle();
        if (assignmentError) throw assignmentError;
        return Boolean(assignment);
      }
      return false;
    }
    async function audit(actionName: string, entityType: string | null, entityId: string | null, metadata: unknown = {}) {
      await service.from("admin_audit_logs").insert({
        actor_id: userData.user.id,
        action: actionName,
        entity_type: entityType,
        entity_id: entityId,
        metadata,
      });
    }
    async function canManageTargetProfile(targetProfile: { role: string; panchayat_id: string | null }) {
      if (targetProfile.role === "super_admin") return profile.role === "super_admin";
      if (targetProfile.role === "admin") return profile.role === "super_admin";
      if (targetProfile.role === "panchayat_admin") {
        if (profile.role === "super_admin") return true;
        if (profile.role === "admin" && targetProfile.panchayat_id) {
          return await getAssignablePanchayat(targetProfile.panchayat_id);
        }
        return false;
      }
      if (targetProfile.role === "panchayat") {
        return targetProfile.panchayat_id
          ? await getAssignablePanchayat(targetProfile.panchayat_id)
          : false;
      }
      return false;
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
          .insert({ id: authData.user.id, role: "panchayat", panchayat_id: panchayat.id });
        if (profileError) throw profileError;
        await audit("create_panchayat", "panchayat", panchayat.id, { name, username });

        return new Response(JSON.stringify({ panchayat }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (error) {
        if (panchayatId) {
          const { error: deletePanchayatError } = await service
            .from("panchayats")
            .delete()
            .eq("id", panchayatId);
          if (deletePanchayatError) console.error("Could not clean up incomplete Panchayat account", deletePanchayatError);
        }
        const { error: deleteUserError } = await service.auth.admin.deleteUser(authData.user.id);
        if (deleteUserError) console.error("Could not clean up incomplete authentication user", deleteUserError);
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
      if (!["super_admin", "admin", "panchayat_admin", "panchayat"].includes(role)) {
        throw new Error("Invalid account role");
      }
      if (role === "super_admin" && profile.role !== "super_admin") {
        throw new Error("Only a Super Admin may create another Super Admin");
      }
      if (role === "admin" && profile.role !== "super_admin") {
        throw new Error("Only a Super Admin may create an Admin");
      }
      if (role === "panchayat_admin" && profile.role !== "super_admin" && profile.role !== "admin") {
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
          });
        if (profileInsertError) throw profileInsertError;

        if (role === "panchayat") {
          const { data: panchayat } = await service
            .from("panchayats")
            .select("auth_user_id")
            .eq("id", panchayatId)
            .maybeSingle();
          if (panchayat && !panchayat.auth_user_id) {
            await service
              .from("panchayats")
              .update({ auth_user_id: authData.user.id })
              .eq("id", panchayatId);
          }
        }

        await audit("create_account", "profile", authData.user.id, { role, panchayat_id: panchayatId || null });
        return new Response(JSON.stringify({ success: true, user_id: authData.user.id }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (error) {
        await service.auth.admin.deleteUser(authData.user.id);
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
        headers: { ...corsHeaders, "Content-Type": "application/json" },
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
      if (accountId === userData.user.id) throw new Error("The current account cannot be disabled through this action");
      if (!(await canManageTargetProfile(targetProfile))) throw new Error("Account is outside the caller's authorized scope");
      const { error: updateError } = await service.auth.admin.updateUserById(accountId, {
        ban_duration: body.is_active ? "none" : "876000h",
      });
      if (updateError) throw updateError;
      await audit("set_account_active", "profile", accountId, { is_active: body.is_active });
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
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
        if (profile.role === "admin" && !(await getAssignablePanchayat(panchayatId))) {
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
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "reset_password") {
      const panchayatId = String(body.panchayat_id || "");
      const password = String(body.password || "");
      if (!panchayatId || password.length < 8) {
        throw new Error("Panchayat ID and an 8-character password are required");
      }
      if (!(await getAssignablePanchayat(panchayatId))) {
        throw new Error("Panchayat is outside the caller's authorized scope");
      }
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
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "update") {
      const panchayatId = String(body.panchayat_id || "");
      const name = String(body.name || "").trim();
      const username = String(body.username || "").trim().toLowerCase();
      if (!panchayatId || name.length < 2 || !/^[a-z0-9._-]{3,100}$/.test(username)) {
        throw new Error("Panchayat ID, name and a valid username are required");
      }
      if (!(await getAssignablePanchayat(panchayatId))) {
        throw new Error("Panchayat is outside the caller's authorized scope");
      }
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
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "set_active") {
      const panchayatId = String(body.panchayat_id || "");
      if (!panchayatId || typeof body.is_active !== "boolean") {
        throw new Error("Panchayat ID and a boolean active status are required");
      }
      if (!(await getAssignablePanchayat(panchayatId))) {
        throw new Error("Panchayat is outside the caller's authorized scope");
      }
      const isActive = body.is_active;
      const { data: panchayat, error } = await service
        .from("panchayats")
        .update({ is_active: isActive })
        .eq("id", panchayatId)
        .select("auth_user_id")
        .single();
      if (error) throw error;
      if (panchayat?.auth_user_id) {
        const { error: authUpdateError } = await service.auth.admin.updateUserById(panchayat.auth_user_id, {
          ban_duration: isActive ? "none" : "876000h",
        });
        if (authUpdateError) {
          const { error: rollbackError } = await service
            .from("panchayats")
            .update({ is_active: !isActive })
            .eq("id", panchayatId);
          if (rollbackError) console.error("Could not roll back Panchayat active status", rollbackError);
          throw authUpdateError;
        }
      }
      await audit("set_panchayat_active", "panchayat", panchayatId, { is_active: isActive });
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    throw new Error("Unknown action");
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
