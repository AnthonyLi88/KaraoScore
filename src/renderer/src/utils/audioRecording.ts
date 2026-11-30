import { base64ToArrayBuffer } from './scoring'

export interface PreparedBackingAudio {
  audio: HTMLAudioElement
  cleanup: () => void
}

/**
 * Requests a raw microphone stream with voice-processing DSP disabled.
 * Prevents Chromium/WebRTC AEC and macOS VoiceProcessingIO from treating
 * in-app instrumental playback as an echo reference even when using headphones.
 */
export async function requestRawMicrophoneStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false
    }
  })
}

function dataUriToBlobUrl(dataUri: string): string {
  const headerEnd = dataUri.indexOf(',')
  const header = headerEnd >= 0 ? dataUri.slice(0, headerEnd) : ''
  const mimeMatch = header.match(/^data:([^;]+)/)
  const mimeType = mimeMatch ? mimeMatch[1] : 'audio/mpeg'
  const buffer = base64ToArrayBuffer(dataUri)
  return URL.createObjectURL(new Blob([buffer], { type: mimeType }))
}

/**
 * Preloads the instrumental track into an HTMLAudioElement before recording starts
 * so decoding large base64 data URIs doesn't stall the first seconds of capture.
 */
export async function prepareBackingAudio(
  audioUrl: string,
  existingAudio?: HTMLAudioElement | null
): Promise<PreparedBackingAudio> {
  const audio = existingAudio ?? new Audio()
  let objectUrl: string | null = null

  if (audioUrl.startsWith('data:')) {
    objectUrl = dataUriToBlobUrl(audioUrl)
    audio.src = objectUrl
  } else {
    audio.src = audioUrl
  }

  audio.preload = 'auto'
  audio.currentTime = 0

  await new Promise<void>((resolve) => {
    if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      resolve()
      return
    }

    const done = () => {
      clearTimeout(timer)
      audio.removeEventListener('canplaythrough', done)
      audio.removeEventListener('canplay', done)
      audio.removeEventListener('error', done)
      resolve()
    }

    const timer = setTimeout(done, 2000)
    audio.addEventListener('canplaythrough', done, { once: true })
    audio.addEventListener('canplay', done, { once: true })
    audio.addEventListener('error', done, { once: true })
    audio.load()
  })

  return {
    audio,
    cleanup: () => {
      audio.pause()
      audio.currentTime = 0
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
        objectUrl = null
      }
    }
  }
}
