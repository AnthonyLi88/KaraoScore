<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import {
  PhMicrophoneStage,
  PhMicrophone,
  PhUploadSimple,
  PhArrowLeft,
  PhSparkle,
  PhMusicNotes,
  PhWaveform,
  PhCheckCircle,
  PhWarningCircle,
  PhFire,
  PhTrophy,
  PhPlay,
  PhPause,
  PhStop,
  PhLightning,
  PhArrowsClockwise,
  PhSlidersHorizontal,
  PhSpeakerHigh,
  PhStar
} from '@phosphor-icons/vue'
import {
  calculateVocalScore,
  detectPitch,
  freqToMidi,
  extractGuidePitchPreview,
  type PitchCurvePreview,
  type ScoreResult
} from '../utils/scoring'
import {
  prepareBackingAudio,
  requestRawMicrophoneStream,
  type PreparedBackingAudio
} from '../utils/audioRecording'

// Synchronized session models (2-way bound with HomeApp shell)
const songTitle = defineModel<string>('songTitle', { default: 'Midnight City' })
const songArtist = defineModel<string>('songArtist', { default: 'M83' })
const audioUrlNormal = defineModel<string>('audioUrlNormal', { default: '' })
const audioUrlInstrumental = defineModel<string>('audioUrlInstrumental', { default: '' })
const audioUrlVocals = defineModel<string>('audioUrlVocals', { default: '' })
const audioUrlRecording = defineModel<string>('audioUrlRecording', { default: '' })
const isRecording = defineModel<boolean>('isRecording', { default: false })

const emit = defineEmits<{
  (e: 'navigate', tab: 'home' | 'import' | 'sing' | 'library'): void
}>()

// Stage modes & controls
const stageMode = ref<'live' | 'upload'>('live')
const playBackingWhileRecording = ref(true)
const enableCountdown = ref(true)
const countdownValue = ref<number | null>(null)
const recordingDuration = ref(0)
const backingDuration = ref(0)
const statusRecording = ref('')
const recordingFileName = ref('')

// Scoring & Results States
const isCalculatingScore = ref(false)
const scoreError = ref('')
const scoreResult = ref<ScoreResult | null>(null)
const autoScoreOnFinish = ref(true)

// Compiled Sung Mix Preview States (Vocals + Instrumental dual-sync mock player)
const vocalMixGain = ref(85)
const instMixGain = ref(70)
const isMixPlaying = ref(false)
const mixCurrentTime = ref(0)
const mixDuration = ref(0)
let mixVocalElem: HTMLAudioElement | null = null
let mixInstElem: HTMLAudioElement | null = null
let mixVocalPrepared: PreparedBackingAudio | null = null
let mixInstPrepared: PreparedBackingAudio | null = null

// Live Game HUD & Visualizer States
const stageCanvas = ref<HTMLCanvasElement | null>(null)
const guideCurve = ref<PitchCurvePreview | null>(null)
const isExtractingGuideCurve = ref(false)
const liveMicLevel = ref(0)
const liveCombo = ref(0)
const liveMaxCombo = ref(0)
const liveNoteLabel = ref('--')
const liveJudgement = ref<{ text: string; tone: 'perfect' | 'good' | 'idle' }>({
  text: 'READY TO SING',
  tone: 'idle'
})

// Internal recording & audio analysis handles
let mediaRecorder: MediaRecorder | null = null
let recordingTimer: ReturnType<typeof setInterval> | null = null
let audioChunks: Blob[] = []
let backingAudioElem: HTMLAudioElement | null = null
let activeBacking: PreparedBackingAudio | null = null
let micAnalysisCtx: AudioContext | null = null
let micAnalyser: AnalyserNode | null = null
let micSource: MediaStreamAudioSourceNode | null = null
let activeMicStream: MediaStream | null = null
let rafId: number | null = null
let countdownAbort = false
let stageStartPerf = 0
let lastComboCheckTime = 0

// Ring buffer of recent live user MIDI pitches for the scrolling ribbon
const userPitchTrail: { time: number; midi: number | null }[] = []

// Readiness checks
const canRecord = computed(() => {
  return Boolean(audioUrlNormal.value && audioUrlInstrumental.value && audioUrlVocals.value)
})

const canScore = computed(() => {
  return Boolean(audioUrlVocals.value && audioUrlRecording.value)
})

const missingRequirements = computed(() => {
  const missing: string[] = []
  if (!audioUrlNormal.value) missing.push('Original track')
  if (!audioUrlInstrumental.value) missing.push('Instrumental')
  if (!audioUrlVocals.value) missing.push('Isolated vocals')
  return missing
})

const isSingerInputLocked = computed(() => {
  return !canRecord.value && !audioUrlRecording.value
})

const stageStatusBadge = computed(() => {
  if (countdownValue.value !== null) {
    return { label: `COUNTDOWN ${countdownValue.value}`, tone: 'live' }
  }
  if (isRecording.value) {
    return { label: 'LIVE ON STAGE', tone: 'live' }
  }
  if (canRecord.value) {
    return { label: 'STAGE READY', tone: 'ready' }
  }
  if (audioUrlRecording.value && audioUrlVocals.value) {
    return { label: 'TAKE LOADED', tone: 'ready' }
  }
  return { label: 'SETUP NEEDED', tone: 'locked' }
})

const stageProgressPercent = computed(() => {
  if (!backingDuration.value || backingDuration.value <= 0) return 0
  return Math.min(100, (recordingDuration.value / backingDuration.value) * 100)
})

const mockLyricCue = computed(() => {
  if (countdownValue.value !== null) return 'GET READY • TAKE A BREATH'
  if (!isRecording.value) {
    return audioUrlVocals.value
      ? 'GUIDE MELODY EXTRACTED • HIT START PERFORMANCE TO PLAY'
      : 'ARCADE STAGE MOCK-UP • LOAD TRACKS TO SYNC GUIDE MELODY'
  }
  const sec = recordingDuration.value
  if (sec < 8) return 'INTRO • FOLLOW THE GOLDEN PITCH BARS'
  if (sec < 22) return 'VERSE • KEEP STEADY BREATH SUPPORT'
  if (sec % 16 < 8) return 'CHORUS • MATCH THE HIGH HARMONY'
  return 'BRIDGE • HOLD SUSTAINED NOTES FOR COMBO'
})

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0))
  const m = Math.floor(safe / 60)
    .toString()
    .padStart(2, '0')
  const s = (safe % 60).toString().padStart(2, '0')
  return `${m}:${s}`
}

function midiToNoteName(midi: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
  const rounded = Math.round(midi)
  const note = names[((rounded % 12) + 12) % 12]
  const octave = Math.floor(rounded / 12) - 1
  return `${note}${octave}`
}

function octaveInvariantDiff(a: number, b: number): number {
  let diff = Math.abs(a - b) % 12
  if (diff > 6) diff = 12 - diff
  return diff
}

// Pre-extract guide vocal pitch curve whenever isolated vocals load
watch(
  audioUrlVocals,
  async (newUrl) => {
    guideCurve.value = null
    if (!newUrl) return
    isExtractingGuideCurve.value = true
    try {
      const preview = await extractGuidePitchPreview(newUrl, 0.03)
      guideCurve.value = preview
      if (!backingDuration.value && preview.duration > 0) {
        backingDuration.value = preview.duration
      }
    } catch (err) {
      console.warn('Could not extract guide pitch preview:', err)
    } finally {
      isExtractingGuideCurve.value = false
    }
  },
  { immediate: true }
)

