# Phase 2: Audio Engine (GainNode >100%, Master Volume, Mic Gain) & Push-to-Mute Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the client voice audio graph to Web Audio `GainNode` supporting >100% participant volume boost (`#201`), add a master voice volume slider (`#961`), add microphone input gain (`#999`), add Push-to-Mute (`#888`), and support hot-swapping audio/video devices without rejoining (`#530`).

**Architecture:** Introduce a shared Web Audio `GainNode` output manager for remote streams (`user`, `screen-audio`, `external`) with lazy `AudioContext` initialization, extend `VolumeControlContext` with a persisted `masterVolume` (0–200%) and per-stream 0–200% range, add a pre-encoder `GainNode` on local mic capture, add `PUSH_TO_MUTE` to the hotkey action dispatcher, and wire `replaceTrack` on active Mediasoup producers when devices change.

**Tech Stack:** TypeScript, React, Web Audio API (`AudioContext`, `GainNode`, `MediaStreamAudioSourceNode`), Mediasoup Client (`Producer.replaceTrack`), Bun (`bun:test`), i18next.

## Global Constraints

- Follow `AGENTS.md`: named exports only, kebab-case filenames, `React.memo` / `useCallback` / `useMemo`, no inline JSX arrow handlers, no `any`.
- Never break Safari/Chromium autoplay policies: resume/create `AudioContext` safely and clean up `GainNode` / `MediaStreamAudioSourceNode` refs on stream removal to prevent memory leaks.
- All new UI labels and settings descriptions must be added to `en/*.json` and propagated with `bun run synci18n`.
- Verify with `bun run test` and `bun run magic` after every task.

## Review Focus

- `createMediaElementSource()` can only be called once per `HTMLAudioElement` — prefer connecting the `MediaStream` directly via `audioCtx.createMediaStreamSource(stream)` -> `GainNode` -> `audioCtx.destination` (or `sinkId` via `setSinkId` on a loopback `<audio>` element), avoiding double-binding errors and preserving playback device selection!
- Master volume (`0–200%`) multiplied by per-user volume (`0–200%`) must clamp/protect cleanly (e.g. cap effective gain or add a `DynamicsCompressorNode` limiter so `4.0x` gain does not clip speakers harshly).
- `Push to Mute` and `Push to Talk` must be mutually safe: if Push-to-Talk is active, Push-to-Mute should either be disabled or yield cleanly without leaving the mic stuck muted/unmuted.
- Device hot-swap (`replaceTrack`) must preserve active mute/noise-gate/input-gain processing when switching microphones, and clean up the old `MediaStreamTrack` (`track.stop()`) to release hardware LED/handles.

---

### Task 1: Web Audio `GainNode` Playback, 200% Volume Boost (`#201`), and Master Volume (`#961`)

**Files:**
- Modify: `apps/client/src/components/voice-provider/volume-control-context.tsx`
- Modify: `apps/client/src/components/voice-provider/helpers.ts`
- Modify: `apps/client/src/components/voice-provider/hooks/use-remote-streams.ts`
- Modify: `apps/client/src/components/top-bar/volume-controller.tsx`
- Modify: `apps/client/src/i18n/locales/en/settings.json` (+ `synci18n`)
- Test: `apps/client/src/components/voice-provider/__tests__/helpers.test.ts`

**Interfaces:**
- Produces: `computeEffectiveGain(streamVolumePct: number, masterVolumePct: number): number` in `apps/client/src/components/voice-provider/helpers.ts`.
- Extends `TVolumeControlContext` with `masterVolume: number`, `setMasterVolume: (volume: number) => void`, `toggleMasterMute: () => void`.

- [ ] **Step 1: Write failing tests**
  - In `apps/client/src/components/voice-provider/__tests__/helpers.test.ts`, test `computeEffectiveGain`:
    - `(100, 100) => 1.0`
    - `(200, 100) => 2.0`
    - `(150, 50) => 0.75`
    - `(0, 200) => 0` and clamping for out-of-range negatives / >200 values.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `bun test apps/client/src/components/voice-provider/__tests__/helpers.test.ts`
  - Expected: FAIL (`computeEffectiveGain` not defined).
- [ ] **Step 3: Implement `GainNode` routing + `masterVolume` + `max={200}` sliders**
  - Update `VolumeControlContext` to store `masterVolume` (persisted in `localStorage` under `VOLUME_SETTINGS` key `'__master__'`), add `computeEffectiveGain`, route remote audio streams through `AudioContext` -> `GainNode` (+ optional `DynamicsCompressorNode` safety limiter) -> `audioCtx.destination` (or `MediaStreamDestination` -> `<audio>` element so `setSinkId` continues working!), and update `Slider` `max={200}` + Master Volume header row in `volume-controller.tsx`.
