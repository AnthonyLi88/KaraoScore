<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { PhWaveform, PhInfo, PhMicrophoneStage, PhArrowRight } from '@phosphor-icons/vue'

// Synchronized song metadata (2-way bound with App shell)
const songTitle = defineModel<string>('songTitle', { default: 'Midnight City' })
const songArtist = defineModel<string>('songArtist', { default: 'M83' })

const emit = defineEmits<{
  (e: 'navigate', tab: 'home' | 'import' | 'sing' | 'library'): void
}>()

const songYear = ref('2011')
const songBpm = ref('105')
const songKey = ref('B minor')

// Track A: Original Song States
const urlNormal = ref('')
const statusNormal = ref('')
const audioUrlNormal = defineModel<string>('audioUrlNormal', { default: '' })
const normalFileName = ref('')
const tabNormal = ref<'url' | 'file'>('url')

// Track B: Instrumental States
const urlInstrumental = ref('')
const statusInstrumental = ref('')
const audioUrlInstrumental = defineModel<string>('audioUrlInstrumental', { default: '' })
const instrumentalFileName = ref('')
const tabInstrumental = ref<'url' | 'file' | 'demucs'>('file')
const isExtractingDemucs = ref(false)

// Shared Stage States (populated by test folder quick-loader or Singing Stage)
const isRecording = defineModel<boolean>('isRecording', { default: false })
const audioUrlRecording = defineModel<string>('audioUrlRecording', { default: '' })

// Vocal Isolation States
const statusVocals = ref('')
const audioUrlVocals = defineModel<string>('audioUrlVocals', { default: '' })

// Gate singing stage readiness until Original song, Instrumental, and Isolated vocals are ready
const isStageReady = computed(() => {
  return Boolean(audioUrlNormal.value && audioUrlInstrumental.value && audioUrlVocals.value)
})

const canEnterStage = computed(() => {
  return isStageReady.value || Boolean(audioUrlVocals.value && audioUrlRecording.value)
})

// Test Asset Folder States
const availableTestFolders = ref<Array<{ name: string; path: string }>>([])
const selectedTestFolderPath = ref('')
const isLoadingTestFolder = ref(false)
const testFolderMessage = ref('')
const testFolderMessageType = ref<'success' | 'warning' | 'error'>('success')

const refreshTestFolders = async () => {
  try {
    if (window.api?.getTestAssetFolders) {
      availableTestFolders.value = await window.api.getTestAssetFolders()
    }
  } catch (err) {
    console.warn('Could not load test asset folders:', err)
  }
}

onMounted(() => {
  refreshTestFolders()
})

const onTestFolderSelect = async () => {
  if (!selectedTestFolderPath.value) return
  await loadTestFolder(selectedTestFolderPath.value)
}

const handleBrowseTestFolder = async () => {
  await loadTestFolder()
}

