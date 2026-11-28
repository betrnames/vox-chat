/**
 * Runs the original Vercel-style handlers (api/*.js: `export default (req, res)`)
 * as Cloudflare Pages Functions, so the code has a single source of truth.
 * No nodejs_compat flag needed: handlers only use process.env (shimmed here),
 * fetch, WebCrypto and btoa/atob.
 */
export function adapt(handler) {
  return async function onRequest(context) {
    const { request, env } = context

    // process.env shim (handlers read secrets/vars via process.env.X).
    if (!globalThis.process) globalThis.process = { env: {} }
    if (!globalThis.process.env) globalThis.process.env = {}
    for (const [k, v] of Object.entries(env || {})) {
      if (typeof v === 'string') globalThis.process.env[k] = v
    }

    // Vercel-style req: lower-cased headers object, parsed body, socket fallback.
    const headers = {}
    request.headers.forEach((v, k) => {
      headers[k] = v
    })
    if (!headers['x-forwarded-for'] && headers['cf-connecting-ip']) {
      headers['x-forwarded-for'] = headers['cf-connecting-ip']
    }

    let body
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const raw = await request.text()
      const ct = (headers['content-type'] || '').toLowerCase()
      if (ct.includes('application/json')) {
        try {
          body = JSON.parse(raw)
        } catch {
          body = raw
        }
      } else if (ct.includes('application/x-www-form-urlencoded')) {
        body = Object.fromEntries(new URLSearchParams(raw))
      } else {
        body = raw
      }
    }

    const req = {
      method: request.method,
      url: request.url,
      headers,
      body,
      socket: { remoteAddress: 'unknown' },
    }

    // Vercel-style res: collects status/headers/body, returns a Response.
    const outHeaders = new Headers()
    let status = 200
    let payload = null
    let done
    const finished = new Promise((resolve) => {
      done = resolve
    })
    const res = {
      setHeader(k, v) {
        outHeaders.set(k, Array.isArray(v) ? v.join(', ') : String(v))
        return res
      },
      status(n) {
        status = n
        return res
      },
      json(obj) {
        if (!outHeaders.has('content-type')) outHeaders.set('content-type', 'application/json')
        payload = JSON.stringify(obj)
        done()
        return res
      },
      send(data) {
        if (data != null && typeof data === 'object') return res.json(data)
        payload = data == null ? null : String(data)
        done()
        return res
      },
      end(data) {
        payload = data == null ? null : String(data)
        done()
        return res
      },
    }

    try {
      await Promise.race([
        Promise.resolve(handler(req, res)).then(() => done()),
        finished,
      ])
      await finished
    } catch (e) {
      console.error('[adapter] handler error', e)
      return new Response(JSON.stringify({ error: 'Server error' }), {
        status: 500,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      })
    }

    const nullBody = status === 204 || status === 304
    return new Response(nullBody ? null : payload, { status, headers: outHeaders })
  }
}
