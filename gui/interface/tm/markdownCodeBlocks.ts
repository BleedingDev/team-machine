export type MarkdownCodePart =
  | { kind: 'text'; source: string }
  | { kind: 'code'; source: string; code: string }

const fence = /^(`{3,}|~{3,})(.*)$/
const openTag = /^<[A-Z][\w.-]*(?=[\s/>]|$)/
const closeTag = /^<\/[A-Z][\w.-]*>\s*$/

// a fence at the margin, outside any component block, becomes its own part so it can carry a copy button
export function splitMarkdownCode(source: string): MarkdownCodePart[] {
  const parts: MarkdownCodePart[] = []
  let text = ''
  let depth = 0
  // the fence a line sits in, and whether it is a top-level code part or text inside a component
  let open: { marker: string; lines: string[]; part: boolean; closed: boolean } | undefined
  const close = () => {
    if (!open?.part) return
    const code = open.lines.slice(1, open.lines.length - (open.closed ? 1 : 0)).join('').replace(/\r?\n$/, '')
    parts.push({ kind: 'code', source: open.lines.join(''), code })
  }
  for (const line of source.split(/(?<=\n)/)) {
    const bare = line.replace(/\r?\n$/, '')
    const marker = fence.exec(bare)
    if (open) {
      if (open.part) open.lines.push(line)
      else text += line
      if (marker && marker[1][0] === open.marker[0] && marker[1].length >= open.marker.length && !marker[2].trim()) {
        open.closed = true
        close()
        open = undefined
      }
    } else if (marker && !(marker[1][0] === '`' && marker[2].includes('`'))) {
      open = { marker: marker[1], lines: [line], part: depth === 0, closed: false }
      if (open.part) {
        if (text) parts.push({ kind: 'text', source: text })
        text = ''
      } else {
        text += line
      }
    } else {
      if (openTag.test(bare) && !bare.trimEnd().endsWith('/>')) depth++
      else if (closeTag.test(bare) && depth > 0) depth--
      text += line
    }
  }
  // an unclosed fence runs to the end of the document
  close()
  if (text) parts.push({ kind: 'text', source: text })
  return parts
}
