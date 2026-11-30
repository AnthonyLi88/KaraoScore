<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import {
  PhHouse,
  PhUploadSimple,
  PhMicrophoneStage,
  PhBooks,
  PhFaders,
  PhKeyboard
} from '@phosphor-icons/vue'
import HomeView from './views/HomeView.vue'
import ImportView from './views/ImportView.vue'
import SingView from './views/SingView.vue'
import SettingsModal, { type SettingsState } from './components/SettingsModal.vue'

// Navigation state within HomeApp
const currentNav = ref<'home' | 'import' | 'sing' | 'library'>('home')

// Active Song Information
const activeSongTitle = ref('Midnight City')
const activeSongArtist = ref('M83')

// Active Audio Tracks & Recording States
const audioUrlNormal = ref('')
const audioUrlInstrumental = ref('')
const audioUrlVocals = ref('')
const audioUrlRecording = ref('')
const isRecording = ref(false)

// Settings Modal State
const isSettingsOpen = ref(false)
const settingsTab = ref<'audio' | 'shortcuts' | 'latency' | 'general'>('audio')
const selectedDeviceName = ref('Scarlett Solo')
const selectedSampleRate = ref('48 kHz')

function getDeviceShortName(fullName: string): string {
  if (fullName.includes('Scarlett Solo')) return 'Scarlett Solo'
  if (fullName.includes('Microphone Array')) return 'Microphone Array'
  if (fullName.includes('Blue Yeti')) return 'Blue Yeti'
  if (fullName.includes('Default System')) return 'Default System Mic'
  return fullName.replace(/\s*(USB|\(.*?\)).*/gi, '').trim() || fullName
}

function getSampleRateShortName(rateStr: string): string {
  if (rateStr.includes('48,000')) return '48 kHz'
  if (rateStr.includes('44,100')) return '44.1 kHz'
  if (rateStr.includes('96,000')) return '96 kHz'
  return '48 kHz'
}

function openSettings(tab: 'audio' | 'shortcuts' | 'latency' | 'general'): void {
  settingsTab.value = tab
  isSettingsOpen.value = true
}

function onSettingsSaved(newSettings: SettingsState): void {
  if (newSettings.audioInput) {
    selectedDeviceName.value = getDeviceShortName(newSettings.audioInput)
  }
  if (newSettings.sampleRate) {
    selectedSampleRate.value = getSampleRateShortName(newSettings.sampleRate)
  }
}

function handleGlobalKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    if (isSettingsOpen.value) {
      isSettingsOpen.value = false
      e.preventDefault()
    }
    return
  }

  const target = e.target as HTMLElement | null
  const isInput =
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)

  if (isInput) return

  if (e.ctrlKey || e.metaKey) {
    if (e.key === ',') {
      e.preventDefault()
      openSettings('audio')
    } else if (e.key === '/') {
      e.preventDefault()
      openSettings('shortcuts')
    } else if (e.key === '1') {
      e.preventDefault()
      currentNav.value = 'home'
    } else if (e.key === '2') {
      e.preventDefault()
      currentNav.value = 'import'
    } else if (e.key === '3') {
      e.preventDefault()
      currentNav.value = 'sing'
    } else if (e.key === '4') {
      e.preventDefault()
      currentNav.value = 'library'
    }
  }
}

