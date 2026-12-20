import { memo } from 'react'
import type { ChangedFile } from '~/features/tm/types'
import { FloatingPipCard, PipInsetContent } from './FloatingPipCard'
import type { FloatingPipStackProps } from './floatingPipStack'
import { WorkspaceFileDetail } from './WorkspaceFileDetail'

export const FloatingFileCard = memo(function FloatingFileCard({
  file,
  projectName,
  ...stack
}: { file: ChangedFile; projectName?: string } & FloatingPipStackProps) {
  const slash = file.path.lastIndexOf('/')
  return (
    <FloatingPipCard
      closeLabel="Close file"
      archiveLabel="Archive file"
      instanceKey={file.path}
      bandTitle={{ title: file.path.slice(slash + 1) || file.path, subtitle: slash > 0 ? file.path.slice(0, slash) : '' }}
      {...stack}
    >
      {() => (
        <PipInsetContent>{(bottomInset) => (
          <WorkspaceFileDetail path={file.path} file={file} projectName={projectName} bottomInset={bottomInset} />
        )}</PipInsetContent>
      )}
    </FloatingPipCard>
  )
})
