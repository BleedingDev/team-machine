import { useImperativeHandle, useRef } from 'react'
import { WebView, type WebViewHandle } from 'one/ui'
import { openExternalUrl } from '~/interface/platform/siteActions'
import {
  miniWebViewPageStyle,
  type MiniWebViewPageProps,
} from './miniWebViewPageContract'

const externalLinks = `document.addEventListener('click', (event) => {
  const link = event.target.closest?.('a[href]');
  if (!link || !/^(https?:|mailto:)$/.test(link.protocol)) return;
  if (link.hash && link.href.split('#')[0] === location.href.split('#')[0]) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  window.oneWebView.postMessage(link.href);
}, true);`

function openLink(url: string) {
  if (/^(?:https?:|mailto:)/i.test(url)) void openExternalUrl(url)
}

export function MiniWebViewPage({
  ref,
  url,
  inset,
  openLinksExternally,
  onNavigationStateChange,
  ...props
}: MiniWebViewPageProps) {
  const webViewRef = useRef<WebViewHandle>(null)
  useImperativeHandle(
    ref,
    () => ({
      goBack: () => webViewRef.current?.goBack(),
      goForward: () => webViewRef.current?.goForward(),
      reload: () => webViewRef.current?.reload(),
    }),
    [],
  )
  return (
    <WebView
      {...props}
      ref={webViewRef}
      source={url}
      style={miniWebViewPageStyle}
      inset={inset}
      script={openLinksExternally ? externalLinks : undefined}
      onMessage={openLinksExternally ? openLink : undefined}
      onNavigate={onNavigationStateChange}
      swipeNavigation
    />
  )
}