onMounted(() => {
  try {
    const raw = localStorage.getItem('karaoscore_settings')
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed.audioInput) selectedDeviceName.value = getDeviceShortName(parsed.audioInput)
      if (parsed.sampleRate) selectedSampleRate.value = getSampleRateShortName(parsed.sampleRate)
    }
  } catch {
    // ignore
  }
  window.addEventListener('keydown', handleGlobalKeydown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <div class="app-shell">
    <!-- Left Sidebar -->
    <aside class="sidebar">
      <!-- App Brand -->
      <div class="brand">
        <div class="brand-badge">KS</div>
        <div>
          <div class="brand-title">KaraoScore</div>
          <div class="brand-subtitle">KARAOKE 1.4</div>
        </div>
      </div>

      <!-- Navigation -->
      <nav class="nav-links">
        <button
          class="nav-btn"
          :class="{ active: currentNav === 'home' }"
          @click="currentNav = 'home'"
        >
          <PhHouse :size="16" weight="regular" />
          <span>Home</span>
        </button>
        <button
          class="nav-btn"
          :class="{ active: currentNav === 'import' }"
          @click="currentNav = 'import'"
        >
          <PhUploadSimple :size="16" weight="regular" />
          <span>Import</span>
        </button>
        <button
          class="nav-btn"
          :class="{ active: currentNav === 'sing' }"
          @click="currentNav = 'sing'"
        >
          <PhMicrophoneStage :size="16" weight="regular" />
          <span>Sing</span>
          <span v-if="isRecording" class="nav-live-dot"></span>
        </button>
        <button
          class="nav-btn"
          :class="{ active: currentNav === 'library' }"
          @click="currentNav = 'library'"
        >
          <PhBooks :size="16" weight="regular" />
          <span>Library</span>
        </button>
      </nav>

      <!-- Active Set Box -->
      <div class="active-set">
        <div class="active-set-label">
          <span>NOW SINGING</span>
          <span class="pulse-dot"></span>
        </div>
        <div class="active-set-title">{{ activeSongTitle || 'Midnight City' }}</div>
        <div class="active-set-meta">{{ activeSongArtist || 'M83' }} &bull; 04:03</div>
      </div>

      <div class="sidebar-spacer"></div>

      <!-- Sidebar Footer -->
      <div class="sidebar-footer">
        <button class="footer-btn" @click="openSettings('audio')">
          <PhFaders :size="14" weight="regular" />
          <span>Audio settings</span>
        </button>
        <button class="footer-btn" @click="openSettings('shortcuts')">
          <PhKeyboard :size="14" weight="regular" />
          <span>Shortcuts</span>
        </button>
        <div class="device-pill">
          <span class="pulse-dot"></span>
          <span>{{ selectedDeviceName }} • {{ selectedSampleRate }}</span>
        </div>
      </div>
    </aside>

    <!-- Main Workspace Area -->
    <main class="main-content">
      <HomeView
        v-show="currentNav === 'home'"
        :song-title="activeSongTitle"
        :song-artist="activeSongArtist"
        :audio-url-normal="audioUrlNormal"
        :audio-url-instrumental="audioUrlInstrumental"
        :audio-url-vocals="audioUrlVocals"
        :is-recording="isRecording"
        @navigate="currentNav = $event"
      />

      <ImportView
        v-show="currentNav === 'import'"
        v-model:song-title="activeSongTitle"
        v-model:song-artist="activeSongArtist"
        v-model:audio-url-normal="audioUrlNormal"
        v-model:audio-url-instrumental="audioUrlInstrumental"
        v-model:audio-url-vocals="audioUrlVocals"
        v-model:audio-url-recording="audioUrlRecording"
        v-model:is-recording="isRecording"
        @navigate="currentNav = $event"
      />

      <SingView
        v-show="currentNav === 'sing'"
        v-model:song-title="activeSongTitle"
        v-model:song-artist="activeSongArtist"
        v-model:audio-url-normal="audioUrlNormal"
        v-model:audio-url-instrumental="audioUrlInstrumental"
        v-model:audio-url-vocals="audioUrlVocals"
        v-model:audio-url-recording="audioUrlRecording"
        v-model:is-recording="isRecording"
        @navigate="currentNav = $event"
      />

      <!-- Library View Placeholder -->
      <div v-show="currentNav === 'library'" class="library-placeholder">
        <header class="page-header">
          <div>
            <h1>Library</h1>
            <p class="subtitle">All imported songs and practice recordings</p>
          </div>
        </header>
        <div class="panel placeholder-panel">
          <div class="placeholder-icon">
            <PhBooks :size="36" weight="regular" />
          </div>
          <h3>Song Library</h3>
          <p>Your library contains your imported tracks. Import a new song or return to Home to start singing.</p>
          <button class="btn btn-primary" @click="currentNav = 'import'">Import a song</button>
        </div>
      </div>
    </main>

    <!-- Settings & Shortcuts Modal -->
    <SettingsModal
      v-model:is-open="isSettingsOpen"
      :initial-tab="settingsTab"
      @save="onSettingsSaved"
    />
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  width: 100vw;
  height: 100vh;
  background-color: #0d0e12;
  color: #e5e7eb;
  overflow: hidden;
}

