/**
 * Append a lead row to Google Sheets via service account (automated path).
 *
 * Env (preferred):
 *   GOOGLE_SHEET_ID
 *   GOOGLE_SERVICE_ACCOUNT_JSON_BASE64  — base64 of full service account JSON
 *
 * Or:
 *   GOOGLE_SERVICE_ACCOUNT_JSON — raw JSON string (private_key may use \n)
 *   GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_PRIVATE_KEY
 *
 * Fallback:
 *   LEAD_SHEET_WEBHOOK_URL — Apps Script web app
 */

// Runtime-neutral (Node 18+, Cloudflare Workers): WebCrypto + btoa/atob only, no node: imports.
const enc = new TextEncoder()

function bytesToB64Url(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function strToB64Url(str) {
  return bytesToB64Url(enc.encode(str))
}

function b64ToUtf8(b64) {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

async function signRs256(privateKeyPem, data) {
  const pem = String(privateKeyPem)
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----/, '')
    .replace(/-----END [A-Z ]*PRIVATE KEY-----/, '')
    .replace(/\s+/g, '')
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(data))
  return bytesToB64Url(new Uint8Array(sig))
}

export function loadServiceAccount() {
  const b64 = process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64
  if (b64) {
    try {
      const json = JSON.parse(b64ToUtf8(b64))
      return {
        email: json.client_email,
        key: String(json.private_key || '').replace(/\\n/g, '\n'),
      }
    } catch (e) {
      console.error('[googleSheet] bad GOOGLE_SERVICE_ACCOUNT_JSON_BASE64')
      return null
    }
  }

  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON
  if (raw) {
    try {
      const json = JSON.parse(raw)
      return {
        email: json.client_email,
        key: String(json.private_key || '').replace(/\\n/g, '\n'),
      }
    } catch (e) {
      console.error('[googleSheet] bad GOOGLE_SERVICE_ACCOUNT_JSON')
      return null
    }
  }

  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL
  let key = process.env.GOOGLE_PRIVATE_KEY
  if (!email || !key) return null
  return { email, key: key.replace(/\\n/g, '\n') }
}

export async function getAccessToken(email, privateKey, scope) {
  const now = Math.floor(Date.now() / 1000)
  const header = strToB64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = strToB64Url(
    JSON.stringify({
      iss: email,
      scope: scope || 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  )
  const unsigned = `${header}.${claim}`
  const sig = await signRs256(privateKey, unsigned)
  const jwt = `${unsigned}.${sig}`

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  })
  if (!res.ok) {
    console.error('[googleSheet] token error', res.status, (await res.text()).slice(0, 300))
    return null
  }
  const data = await res.json()
  return data.access_token || null
}

/**
 * Row layout for Vox-Ops.xlsx → Google Sheets tab "Leads"
 * Headers (row 4 in workbook template):
 * Date | Source | Name | Business | Trade | City | Phone | Email | Status |
 * Interest | Quoted $/mo | Est. monthly leak $ | Next step | Next date | Notes
 */
function rowFromPayload(payload) {
  const format = (process.env.GOOGLE_SHEET_FORMAT || 'vox-ops').toLowerCase()
  const ts = payload.timestamp || new Date().toISOString()
  const dateOnly = ts.slice(0, 10)
  const source = payload.source || 'live-receptionist'
  const interest = payload.interest || ''
  const notes = [payload.notes, payload.site ? `site=${payload.site}` : '']
    .filter(Boolean)
    .join(' | ')

  if (format === 'simple') {
    return [
      ts,
      payload.name || '',
      payload.phone || '',
      payload.email || '',
      payload.business || '',
      payload.city || '',
      payload.trade || '',
      interest,
      notes,
      source,
      payload.site || 'vox.chat',
    ]
  }

  // vox-ops (default) — matches docs/Vox-Ops.xlsx Leads tab
  return [
    dateOnly,
    source,
    payload.name || '',
    payload.business || '',
    payload.trade || '',
    payload.city || '',
    payload.phone || '',
    payload.email || '',
    payload.status || 'New',
    interest,
    '',
    '',
    payload.nextStep ||
      (interest === 'audit' || interest === 'bundle' ? 'Book audit' : 'Follow up'),
    payload.nextDate || '',
    notes,
  ]
}

