import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const typescript = require("typescript");

async function loadTypeScriptModule(relativePath) {
  const filename = fileURLToPath(new URL(relativePath, import.meta.url));
  const source = readFileSync(filename, "utf8");
  const { outputText } = typescript.transpileModule(source, {
    compilerOptions: {
      module: typescript.ModuleKind.ESNext,
      target: typescript.ScriptTarget.ES2020,
    },
  });
  const encoded = Buffer.from(outputText).toString("base64");
  return import(`data:text/javascript;base64,${encoded}`);
}

const { mapDatabaseRole } = await loadTypeScriptModule("../src/lib/application-roles.ts");
const { getReportDateBounds, getReportRange, REPORT_PAGE_SIZE } = await loadTypeScriptModule("../src/lib/report-query.ts");
const { getSupabaseConfigurationError } = await loadTypeScriptModule("../src/lib/supabase-config.ts");

test("report pages produce fixed, zero-based inclusive ranges", () => {
  assert.deepEqual(getReportRange(0), { from: 0, to: REPORT_PAGE_SIZE - 1 });
  assert.deepEqual(getReportRange(2), { from: REPORT_PAGE_SIZE * 2, to: REPORT_PAGE_SIZE * 3 - 1 });
  assert.deepEqual(getReportRange(-2), { from: 0, to: REPORT_PAGE_SIZE - 1 });
});

test("date filters use an inclusive start and exclusive day after the end", () => {
  assert.deepEqual(getReportDateBounds("2024-02-29", "2024-03-01"), {
    from: "2024-02-29T00:00:00.000Z",
    toExclusive: "2024-03-02T00:00:00.000Z",
  });
});

test("survey, map, and audio reports request bounded, scoped date-filtered pages", async () => {
  for (const component of ["live-admin-surveys.tsx", "live-admin-map.tsx", "live-admin-recordings.tsx"]) {
    const source = await readFile(new URL(`../src/components/${component}`, import.meta.url), "utf8");
    assert.match(source, /\.range\(from, to\)/);
    assert.match(source, /\.eq\("panchayat_id", panchayatId\)/);
    assert.match(source, /\.gte\("finished_at", dateBounds\.from\)/);
    assert.match(source, /\.lt\("finished_at", dateBounds\.toExclusive\)/);
  }
});

test("invalid and reversed dates are rejected rather than widening a report", () => {
  assert.throws(() => getReportDateBounds("2025-02-30", ""), RangeError);
  assert.throws(() => getReportDateBounds("2025-04-02", "2025-04-01"), RangeError);
});

test("only the three current application roles are accepted for routing", () => {
  assert.equal(mapDatabaseRole("super_admin"), "super_admin");
  assert.equal(mapDatabaseRole("panchayat_admin"), "panchayat_admin");
  assert.equal(mapDatabaseRole("panchayat"), "survey_operator");
  assert.equal(mapDatabaseRole("admin"), null);
});

test("Supabase configuration accepts public keys and rejects malformed URLs and secret keys", () => {
  assert.equal(
    getSupabaseConfigurationError(
      "https://project-ref.supabase.co",
      "sb_publishable_public-key",
      undefined,
    ),
    null,
  );
  assert.equal(
    getSupabaseConfigurationError(
      "http://localhost:54321",
      undefined,
      "sb_publishable_public-key",
    ),
    null,
  );
  assert.match(
    getSupabaseConfigurationError("project-ref.supabase.co", "sb_publishable_public-key", undefined) ?? "",
    /absolute HTTPS URL/,
  );
  assert.match(
    getSupabaseConfigurationError("https://project-ref.supabase.co", "sb_secret_private-key", undefined) ?? "",
    /public Supabase publishable or anon key/,
  );
  const anonJwt = `header.${Buffer.from(JSON.stringify({ role: "anon" })).toString("base64url")}.signature`;
  const serviceRoleJwt = `header.${Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url")}.signature`;
  assert.equal(
    getSupabaseConfigurationError("https://project-ref.supabase.co", undefined, anonJwt),
    null,
  );
  assert.match(
    getSupabaseConfigurationError("https://project-ref.supabase.co", undefined, serviceRoleJwt) ?? "",
    /public Supabase publishable or anon key/,
  );
});

