#!/usr/bin/env node
/**
 * Sets a user's password directly in Supabase Auth.
 * Usage: npm run set-password -- user@company.com
 * The password is typed at a hidden prompt (never passed on the command line).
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

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error('Usage: npm run set-password -- user@company.com');
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

function askHidden(prompt) {
  return new Promise((resolve) => {
    const { stdin, stdout } = process;
    stdout.write(prompt);
    let value = '';
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode?.(false);
        stdin.pause();
        stdin.off('data', onData);
        stdout.write('\n');
        resolve(value);
      } else if (ch === '\u0003') {
        process.exit(130);
      } else if (ch === '\u007f' || ch === '\b') {
        value = value.slice(0, -1);
      } else {
        value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const { data: profile } = await supabase.from('profiles').select('id, email, role, is_active').eq('email', email).maybeSingle();
if (!profile) {
  console.error(`No account found for ${email}`);
  process.exit(1);
}

const password = (await askHidden(`New password for ${profile.email} (${profile.role}): `)).replace(/\s+/g, '').toLowerCase();
// Stored lowercase without spaces: the login page normalizes the same way.
const confirm = (await askHidden('Repeat password: ')).replace(/\s+/g, '').toLowerCase();
if (password !== confirm) {
  console.error('Passwords do not match. Nothing changed.');
  process.exit(1);
}
if (password.length < 8) {
  console.error('Password must be at least 8 characters. Nothing changed.');
  process.exit(1);
}

const { error } = await supabase.auth.admin.updateUserById(profile.id, { password });
if (error) {
  console.error('Failed:', error.message);
  process.exit(1);
}
console.log(`Password updated for ${profile.email}.${profile.is_active ? '' : ' Note: this account is INACTIVE and still cannot sign in.'}`);