- [ ] **Step 4: Run `bun run synci18n`, `bun run test`, and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(voice): support 200% GainNode volume boost and master volume slider (#201, #961)"`

---

### Task 2: Microphone Input Gain (`#999`)

**Files:**
- Modify: `packages/shared/src/statics/desktop.ts` / `apps/client/src/features/app/slice.ts` & `hooks.ts` (device settings persistence for `micInputGain`, default `100`, range `0–200`)
- Modify: `apps/client/src/components/voice-provider/hooks/use-local-streams.ts`
- Modify: `apps/client/src/components/server-screens/user-settings/devices/index.tsx`
- Modify: `apps/client/src/i18n/locales/en/settings.json` (+ `synci18n`)
- Test: `apps/client/src/components/voice-provider/__tests__/helpers.test.ts`

**Interfaces:**
- Produces: `micInputGain` setting (`0` to `200`, default `100`) applied via Web Audio `GainNode` in the local mic capture graph before the Mediasoup `MediaStreamTrack` destination.

- [ ] **Step 1: Write failing test**
  - Test `percentToGain(pct: number): number` helper (`0 => 0`, `100 => 1`, `200 => 2`, clamped `[0, 2]`).
- [ ] **Step 2: Run test to verify it fails**
  - Expected: FAIL.
- [ ] **Step 3: Wire `micInputGain` state, Web Audio `GainNode` in `use-local-streams.ts`, and slider in User Settings -> Devices**
- [ ] **Step 4: Run `bun run synci18n`, `bun run test`, and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(voice): add microphone input gain control (#999)"`

---

### Task 3: Push to Mute (`#888`)

**Files:**
- Modify: `apps/client/src/lib/hotkeys/actions.ts`
- Modify: `apps/client/src/components/voice-provider/hooks/use-voice-hotkeys.ts`
- Modify: `apps/client/src/components/server-screens/user-settings/devices/index.tsx` (hotkey binding UI)
- Modify: `apps/client/src/i18n/locales/en/settings.json` (+ `synci18n`)
- Test: `apps/client/src/lib/hotkeys/__tests__/dispatcher.test.ts`

**Interfaces:**
- Adds `CoreHotkeyAction.PUSH_TO_MUTE = 'pushToMute'` with `press` -> mute mic (if unmuted) and `release` -> unmute mic (only if it was muted by push-to-mute, not if manually muted beforehand).

- [ ] **Step 1: Write failing test**
  - In `apps/client/src/lib/hotkeys/__tests__/dispatcher.test.ts` (and/or `use-voice-hotkeys` test), verify `PUSH_TO_MUTE` action registration and press/release phase dispatch.
- [ ] **Step 2: Run test to verify it fails**
  - Expected: FAIL (`PUSH_TO_MUTE` undefined).
- [ ] **Step 3: Implement `CoreHotkeyAction.PUSH_TO_MUTE`, `useVoiceHotkeys` handler (tracking `mutedByPushToMuteRef`), and settings UI**
- [ ] **Step 4: Run `bun run synci18n`, `bun run test`, and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(voice): add push-to-mute hotkey action (#888)"`

---

### Task 4: Hot-Swap Audio & Video Devices Without Rejoining (`#530`)

**Files:**
- Modify: `apps/client/src/components/voice-provider/hooks/use-local-streams.ts`
- Modify: `apps/client/src/components/voice-provider/index.tsx`
- Test: `apps/client/src/components/voice-provider/__tests__/helpers.test.ts`

**Interfaces:**
- Produces: `replaceLocalProducerTrack(producer: Producer | undefined, newTrack: MediaStreamTrack): Promise<boolean>` helper that calls `await producer.replaceTrack({ track: newTrack })` and stops the previous track cleanly.

- [ ] **Step 1: Write failing test**
  - Test `replaceLocalProducerTrack` in `apps/client/src/components/voice-provider/__tests__/helpers.test.ts` (verifying `replaceTrack` call, old track `.stop()`, and safe `false` return when producer is absent/closed).
- [ ] **Step 2: Run test to verify it fails**
  - Expected: FAIL.
- [ ] **Step 3: Implement `replaceLocalProducerTrack` and trigger it from `use-local-streams.ts` / `voice-provider/index.tsx` when `micDeviceId` or `webcamDeviceId` changes while connected**
- [ ] **Step 4: Run `bun run test` and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(voice): hot-swap microphone and camera devices without rejoining (#530)"`
