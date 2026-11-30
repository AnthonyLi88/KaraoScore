<script setup lang="ts">
import { ref, computed } from 'vue'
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
  PhTrophy
} from '@phosphor-icons/vue'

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

// Stage modes
const stageMode = ref<'live' | 'upload'>('live')
const playBackingWhileRecording = ref(true)
const enableCountdown = ref(true)
const statusRecording = ref('')
const recordingFileName = ref('')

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

    <!-- Main Arcade Stage Shell -->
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

      <!-- Stage Highway Placeholder / Interactive HUD Preview -->
      <div class="highway-frame">
        <div class="highway-hud-top">
          <span class="hud-badge">
            <PhFire :size="13" weight="fill" />
            <span>COMBO x0</span>
          </span>
          <span class="hud-cue">
            <PhWaveform :size="14" weight="bold" />
            <span>{{ isRecording ? 'SING ALONG WITH GUIDE MELODY' : 'PITCH HIGHWAY READY' }}</span>
          </span>
          <span class="hud-badge cyan">
            <PhTrophy :size="13" weight="fill" />
            <span>{{ canScore ? 'READY TO SCORE' : 'AWAITING VOCAL TAKE' }}</span>
          </span>
        </div>

        <div class="highway-placeholder">
          <p v-if="statusRecording" class="stage-status-note">{{ statusRecording }}</p>
          <p v-else class="stage-status-note">
            {{ stageMode === 'live' ? 'Press Start Performance below to begin singing.' : 'Choose a pre-recorded vocal take to score.' }}
          </p>
          <p v-if="recordingFileName" class="stage-file-note">Loaded take: {{ recordingFileName }}</p>
        </div>

        <div class="arena-controls-placeholder">
          <label class="stage-toggle">
            <input v-model="playBackingWhileRecording" type="checkbox" :disabled="isRecording" />
            <span>Play instrumental backing</span>
          </label>
          <label class="stage-toggle">
            <input v-model="enableCountdown" type="checkbox" :disabled="isRecording" />
            <span>3-2-1 stage countdown</span>
          </label>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.sing-view {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding-bottom: 24px;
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
  opacity: 0.78;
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

.highway-frame {
  background: #0a0b10;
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
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #e2e8f0;
}

.highway-placeholder {
  min-height: 140px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: repeating-linear-gradient(
    0deg,
    rgba(255, 255, 255, 0.02) 0px,
    rgba(255, 255, 255, 0.02) 1px,
    transparent 1px,
    transparent 24px
  );
  border: 1px dashed #24293d;
  padding: 18px;
  text-align: center;
}

.stage-status-note {
  margin: 0;
  font-size: 13px;
  color: #94a3b8;
}

.stage-file-note {
  margin: 6px 0 0 0;
  font-size: 12px;
  color: #38bdf8;
}

.arena-controls-placeholder {
  display: flex;
  align-items: center;
  gap: 18px;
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
</style>
