#!/usr/bin/env node
/**
 * Bootstrap the first admin.
 * Usage: npm run create-admin -- admin@company.com 'StrongP@ssw0rd' "Admin Name"
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local / .env
 */
import { readFileSync, existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

for (const file of ['.env.local', '.env']) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const [email, password, fullName = 'Administrator'] = process.argv.slice(2);
if (!email || !password) {
  console.error('Usage: npm run create-admin -- <email> <password> [full name]');
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const { data, error } = await supabase.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { full_name: fullName },
  app_metadata: { role: 'admin' },
});
if (error) {
  console.error('Create user failed:', error.message);
  process.exit(1);
}
const { error: pErr } = await supabase
  .from('profiles')
  .upsert({ id: data.user.id, email, full_name: fullName, role: 'admin', is_active: true }, { onConflict: 'id' });
if (pErr) {
  console.error('Profile upsert failed (did you run supabase/schema.sql?):', pErr.message);
  process.exit(1);
}
console.log(`✔ Admin created: ${email}`);
