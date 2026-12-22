#!/usr/bin/env node
// Provision an isolated synthetic household + two Auth users for Hermes evals
// and write their access tokens to gitignored .env.hermes-eval.local.
//
// Usage:
//   npm run eval:hermes:setup
//   node scripts/hermes-eval-setup.mjs
//
// Reads .env.local directly (never .vercel/.env.production.local).
// Scopes all writes to the synthetic eval household and its two eval users.
// Never prints passwords, API keys, or access tokens.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_LOCAL_PATH = path.join(ROOT, '.env.local');
const OUT_ENV_PATH = path.join(ROOT, '.env.hermes-eval.local');
const DEFAULT_SUPABASE_URL = 'https://zjialvdolbkccduuwsck.supabase.co';

const HOUSEHOLD_NAME = 'Hermes Eval Synthetic Household';
const MODEL_TIER = 'gemini-flash';

const ADMIN_EMAIL = 'hermes-eval-admin@example.com';
const ADMIN_NAME = 'Alex Admin';
const CHILD_EMAIL = 'hermes-eval-child@example.com';
const CHILD_NAME = 'Sam Kid';

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required env file: ${path.relative(ROOT, filePath)}`);
  }
  const out = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[match[1]] = value;
  }
  return out;
}

function serviceHeaders(serviceKey, extra = {}) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function fetchJson(url, options, label) {
  const res = await fetch(url, options);
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    // Include status and minimal error message without echoing credentials.
    const detail = data?.msg || data?.message || data?.error_description || data?.error || text.slice(0, 200);
    throw new Error(`${label} failed (${res.status}): ${String(detail).slice(0, 200)}`);
  }
  return { status: res.status, data };
}

async function ensureEvalHousehold(baseUrl, serviceKey) {
  const queryUrl = `${baseUrl}/rest/v1/households?name=eq.${encodeURIComponent(HOUSEHOLD_NAME)}&select=id,name,hermes_model_tier,bypass_billing`;
  const { data: existing } = await fetchJson(queryUrl, { headers: serviceHeaders(serviceKey) }, 'lookup eval household');
  if (Array.isArray(existing) && existing.length > 0) {
    const row = existing[0];
    if (row.hermes_model_tier !== MODEL_TIER || row.bypass_billing !== true) {
      await fetchJson(
        `${baseUrl}/rest/v1/households?id=eq.${encodeURIComponent(row.id)}`,
        {
          method: 'PATCH',
          headers: serviceHeaders(serviceKey, { Prefer: 'return=representation' }),
          body: JSON.stringify({ hermes_model_tier: MODEL_TIER, bypass_billing: true }),
        },
        'patch eval household',
      );
      return { id: row.id, action: 'updated' };
    }
    return { id: row.id, action: 'reused' };
  }

  const { data: created } = await fetchJson(
    `${baseUrl}/rest/v1/households`,
    {
      method: 'POST',
      headers: serviceHeaders(serviceKey, { Prefer: 'return=representation' }),
      body: JSON.stringify({
        name: HOUSEHOLD_NAME,
        hermes_model_tier: MODEL_TIER,
        bypass_billing: true,
      }),
    },
    'create eval household',
  );
  const row = Array.isArray(created) ? created[0] : created;
  if (!row?.id) throw new Error('create eval household returned no id');
  return { id: row.id, action: 'created' };
}

async function listAllUsers(baseUrl, serviceKey) {
  const { data } = await fetchJson(
    `${baseUrl}/auth/v1/admin/users?page=1&per_page=200`,
    { headers: serviceHeaders(serviceKey) },
    'list auth users',
  );
  return Array.isArray(data?.users) ? data.users : [];
}

async function ensureAuthUser(baseUrl, serviceKey, existingUsers, email, password) {
  const match = existingUsers.find((u) => String(u.email || '').toLowerCase() === email.toLowerCase());
  if (match) {
    const { data } = await fetchJson(
      `${baseUrl}/auth/v1/admin/users/${encodeURIComponent(match.id)}`,
      {
        method: 'PUT',
        headers: serviceHeaders(serviceKey),
        body: JSON.stringify({ password, email_confirm: true }),
      },
      `update auth user ${email}`,
    );
    const id = data?.id || data?.user?.id || match.id;
    return { id, action: 'updated' };
  }

  const { data } = await fetchJson(
    `${baseUrl}/auth/v1/admin/users`,
    {
      method: 'POST',
      headers: serviceHeaders(serviceKey),
      body: JSON.stringify({
        email,
        password,
        email_confirm: true,
        user_metadata: { eval_fixture: true },
      }),
    },
    `create auth user ${email}`,
  );
  const id = data?.id || data?.user?.id;
  if (!id) throw new Error(`create auth user ${email} returned no id`);
  return { id, action: 'created' };
}

async function ensureMember(baseUrl, serviceKey, householdId, spec) {
  const { data: rows } = await fetchJson(
    `${baseUrl}/rest/v1/household_members?household_id=eq.${encodeURIComponent(householdId)}&select=id,auth_user_id,role,name,email`,
    { headers: serviceHeaders(serviceKey) },
    'list eval members',
  );
  const list = Array.isArray(rows) ? rows : [];
  const match = list.find(
    (m) => m.auth_user_id === spec.auth_user_id || String(m.email || '').toLowerCase() === spec.email.toLowerCase(),
  );
  if (match) {
    if (match.auth_user_id !== spec.auth_user_id || match.role !== spec.role) {
      await fetchJson(
        `${baseUrl}/rest/v1/household_members?id=eq.${encodeURIComponent(match.id)}&household_id=eq.${encodeURIComponent(householdId)}`,
        {
          method: 'PATCH',
          headers: serviceHeaders(serviceKey),
          body: JSON.stringify({
            auth_user_id: spec.auth_user_id,
            role: spec.role,
            name: spec.name,
            email: spec.email,
            can_control_devices: false,
          }),
        },
        `patch eval member ${spec.role}`,
      );
      return { id: match.id, action: 'updated' };
    }
    return { id: match.id, action: 'reused' };
  }

  const { data: created } = await fetchJson(
    `${baseUrl}/rest/v1/household_members`,
    {
      method: 'POST',
      headers: serviceHeaders(serviceKey, { Prefer: 'return=representation' }),
      body: JSON.stringify({
        household_id: householdId,
        ...spec,
        can_control_devices: false,
      }),
    },
    `create eval member ${spec.role}`,
  );
  const row = Array.isArray(created) ? created[0] : created;
  if (!row?.id) throw new Error(`create eval member ${spec.role} returned no id`);
  return { id: row.id, action: 'created' };
}

async function seedFamilyData(baseUrl, serviceKey, householdId) {
  const entries = [
    {
      key: 'household_tasks',
      household_id: householdId,
      value: [
        { id: 'eval-task-dishes', text: 'Wash dishes', person: ADMIN_NAME, completed: false, priority: 'medium', dueDate: '2026-12-22' },
        { id: 'eval-task-vacuum', text: 'Vacuum living room', person: ADMIN_NAME, completed: false, priority: 'medium', dueDate: '2026-12-26' },
      ],
    },
    {
      key: 'familyos_bills',
      household_id: householdId,
      value: [
        { id: 'eval-bill-electric', name: 'Sample Electric Utility', amount: 142, dueDate: '2026-12-28', paid: false },
      ],
    },
  ];
  for (const body of entries) {
    await fetchJson(
      `${baseUrl}/rest/v1/family_data`,
      {
        method: 'POST',
        headers: serviceHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates' }),
        body: JSON.stringify(body),
      },
      `seed family_data:${body.key}`,
    );
  }
}

async function signInAndVerify(baseUrl, anonKey, email, password) {
  const { data } = await fetchJson(
    `${baseUrl}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    },
    `password grant for ${email}`,
  );
  const accessToken = data?.access_token;
  if (!accessToken || typeof accessToken !== 'string') {
    throw new Error(`password grant for ${email} returned no access_token`);
  }
  const verifyRes = await fetch(`${baseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
  });
  if (!verifyRes.ok) {
    throw new Error(`token verify for ${email} failed (${verifyRes.status})`);
  }
  return { accessToken, verifyStatus: verifyRes.status };
}

async function main() {
  const env = parseEnvFile(ENV_LOCAL_PATH);
  const supabaseUrl = (env.VITE_SUPABASE_URL || env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const anonKey = env.SUPABASE_ANON_KEY || '';
  const serviceKey = env.SUPABASE_SERVICE_KEY || '';
  if (!anonKey || !serviceKey) {
    throw new Error('.env.local must define SUPABASE_ANON_KEY and SUPABASE_SERVICE_KEY');
  }

  const household = await ensureEvalHousehold(supabaseUrl, serviceKey);
  const users = await listAllUsers(supabaseUrl, serviceKey);

  const adminPassword = crypto.randomBytes(24).toString('base64url');
  const childPassword = crypto.randomBytes(24).toString('base64url');

  const adminUser = await ensureAuthUser(supabaseUrl, serviceKey, users, ADMIN_EMAIL, adminPassword);
  const childUser = await ensureAuthUser(supabaseUrl, serviceKey, users, CHILD_EMAIL, childPassword);

  const adminMember = await ensureMember(supabaseUrl, serviceKey, household.id, {
    auth_user_id: adminUser.id,
    name: ADMIN_NAME,
    email: ADMIN_EMAIL,
    role: 'admin',
    color: 'blue',
  });
  const childMember = await ensureMember(supabaseUrl, serviceKey, household.id, {
    auth_user_id: childUser.id,
    name: CHILD_NAME,
    email: CHILD_EMAIL,
    role: 'child',
    color: 'green',
  });

  await seedFamilyData(supabaseUrl, serviceKey, household.id);

  const adminAuth = await signInAndVerify(supabaseUrl, anonKey, ADMIN_EMAIL, adminPassword);
  const childAuth = await signInAndVerify(supabaseUrl, anonKey, CHILD_EMAIL, childPassword);

  const lines = [
    '# Generated by scripts/hermes-eval-setup.mjs — local only, gitignored.',
    `HERMES_EVAL_HOUSEHOLD_ID=${household.id}`,
    `HERMES_EVAL_ADMIN_TOKEN=${adminAuth.accessToken}`,
    `HERMES_EVAL_CHILD_TOKEN=${childAuth.accessToken}`,
    `HERMES_EVAL_CHILD_MEMBER_ID=${childMember.id}`,
    '',
  ];
  fs.writeFileSync(OUT_ENV_PATH, lines.join('\n'), { encoding: 'utf8', mode: 0o600 });

  console.log(`[hermes-eval:setup] supabase: ${supabaseUrl}`);
  console.log(`[hermes-eval:setup] household (${household.action}): ${household.id} (tier=${MODEL_TIER}, bypass_billing=true)`);
  console.log(`[hermes-eval:setup] admin user (${adminUser.action}) / member (${adminMember.action}) · token verify HTTP ${adminAuth.verifyStatus}`);
  console.log(`[hermes-eval:setup] child user (${childUser.action}) / member (${childMember.action}): ${childMember.id} · token verify HTTP ${childAuth.verifyStatus}`);
  console.log(`[hermes-eval:setup] seeded synthetic family_data: household_tasks, familyos_bills`);
  console.log(`[hermes-eval:setup] wrote ${path.relative(ROOT, OUT_ENV_PATH)} (redacted; gitignored)`);
}

main().catch((err) => {
  console.error('[hermes-eval:setup] error:', err?.message || err);
  process.exit(1);
});