const loadTestFolder = async (folderPath?: string) => {
  isLoadingTestFolder.value = true
  testFolderMessage.value = ''
  try {
    const result = await window.api.loadTestFolder(folderPath)
    if (result.canceled) return

    if (!result.success) {
      testFolderMessageType.value = 'error'
      testFolderMessage.value = result.error || 'Failed to load test asset folder.'
      return
    }

    let loadedCount = 0

    // 1. Original Song (Track A)
    if (result.trackNormal) {
      audioUrlNormal.value = result.trackNormal.audioUrl
      normalFileName.value = result.trackNormal.fileName
      statusNormal.value = `Ready (${result.trackNormal.fileName})`
      tabNormal.value = 'file'
      loadedCount++
    } else {
      audioUrlNormal.value = ''
      normalFileName.value = ''
      statusNormal.value = ''
    }

    // 2. Instrumental (Track B)
    if (result.trackInstrumental) {
      audioUrlInstrumental.value = result.trackInstrumental.audioUrl
      instrumentalFileName.value = result.trackInstrumental.fileName
      statusInstrumental.value = `Ready (${result.trackInstrumental.fileName})`
      tabInstrumental.value = 'file'
      loadedCount++
    } else {
      audioUrlInstrumental.value = ''
      instrumentalFileName.value = ''
      statusInstrumental.value = ''
    }

    // 3. Pre-loaded User Vocals (passed into Singing Stage)
    if (result.trackRecording) {
      audioUrlRecording.value = result.trackRecording.audioUrl
      loadedCount++
    } else {
      audioUrlRecording.value = ''
    }

    // 4. Isolated Vocals (if detected in test assets)
    if (result.trackVocals) {
      audioUrlVocals.value = result.trackVocals.audioUrl
      statusVocals.value = `Ready (${result.trackVocals.fileName})`
    } else {
      audioUrlVocals.value = ''
      statusVocals.value = ''
    }

    // Update folder dropdown selection and list
    if (result.folderPath) {
      selectedTestFolderPath.value = result.folderPath
    }
    await refreshTestFolders()

    if (result.missing && result.missing.length > 0) {
      testFolderMessageType.value = 'warning'
      testFolderMessage.value = `Loaded ${loadedCount} track(s) from "${result.folderName}". Missing: ${result.missing.join(', ')}.`
    } else {
      testFolderMessageType.value = 'success'
      testFolderMessage.value = `Loaded test tracks & vocals from "${result.folderName}" — ready for the Singing Stage!`
    }
  } catch (err: any) {
    console.error('Error loading test asset folder:', err)
    testFolderMessageType.value = 'error'
    testFolderMessage.value = err.message || 'Error loading test asset folder.'
  } finally {
    isLoadingTestFolder.value = false
  }
}

// File Selection Handler
const onFileSelected = (event: Event, type: 'normal' | 'instrumental') => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  if (type === 'normal') {
    normalFileName.value = file.name
  } else if (type === 'instrumental') {
    instrumentalFileName.value = file.name
  }
  handleFileUpload(event, type)
}

const downloadAudio = async (type: 'normal' | 'instrumental'): Promise<void> => {
  const url = type === 'normal' ? urlNormal.value : urlInstrumental.value
  if (!url) return

  if (type === 'normal') {
    statusNormal.value = 'Downloading...'
    audioUrlNormal.value = ''
  } else {
    statusInstrumental.value = 'Downloading...'
    audioUrlInstrumental.value = ''
  }

  const result = await window.api.downloadAudio(url, type)

  if (type === 'normal') {
    if (result.success && result.audioUrl) {
      statusNormal.value = 'Ready'
      audioUrlNormal.value = result.audioUrl
    } else {
      statusNormal.value = `Error: ${result.error}`
    }
  } else {
    if (result.success && result.audioUrl) {
      statusInstrumental.value = 'Ready'
      audioUrlInstrumental.value = result.audioUrl
    } else {
      statusInstrumental.value = `Error: ${result.error}`
    }
  }
}

const handleFileUpload = async (event: Event, type: 'normal' | 'instrumental') => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  if (type === 'normal') {
    statusNormal.value = `Normalizing: ${file.name}...`
    audioUrlNormal.value = ''
  } else if (type === 'instrumental') {
    statusInstrumental.value = `Normalizing: ${file.name}...`
    audioUrlInstrumental.value = ''
  }

  const result = await window.api.normalizeAudio(file, type)

  if (type === 'normal') {
    if (result.success && result.audioUrl) {
      statusNormal.value = 'Ready'
      audioUrlNormal.value = result.audioUrl
    } else {
      statusNormal.value = `Error: ${result.error}`
    }
  } else if (type === 'instrumental') {
    if (result.success && result.audioUrl) {
      statusInstrumental.value = 'Ready'
      audioUrlInstrumental.value = result.audioUrl
    } else {
      statusInstrumental.value = `Error: ${result.error}`
    }
  }
}

