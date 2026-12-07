/**
 * squash-seedbox-cron — 1-minute Cloudflare Worker cron for Squash.
 *
 * Checks Cloudflare D1 locally (~2 ms) for any Seedbox jobs waiting to reach 100%.
 * - If 0 jobs are waiting: exits immediately (0 calls to Vercel, 0 calls to Giga-Rapid).
 * - If >=1 job is waiting: triggers signed POST /api/webhook/seedbox-tick on Squash so
 *   GitHub Actions runners auto-launch the moment selected files finish downloading —
 *   24/7 even when the browser tab is hidden or closed.
 */

const te = new TextEncoder();

async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    te.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, te.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch() {
    return new Response('Not found', { status: 404 });
  },

  async scheduled(_controller, env, ctx) {
    const run = async () => {
      if (!env.DB || !env.WEBHOOK_BASE_URL || !env.WEBHOOK_SECRET) return;
      const row = await env.DB.prepare(
        `SELECT COUNT(*) AS n
         FROM jobs
         WHERE status = 'downloading'
           AND gh_run_id IS NULL
           AND INSTR(config_json, '"seedboxDeferred":true') > 0`,
      ).first();

      const waiting = Number(row?.n || 0);
      if (waiting <= 0) return;

      const baseUrl = String(env.WEBHOOK_BASE_URL).trim().replace(/\/+$/, '');
      const path = '/api/webhook/seedbox-tick';
      const body = JSON.stringify({ source: 'cf-cron', waiting });
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = await hmacSha256Hex(String(env.WEBHOOK_SECRET).trim(), `${ts}.POST.${path}.${body}`);

      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Squash-Timestamp': ts,
          'X-Squash-Signature': sig,
          'User-Agent': 'squash-seedbox-cron/1.0',
        },
        body,
      });

      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        console.error(`[seedbox-cron] tick failed HTTP ${res.status}: ${txt.slice(0, 200)}`);
      }
    };

    ctx.waitUntil(run());
  },
};