// Automatically switch to upload mode if a test recording is loaded while mic cannot record
watch(audioUrlRecording, (newRec) => {
  scoreResult.value = null
  scoreError.value = ''
  cleanupMixPlayer()
  if (newRec && !canRecord.value) {
    stageMode.value = 'upload'
  }
})

watch(audioUrlVocals, () => {
  scoreResult.value = null
  scoreError.value = ''
})

watch(audioUrlInstrumental, () => {
  cleanupMixPlayer()
})

watch([vocalMixGain, instMixGain], () => {
  if (mixVocalElem) mixVocalElem.volume = Math.max(0, Math.min(1, vocalMixGain.value / 100))
  if (mixInstElem) mixInstElem.volume = Math.max(0, Math.min(1, instMixGain.value / 100))
})

async function calculateScore(): Promise<void> {
  if (!canScore.value || !audioUrlVocals.value || !audioUrlRecording.value) return

  isCalculatingScore.value = true
  scoreError.value = ''
  try {
    const result = await calculateVocalScore(audioUrlVocals.value, audioUrlRecording.value)
    scoreResult.value = result
  } catch (err: any) {
    console.error('Scoring error:', err)
    scoreError.value = err.message || 'Failed to analyze vocal audio.'
  } finally {
    isCalculatingScore.value = false
  }
}

function cleanupMixPlayer(): void {
  mixVocalPrepared?.cleanup()
  mixVocalPrepared = null
  mixInstPrepared?.cleanup()
  mixInstPrepared = null
  if (mixVocalElem) {
    mixVocalElem.onloadedmetadata = null
    mixVocalElem.ontimeupdate = null
    mixVocalElem.onended = null
    mixVocalElem = null
  }
  mixInstElem = null
  isMixPlaying.value = false
  mixCurrentTime.value = 0
  mixDuration.value = 0
}

const mixProgressPercent = computed(() => {
  if (!mixDuration.value || mixDuration.value <= 0) return 0
  return Math.min(100, (mixCurrentTime.value / mixDuration.value) * 100)
})

async function toggleCompiledMix(): Promise<void> {
  if (!audioUrlRecording.value) return

  if (isMixPlaying.value && mixVocalElem) {
    mixVocalElem.pause()
    mixInstElem?.pause()
    isMixPlaying.value = false
    return
  }

  if (!mixVocalElem) {
    mixVocalPrepared = await prepareBackingAudio(audioUrlRecording.value)
    mixVocalElem = mixVocalPrepared.audio
    mixVocalElem.volume = Math.max(0, Math.min(1, vocalMixGain.value / 100))

    if (audioUrlInstrumental.value) {
      mixInstPrepared = await prepareBackingAudio(audioUrlInstrumental.value)
      mixInstElem = mixInstPrepared.audio
      mixInstElem.volume = Math.max(0, Math.min(1, instMixGain.value / 100))
    }

    if (mixVocalElem.duration && !isNaN(mixVocalElem.duration)) {
      mixDuration.value = mixVocalElem.duration
    }
    mixVocalElem.onloadedmetadata = () => {
      if (mixVocalElem && !isNaN(mixVocalElem.duration)) {
        mixDuration.value = mixVocalElem.duration
      }
    }
    mixVocalElem.ontimeupdate = () => {
      if (mixVocalElem) {
        mixCurrentTime.value = mixVocalElem.currentTime
      }
    }
    mixVocalElem.onended = () => {
      isMixPlaying.value = false
      mixCurrentTime.value = 0
      if (mixInstElem) {
        mixInstElem.pause()
        mixInstElem.currentTime = 0
      }
    }
  }

  try {
    if (mixInstElem) {
      mixInstElem.currentTime = mixVocalElem.currentTime
      await Promise.all([mixVocalElem.play(), mixInstElem.play()])
    } else {
      await mixVocalElem.play()
    }
    isMixPlaying.value = true
  } catch (err) {
    console.warn('Compiled mix playback failed:', err)
    isMixPlaying.value = false
  }
}

function seekCompiledMix(event: MouseEvent): void {
  if (!mixVocalElem || !mixDuration.value) return
  const target = event.currentTarget as HTMLElement
  const rect = target.getBoundingClientRect()
  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
  const nextTime = ratio * mixDuration.value
  mixVocalElem.currentTime = nextTime
  if (mixInstElem) {
    mixInstElem.currentTime = nextTime
  }
  mixCurrentTime.value = nextTime
}

function resetForRetry(): void {
  cleanupMixPlayer()
  scoreResult.value = null
  scoreError.value = ''
  liveCombo.value = 0
  liveMaxCombo.value = 0
  stageMode.value = canRecord.value ? 'live' : 'upload'
}

function setupMicAnalyser(stream: MediaStream): void {
  cleanupMicAnalyser()
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  micAnalysisCtx = new AudioCtx()
  micAnalyser = micAnalysisCtx.createAnalyser()
  micAnalyser.fftSize = 2048
  micSource = micAnalysisCtx.createMediaStreamSource(stream)
  micSource.connect(micAnalyser)
}

function cleanupMicAnalyser(): void {
  if (micSource) {
    micSource.disconnect()
    micSource = null
  }
  if (micAnalyser) {
    micAnalyser.disconnect()
    micAnalyser = null
  }
  if (micAnalysisCtx) {
    micAnalysisCtx.close().catch(() => {})
    micAnalysisCtx = null
  }
  liveMicLevel.value = 0
}