const isolateVocalsPhase = async () => {
  statusVocals.value = 'Isolating vocals via Phase Cancellation...'
  audioUrlVocals.value = ''
  const result = await window.api.isolateVocalsPhase()
  if (result.success && result.audioUrl) {
    statusVocals.value = 'Success (Phase)!'
    audioUrlVocals.value = result.audioUrl
  } else {
    statusVocals.value = `Error: ${result.error}`
  }
}

const isolateVocalsDemucs = async () => {
  statusVocals.value = 'Checking AI dependencies...'
  const envCheck = await window.api.checkDemucsEnv()

  if (envCheck.status === 'missing_python') {
    statusVocals.value = 'Error: Python 3 is required!'
    alert('Python 3 is required to use Demucs AI. Please install it from python.org, then try again.')
    return
  }

  if (envCheck.status === 'needs_install') {
    statusVocals.value = 'Installing AI models (please wait)...'
    const installResult = await window.api.installDemucs()
    if (!installResult.success) {
      statusVocals.value = `Install Error: ${installResult.error}`
      return
    }
  }

  statusVocals.value = 'Isolating vocals via Demucs AI (takes a moment)...'
  audioUrlVocals.value = ''
  const result = await window.api.isolateVocalsDemucs('normal')
  if (result.success && result.audioUrl) {
    statusVocals.value = 'Success (Demucs AI)!'
    audioUrlVocals.value = result.audioUrl

    // If Track B is set to Demucs AI or has no instrumental yet, populate it from Demucs output!
    if ((tabInstrumental.value === 'demucs' || !audioUrlInstrumental.value) && result.instrumentalUrl) {
      statusInstrumental.value = 'Ready (Demucs AI)'
      audioUrlInstrumental.value = result.instrumentalUrl
      instrumentalFileName.value = 'Demucs Instrumental (AI)'
    }
  } else {
    statusVocals.value = `Error: ${result.error}`
  }
}

const extractInstrumentalDemucs = async () => {
  if (!audioUrlNormal.value) return

  statusInstrumental.value = 'Checking AI dependencies...'
  const envCheck = await window.api.checkDemucsEnv()

  if (envCheck.status === 'missing_python') {
    statusInstrumental.value = 'Error: Python 3 is required!'
    alert('Python 3 is required to use Demucs AI. Please install it from python.org, then try again.')
    return
  }

  if (envCheck.status === 'needs_install') {
    statusInstrumental.value = 'Installing AI models (please wait)...'
    const installResult = await window.api.installDemucs()
    if (!installResult.success) {
      statusInstrumental.value = `Install Error: ${installResult.error}`
      return
    }
  }

  isExtractingDemucs.value = true
  statusInstrumental.value = 'Separating instrumental via Demucs AI (takes a moment)...'
  audioUrlInstrumental.value = ''

  const result = await window.api.isolateVocalsDemucs('normal')
  isExtractingDemucs.value = false

  if (result.success && result.instrumentalUrl) {
    statusInstrumental.value = 'Ready (Demucs AI)'
    audioUrlInstrumental.value = result.instrumentalUrl
    instrumentalFileName.value = 'Demucs Instrumental (AI)'

    // Demucs separates both vocals and backing track at the same time
    if (!audioUrlVocals.value && result.audioUrl) {
      audioUrlVocals.value = result.audioUrl
      statusVocals.value = 'Success (Demucs AI)!'
    }
  } else {
    statusInstrumental.value = `Error: ${result.error || 'Failed to extract instrumental'}`
  }
}
</script>

