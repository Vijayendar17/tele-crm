#!/usr/bin/env node
/**
 * Twilio Voice provisioner for Syncra CRM.
 *
 * Usage:
 *   npm run setup-twilio
 *   npm run setup-twilio -- [WEBHOOK_BASE_URL]
 *
 * What it does:
 *   1. Creates (or updates) the "Syncra CRM Voice" TwiML App with Voice URL
 *      <TWILIO_WEBHOOK_BASE_URL>/api/webhooks/twilio/voice
 *   2. Saves TWILIO_TWIML_APP_SID to .env.local
 *   3. Points your Twilio number (TWILIO_FROM_NUMBER) at the same Voice URL for inbound calls
 *
 * Auth: TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN if set, else the API key.
 */

import fs from 'node:fs';
import path from 'node:path';

const ENV_PATH = path.resolve(process.cwd(), '.env.local');
const APP_NAME = 'Syncra CRM Voice';

function readEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

function upsertEnvVar(content, key, value) {
  const re = new RegExp(`^${key}=.*$`, 'm');
  if (re.test(content)) return content.replace(re, `${key}=${value}`);
  return `${content.replace(/\s*$/, '')}\n${key}=${value}\n`;
}

function fail(msg) {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

const env = { ...readEnvFile(ENV_PATH), ...process.env };
const accountSid = env.TWILIO_ACCOUNT_SID?.trim();
const keySid = env.TWILIO_API_KEY_SID?.trim();
const keySecret = env.TWILIO_API_KEY_SECRET?.trim();
const fromNumber = env.TWILIO_FROM_NUMBER?.trim();
const baseUrl = (process.argv[2] || env.TWILIO_WEBHOOK_BASE_URL || '').trim().replace(/\/+$/, '');

if (!accountSid?.startsWith('AC')) fail('Set TWILIO_ACCOUNT_SID (starts with AC) in .env.local');
if (!keySid || !keySecret) fail('Set TWILIO_API_KEY_SID and TWILIO_API_KEY_SECRET in .env.local');
if (!/^https:\/\//.test(baseUrl)) fail('Set TWILIO_WEBHOOK_BASE_URL to a public https:// URL (or pass it as an argument)');

const authToken = env.TWILIO_AUTH_TOKEN?.trim();
// Prefer the Auth Token: restricted API keys usually can't manage TwiML Apps or numbers.
const auth = `Basic ${Buffer.from(authToken ? `${accountSid}:${authToken}` : `${keySid}:${keySecret}`).toString('base64')}`;
const API = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}`;

async function tw(apiPath, form) {
  const res = await fetch(`${API}${apiPath}`, {
    method: form ? 'POST' : 'GET',
    headers: {
      Authorization: auth,
      Accept: 'application/json',
      ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) fail(`Twilio ${apiPath} failed (${res.status}): ${json?.message ?? 'unknown error'}`);
  return json;
}

const voiceUrl = `${baseUrl}/api/webhooks/twilio/voice`;
const voiceSettings = { VoiceUrl: voiceUrl, VoiceMethod: 'POST' };

// 1. TwiML App
const apps = await tw(`/Applications.json?FriendlyName=${encodeURIComponent(APP_NAME)}`);
let app = apps.applications?.[0];
if (app) {
  app = await tw(`/Applications/${app.sid}.json`, voiceSettings);
  console.log(`✔ Updated TwiML App ${app.sid}`);
} else {
  app = await tw('/Applications.json', { FriendlyName: APP_NAME, ...voiceSettings });
  console.log(`✔ Created TwiML App ${app.sid}`);
}
console.log(`  Voice URL: ${voiceUrl}`);

// 2. Save to .env.local
let content = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
content = upsertEnvVar(content, 'TWILIO_TWIML_APP_SID', app.sid);
if (!env.TWILIO_WEBHOOK_BASE_URL) content = upsertEnvVar(content, 'TWILIO_WEBHOOK_BASE_URL', baseUrl);
fs.writeFileSync(ENV_PATH, content);
console.log('✔ Saved TWILIO_TWIML_APP_SID to .env.local');

// 3. Phone number → inbound calls
if (fromNumber) {
  const nums = await tw(`/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(fromNumber)}`);
  const num = nums.incoming_phone_numbers?.[0];
  if (!num) {
    console.warn(`! ${fromNumber} was not found in this Twilio account; inbound calls not configured.`);
  } else {
    await tw(`/IncomingPhoneNumbers/${num.sid}.json`, voiceSettings);
    console.log(`✔ Pointed ${fromNumber} at the Voice URL for inbound calls`);
  }
} else {
  console.warn('! TWILIO_FROM_NUMBER not set; skipped inbound number configuration.');
}

console.log('\nDone. Restart `npm run dev` so the new env vars load.');