function drawStageCanvas(): void {
  const canvas = stageCanvas.value
  if (canvas) {
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const dpr = window.devicePixelRatio || 1
      const rect = canvas.getBoundingClientRect()
      const targetW = Math.max(320, Math.floor(rect.width * dpr))
      const targetH = Math.max(160, Math.floor(rect.height * dpr))
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW
        canvas.height = targetH
      }

      const w = canvas.width
      const h = canvas.height
      ctx.clearRect(0, 0, w, h)

      // 1. Background pitch lanes
      const laneCount = 6
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)'
      ctx.lineWidth = 1
      for (let i = 1; i < laneCount; i++) {
        const y = (h / laneCount) * i
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
      }

      const playheadX = w * 0.24
      const windowSeconds = 6.0 // 1.4s past, 4.6s upcoming
      const pxPerSec = w / windowSeconds

      const currentSec = isRecording.value
        ? activeBacking?.audio && !activeBacking.audio.paused
          ? activeBacking.audio.currentTime
          : (performance.now() - stageStartPerf) / 1000
        : (performance.now() / 1000) * 0.6 // gentle idle scroll preview

      // MIDI display range: C3 (48) to C6 (84)
      const minMidi = 48
      const maxMidi = 84
      const midiToY = (midi: number): number => {
        const clamped = Math.max(minMidi, Math.min(maxMidi, midi))
        const norm = (clamped - minMidi) / (maxMidi - minMidi)
        return h * (0.86 - norm * 0.72)
      }

      // 2. Render guide vocal target bars (real if loaded, stylized arcade preview otherwise)
      const curve = guideCurve.value
      const startTime = currentSec - 1.4
      const endTime = currentSec + 4.6

      if (curve && curve.pitches.length > 0) {
        const hop = curve.hopSeconds
        const startIdx = Math.max(0, Math.floor(startTime / hop))
        const endIdx = Math.min(curve.pitches.length - 1, Math.ceil(endTime / hop))

        ctx.lineCap = 'round'
        for (let idx = startIdx; idx <= endIdx; idx++) {
          const gMidi = curve.pitches[idx]
          if (gMidi === null) continue
          const t = idx * hop
          const x = playheadX + (t - currentSec) * pxPerSec
          const barW = Math.max(4, hop * pxPerSec * 1.15)
          const y = midiToY(gMidi)

          const isPast = x < playheadX
          ctx.fillStyle = isPast ? 'rgba(251, 146, 60, 0.35)' : 'rgba(249, 115, 22, 0.85)'
          ctx.beginPath()
          ctx.roundRect(x, y - 4 * dpr, barW, 8 * dpr, 4 * dpr)
          ctx.fill()
        }
      } else {
        // Stylized arcade preview lanes when guide stem isn't loaded yet
        const step = 0.25
        const baseIdx = Math.floor(startTime / step)
        const endIdx = Math.ceil(endTime / step)
        for (let i = baseIdx; i <= endIdx; i++) {
          if (Math.abs(i) % 5 === 2) continue
          const t = i * step
          const x = playheadX + (t - currentSec) * pxPerSec
          const pseudoMidi = 60 + Math.sin(i * 0.75) * 6 + Math.cos(i * 0.35) * 3
          const y = midiToY(pseudoMidi)
          ctx.fillStyle = 'rgba(249, 115, 22, 0.28)'
          ctx.beginPath()
          ctx.roundRect(x, y - 3.5 * dpr, step * pxPerSec * 0.78, 7 * dpr, 3.5 * dpr)
          ctx.fill()
        }
      }

      // 3. Playhead Laser Line
      const grad = ctx.createLinearGradient(playheadX, 0, playheadX, h)
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.1)')
      grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.9)')
      grad.addColorStop(1, 'rgba(56, 189, 248, 0.1)')
      ctx.strokeStyle = grad
      ctx.lineWidth = 2 * dpr
      ctx.beginPath()
      ctx.moveTo(playheadX, 0)
      ctx.lineTo(playheadX, h)
      ctx.stroke()

      // 4. Live Microphone Analysis & User Pitch Trail
      let activeUserMidi: number | null = null
      if (isRecording.value && micAnalyser && micAnalysisCtx) {
        const frameBuf = new Float32Array(micAnalyser.fftSize)
        micAnalyser.getFloatTimeDomainData(frameBuf)

        // RMS Meter
        let sumSq = 0
        for (let i = 0; i < frameBuf.length; i++) {
          sumSq += frameBuf[i] * frameBuf[i]
        }
        const rms = Math.sqrt(sumSq / frameBuf.length)
        liveMicLevel.value = Math.min(100, Math.round(rms * 550))

        const freq = detectPitch(frameBuf, micAnalysisCtx.sampleRate, 0.004)
        if (freq) {
          activeUserMidi = freqToMidi(freq)
          liveNoteLabel.value = midiToNoteName(activeUserMidi)
        } else {
          liveNoteLabel.value = '--'
        }

        userPitchTrail.push({ time: currentSec, midi: activeUserMidi })
        while (userPitchTrail.length > 0 && userPitchTrail[0].time < currentSec - 1.6) {
          userPitchTrail.shift()
        }

        // Update combo / judgement every ~120ms
        const now = performance.now()
        if (now - lastComboCheckTime > 120) {
          lastComboCheckTime = now
          if (activeUserMidi !== null && curve && curve.pitches.length > 0) {
            const gIdx = Math.round(currentSec / curve.hopSeconds)
            const gMidi = gIdx >= 0 && gIdx < curve.pitches.length ? curve.pitches[gIdx] : null
            if (gMidi !== null) {
              const diff = octaveInvariantDiff(activeUserMidi, gMidi)
              if (diff <= 1.3) {
                liveCombo.value++
                if (liveCombo.value > liveMaxCombo.value) liveMaxCombo.value = liveCombo.value
                liveJudgement.value = { text: 'PERFECT PITCH!', tone: 'perfect' }
              } else if (diff <= 2.6) {
                liveCombo.value++
                if (liveCombo.value > liveMaxCombo.value) liveMaxCombo.value = liveCombo.value
                liveJudgement.value = { text: 'GOOD!', tone: 'good' }
              } else {
                liveCombo.value = 0
                liveJudgement.value = { text: 'ADJUST PITCH', tone: 'idle' }
              }
            } else {
              liveJudgement.value = { text: 'VOCALS DETECTED', tone: 'good' }
            }
          } else if (activeUserMidi !== null) {
            liveCombo.value++
            if (liveCombo.value > liveMaxCombo.value) liveMaxCombo.value = liveCombo.value
            liveJudgement.value = { text: 'ON MIC', tone: 'good' }
          } else {
            liveJudgement.value = { text: 'LISTENING...', tone: 'idle' }
          }
        }
      }

      // Draw user pitch trail & cursor orb
      if (isRecording.value && userPitchTrail.length > 1) {
        ctx.strokeStyle = '#38bdf8'
        ctx.lineWidth = 3 * dpr
        ctx.lineCap = 'round'
        ctx.beginPath()
        let started = false
        for (const pt of userPitchTrail) {
          if (pt.midi === null) {
            started = false
            continue
          }
          const px = playheadX + (pt.time - currentSec) * pxPerSec
          const py = midiToY(pt.midi)
          if (!started) {
            ctx.moveTo(px, py)
            started = true
          } else {
            ctx.lineTo(px, py)
          }
        }
        ctx.stroke()

        if (activeUserMidi !== null) {
          const orbY = midiToY(activeUserMidi)
          ctx.fillStyle = '#38bdf8'
          ctx.shadowColor = '#38bdf8'
          ctx.shadowBlur = 14 * dpr
          ctx.beginPath()
          ctx.arc(playheadX, orbY, 6.5 * dpr, 0, Math.PI * 2)
          ctx.fill()
          ctx.shadowBlur = 0
        }
      }
    }
  }
  rafId = requestAnimationFrame(drawStageCanvas)
}

async function runCountdown(): Promise<boolean> {
  if (!enableCountdown.value) return true
  countdownAbort = false
  for (let i = 3; i >= 1; i--) {
    if (countdownAbort) {
      countdownValue.value = null
      return false
    }
    countdownValue.value = i
    await new Promise((r) => setTimeout(r, 650))
  }
  countdownValue.value = null
  return !countdownAbort
}

