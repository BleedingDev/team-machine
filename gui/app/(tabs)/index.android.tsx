import { useEffect } from 'react'
import { hideLaunchSplash } from '~/features/tm/launchSplash'
import { DesktopLaunchSheet } from '~/interface/tm/DesktopLaunchSheet'
import { openMobileChat } from '~/interface/tm/mobile/openMobileChat'
import { CHAT_DOCK_CLEARANCE, TabScene } from '~/interface/tm/mobile/TabScene.android'
import { ChatsSidebar } from '~/interface/tm/workspace/chats/ChatsSidebar'

export default function Chats() {
  useEffect(() => { hideLaunchSplash() }, [])
  return (
    <TabScene accessoryHeight={CHAT_DOCK_CLEARANCE}>
      <ChatsSidebar onOpenSession={openMobileChat} />
      <DesktopLaunchSheet onOpen={openMobileChat} />
    </TabScene>
  )
}
