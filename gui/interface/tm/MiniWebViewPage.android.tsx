import { WebView, type WebViewHandle } from 'one/ui'
import { useImperativeHandle, useRef } from 'react'
import { miniWebViewPageStyle, type MiniWebViewPageProps } from './miniWebViewPageContract'

export function MiniWebViewPage({
  ref,
  url,
  inset,
  openLinksExternally: _openLinksExternally,
  onNavigationStateChange,
  ...props
}: MiniWebViewPageProps) {
  const webViewRef = useRef<WebViewHandle>(null)
  useImperativeHandle(ref, () => ({
    goBack: () => webViewRef.current?.goBack(),
    goForward: () => webViewRef.current?.goForward(),
    reload: () => webViewRef.current?.reload(),
  }), [])
  return (
    <WebView
      {...props}
      ref={webViewRef}
      source={url}
      onNavigate={onNavigationStateChange}
      style={{
        ...miniWebViewPageStyle,
        marginTop: inset.top,
        marginRight: inset.right,
        marginBottom: inset.bottom,
        marginLeft: inset.left,
      }}
    />
  )
}