/**
 * Find next empty data row on Vox-Ops Leads tab.
 * Template: headers row 4, data from row 5, "Pipeline counts" block lower down.
 * Google append() jumps past blank rows into the summary — so we write by row index.
 */
async function findNextLeadRow(sheetId, token, tab) {
  const startRow = Number(process.env.GOOGLE_SHEET_DATA_START_ROW || 5)
  const scanEnd = Number(process.env.GOOGLE_SHEET_DATA_SCAN_END || 80)
  const readRange = `${tab}!A${startRow}:C${scanEnd}`
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(readRange)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  )
  if (!res.ok) {
    console.error('[googleSheet] scan error', res.status, (await res.text()).slice(0, 300))
    return startRow
  }
  const data = await res.json()
  const rows = data.values || []
  for (let i = 0; i < rows.length; i++) {
    const a = (rows[i][0] || '').toString().trim()
    const b = (rows[i][1] || '').toString().trim()
    const c = (rows[i][2] || '').toString().trim()
    // Stop before summary section
    if (/^pipeline counts$/i.test(a)) break
    // Empty lead row (no date/source/name)
    if (!a && !b && !c) return startRow + i
  }
  // If no blank found in scan window, use first row after last data cell
  return startRow + rows.length
}

/** @returns {Promise<boolean>} */
export async function appendLeadToGoogleSheet(payload) {
  const sheetId = process.env.GOOGLE_SHEET_ID
  const sa = loadServiceAccount()
  if (!sheetId || !sa?.email || !sa?.key) return false

  const token = await getAccessToken(sa.email, sa.key)
  if (!token) return false

  // Parse tab from range like "Leads!A:O"
  const rangeEnv = process.env.GOOGLE_SHEET_RANGE || 'Leads!A:O'
  const tab = rangeEnv.includes('!') ? rangeEnv.split('!')[0] : 'Leads'
  const row = await findNextLeadRow(sheetId, token, tab)
  const writeRange = `${tab}!A${row}:O${row}`
  const url =
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}` +
    `/values/${encodeURIComponent(writeRange)}?valueInputOption=USER_ENTERED`

  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values: [rowFromPayload(payload)] }),
  })

  if (!res.ok) {
    console.error('[googleSheet] write error', res.status, (await res.text()).slice(0, 400))
    return false
  }
  return true
}

/** Apps Script webhook fallback */
export async function appendLeadViaWebhook(payload) {
  const sheetUrl = process.env.LEAD_SHEET_WEBHOOK_URL || process.env.GOOGLE_SHEET_WEBHOOK_URL
  if (!sheetUrl) return false

  const body = JSON.stringify(payload)
  let r = await fetch(sheetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
    redirect: 'manual',
  })
  const loc = r.headers.get('location')
  if (loc && (r.status === 301 || r.status === 302 || r.status === 307 || r.status === 308)) {
    r = await fetch(loc, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body,
    })
  }
  return r.ok || r.status === 200 || r.status === 302
}

/** True if Notes column already contains this call id (stops double rows). */
export async function sheetAlreadyHas(needle) {
  if (!needle) return false
  const sheetId = process.env.GOOGLE_SHEET_ID
  const sa = loadServiceAccount()
  if (!sheetId || !sa?.email || !sa?.key) return false
  const token = await getAccessToken(sa.email, sa.key)
  if (!token) return false
  const rangeEnv = process.env.GOOGLE_SHEET_RANGE || 'Leads!A:O'
  const tab = rangeEnv.includes('!') ? rangeEnv.split('!')[0] : 'Leads'
  const startRow = Number(process.env.GOOGLE_SHEET_DATA_START_ROW || 5)
  const scanEnd = Number(process.env.GOOGLE_SHEET_DATA_SCAN_END || 80)
  const range = `${tab}!O${startRow}:O${scanEnd}`
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(range)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  )
  if (!res.ok) return false
  const data = await res.json()
  const rows = data.values || []
  return rows.some((row) => String(row[0] || '').includes(needle))
}

export async function writeLeadToSheet(payload) {
  if (await appendLeadToGoogleSheet(payload)) return 'sheet'
  if (await appendLeadViaWebhook(payload)) return 'sheet-webhook'
  return null
}