async function startRecording(): Promise<void> {
  if (!canRecord.value) return

  // Cancel if already counting down
  if (countdownValue.value !== null) {
    countdownAbort = true
    countdownValue.value = null
    return
  }

  let stream: MediaStream | null = null
  try {
    statusRecording.value = 'Initializing mic...'
    stream = await requestRawMicrophoneStream()
    activeMicStream = stream
    audioChunks = []

    if (playBackingWhileRecording.value && audioUrlInstrumental.value) {
      statusRecording.value = 'Syncing backing track...'
      activeBacking?.cleanup()
      activeBacking = await prepareBackingAudio(audioUrlInstrumental.value, backingAudioElem)
      backingAudioElem = activeBacking.audio
      if (backingAudioElem.duration && !isNaN(backingAudioElem.duration)) {
        backingDuration.value = backingAudioElem.duration
      }
      backingAudioElem.onended = () => {
        if (isRecording.value) {
          stopRecording()
        }
      }
    } else {
      activeBacking?.cleanup()
      activeBacking = null
    }

    const ok = await runCountdown()
    if (!ok) {
      stream.getTracks().forEach((t) => t.stop())
      activeMicStream = null
      activeBacking?.cleanup()
      activeBacking = null
      statusRecording.value = ''
      return
    }

    setupMicAnalyser(stream)

    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4'

    const capturedStream = stream
    mediaRecorder = new MediaRecorder(capturedStream, { mimeType })

    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        audioChunks.push(event.data)
      }
    }

    mediaRecorder.onstop = async () => {
      capturedStream.getTracks().forEach((track) => track.stop())
      activeMicStream = null
      cleanupMicAnalyser()

      if (activeBacking) {
        activeBacking.cleanup()
        activeBacking = null
      } else if (backingAudioElem) {
        backingAudioElem.pause()
        backingAudioElem.currentTime = 0
      }

      const audioBlob = new Blob(audioChunks, { type: mimeType })
      if (audioBlob.size === 0) {
        statusRecording.value = 'Recording empty'
        return
      }

      statusRecording.value = 'Compiling vocal take...'
      const arrayBuffer = await audioBlob.arrayBuffer()
      const uint8Array = new Uint8Array(arrayBuffer)

      const result = await window.api.saveRecording(uint8Array)
      if (result.success && result.audioUrl) {
        audioUrlRecording.value = result.audioUrl
        recordingFileName.value = `Live Take (${formatTimer(recordingDuration.value)})`
        statusRecording.value = `Take captured (${formatTimer(recordingDuration.value)})`
      } else {
        audioUrlRecording.value = URL.createObjectURL(audioBlob)
        recordingFileName.value = `Local Take (${formatTimer(recordingDuration.value)})`
        statusRecording.value = result.error ? `Saved locally: ${result.error}` : 'Take ready'
      }

      if (autoScoreOnFinish.value && canScore.value) {
        await calculateScore()
      }
    }

    if (activeBacking) {
      await activeBacking.audio
        .play()
        .catch((e) => console.warn('Could not auto-play backing track:', e))
    }

    userPitchTrail.length = 0
    liveCombo.value = 0
    liveMaxCombo.value = 0
    stageStartPerf = performance.now()
    mediaRecorder.start(250)
    isRecording.value = true
    recordingDuration.value = 0
    statusRecording.value = 'Performing live...'
    audioUrlRecording.value = ''

    recordingTimer = setInterval(() => {
      recordingDuration.value++
    }, 1000)
  } catch (err: any) {
    stream?.getTracks().forEach((track) => track.stop())
    activeMicStream = null
    cleanupMicAnalyser()
    activeBacking?.cleanup()
    activeBacking = null
    countdownValue.value = null
    console.error('Microphone error:', err)
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      statusRecording.value = 'Mic permission denied'
    } else {
      statusRecording.value = `Error: ${err.message}`
    }
  }
}

function stopRecording(): void {
  if (countdownValue.value !== null) {
    countdownAbort = true
    countdownValue.value = null
    return
  }
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop()
  }
  isRecording.value = false
  if (recordingTimer) {
    clearInterval(recordingTimer)
    recordingTimer = null
  }
}

function toggleRecording(): void {
  if (isRecording.value || countdownValue.value !== null) {
    stopRecording()
  } else {
    startRecording()
  }
}

async function onTakeFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  recordingFileName.value = file.name
  statusRecording.value = `Loading: ${file.name}...`
  audioUrlRecording.value = ''

  const result = await window.api.normalizeAudio(file, 'recording')
  if (result.success && result.audioUrl) {
    audioUrlRecording.value = result.audioUrl
    statusRecording.value = `Loaded (${file.name})`
  } else {
    statusRecording.value = `Error: ${result.error}`
  }
}

onMounted(() => {
  rafId = requestAnimationFrame(drawStageCanvas)
})

onUnmounted(() => {
  countdownAbort = true
  if (rafId !== null) cancelAnimationFrame(rafId)
  if (recordingTimer) clearInterval(recordingTimer)
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop()
  }
  activeMicStream?.getTracks().forEach((t) => t.stop())
  cleanupMicAnalyser()
  activeBacking?.cleanup()
  cleanupMixPlayer()
})
</script>