/* Sidebar */
.sidebar {
  width: 240px;
  background: #14151b;
  border-right: 1px solid #20222c;
  display: flex;
  flex-direction: column;
  padding: 20px 16px;
  flex-shrink: 0;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 24px;
}

.brand-badge {
  width: 28px;
  height: 28px;
  background-color: #ea580c;
  color: #fff;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 13px;
}

.brand-title {
  font-weight: 700;
  font-size: 15px;
  color: #fff;
  line-height: 1.1;
}

.brand-subtitle {
  font-size: 9.5px;
  letter-spacing: 0.08em;
  color: #8b92a0;
  font-weight: 600;
}

.nav-links {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.nav-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  background: transparent;
  border: none;
  color: #8b92a0;
  padding: 9px 12px;
  font-size: 13px;
  font-weight: 500;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.nav-btn:hover {
  background: #1e202a;
  color: #fff;
}

.nav-btn.active {
  background: #1e202a;
  color: #fff;
  font-weight: 600;
}

.nav-live-dot {
  margin-left: auto;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #ef4444;
  box-shadow: 0 0 8px #ef4444;
}

.active-set {
  margin-top: 24px;
  background: #101116;
  border: 1px solid #20222c;
  border-radius: 6px;
  padding: 12px;
}

.active-set-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 9px;
  letter-spacing: 0.08em;
  color: #6b7280;
  font-weight: 700;
  margin-bottom: 4px;
}

.pulse-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: #ea580c;
}

.active-set-title {
  font-size: 13px;
  font-weight: 600;
  color: #fff;
}

.active-set-meta {
  font-size: 11px;
  color: #8b92a0;
  margin-top: 2px;
}

.sidebar-spacer {
  flex: 1;
}

.sidebar-footer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.footer-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  background: transparent;
  border: none;
  color: #8b92a0;
  font-size: 11.5px;
  padding: 5px 8px;
  cursor: pointer;
  border-radius: 4px;
}

.footer-btn:hover {
  color: #fff;
  background: #1a1c24;
}

.device-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: #6b7280;
  padding: 6px 8px;
  background: #101116;
  border-radius: 4px;
  border: 1px solid #1a1c24;
}

/* Main Workspace */
.main-content {
  flex: 1;
  padding: 24px 32px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

/* Library Placeholder */
.library-placeholder {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.placeholder-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 48px 24px;
  gap: 12px;
}

.placeholder-icon {
  width: 64px;
  height: 64px;
  border-radius: 12px;
  background: #1e202a;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 4px;
  color: #ea580c;
}

.placeholder-panel h3 {
  font-size: 16px;
  font-weight: 700;
  color: #fff;
  margin: 0;
}

.placeholder-panel p {
  font-size: 13px;
  color: #8b92a0;
  max-width: 380px;
  margin: 0 0 8px 0;
}

/* Button Primitives */
.btn {
  font-size: 12.5px;
  font-weight: 600;
  border-radius: 6px;
  cursor: pointer;
  border: none;
  padding: 8px 16px;
  transition: all 0.15s ease;
}

.btn-primary {
  background-color: #ea580c;
  color: #fff;
}

.btn-primary:hover {
  background-color: #f97316;
}

.panel {
  background: #14151b;
  border: 1px solid #20222c;
  border-radius: 8px;
  padding: 18px;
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
</style>
