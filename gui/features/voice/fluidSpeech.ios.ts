import { FluidSpeech } from '../../native/FluidSpeechHost/FluidSpeech.swift'
import type { OnDeviceSttEngineId } from '~/interface/tm/sttTypes'

export const loadModel = FluidSpeech.loadModel

export const isModelSupported = FluidSpeech.isSupported
export const isModelReady = FluidSpeech.isModelReady

export async function downloadModel(
  model: OnDeviceSttEngineId,
  onProgress: (fraction: number) => void,
) {
  const remove = FluidSpeech.onDownloadProgress((id, fraction) => {
    if (id === model) onProgress(fraction)
  })
  try {
    await FluidSpeech.downloadModel(model)
  } finally {
    remove()
  }
}

export const deleteModel = (model: OnDeviceSttEngineId) => FluidSpeech.deleteModel(model)

// the native recorder is one per app. each start waits for the start before it
// and replaces whatever that left recording, and a replaced recording's handle no
// longer reaches native, so a late teardown from an abandoned start cannot end the
// recording that replaced it.
let newest = 0
let detachLive: (() => boolean) | null = null
let previousStart: Promise<unknown> = Promise.resolve()

export function startRecording(model: OnDeviceSttEngineId, onPartial: (text: string) => void) {
  const id = ++newest
  const started = previousStart.then(async () => {
    if (id !== newest) throw new Error('A newer voice start replaced this one.')
    if (detachLive?.()) await FluidSpeech.cancelRecording()
    const remove = FluidSpeech.onPartial(onPartial)
    let live = true
    const detach = () => {
      if (!live) return false
      live = false
      remove()
      if (detachLive === detach) detachLive = null
      return true
    }
    try {
      const loaded = await FluidSpeech.startRecording(model)
      detachLive = detach
      return {
        loaded,
        stop: () => (detach() ? FluidSpeech.stopRecording() : Promise.resolve('')),
        cancel: async () => {
          if (detach()) await FluidSpeech.cancelRecording()
        },
      }
    } catch (error) {
      detach()
      throw error
    }
  })
  previousStart = started.catch(() => {})
  return started
}

export const transcribeFile = (model: OnDeviceSttEngineId, path: string) =>
  FluidSpeech.transcribeFile(model, path)