<template>
  <div class="sing-view">
    <!-- Ambient Stage Header -->
    <header class="stage-header">
      <div class="header-left">
        <div class="stage-kicker-row">
          <span class="draft-pill">
            <PhSparkle :size="12" weight="fill" />
            <span>INTERACTIVE STAGE &bull; DRAFT MOCK-UP</span>
          </span>
          <button class="back-setup-btn" @click="emit('navigate', 'import')">
            <PhArrowLeft :size="13" weight="bold" />
            <span>Import &amp; Track Setup</span>
          </button>
        </div>
        <h1 class="stage-title">{{ songTitle || 'Untitled Track' }}</h1>
        <p class="stage-subtitle">
          Performed with <strong>{{ songArtist || 'Unknown Artist' }}</strong> backing stems
        </p>
      </div>

      <div class="header-right">
        <!-- Track Readiness Chips -->
        <div class="readiness-chips">
          <span class="chip" :class="{ ok: Boolean(audioUrlInstrumental) }">
            <PhCheckCircle v-if="audioUrlInstrumental" :size="13" weight="fill" />
            <PhWarningCircle v-else :size="13" weight="regular" />
            <span>Instrumental</span>
          </span>
          <span class="chip" :class="{ ok: Boolean(audioUrlVocals) }">
            <PhCheckCircle v-if="audioUrlVocals" :size="13" weight="fill" />
            <PhWarningCircle v-else :size="13" weight="regular" />
            <span>Guide Vocals</span>
          </span>
          <span class="chip" :class="{ ok: Boolean(audioUrlRecording) }">
            <PhCheckCircle v-if="audioUrlRecording" :size="13" weight="fill" />
            <PhWarningCircle v-else :size="13" weight="regular" />
            <span>Vocal Take</span>
          </span>
        </div>

        <div class="stage-status-pill" :class="'tone-' + stageStatusBadge.tone">
          <span class="status-dot"></span>
          <span>{{ stageStatusBadge.label }}</span>
        </div>
      </div>
    </header>

    <!-- Missing Track Callout -->
    <div v-if="!canRecord && !audioUrlRecording" class="setup-callout">
      <div class="callout-icon">
        <PhMusicNotes :size="22" weight="duotone" />
      </div>
      <div class="callout-copy">
        <h3>Load a song or test folder to unlock the singing stage</h3>
        <p>
          Missing: <strong>{{ missingRequirements.join(', ') }}</strong>. Import audio or load a folder in Test Setup first.
        </p>
      </div>
      <button class="btn-stage-cta" @click="emit('navigate', 'import')">
        <span>Go to Import &amp; Test Setup</span>
      </button>
    </div>

    <!-- Main Arcade Stage Arena -->
    <section class="stage-arena" :class="{ 'is-live': isRecording, 'is-locked': isSingerInputLocked }">
      <div class="arena-top-bar">
        <div class="arena-brand">
          <div class="arena-icon">
            <PhMicrophoneStage :size="20" weight="fill" />
          </div>
          <div>
            <div class="arena-title">Performance Stage</div>
            <div class="arena-hint">Sing over the instrumental to capture your take and earn a performance grade</div>
          </div>
        </div>

        <!-- Mode Tabs -->
        <div class="mode-switch">
          <button
            class="mode-btn"
            :class="{ active: stageMode === 'live' }"
            :disabled="!canRecord"
            @click="stageMode = 'live'"
          >
            <PhMicrophone :size="14" weight="bold" />
            <span>Live Mic Stage</span>
          </button>
          <button
            class="mode-btn"
            :class="{ active: stageMode === 'upload' }"
            :disabled="isSingerInputLocked"
            @click="stageMode = 'upload'"
          >
            <PhUploadSimple :size="14" weight="bold" />
            <span>Upload Vocal Take</span>
          </button>
        </div>
      </div>

      <!-- Pitch Highway Canvas & Game HUD -->
      <div class="highway-frame">
        <div class="highway-hud-top">
          <div class="hud-group">
            <span class="hud-badge">
              <PhFire :size="13" weight="fill" />
              <span>COMBO x{{ liveCombo }}</span>
            </span>
            <span class="hud-badge note-pill">
              <PhLightning :size="13" weight="fill" />
              <span>NOTE: {{ liveNoteLabel }}</span>
            </span>
          </div>

          <span class="hud-cue" :class="'judge-' + liveJudgement.tone">
            <PhWaveform :size="14" weight="bold" />
            <span>{{ liveJudgement.text }}</span>
          </span>

          <span class="hud-badge cyan">
            <PhTrophy :size="13" weight="fill" />
            <span>{{ isExtractingGuideCurve ? 'PARSING MELODY...' : canScore ? 'READY TO SCORE' : 'AWAITING VOCAL TAKE' }}</span>
          </span>
        </div>

        <!-- Canvas Viewport with Countdown Overlay -->
        <div class="canvas-viewport">
          <canvas ref="stageCanvas" class="pitch-canvas"></canvas>

          <!-- Countdown Overlay -->
          <div v-if="countdownValue !== null" class="countdown-overlay">
            <div class="countdown-num">{{ countdownValue }}</div>
            <div class="countdown-sub">GET READY TO SING</div>
          </div>
        </div>

        <!-- Lyric / Stage Cue Strip (Draft Mock-up) -->
        <div class="lyric-cue-strip">
          <span class="cue-tag">STAGE CUE</span>
          <span class="cue-text">{{ mockLyricCue }}</span>
          <div class="mic-meter-wrap" title="Live Mic Input Energy">
            <span class="meter-label">MIC</span>
            <div class="meter-track">
              <div class="meter-fill" :style="{ width: liveMicLevel + '%' }"></div>
            </div>
          </div>
        </div>

        <!-- Song Progress Bar -->
        <div class="stage-timeline">
          <span class="time-text">{{ formatTimer(recordingDuration) }}</span>
          <div class="timeline-track">
            <div class="timeline-fill" :style="{ width: stageProgressPercent + '%' }"></div>
          </div>
          <span class="time-text">{{ backingDuration ? formatTimer(backingDuration) : '--:--' }}</span>
        </div>

        <!-- Live Controls vs Upload Controls -->
        <div v-if="stageMode === 'live'" class="arena-controls">
          <button
            class="btn-perform"
            :class="{ 'is-recording': isRecording || countdownValue !== null }"
            :disabled="!canRecord"
            @click="toggleRecording"
          >
            <PhStop v-if="isRecording || countdownValue !== null" :size="16" weight="fill" />
            <PhPlay v-else :size="16" weight="fill" />
            <span>
              {{
                countdownValue !== null
                  ? 'Cancel Countdown'
                  : isRecording
                    ? `Finish Take (${formatTimer(recordingDuration)})`
                    : audioUrlRecording
                      ? 'Record New Take'
                      : 'Start Performance'
              }}
            </span>
          </button>

          <div class="toggle-group">
            <label v-if="audioUrlInstrumental" class="stage-toggle">
              <input v-model="playBackingWhileRecording" type="checkbox" :disabled="isRecording" />
              <span>Play instrumental backing</span>
            </label>
            <label class="stage-toggle">
              <input v-model="enableCountdown" type="checkbox" :disabled="isRecording" />
              <span>3-2-1 countdown</span>
            </label>
            <label class="stage-toggle">
              <input v-model="autoScoreOnFinish" type="checkbox" :disabled="isRecording" />
              <span>Auto-score on finish</span>
            </label>
          </div>

          <span v-if="statusRecording" class="status-readout">{{ statusRecording }}</span>
        </div>

        <!-- Upload Take Mode -->
        <div v-else class="upload-controls">
          <label class="upload-drop-label" :class="{ disabled: isSingerInputLocked }">
            <PhUploadSimple :size="18" weight="bold" />
            <span>{{ recordingFileName ? `Selected: ${recordingFileName}` : 'Choose vocal audio file to test scoring...' }}</span>
            <input
              type="file"
              accept="audio/*"
              class="hidden-file-input"
              :disabled="isSingerInputLocked"
              @change="onTakeFileSelected"
            />
          </label>
          <span v-if="statusRecording" class="status-readout">{{ statusRecording }}</span>
        </div>
      </div>
    </section>

    <!-- Compiled Sung Song Preview & Results Grid -->
    <div v-if="audioUrlRecording || canScore" class="results-stage-grid">
      <!-- Compiled Song Mix Mock-up Card -->
      <section v-if="audioUrlRecording" class="mix-card">
        <div class="card-head">
          <div class="card-title-group">
            <span class="mix-icon">
              <PhSlidersHorizontal :size="18" weight="bold" />
            </span>
            <div>
              <h3>Compiled Sung Cover Preview</h3>
              <p>Play your vocal take layered live over the instrumental backing track</p>
            </div>
          </div>
          <span class="mock-tag">SYNCED MIX MOCK-UP</span>
        </div>

        <!-- Custom Dual-Track Player -->
        <div class="mix-player">
          <button
            class="mix-play-btn"
            :title="isMixPlaying ? 'Pause Compiled Mix' : 'Play Compiled Mix'"
            @click="toggleCompiledMix"
          >
            <PhPause v-if="isMixPlaying" :size="16" weight="fill" />
            <PhPlay v-else :size="16" weight="fill" />
          </button>

          <div class="mix-scrub-col">
            <div class="mix-track-bar" title="Seek compiled mix" @click="seekCompiledMix">
              <div class="mix-track-fill" :style="{ width: mixProgressPercent + '%' }"></div>
            </div>
            <div class="mix-time-row">
              <span>{{ formatTimer(mixCurrentTime) }}</span>
              <span>{{ mixDuration ? formatTimer(mixDuration) : '--:--' }}</span>
            </div>
          </div>
        </div>

        <!-- Vocal / Instrumental Mix Sliders -->
        <div class="mix-sliders">
          <label class="balance-item">
            <span class="balance-label">
              <PhMicrophone :size="13" weight="bold" />
              <span>Your Vocals</span>
              <strong>{{ vocalMixGain }}%</strong>
            </span>
            <input v-model.number="vocalMixGain" type="range" min="0" max="100" class="mix-slider" />
          </label>
          <label v-if="audioUrlInstrumental" class="balance-item">
            <span class="balance-label">
              <PhSpeakerHigh :size="13" weight="bold" />
              <span>Instrumental</span>
              <strong>{{ instMixGain }}%</strong>
            </span>
            <input v-model.number="instMixGain" type="range" min="0" max="100" class="mix-slider cyan" />
          </label>
        </div>

        <!-- Raw Vocal Take Audio Element -->
        <div class="raw-take-wrap">
          <span class="raw-label">Isolated vocal take preview:</span>
          <audio :src="audioUrlRecording" controls class="raw-audio"></audio>
        </div>
      </section>

      <!-- Arcade Scorecard Results Card -->
      <section class="scorecard-panel" :class="{ 'is-locked': !canScore }">
        <div class="card-head">
          <div class="card-title-group">
            <span class="trophy-icon" :class="{ ready: canScore }">
              <PhTrophy :size="18" weight="fill" />
            </span>
            <div>
              <h3>Performance Scorecard</h3>
              <p v-if="canScore">Pitch precision, rhythm alignment, and hit accuracy breakdown</p>
              <p v-else class="warn-text">Requires both isolated guide vocals and your vocal take</p>
            </div>
          </div>

          <div class="score-head-actions">
            <button
              class="btn-evaluate"
              :disabled="!canScore || isCalculatingScore"
              @click="calculateScore"
            >
              <PhStar :size="14" weight="fill" />
              <span>
                {{
                  isCalculatingScore
                    ? 'Evaluating...'
                    : scoreResult
                      ? 'Re-Score Take'
                      : 'Evaluate Performance'
                }}
              </span>
            </button>
            <button v-if="scoreResult" class="btn-retry" title="Clear score &amp; sing again" @click="resetForRetry">
              <PhArrowsClockwise :size="14" weight="bold" />
              <span>Sing Again</span>
            </button>
          </div>
        </div>

        <div v-if="scoreError" class="score-error-box">{{ scoreError }}</div>

        <!-- Evaluated Arcade Results -->
        <div v-if="scoreResult" class="arcade-results">
          <div class="results-hero">
            <div class="rank-emblem" :class="'grade-' + scoreResult.grade.toLowerCase()">
              <span class="rank-letter">{{ scoreResult.grade }}</span>
              <span class="rank-caption">RANK</span>
            </div>

            <div class="hero-score-col">
              <div class="total-score-row">
                <span class="total-num">{{ scoreResult.overallScore }}</span>
                <span class="total-max">/ 100 PTS</span>
              </div>
              <div class="hero-meter">
                <div
                  class="hero-meter-fill"
                  :class="'fill-' + scoreResult.grade.toLowerCase()"
                  :style="{ width: scoreResult.overallScore + '%' }"
                ></div>
              </div>
              <p class="hero-feedback">{{ scoreResult.feedback }}</p>
            </div>
          </div>

          <div class="stats-quad">
            <div class="stat-tile">
              <div class="stat-head">
                <span>Pitch Accuracy</span>
                <strong>{{ scoreResult.pitchScore }}%</strong>
              </div>
              <div class="stat-bar">
                <div class="stat-fill orange" :style="{ width: scoreResult.pitchScore + '%' }"></div>
              </div>
              <span class="stat-sub">Semitone melody tracking</span>
            </div>

            <div class="stat-tile">
              <div class="stat-head">
                <span>Rhythm &amp; Timing</span>
                <strong>{{ scoreResult.timingScore }}%</strong>
              </div>
              <div class="stat-bar">
                <div class="stat-fill cyan" :style="{ width: scoreResult.timingScore + '%' }"></div>
              </div>
              <span class="stat-sub">Phrase entrance &amp; sustain</span>
            </div>

            <div class="stat-tile">
              <div class="stat-head">
                <span>Stage Streak</span>
                <strong>x{{ liveMaxCombo }}</strong>
              </div>
              <div class="stat-frames">
                {{ scoreResult.matchedFrames }} / {{ scoreResult.totalVoicedFrames }} frames hit
              </div>
              <span class="stat-sub">Max live combo streak</span>
            </div>

            <div class="stat-tile">
              <div class="stat-head">
                <span>Notes Hit</span>
                <strong>{{ scoreResult.details.perfectPercent + scoreResult.details.goodPercent }}%</strong>
              </div>
              <div class="hit-stack">
                <div class="hit-seg perfect" :style="{ width: scoreResult.details.perfectPercent + '%' }"></div>
                <div class="hit-seg good" :style="{ width: scoreResult.details.goodPercent + '%' }"></div>
                <div class="hit-seg miss" :style="{ width: scoreResult.details.missPercent + '%' }"></div>
              </div>
              <div class="hit-legend">
                <span><i class="dot p"></i>{{ scoreResult.details.perfectPercent }}% Perf</span>
                <span><i class="dot g"></i>{{ scoreResult.details.goodPercent }}% Good</span>
                <span><i class="dot m"></i>{{ scoreResult.details.missPercent }}% Miss</span>
              </div>
            </div>
          </div>
        </div>

        <div v-else-if="canScore && !isCalculatingScore" class="score-awaiting">
          <span>Vocal take ready &mdash; click <strong>Evaluate Performance</strong> to reveal your arcade rank &amp; accuracy breakdown.</span>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.sing-view {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding-bottom: 28px;
}