<template>
  <div class="import-view">
    <!-- Header -->
    <header class="page-header">
      <div>
        <h1>Import &amp; Track Setup</h1>
        <p class="subtitle">Load original stems, separate vocals, or quick-load test tracks before launching the Singing Stage.</p>
      </div>
      <div class="header-status">
        <span class="status-dot" :class="{ 'recording-dot': isRecording, 'disabled-dot': !canEnterStage }"></span>
        <span>{{ isRecording ? 'Recording active' : canEnterStage ? 'Stage ready' : 'Setup tracks' }}</span>
      </div>
    </header>

    <!-- Step Indicator Bar -->
    <div class="steps-bar">
      <span class="step-item done">&check; 01 Song details</span>
      <span class="step-divider">&mdash;</span>
      <span class="step-item active">02 Source tracks &amp; isolation</span>
      <span class="step-divider">&mdash;</span>
      <button class="step-link-btn" @click="emit('navigate', 'sing')">
        <span>03 Sing &amp; score</span>
        <PhArrowRight :size="12" weight="bold" />
      </button>
    </div>

    <!-- Two-Column Grid -->
    <div class="grid-container">
      <!-- Left Column: Song Details -->
      <section class="panel song-panel">
        <div class="panel-title-row">
          <h2>Song details</h2>
          <span class="badge-accent">Metadata found</span>
        </div>

        <!-- Artwork Box -->
        <div class="artwork-card">
          <div class="waveform-icon">
            <PhWaveform :size="32" weight="bold" />
          </div>
          <span class="artwork-text">AUTO ARTWORK &bull; 1200&times;1200</span>
        </div>

        <!-- Metadata Form -->
        <div class="form-group">
          <label>TITLE</label>
          <input v-model="songTitle" type="text" placeholder="Title" />
        </div>

        <div class="form-group">
          <label>ARTIST</label>
          <input v-model="songArtist" type="text" placeholder="Artist" />
        </div>

        <div class="form-row">
          <div class="form-group">
            <label>YEAR</label>
            <input v-model="songYear" type="text" placeholder="Year" />
          </div>
          <div class="form-group">
            <label>BPM</label>
            <input v-model="songBpm" type="text" placeholder="BPM" />
          </div>
        </div>

        <div class="form-group">
          <label>KEY</label>
          <input v-model="songKey" type="text" placeholder="Key" />
        </div>

        <div class="info-note">
          Tempo and key will be verified again after both sources finish processing.
        </div>
      </section>

      <!-- Right Column: Audio Sources & Vocal Isolation -->
      <section class="sources-column">
        <!-- Test Assets Quick-Loader -->
        <div class="panel test-assets-panel">
          <div class="test-assets-header">
            <div class="test-title-row">
              <span class="test-badge">🧪 TEST ASSETS</span>
              <span class="test-title">Load Test Folder</span>
            </div>
            <p class="test-desc">Select a test folder to auto-populate the original track, instrumental, and user vocals.</p>
          </div>

          <div class="test-assets-controls">
            <select
              v-model="selectedTestFolderPath"
              class="test-select"
              :disabled="isLoadingTestFolder"
              @change="onTestFolderSelect"
            >
              <option value="" disabled>Select test folder...</option>
              <option v-for="folder in availableTestFolders" :key="folder.path" :value="folder.path">
                📁 {{ folder.name }}
              </option>
            </select>

            <button
              class="btn btn-test-browse"
              :disabled="isLoadingTestFolder"
              @click="handleBrowseTestFolder"
            >
              <span>{{ isLoadingTestFolder ? 'Loading...' : '📁 Browse Folder...' }}</span>
            </button>
          </div>

          <!-- Status or feedback message -->
          <div v-if="testFolderMessage" class="test-message" :class="'msg-' + testFolderMessageType">
            <span class="msg-icon">{{ testFolderMessageType === 'success' ? '✓' : testFolderMessageType === 'warning' ? '⚠' : '✕' }}</span>
            <span>{{ testFolderMessage }}</span>
          </div>
        </div>

        <!-- Track A: Original Song / Normal Track -->
        <div class="panel track-panel">
          <div class="track-header">
            <span class="tag-letter">A</span>
            <div class="track-info">
              <h3>Original song</h3>
              <p>Full track with vocals. Used for audio reference and vocal isolation.</p>
            </div>
            <span v-if="statusNormal" class="track-status">{{ statusNormal }}</span>
          </div>

          <!-- Tabs: URL vs File -->
          <div class="tabs">
            <button
              class="tab"
              :class="{ active: tabNormal === 'url' }"
              @click="tabNormal = 'url'"
            >
              YouTube URL
            </button>
            <button
              class="tab"
              :class="{ active: tabNormal === 'file' }"
              @click="tabNormal = 'file'"
            >
              Local file
            </button>
          </div>

          <!-- YouTube URL Input -->
          <div v-if="tabNormal === 'url'" class="input-action-row">
            <input
              v-model="urlNormal"
              type="text"
              placeholder="Enter YouTube URL"
              class="text-input"
            />
            <button class="btn btn-secondary" @click="downloadAudio('normal')">
              Download
            </button>
          </div>

          <!-- Local File Input -->
          <div v-else class="input-action-row">
            <input
              type="file"
              accept="audio/*"
              class="file-input"
              @change="(e) => onFileSelected(e, 'normal')"
            />
          </div>

          <!-- Audio Player -->
          <div v-if="audioUrlNormal" class="player-wrap">
            <audio :src="audioUrlNormal" controls class="audio-control"></audio>
          </div>
        </div>

        <!-- Track B: Instrumental Track -->
        <div class="panel track-panel">
          <div class="track-header">
            <span class="tag-letter">B</span>
            <div class="track-info">
              <h3>Instrumental track</h3>
              <p>Playback bed the singer performs over. No guide vocal.</p>
            </div>
            <span v-if="statusInstrumental" class="track-status">{{ statusInstrumental }}</span>
          </div>

          <!-- Tabs: URL vs File vs Demucs AI -->
          <div class="tabs">
            <button
              class="tab"
              :class="{ active: tabInstrumental === 'url' }"
              @click="tabInstrumental = 'url'"
            >
              YouTube URL
            </button>
            <button
              class="tab"
              :class="{ active: tabInstrumental === 'file' }"
              @click="tabInstrumental = 'file'"
            >
              Local file
            </button>
            <button
              class="tab"
              :class="{ active: tabInstrumental === 'demucs' }"
              @click="tabInstrumental = 'demucs'"
            >
              Demucs AI
            </button>
          </div>

          <!-- YouTube URL Input -->
          <div v-if="tabInstrumental === 'url'" class="input-action-row">
            <input
              v-model="urlInstrumental"
              type="text"
              placeholder="Enter YouTube URL"
              class="text-input"
            />
            <button class="btn btn-secondary" @click="downloadAudio('instrumental')">
              Download
            </button>
          </div>

          <!-- Local File Input -->
          <div v-else-if="tabInstrumental === 'file'" class="input-action-row">
            <input
              type="file"
              accept="audio/*"
              class="file-input"
              @change="(e) => onFileSelected(e, 'instrumental')"
            />
          </div>

          <!-- Demucs AI Extraction Option -->
          <div v-else-if="tabInstrumental === 'demucs'" class="demucs-track-action">
            <div v-if="!audioUrlNormal" class="demucs-hint">
              <PhInfo :size="15" weight="regular" />
              <span>Load <strong>Track A (Original song)</strong> first to extract the instrumental using Demucs AI.</span>
            </div>
            <div v-else class="demucs-ready-row">
              <button
                class="btn btn-isolate demucs"
                :disabled="isExtractingDemucs"
                @click="extractInstrumentalDemucs"
              >
                <span v-if="isExtractingDemucs">Extracting Instrumental (AI)...</span>
                <span v-else>{{ audioUrlInstrumental && instrumentalFileName === 'Demucs Instrumental (AI)' ? 'Re-extract Instrumental with Demucs' : 'Separate Instrumental with Demucs' }}</span>
              </button>
              <span class="demucs-note">Uses AI to separate backing music from Track A</span>
            </div>
          </div>

          <!-- Audio Player -->
          <div v-if="audioUrlInstrumental" class="player-wrap">
            <span v-if="tabInstrumental === 'demucs'" class="preview-tag">Demucs Instrumental:</span>
            <audio :src="audioUrlInstrumental" controls class="audio-control"></audio>
          </div>
        </div>

        <!-- Vocal Isolation & Actions -->
        <div class="panel actions-panel">
          <div class="actions-left">
            <h3>Vocal Isolation &amp; Validation</h3>
            <p class="desc-text">
              Generate isolated vocals from your tracks using Phase Cancellation or Demucs AI.
            </p>

            <!-- Isolation Action Buttons -->
            <div class="isolation-btn-row">
              <button
                class="btn btn-isolate phase"
                :disabled="!audioUrlNormal || !audioUrlInstrumental"
                @click="isolateVocalsPhase"
              >
                Isolate Vocals (Phase)
              </button>
              <button
                class="btn btn-isolate demucs"
                :disabled="!audioUrlNormal"
                @click="isolateVocalsDemucs"
              >
                Isolate Vocals (Demucs AI)
              </button>
            </div>

            <!-- Status Message -->
            <div v-if="statusVocals" class="status-msg">
              {{ statusVocals }}
            </div>

            <!-- Isolated Audio Player -->
            <div v-if="audioUrlVocals" class="player-wrap">
              <span class="preview-tag">Isolated Vocals:</span>
              <audio :src="audioUrlVocals" controls class="audio-control"></audio>
            </div>
          </div>

          <!-- Stage Navigation CTA -->
          <div class="actions-right">
            <button class="btn btn-primary btn-stage-launch" @click="emit('navigate', 'sing')">
              <PhMicrophoneStage :size="15" weight="fill" />
              <span>{{ canEnterStage ? 'Launch Singing Stage' : 'Go to Singing Stage' }}</span>
              <PhArrowRight :size="13" weight="bold" />
            </button>
            <span v-if="audioUrlRecording" class="preloaded-hint">
              Test vocal take pre-loaded for scoring
            </span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.import-view {
  display: flex;
  flex-direction: column;
}

