import type { ShareItem } from '../tm/types'

export type CachedShareEntry = {
  item: ShareItem
  fileName: string
  cachedAtMs: number
  size: number
}

const MIME_EXTENSIONS: Record<string, string> = {
  'application/json': 'json',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/tiff': 'tiff',
  'image/webp': 'webp',
  'text/markdown': 'md',
  'text/plain': 'txt',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-m4v': 'm4v',
}

const KNOWN_EXTENSIONS = new Set<string>([
  ...Object.values(MIME_EXTENSIONS),
  'jpeg',
  'tif',
])

function sourcePathname(source: string): string {
  if (source.startsWith('data:')) return ''
  try {
    if (/^[a-z][a-z0-9+.-]*:/i.test(source)) {
      return new URL(source).pathname
    }
  } catch {
    // fall through and strip query/hash from the raw string
  }
  const end = source.search(/[?#]/)
  return end < 0 ? source : source.slice(0, end)
}

function fileExtensionOf(source: string): string {
  const pathname = sourcePathname(source)
  const dot = pathname.lastIndexOf('.')
  if (dot < 0) return ''
  const ext = pathname.slice(dot + 1)
  return /^[a-z0-9]{1,10}$/i.test(ext) ? ext.toLowerCase() : ''
}

function canonicalExt(ext: string): string {
  if (ext === 'jpeg') return 'jpg'
  if (ext === 'tif') return 'tiff'
  return ext
}

type ShareFile = Pick<ShareItem, 'path' | 'title' | 'mimeType'>

function sourceExtension(item: ShareFile): string {
  return (item.path && canonicalExt(fileExtensionOf(item.path))) || MIME_EXTENSIONS[item.mimeType || ''] || ''
}

function fallbackExtension(path: string, fromTitle: string): string {
  if (KNOWN_EXTENSIONS.has(fromTitle)) return canonicalExt(fromTitle)
  // data URIs omit an extension so the host can sniff bytes. extensionless
  // http images stay extensionless here; rust prepare_op falls back to .png.
  return !path || path.startsWith('data:') || /^https?:/i.test(path) ? '' : 'bin'
}

export function shareFileExtension(item: ShareFile): string {
  return sourceExtension(item) || fallbackExtension(item.path || '', fileExtensionOf(item.title || ''))
}

/** Dropped / displayed filename: the share title plus the real extension. */
export function shareFileName(item: ShareFile): string {
  const raw = item.title || ''
  const title = raw.trim()
  const source = sourceExtension(item)
  const fromTitle = source ? '' : fileExtensionOf(raw)
  const ext = source || fallbackExtension(item.path || '', fromTitle)
  const dot = title.lastIndexOf('.')
  let stem = title
  if (!source && KNOWN_EXTENSIONS.has(title === raw ? fromTitle : fileExtensionOf(title))) {
    stem = title.replace(/\.[a-z0-9]{1,10}$/i, '')
  } else if (dot >= 0 && canonicalExt(title.slice(dot + 1).toLowerCase()) === ext) {
    stem = title.slice(0, dot)
  }
  if (!stem) stem = 'image'
  return ext ? `${stem}.${ext}` : stem
}

export function shareCacheFileName(item: ShareItem): string {
  return `${stableShareHash(item.id)}.${shareFileExtension(item) || 'bin'}`
}

export function mergeCachedShareItems(
  liveItems: readonly ShareItem[],
  cachedEntries: readonly CachedShareEntry[],
  sessionId?: string
): ShareItem[] {
  const byId = new Map<string, ShareItem>()
  for (const entry of cachedEntries) {
    if (sessionId && entry.item.sessionId !== sessionId) continue
    byId.set(entry.item.id, entry.item)
  }
  // Live metadata is authoritative when a share still exists. Cached metadata
  // only fills the hole after the daemon prunes an ended/deleted share.
  for (const item of liveItems) byId.set(item.id, item)
  return [...byId.values()].sort(
    (a, b) => b.createdAtMs - a.createdAtMs || a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
  )
}

export function trimCachedShareEntries(
  entries: readonly CachedShareEntry[],
  maxEntries: number,
  maxBytes: number
): { kept: CachedShareEntry[]; evicted: CachedShareEntry[] } {
  const ordered = [...entries].sort((a, b) => b.cachedAtMs - a.cachedAtMs || a.item.id.localeCompare(b.item.id))
  const kept: CachedShareEntry[] = []
  const evicted: CachedShareEntry[] = []
  let bytes = 0
  for (const entry of ordered) {
    if (kept.length >= maxEntries || bytes + entry.size > maxBytes) {
      evicted.push(entry)
      continue
    }
    kept.push(entry)
    bytes += entry.size
  }
  return { kept, evicted }
}

function stableShareHash(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}