/* Header */
.stage-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
}

.stage-kicker-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.draft-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #38bdf8;
  background: rgba(6, 182, 212, 0.12);
  border: 1px solid rgba(56, 189, 248, 0.3);
  padding: 3px 9px;
  border-radius: 999px;
}

.back-setup-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: transparent;
  border: 1px solid #262936;
  color: #9ca3af;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 999px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.back-setup-btn:hover {
  color: #fff;
  border-color: #ea580c;
  background: rgba(234, 88, 12, 0.1);
}

.stage-title {
  margin: 0;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.02em;
  background: linear-gradient(90deg, #ffffff 0%, #fed7aa 60%, #fb923c 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.stage-subtitle {
  margin: 4px 0 0 0;
  font-size: 12.5px;
  color: #8b92a0;
}

.stage-subtitle strong {
  color: #e5e7eb;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.readiness-chips {
  display: flex;
  align-items: center;
  gap: 6px;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  padding: 4px 9px;
  border-radius: 6px;
  background: #14151c;
  border: 1px solid #232635;
  color: #6b7280;
}

.chip.ok {
  color: #34d399;
  border-color: rgba(16, 185, 129, 0.35);
  background: rgba(16, 185, 129, 0.08);
}

.stage-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  padding: 6px 12px;
  border-radius: 999px;
  background: #14151c;
  border: 1px solid #262936;
  color: #9ca3af;
}

.stage-status-pill .status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #6b7280;
}

.stage-status-pill.tone-ready {
  color: #34d399;
  border-color: rgba(16, 185, 129, 0.4);
  background: rgba(16, 185, 129, 0.1);
}

.stage-status-pill.tone-ready .status-dot {
  background: #10b981;
  box-shadow: 0 0 8px #10b981;
}

.stage-status-pill.tone-live {
  color: #fca5a5;
  border-color: rgba(239, 68, 68, 0.5);
  background: rgba(239, 68, 68, 0.15);
}

.stage-status-pill.tone-live .status-dot {
  background: #ef4444;
  box-shadow: 0 0 10px #ef4444;
  animation: stage-pulse 1s infinite;
}

/* Setup Callout */
.setup-callout {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 18px;
  border-radius: 12px;
  background: linear-gradient(135deg, rgba(234, 88, 12, 0.12) 0%, rgba(168, 85, 247, 0.08) 100%);
  border: 1px solid rgba(234, 88, 12, 0.35);
}

.callout-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: rgba(234, 88, 12, 0.18);
  color: #fb923c;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.callout-copy {
  flex: 1;
}

.callout-copy h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: #fff;
}

.callout-copy p {
  margin: 2px 0 0 0;
  font-size: 12px;
  color: #cbd5e1;
}