/* Page Header */
.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.page-header h1 {
  font-size: 20px;
  font-weight: 700;
  color: #fff;
  margin: 0;
}

.subtitle {
  font-size: 12.5px;
  color: #8b92a0;
  margin: 4px 0 0 0;
}

.header-status {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  color: #8b92a0;
  background: #14151b;
  border: 1px solid #20222c;
  padding: 6px 12px;
  border-radius: 20px;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background-color: #ea580c;
}

/* Buttons and Panels */
.btn {
  font-size: 12.5px;
  font-weight: 600;
  border-radius: 6px;
  cursor: pointer;
  border: none;
  transition: all 0.15s ease;
}

.btn-primary {
  background-color: #ea580c;
  color: #fff;
}

.btn-primary:hover {
  background-color: #f97316;
}

.btn-secondary {
  background: #1e202a;
  border: 1px solid #2d3140;
  color: #e5e7eb;
}

.btn-secondary:hover {
  background: #282b39;
}

.panel {
  background: #14151b;
  border: 1px solid #20222c;
  border-radius: 8px;
  padding: 18px;
}

/* Step Bar */
.steps-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  background: #14151b;
  border: 1px solid #20222c;
  border-radius: 6px;
  padding: 9px 16px;
  margin-bottom: 20px;
  font-size: 12.5px;
}