test("login preserves an Auth session when post-login identity verification is temporarily unavailable", async () => {
  const login = await readFile(new URL("../src/components/production-login.tsx", import.meta.url), "utf8");
  assert.match(login, /sessionEstablished && !\(caught instanceof ProductionIdentityUnavailableError\)/);
  assert.match(login, /Invalid username or password/);
  assert.match(login, /authentication service is temporarily unavailable/i);
});

test("registration claims expire, can be renewed only while owned, and stale claims cannot finalize", async () => {
  const migration = await readFile(new URL("../../supabase/migrations/20261203177000_registration_claim_leases.sql", import.meta.url), "utf8");
  assert.match(migration, /review_claimed_at\s*<=\s*clock_timestamp\(\)\s*-\s*interval '15 minutes'/i);
  assert.match(migration, /review_claim_id\s*=\s*p_claim_id\s+and review_claimed_at\s*>\s*clock_timestamp\(\)\s*-\s*interval '15 minutes'/i);
  assert.match(migration, /review_claim_id\s*=\s*p_claim_id\s+and review_claimed_at\s*>\s*clock_timestamp\(\)\s*-\s*interval '15 minutes'[\s\S]*?return found/i);
  assert.match(migration, /auth_user\.raw_user_meta_data\s*->>\s*'registration_request_id'/i);
  assert.match(migration, /not exists\s*\([\s\S]*?public\.profiles as profile[\s\S]*?profile\.id = auth_user\.id/i);
});

test("registration audit remains attached to transactional review decisions", async () => {
  const migration = await readFile(new URL("../../supabase/migrations/20261203174000_registration_request_audit.sql", import.meta.url), "utf8");
  assert.match(migration, /create trigger registration_request_audit_after_review[\s\S]*?after update of status on public\.registration_requests/i);
  assert.match(migration, /old\.status = 'pending' and new\.status in \('approved', 'rejected'\)/i);
  assert.match(migration, /insert into public\.admin_audit_logs/i);
});

test("registration validation precedes claiming and failed finalization renews ownership before identity cleanup", async () => {
  const edge = await readFile(new URL("../../supabase/functions/panchayat-admin/index.ts", import.meta.url), "utf8");
  const roleValidation = edge.indexOf('if (!["super_admin", "panchayat_admin", "panchayat"].includes(role))');
  const claim = edge.indexOf('"claim_registration_request"');
  const renew = edge.indexOf('"renew_registration_request_claim"');
  const invitedIdentityCleanup = edge.indexOf("service.auth.admin.deleteUser(invitedUserId)");
  assert.ok(roleValidation >= 0 && roleValidation < claim);
  assert.ok(renew >= 0 && renew < invitedIdentityCleanup);
  assert.match(edge, /"find_registration_invited_identity"/);
  assert.match(edge, /registration_request_id:\s*requestId/);
});

test("failed survey submission is retained in the local retry queue", async () => {
  const dashboard = await readFile(new URL("../src/components/production-dashboard.tsx", import.meta.url), "utf8");
  const submit = dashboard.indexOf('rpc("submit_survey"');
  const remove = dashboard.indexOf("removePendingSurvey(survey.client_submission_id)");
  assert.ok(submit >= 0 && submit < remove);
  assert.match(dashboard, /catch \(caught\) \{\s*failed \+= 1;/);
});

test("dashboard survey totals use count-only queries instead of downloading survey rows", async () => {
  for (const component of ["role-dashboard.tsx", "production-admin-dashboard.tsx"]) {
    const source = await readFile(new URL(`../src/components/${component}`, import.meta.url), "utf8");
    assert.match(source, /\.from\("surveys"\)\s*\.select\("id", \{ count: "exact", head: true \}\)/);
    assert.doesNotMatch(source, /\.select\("id,finished_at"/);
  }
});