.btn-stage-cta {
  background: linear-gradient(135deg, #ea580c, #f97316);
  border: none;
  color: #fff;
  font-size: 12.5px;
  font-weight: 700;
  padding: 9px 16px;
  border-radius: 8px;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 4px 14px rgba(234, 88, 12, 0.3);
}

.btn-stage-cta:hover {
  filter: brightness(1.08);
}

/* Stage Arena */
.stage-arena {
  position: relative;
  border-radius: 16px;
  padding: 20px;
  background:
    radial-gradient(circle at 12% 10%, rgba(234, 88, 12, 0.14), transparent 42%),
    radial-gradient(circle at 88% 15%, rgba(6, 182, 212, 0.12), transparent 40%),
    radial-gradient(circle at 50% 100%, rgba(168, 85, 247, 0.1), transparent 50%),
    #11131a;
  border: 1px solid #262a3a;
  display: flex;
  flex-direction: column;
  gap: 16px;
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
}

.stage-arena.is-live {
  border-color: rgba(239, 68, 68, 0.65);
  box-shadow: 0 0 36px rgba(239, 68, 68, 0.18);
}

.stage-arena.is-locked {
  opacity: 0.8;
}

.arena-top-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.arena-brand {
  display: flex;
  align-items: center;
  gap: 12px;
}

.arena-icon {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: linear-gradient(135deg, #ea580c, #a855f7);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 14px rgba(234, 88, 12, 0.35);
}

.arena-title {
  font-size: 15px;
  font-weight: 700;
  color: #fff;
}

.arena-hint {
  font-size: 12px;
  color: #94a3b8;
}

.mode-switch {
  display: flex;
  background: #0b0c11;
  border: 1px solid #242838;
  border-radius: 10px;
  padding: 4px;
  gap: 4px;
}

.mode-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  font-size: 12px;
  font-weight: 600;
  color: #94a3b8;
  background: transparent;
  border: none;
  border-radius: 7px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.mode-btn.active {
  background: linear-gradient(135deg, #1f2433, #272b3d);
  color: #fff;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
}

.mode-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

/* Pitch Highway Frame */
.highway-frame {
  background: #090a0f;
  border: 1px solid #222638;
  border-radius: 12px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.highway-hud-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.hud-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.hud-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.06em;
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(234, 88, 12, 0.14);
  color: #fb923c;
  border: 1px solid rgba(234, 88, 12, 0.35);
}

.hud-badge.note-pill {
  background: rgba(168, 85, 247, 0.14);
  color: #d8b4fe;
  border-color: rgba(168, 85, 247, 0.35);
}

.hud-badge.cyan {
  background: rgba(6, 182, 212, 0.12);
  color: #38bdf8;
  border-color: rgba(56, 189, 248, 0.35);
}

.hud-cue {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #cbd5e1;
}

.hud-cue.judge-perfect {
  color: #34d399;
  text-shadow: 0 0 10px rgba(52, 211, 153, 0.45);
}

.hud-cue.judge-good {
  color: #38bdf8;
}

/* Canvas Viewport */
.canvas-viewport {
  position: relative;
  width: 100%;
  height: 185px;
  border-radius: 10px;
  overflow: hidden;
  background:
    linear-gradient(180deg, rgba(16, 19, 30, 0.9) 0%, rgba(10, 12, 18, 0.98) 100%);
  border: 1px solid #1e2336;
}

.pitch-canvas {
  width: 100%;
  height: 100%;
  display: block;
}

.countdown-overlay {
  position: absolute;
  inset: 0;
  background: rgba(9, 10, 15, 0.8);
  backdrop-filter: blur(4px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.countdown-num {
  font-size: 56px;
  font-weight: 900;
  line-height: 1;
  background: linear-gradient(135deg, #fbbf24, #ea580c);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.countdown-sub {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #e2e8f0;
}

/* Lyric Cue Strip & Mic Meter */
.lyric-cue-strip {
  display: flex;
  align-items: center;
  gap: 12px;
  background: #10121b;
  border: 1px solid #1e2233;
  border-radius: 8px;
  padding: 8px 12px;
  flex-wrap: wrap;
}

.cue-tag {
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #fb923c;
  background: rgba(234, 88, 12, 0.15);
  padding: 2px 7px;
  border-radius: 4px;
}

.cue-text {
  flex: 1;
  font-size: 12px;
  font-weight: 600;
  color: #e2e8f0;
  letter-spacing: 0.02em;
}

.mic-meter-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
}

.meter-label {
  font-size: 10px;
  font-weight: 700;
  color: #64748b;
}

.meter-track {
  width: 90px;
  height: 7px;
  border-radius: 999px;
  background: #1b1f2e;
  overflow: hidden;
}

.meter-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #10b981, #fbbf24, #ef4444);
  transition: width 0.08s linear;
}

/* Stage Timeline */
.stage-timeline {
  display: flex;
  align-items: center;
  gap: 10px;
}

.time-text {
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: #94a3b8;
  min-width: 36px;
}

.timeline-track {
  flex: 1;
  height: 6px;
  border-radius: 999px;
  background: #1a1d2b;
  overflow: hidden;
}

.timeline-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #ea580c, #38bdf8);
  transition: width 0.25s linear;
}

/* Arena Controls */
.arena-controls {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.btn-perform {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  border-radius: 10px;
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 700;
  color: #fff;
  background: linear-gradient(135deg, #ea580c, #f97316);
  box-shadow: 0 4px 16px rgba(234, 88, 12, 0.35);
  transition: all 0.15s ease;
}

.btn-perform:hover:not(:disabled) {
  filter: brightness(1.08);
  transform: translateY(-1px);
}

.btn-perform.is-recording {
  background: linear-gradient(135deg, #dc2626, #ef4444);
  box-shadow: 0 4px 18px rgba(239, 68, 68, 0.45);
}

.btn-perform:disabled {
  opacity: 0.38;
  cursor: not-allowed;
  box-shadow: none;
  transform: none;
}

.toggle-group {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.stage-toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: #9ca3af;
  cursor: pointer;
}

.stage-toggle input {
  accent-color: #ea580c;
  cursor: pointer;
}

.status-readout {
  margin-left: auto;
  font-size: 12px;
  font-weight: 600;
  color: #38bdf8;
}

/* Upload Mode */
.upload-controls {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.upload-drop-label {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-radius: 10px;
  border: 1px dashed #334155;
  background: #10121b;
  color: #e2e8f0;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}

.upload-drop-label:hover:not(.disabled) {
  border-color: #38bdf8;
  background: rgba(56, 189, 248, 0.08);
}

.upload-drop-label.disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.hidden-file-input {
  display: none;
}

@keyframes stage-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.4;
  }
}

/* Results & Compiled Cover Grid */
.results-stage-grid {
  display: grid;
  grid-template-columns: minmax(300px, 0.9fr) minmax(360px, 1.3fr);
  gap: 16px;
  align-items: start;
}

@media (max-width: 960px) {
  .results-stage-grid {
    grid-template-columns: 1fr;
  }
}

.mix-card,
.scorecard-panel {
  background: #12141c;
  border: 1px solid #242838;
  border-radius: 14px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.scorecard-panel.is-locked {
  opacity: 0.72;
}

.card-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}

.card-title-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

.card-title-group h3 {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
  color: #fff;
}

.card-title-group p {
  margin: 2px 0 0 0;
  font-size: 11.5px;
  color: #8b92a0;
}

.warn-text {
  color: #f59e0b !important;
}

.mix-icon,
.trophy-icon {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.mix-icon {
  background: rgba(56, 189, 248, 0.14);
  color: #38bdf8;
  border: 1px solid rgba(56, 189, 248, 0.3);
}

.trophy-icon {
  background: #1a1c26;
  color: #6b7280;
}

.trophy-icon.ready {
  background: rgba(251, 191, 36, 0.15);
  color: #fbbf24;
  border: 1px solid rgba(251, 191, 36, 0.35);
}

.mock-tag {
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #a855f7;
  background: rgba(168, 85, 247, 0.12);
  border: 1px solid rgba(168, 85, 247, 0.3);
  padding: 3px 8px;
  border-radius: 5px;
}

/* Compiled Mix Player */
.mix-player {
  display: flex;
  align-items: center;
  gap: 12px;
  background: #0b0d13;
  border: 1px solid #1e2232;
  border-radius: 10px;
  padding: 12px;
}

.mix-play-btn {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  border: none;
  background: linear-gradient(135deg, #06b6d4, #3b82f6);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  box-shadow: 0 3px 12px rgba(6, 182, 212, 0.35);
}

.mix-play-btn:hover {
  filter: brightness(1.1);
}

.mix-scrub-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.mix-track-bar {
  height: 8px;
  border-radius: 999px;
  background: #1b1f2e;
  cursor: pointer;
  overflow: hidden;
}

.mix-track-fill {
  height: 100%;
  background: linear-gradient(90deg, #06b6d4, #a855f7);
  border-radius: 999px;
}

.mix-time-row {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: #94a3b8;
}

.mix-sliders {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.balance-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.balance-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: #cbd5e1;
}

.balance-label strong {
  margin-left: auto;
  color: #fff;
}

.mix-slider {
  width: 100%;
  accent-color: #ea580c;
  cursor: pointer;
}

.mix-slider.cyan {
  accent-color: #06b6d4;
}

.raw-take-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid #1e2232;
}

.raw-label {
  font-size: 11px;
  font-weight: 600;
  color: #94a3b8;
}

.raw-audio {
  width: 100%;
  height: 34px;
}

/* Scorecard Header Actions */
.score-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.btn-evaluate {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: linear-gradient(135deg, #ea580c, #f97316);
  color: #fff;
  border: none;
  padding: 8px 14px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 3px 12px rgba(234, 88, 12, 0.3);
}

.btn-evaluate:hover:not(:disabled) {
  filter: brightness(1.08);
}

.btn-evaluate:disabled {
  opacity: 0.38;
  cursor: not-allowed;
  box-shadow: none;
}

.btn-retry {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: #1b1f2e;
  border: 1px solid #2d3347;
  color: #e2e8f0;
  padding: 7px 12px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.btn-retry:hover {
  background: #252a3d;
  color: #fff;
}

.score-error-box {
  font-size: 12px;
  color: #fca5a5;
  background: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.3);
  border-radius: 8px;
  padding: 8px 12px;
}

.score-awaiting {
  font-size: 12.5px;
  color: #94a3b8;
  padding: 16px;
  border-radius: 10px;
  background: #0c0e14;
  border: 1px dashed #24293d;
  text-align: center;
}

/* Arcade Results Card */
.arcade-results {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.results-hero {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 14px;
  border-radius: 12px;
  background: linear-gradient(135deg, #0d0f17 0%, #151824 100%);
  border: 1px solid #262b3d;
}

.rank-emblem {
  width: 72px;
  height: 72px;
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border: 2px solid;
}

.rank-emblem.grade-s {
  background: radial-gradient(circle, rgba(251, 191, 36, 0.25), #151107);
  border-color: #fbbf24;
  color: #fbbf24;
  box-shadow: 0 0 22px rgba(251, 191, 36, 0.3);
}

.rank-emblem.grade-a {
  background: radial-gradient(circle, rgba(52, 211, 153, 0.22), #081510);
  border-color: #34d399;
  color: #34d399;
  box-shadow: 0 0 20px rgba(52, 211, 153, 0.28);
}

.rank-emblem.grade-b {
  background: radial-gradient(circle, rgba(56, 189, 248, 0.22), #08131b);
  border-color: #38bdf8;
  color: #38bdf8;
  box-shadow: 0 0 20px rgba(56, 189, 248, 0.28);
}

.rank-emblem.grade-c {
  background: radial-gradient(circle, rgba(251, 146, 60, 0.22), #190e08);
  border-color: #fb923c;
  color: #fb923c;
}

.rank-emblem.grade-d {
  background: radial-gradient(circle, rgba(248, 113, 113, 0.22), #18080a);
  border-color: #f87171;
  color: #f87171;
}

.rank-letter {
  font-size: 32px;
  font-weight: 900;
  line-height: 1;
}

.rank-caption {
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.1em;
  opacity: 0.85;
  margin-top: 2px;
}

.hero-score-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.total-score-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.total-num {
  font-size: 32px;
  font-weight: 900;
  color: #fff;
  line-height: 1;
}

.total-max {
  font-size: 12px;
  font-weight: 700;
  color: #64748b;
}

.hero-meter {
  height: 9px;
  border-radius: 999px;
  background: #1a1d2b;
  overflow: hidden;
}

.hero-meter-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.6s cubic-bezier(0.16, 1, 0.3, 1);
}

.hero-meter-fill.fill-s {
  background: linear-gradient(90deg, #f59e0b, #fbbf24);
}
.hero-meter-fill.fill-a {
  background: linear-gradient(90deg, #10b981, #34d399);
}
.hero-meter-fill.fill-b {
  background: linear-gradient(90deg, #0284c7, #38bdf8);
}
.hero-meter-fill.fill-c {
  background: linear-gradient(90deg, #ea580c, #fb923c);
}
.hero-meter-fill.fill-d {
  background: linear-gradient(90deg, #dc2626, #f87171);
}

.hero-feedback {
  margin: 2px 0 0 0;
  font-size: 12.5px;
  color: #e2e8f0;
}

.stats-quad {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.stat-tile {
  background: #0e1017;
  border: 1px solid #202436;
  border-radius: 10px;
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.stat-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11.5px;
  color: #94a3b8;
}

.stat-head strong {
  font-size: 13px;
  color: #fff;
}

.stat-bar {
  height: 6px;
  border-radius: 999px;
  background: #1a1e2e;
  overflow: hidden;
}

.stat-fill {
  height: 100%;
  border-radius: 999px;
}

.stat-fill.orange {
  background: linear-gradient(90deg, #ea580c, #fb923c);
}

.stat-fill.cyan {
  background: linear-gradient(90deg, #06b6d4, #38bdf8);
}

.stat-frames {
  font-size: 12.5px;
  font-weight: 700;
  color: #fbbf24;
}

.stat-sub {
  font-size: 10.5px;
  color: #64748b;
}

.hit-stack {
  height: 7px;
  border-radius: 999px;
  display: flex;
  background: #1a1e2e;
  overflow: hidden;
}

.hit-seg.perfect {
  background: #10b981;
}
.hit-seg.good {
  background: #38bdf8;
}
.hit-seg.miss {
  background: #ef4444;
}

.hit-legend {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 10px;
  color: #94a3b8;
}

.hit-legend .dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  margin-right: 4px;
}

.dot.p {
  background: #10b981;
}
.dot.g {
  background: #38bdf8;
}
.dot.m {
  background: #ef4444;
}
</style>
