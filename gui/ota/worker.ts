// static One update manifests, content-addressed assets, and release notes.
const PREFIX = 'agentbus-ota'
function isSafeSegment(s: string) {
  return /^[A-Za-z0-9._-]+$/.test(s) && s !== '.' && s !== '..'
}
export default {
  async fetch(request: Request, env: { OTA_BUCKET: { get(key: string): Promise<{ body: ReadableStream; writeHttpMetadata(headers: Headers): void } | null> } }) {
    const url = new URL(request.url)
    // "What's New" notes for one release: /notes/<platform>/<rv>/<gitCommit>
    // Returns the per-release notes JSON the publish script stored (notes-<sha>.json).
    // The app walks the chain (each note links to its previousGitCommit) from the
    // running commit back to the user's last-seen commit. 404 when none exists.
    if (url.pathname.startsWith('/notes/')) {
      const parts = url.pathname.slice('/notes/'.length).split('/').filter(Boolean)
      if (parts.length !== 3 || !parts.every(isSafeSegment)) {
        return new Response('bad notes path', { status: 400 })
      }
      const [platform, rv, gitCommit] = parts
      const obj = await env.OTA_BUCKET.get(`${PREFIX}/${platform}/${rv}/notes-${gitCommit}.json`)
      if (!obj) return new Response('not found', { status: 404 })
      return new Response(obj.body, {
        headers: {
          'content-type': 'application/json',
          // a release's notes never change once published — cache hard.
          'cache-control': 'public, max-age=31536000, immutable',
        },
      })
    }

    if (url.pathname.startsWith('/macos/v3/')) {
      const name = url.pathname.slice('/macos/v3/'.length)
      if (name !== 'appcast.xml' && !/^TeamMachine-v3-\d+\.\d+\.\d+-\d+\.dmg$/.test(name))
        return new Response('not found', { status: 404 })
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
      const headers = new Headers()
      for (const key of ['range', 'if-range', 'if-none-match', 'if-modified-since']) {
        const value = request.headers.get(key)
        if (value !== null) headers.set(key, value)
      }
      return fetch(`https://r2.sootsim.com/${PREFIX}${url.pathname}`, { method: request.method, headers })
    }
    const parts = url.pathname.slice(1).split('/')
    const isManifest = parts.length === 3 && parts[2] === 'manifest.json'
    const isAsset = parts.length === 4 && parts[2] === 'assets'
    if ((!isManifest && !isAsset) || !parts.every(isSafeSegment)) {
      return new Response('not found', { status: 404 })
    }
    const obj = await env.OTA_BUCKET.get(`${PREFIX}/${parts.join('/')}`)
    if (!obj) return new Response('not found', { status: 404 })
    const headers = new Headers()
    obj.writeHttpMetadata(headers)
    headers.set('content-type', isManifest ? 'application/json' : 'application/octet-stream')
    headers.set('cache-control', isManifest ? 'no-cache' : 'public, max-age=31536000, immutable')
    return new Response(obj.body, { headers })
  },
}
