import './markdown.css'
import { Markdown } from 'one/markdown'
import { style } from 'one'
import * as UI from 'one/ui'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy } from '~/interface/icons/lucide'
import { IS_MOBILE } from '~/features/tm/platform'
import { column, row, scrollY } from '~/interface/layout'
import { Linking } from '~/interface/platform/linking'
import { copyText } from '~/interface/platform/siteActions'
import { useAppTheme } from '~/interface/platform/useAppTheme'
import type { MarkdownPreviewProps } from './markdownPreviewTypes'
import { splitMarkdownCode } from './markdownCodeBlocks'
import { openMentionLink } from './openMentionLink'
import { SharedAttachmentMarkdown } from './mobile/SharedAttachmentMarkdown'

const BODY_INSET = 16
const DESKTOP_BODY_INSET = 24
const DESKTOP_MAX_WIDTH = 760
const TOP_INSET = 20
const previewBody = style(column, {
  minWidth: 0,
  paddingLeft: IS_MOBILE ? BODY_INSET : DESKTOP_BODY_INSET,
  paddingRight: IS_MOBILE ? BODY_INSET : DESKTOP_BODY_INSET,
  width: '100%',
  ...(IS_MOBILE ? {} : { maxWidth: DESKTOP_MAX_WIDTH, marginLeft: 'auto', marginRight: 'auto' }),
})
// a phone's markdown bleeds through the body's side padding so wide tables reach the edges
const bleed = IS_MOBILE ? style({ minWidth: 0, marginLeft: -BODY_INSET, marginRight: -BODY_INSET }) : undefined
const bleedInset = IS_MOBILE ? { left: BODY_INSET, right: BODY_INSET } : undefined
const previewClass = IS_MOBILE ? 'tm-md-preview tm-md-phone' : 'tm-md-preview'
// the code scrolls sideways beside its copy button, both inside the block's frame
const codeFrame = style(row, { alignItems: 'flex-start', minWidth: 0 })
const codeScroll = style(column, { flex: 1, minWidth: 0 })
const COPY_SIZE = IS_MOBILE ? 36 : 32
const copyButton = style(column, {
  width: COPY_SIZE,
  height: COPY_SIZE,
  margin: 4,
  flexShrink: 0,
  borderRadius: 999,
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: {
    default: 'transparent',
    hover: 'light-dark(rgba(0, 0, 0, 0.06), rgba(255, 255, 255, 0.1))',
    active: 'light-dark(rgba(0, 0, 0, 0.11), rgba(255, 255, 255, 0.16))',
  },
})
const CODE_GAP_BEFORE = IS_MOBILE ? 10 : 8
const CODE_GAP_AFTER = IS_MOBILE ? 12 : 10

function openPreviewLink(url: string) {
  if (!openMentionLink(url) && /^(?:https?:|mailto:)/i.test(url)) {
    void Linking.open(url).catch(console.error)
  }
}

export const MarkdownPreview = memo(function MarkdownPreview({
  source,
  topInset = 0,
  bottomInset = 0,
  transparent,
  fitContent,
  inset,
  renderBlock,
  scroll,
}: MarkdownPreviewProps) {
  const palette = useAppTheme()
  const backgroundColor = transparent ? 'transparent' : palette.color1

  const renderText = useCallback((text: string) => {
    const prose = (source: string, key?: number) => {
      const markdown = (
        <Markdown
          key={key}
          source={source}
          className={previewClass}
          renderBlock={renderBlock}
          onLinkPress={openPreviewLink}
          inset={bleedInset}
        />
      )
      return bleed ? <div key={key} {...bleed}>{markdown}</div> : markdown
    }
    const parts = splitMarkdownCode(text)
    if (!parts.some((part) => part.kind === 'code')) return prose(text)
    return parts.map((part, index) =>
      part.kind === 'text' ? prose(part.source, index) : (
        <CopyableCode
          key={index}
          source={part.source}
          code={part.code}
          marginTop={index === 0 ? 0 : CODE_GAP_BEFORE}
          marginBottom={index === parts.length - 1 ? 0 : CODE_GAP_AFTER}
        />
      ),
    )
  }, [renderBlock])

  const body = (
    <div
      {...previewBody}
      style={inset == null
        ? { backgroundColor, paddingTop: TOP_INSET + topInset, paddingBottom: 24 + bottomInset }
        : { backgroundColor, padding: inset }}
    >
      <SharedAttachmentMarkdown source={source} renderText={renderText} />
    </div>
  )
  return fitContent ? body : <div {...scrollY} {...scroll} style={{ backgroundColor }}>{body}</div>
})

function CopyableCode({ source, code, marginTop, marginBottom }: {
  source: string
  code: string
  marginTop: number
  marginBottom: number
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = useCallback(() => {
    void copyText(code).then((ok) => {
      if (ok === false) return
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1600)
    })
  }, [code])
  return (
    <div {...codeFrame} className={`${codeFrame.className} tm-md-code`} style={{ marginTop, marginBottom }}>
      <div {...codeScroll}>
        <Markdown source={source} className={previewClass} onLinkPress={openPreviewLink} />
      </div>
      <UI.Button {...copyButton} aria-label={copied ? 'Copied' : 'Copy code'} data-testid="markdown-code-copy" onClick={copy}>
        {copied ? <Check size={15} color="green10" /> : <Copy size={15} color="color10" />}
      </UI.Button>
    </div>
  )
}
