import { style } from 'one'
import { column } from '~/interface/layout'
import { MarkdownPreview } from '~/interface/tm/MarkdownPreview'

// a hidden design board for shared Markdown code blocks, captured by `scripts/capture.ts markdown`
const SOURCE = `Here is the sign-in link. Copy it and open it, then sign in:

\`\`\`
https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_EMoamEEZ73f0CkXaXp7hrann&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback&code_challenge=Jer9eE2OWCNkoF8sJ2E338bAEw0EyYF2fIRDnkBaE6w&code_challenge_method=S256&state=SK_h_OvkVgyzqWDNcE4ss3sFk12Sb91zAofICyVWl_M&scope=openid+profile+email+offline_access
\`\`\`

The last step lands on a localhost page that won't load. Send me its address.

\`\`\`ts
export function signIn(account: string) {
  return open(authorizeUrl(account))
}
\`\`\`
`

const board = style(column, { flex: 1, paddingTop: 64, paddingBottom: 24, alignItems: 'flex-start', backgroundColor: 'var(--background)' })
const frame = style(column, { width: '100%', maxWidth: 420 })

export default function MarkdownBoardRoute() {
  return (
    <div {...board}>
      <div {...frame} data-testid="markdown-code">
        <MarkdownPreview source={SOURCE} fitContent />
      </div>
    </div>
  )
}