.step-item {
  color: #6b7280;
  font-weight: 500;
}

.step-item.active {
  color: #ea580c;
  font-weight: 600;
}

.step-item.done {
  color: #e5e7eb;
}

.step-divider {
  color: #383c4e;
}

.step-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: rgba(234, 88, 12, 0.12);
  border: 1px solid rgba(234, 88, 12, 0.35);
  color: #fb923c;
  font-size: 12px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.step-link-btn:hover {
  background: rgba(234, 88, 12, 0.22);
  color: #fff;
}

/* 2-Column Grid */
.grid-container {
  display: flex;
  gap: 20px;
  align-items: flex-start;
}

/* Left Panel: Song Details */
.song-panel {
  width: 320px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.panel-title-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.panel-title-row h2 {
  font-size: 15px;
  font-weight: 600;
  color: #fff;
  margin: 0;
}

.badge-accent {
  font-size: 10px;
  font-weight: 600;
  background: #2b1713;
  color: #ea580c;
  padding: 2px 7px;
  border-radius: 4px;
  letter-spacing: 0.04em;
}

.artwork-card {
  height: 120px;
  background: #0f1014;
  border: 1px dashed #20222c;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.waveform-icon {
  color: #ea580c;
  display: flex;
  align-items: center;
  justify-content: center;
}

.artwork-text {
  font-size: 9px;
  color: #6b7280;
  letter-spacing: 0.08em;
  font-weight: 600;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.form-group label {
  font-size: 10px;
  font-weight: 600;
  color: #6b7280;
}

.form-group input {
  background: #0f1014;
  border: 1px solid #20222c;
  border-radius: 5px;
  padding: 7px 10px;
  font-size: 13px;
  color: #fff;
  outline: none;
}

.form-group input:focus {
  border-color: #383c4e;
}

.form-row {
  display: flex;
  gap: 10px;
}

.form-row .form-group {
  flex: 1;
}

.info-note {
  font-size: 11px;
  color: #6b7280;
  line-height: 1.4;
  margin-top: 4px;
}

/* Right Column */
.sources-column {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* Test Assets Quick-Loader Panel */
.test-assets-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: linear-gradient(180deg, #181922 0%, #14151b 100%);
  border: 1px solid #2b2e3c;
  border-radius: 8px;
  position: relative;
  overflow: hidden;
  padding: 16px 18px;
}

.test-assets-panel::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: linear-gradient(90deg, #ea580c, #f97316, #fb923c);
}

.test-assets-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.test-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.test-badge {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
  background: #2b1713;
  color: #ea580c;
  padding: 3px 8px;
  border-radius: 4px;
  border: 1px solid rgba(234, 88, 12, 0.3);
}

.test-title {
  font-size: 14px;
  font-weight: 600;
  color: #fff;
}

.test-desc {
  font-size: 12px;
  color: #8b92a0;
  margin: 0;
}

.test-assets-controls {
  display: flex;
  gap: 10px;
  align-items: center;
}

.test-select {
  flex: 1;
  background: #0f1014;
  border: 1px solid #282b39;
  border-radius: 6px;
  color: #e5e7eb;
  padding: 8px 12px;
  font-size: 12.5px;
  outline: none;
  cursor: pointer;
  transition: border-color 0.15s ease;
}

.test-select:focus {
  border-color: #ea580c;
}

.btn-test-browse {
  background: #1e202a;
  border: 1px solid #2d3140;
  color: #e5e7eb;
  padding: 8px 16px;
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.btn-test-browse:hover:not(:disabled) {
  background: #282b39;
  border-color: #3f4459;
  color: #fff;
}

.btn-test-browse:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.test-message {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  padding: 7px 12px;
  border-radius: 5px;
  line-height: 1.4;
}

.msg-success {
  background: rgba(34, 197, 94, 0.12);
  border: 1px solid rgba(34, 197, 94, 0.3);
  color: #4ade80;
}

.msg-warning {
  background: rgba(234, 179, 8, 0.12);
  border: 1px solid rgba(234, 179, 8, 0.3);
  color: #fde047;
}

.msg-error {
  background: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.3);
  color: #f87171;
}

.msg-icon {
  font-weight: 700;
  font-size: 12px;
}

.track-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.track-header {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.tag-letter {
  width: 22px;
  height: 22px;
  background: #2b1713;
  color: #ea580c;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 11px;
  flex-shrink: 0;
}

.track-info {
  flex: 1;
}

.track-info h3 {
  font-size: 14px;
  font-weight: 600;
  color: #fff;
  margin: 0 0 2px 0;
}

.track-info p {
  font-size: 12px;
  color: #8b92a0;
  margin: 0;
}

.track-status {
  font-size: 11px;
  color: #ea580c;
  font-weight: 500;
}

.tabs {
  display: flex;
  background: #101116;
  border: 1px solid #20222c;
  border-radius: 5px;
  padding: 3px;
}

.tab {
  flex: 1;
  background: transparent;
  border: none;
  color: #8b92a0;
  padding: 6px;
  font-size: 12px;
  font-weight: 500;
  border-radius: 4px;
  cursor: pointer;
}

.tab.active {
  background: #1e202a;
  color: #fff;
}

.tab:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.input-action-row {
  display: flex;
  gap: 8px;
}

.text-input {
  flex: 1;
  background: #0f1014;
  border: 1px solid #20222c;
  border-radius: 5px;
  padding: 7px 10px;
  font-size: 12.5px;
  color: #fff;
  outline: none;
}

.text-input:focus {
  border-color: #383c4e;
}

.file-input {
  font-size: 12px;
  color: #9ca3af;
  padding: 4px 0;
}

.player-wrap {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.preview-tag {
  font-size: 11px;
  font-weight: 600;
  color: #ea580c;
}

.audio-control {
  width: 100%;
  height: 36px;
}

/* Actions Panel */
.actions-panel {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
}

.actions-left {
  flex: 1;
}

.actions-left h3 {
  font-size: 14px;
  font-weight: 600;
  color: #fff;
  margin: 0 0 2px 0;
}

.desc-text {
  font-size: 12px;
  color: #8b92a0;
  margin: 0 0 10px 0;
}

.isolation-btn-row {
  display: flex;
  gap: 10px;
  margin-bottom: 6px;
}

.btn-isolate {
  padding: 8px 14px;
  font-size: 12px;
  font-weight: 600;
  border-radius: 5px;
  cursor: pointer;
  border: 1px solid #2d3140;
  background: #191b22;
  color: #e5e7eb;
}

.btn-isolate:hover:not(:disabled) {
  background: #252834;
  border-color: #ea580c;
}

.btn-isolate:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.btn-isolate.demucs {
  border-color: #ea580c;
  color: #ea580c;
  background: #231612;
}

.btn-isolate.demucs:hover:not(:disabled) {
  background: #331e17;
}

/* Demucs Option inside Track B */
.demucs-track-action {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 4px 0;
}

.demucs-hint {
  display: flex;
  align-items: center;
  gap: 8px;
  background: rgba(245, 158, 11, 0.08);
  border: 1px solid rgba(245, 158, 11, 0.25);
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 12px;
  color: #f59e0b;
}

.demucs-ready-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.demucs-note {
  font-size: 11.5px;
  color: #8b92a0;
}

.status-msg {
  font-size: 11.5px;
  color: #ea580c;
  margin-top: 4px;
}

.actions-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  min-width: 190px;
}

.btn-stage-launch {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 10px 16px;
  box-shadow: 0 3px 12px rgba(234, 88, 12, 0.3);
}

.preloaded-hint {
  font-size: 11px;
  font-weight: 600;
  color: #34d399;
}

.recording-dot {
  background: #ef4444 !important;
  box-shadow: 0 0 8px #ef4444 !important;
  animation: rec-pulse 1s infinite;
}

.disabled-dot {
  background-color: #4b5563 !important;
}

@keyframes rec-pulse {
  0%, 100% {
    opacity: 1;
  }
  50% {
    opacity: 0.4;
  }
}
</style>
