#!/usr/bin/env node
/**
 * Automated SignalWire Call Fabric + SWML provisioner for Syncra CRM.
 *
 * Usage:
 *   npm run setup-signalwire
 *   npm run setup-signalwire -- [WEBHOOK_BASE_URL]
 *
 * What it does:
 *   1. Creates (or updates) the "Syncra CRM Voice" Call Fabric SWML Webhook pointing to
 *      <SIGNALWIRE_WEBHOOK_BASE_URL>/api/webhooks/signalwire/swml
 *   2. Saves SIGNALWIRE_SWML_RESOURCE_ID & SIGNALWIRE_SWML_ADDRESS to .env.local
 *   3. Links your US virtual number (SIGNALWIRE_FROM_NUMBER, e.g. +12019089614) to that resource
 */

import fs from 'node:fs';
import path from 'node:path';

const ENV_PATH = path.resolve(process.cwd(), '.env.local');

function readEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    out[k] = v;
  }
  return out;
}

function upsertEnvVar(content, key, value) {
  const re = new RegExp(`^${key}=.*$`, 'm');
  if (re.test(content)) {
    return content.replace(re, `${key}=${value}`);
  }
  return `${content.replace(/\s*$/, '')}\n${key}=${value}\n`;
}

async function swFetch(space, authHeader, apiPath, options = {}) {
  const res = await fetch(`https://${space}${apiPath}`, {
    ...options,
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(options.headers ?? {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, text, json };
}

async function main() {
  const env = readEnvFile(ENV_PATH);
  const cliBaseUrl = process.argv[2]?.trim();

  const space = (env.SIGNALWIRE_SPACE || process.env.SIGNALWIRE_SPACE || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  const projectId = (env.SIGNALWIRE_PROJECT_ID || process.env.SIGNALWIRE_PROJECT_ID || '').trim();
  const apiToken = (env.SIGNALWIRE_API_TOKEN || process.env.SIGNALWIRE_API_TOKEN || '').trim();
  const fromNumber = (env.SIGNALWIRE_FROM_NUMBER || process.env.SIGNALWIRE_FROM_NUMBER || '').trim();
  const baseUrl = (cliBaseUrl || env.SIGNALWIRE_WEBHOOK_BASE_URL || process.env.SIGNALWIRE_WEBHOOK_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  let resourceId = (env.SIGNALWIRE_SWML_RESOURCE_ID || process.env.SIGNALWIRE_SWML_RESOURCE_ID || '').trim();

  if (!space || !projectId || !apiToken) {
    console.error('\n❌ Missing SIGNALWIRE_SPACE, SIGNALWIRE_PROJECT_ID, or SIGNALWIRE_API_TOKEN in .env.local\n');
    process.exit(1);
  }

  if (!baseUrl || !baseUrl.startsWith('https://')) {
    console.error('\n❌ SIGNALWIRE_WEBHOOK_BASE_URL must be a public https:// URL (e.g. Cloudflare Tunnel or ngrok).');
    console.error('   Set SIGNALWIRE_WEBHOOK_BASE_URL in .env.local or pass it as an argument.\n');
    process.exit(1);
  }

  const authHeader = `Basic ${Buffer.from(`${projectId}:${apiToken}`).toString('base64')}`;
  const swmlUrl = `${baseUrl}/api/webhooks/signalwire/swml`;

  const webhookPayload = {
    name: 'Syncra CRM Voice',
    script_type: 'calling',
    primary_request_url: swmlUrl,
    primary_request_method: 'POST',
  };

  // Discover existing "Syncra CRM Voice" webhook if resourceId isn't set yet
  if (!resourceId) {
    const listRes = await swFetch(space, authHeader, '/api/fabric/resources/swml_webhooks');
    if (listRes.ok && Array.isArray(listRes.json?.data)) {
      const existing = listRes.json.data.find((r) => r.display_name === 'Syncra CRM Voice' || r.name === 'Syncra CRM Voice');
      if (existing?.id) resourceId = existing.id;
    }
  }

  if (resourceId) {
    console.log(`🔄 Updating existing SignalWire SWML Webhook (${resourceId}) → ${swmlUrl} ...`);
    const upd = await swFetch(space, authHeader, `/api/fabric/resources/swml_webhooks/${encodeURIComponent(resourceId)}`, {
      method: 'PUT',
      body: JSON.stringify(webhookPayload),
    });
    if (!upd.ok) {
      if (upd.status === 404) {
        console.warn('   Existing resource ID not found; creating a fresh SWML Webhook...');
        resourceId = '';
      } else {
        throw new Error(`SWML Webhook update failed (${upd.status}): ${upd.text}`);
      }
    } else {
      console.log('✅ SWML Webhook updated.');
    }
  }

  if (!resourceId) {
    console.log(`🚀 Creating SignalWire SWML Webhook ("Syncra CRM Voice") → ${swmlUrl} ...`);
    const created = await swFetch(space, authHeader, '/api/fabric/resources/swml_webhooks', {
      method: 'POST',
      body: JSON.stringify(webhookPayload),
    });
    if (!created.ok) {
      throw new Error(`SWML Webhook creation failed (${created.status}): ${created.text}`);
    }
    resourceId = created.json?.id;
    if (!resourceId) {
      throw new Error(`SignalWire response missing resource id: ${created.text}`);
    }
    console.log(`✅ Created SWML Webhook (${resourceId}).`);
  }

  // Resolve dialable Call Fabric address for this resource
  let swmlAddress = '';
  const addrRes = await swFetch(space, authHeader, `/api/fabric/resources/${encodeURIComponent(resourceId)}/addresses`);
  if (addrRes.ok && Array.isArray(addrRes.json?.data) && addrRes.json.data.length > 0) {
    const first = addrRes.json.data[0];
    swmlAddress = first.channels?.audio || (first.name ? `/public/${first.name}` : '');
  }
  if (!swmlAddress) {
    const allAddrRes = await swFetch(space, authHeader, '/api/fabric/addresses');
    if (allAddrRes.ok && Array.isArray(allAddrRes.json?.data)) {
      const match = allAddrRes.json.data.find((a) => a.resource_id === resourceId);
      if (match) {
        swmlAddress = match.channels?.audio || (match.name ? `/public/${match.name}` : '');
      }
    }
  }
  if (!swmlAddress) {
    throw new Error('Could not resolve Call Fabric address for the SWML Webhook resource.');
  }

  // Persist to .env.local
  let envContent = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
  envContent = upsertEnvVar(envContent, 'SIGNALWIRE_SWML_RESOURCE_ID', resourceId);
  envContent = upsertEnvVar(envContent, 'SIGNALWIRE_SWML_ADDRESS', swmlAddress);
  if (cliBaseUrl) {
    envContent = upsertEnvVar(envContent, 'SIGNALWIRE_WEBHOOK_BASE_URL', baseUrl);
  }
  fs.writeFileSync(ENV_PATH, envContent, 'utf8');
  console.log(`✅ Saved SIGNALWIRE_SWML_RESOURCE_ID=${resourceId}`);
  console.log(`✅ Saved SIGNALWIRE_SWML_ADDRESS=${swmlAddress}`);

  // Link US virtual number for inbound callbacks
  if (fromNumber) {
    const numsRes = await swFetch(space, authHeader, '/api/relay/rest/phone_numbers');
    if (numsRes.ok && Array.isArray(numsRes.json?.data)) {
      const digits = fromNumber.replace(/\D/g, '');
      const numObj = numsRes.json.data.find((n) => String(n.number || '').replace(/\D/g, '') === digits);
      if (numObj?.id) {
        console.log(`🔗 Linking ${numObj.number} (${numObj.id}) → SWML Webhook ${resourceId} ...`);
        const linkRes = await swFetch(space, authHeader, `/api/relay/rest/phone_numbers/${encodeURIComponent(numObj.id)}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: numObj.name || 'Syncra CRM US Number',
            call_handler: 'relay_script',
            call_relay_script_url: swmlUrl,
          }),
        });
        if (!linkRes.ok) {
          console.warn(`⚠️ Could not link phone number (${linkRes.status}): ${linkRes.text}`);
        } else {
          console.log(`✅ Linked ${numObj.number} to Syncra CRM Voice.`);
        }
      } else {
        console.warn(`⚠️ Number ${fromNumber} not found in SignalWire Space phone numbers.`);
      }
    }
  }

  console.log('\n🎉 SignalWire setup complete!\n');
}

main().catch((err) => {
  console.error('\n❌ Setup failed:', err?.message || err);
  process.exit(1);
});
