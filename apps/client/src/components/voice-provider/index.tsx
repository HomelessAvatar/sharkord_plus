import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { useWebRtcSimulcastEnabled } from '@/features/server/hooks';
import { SoundType } from '@/features/server/types';
import { updateOwnVoiceState } from '@/features/server/voice/actions';
import { useOwnVoiceState } from '@/features/server/voice/hooks';
import {
  clampMicrophoneDecibels,
  MICROPHONE_GATE_CLOSE_HOLD_MS,
  MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
} from '@/helpers/audio-gate';
import {
  createNoiseGateWorkletNode,
  getNoiseGateWorkletAvailabilitySnapshot,
  markNoiseGateWorkletUnavailable,
  postNoiseGateWorkletConfig
} from '@/helpers/audio-worklet/noise-gate-worklet';
import { createNsChain } from '@/helpers/audio-worklet/ns-worklet';
import { playSound } from '@/helpers/sounds';

import { voiceLogger } from '@/helpers/browser-logger';
import {
  getDesktopSystemAudioTrack,
  stopDesktopSystemAudio
} from '@/helpers/desktop-system-audio';
import {
  getRestrictOwnAudioSupport,
  getSuppressLocalAudioPlaybackSupport
} from '@/helpers/get-display-media-support';
import { getResWidthHeight } from '@/helpers/get-res-with-height';
import { releaseStalePictureInPicture } from '@/helpers/picture-in-picture';
import { registerVoiceDebugSource } from '@/helpers/voice-debug';
import { useScreenShareSupport } from '@/hooks/use-screen-share-support';
import { getTRPCClient } from '@/lib/trpc';
import {
  NoiseSuppression,
  ScreenContentHint,
  type TStreamQuality
} from '@/types';
import {
  DEFAULT_BITRATE,
  getErrorMessage,
  StreamKind,
  type ConsumerType,
  type TPausableStreamKind,
  type TStreamQualityLayer,
  type TVoiceUserState
} from '@sharkord/shared';
import type { Device } from 'mediasoup-client';
import type {
  ProducerOptions,
  RtpCapabilities,
  RtpCodecCapability
} from 'mediasoup-client/types';
import {
  createContext,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { useDevices } from '../devices-provider/hooks/use-devices';
import {
  clearVoiceControlsBridge,
  setVoiceControlsBridge
} from './controls-bridge';
import { FloatingPinnedCard } from './floating-pinned-card';
import {
  applyScreenShareDegradationPreference,
  DEFAULT_MIC_INPUT_GAIN,
  getPreferredScreenCodec,
  getRemoteConsumerTypeKey,
  getScreenShareSimulcastEncodings,
  getScreenShareSingleEncoding,
  getScreenShareStartBitrate,
  getScreenShareVideoConstraints,
  getSimulcastCodec,
  getSimulcastEncodings,
  getSimulcastQualityLayers,
  getStreamQualityStorageKey,
  hasLiveMediaTrack,
  isVisibilityPausedKind,
  loadStreamQualitiesFromStorage,
  normalizeStreamQuality,
  percentToGain,
  replaceLocalProducerTrack,
  savePausedStreamToStorage,
  saveStreamQualitiesToStorage,
  setRecordFlag,
  stopMediaStreamTracks,
  type TRemoteConsumerTypes,
  type TRemoteQualityLayers,
  type TStreamQualitySettings
} from './helpers';
import { useLocalStreams } from './hooks/use-local-streams';
import { useRemoteStreams } from './hooks/use-remote-streams';
import { useTransportStats } from './hooks/use-transport-stats';
import { useTransports } from './hooks/use-transports';
import {
  useVoiceControls,
  type TScreenShareOptions
} from './hooks/use-voice-controls';
import { useVoiceEvents } from './hooks/use-voice-events';
import { useVoiceHotkeys } from './hooks/use-voice-hotkeys';
import { useVoiceSessionRecovery } from './hooks/use-voice-session-recovery';
import { SIMULCAST_WEBCAM_MAX_BITRATE } from './statics';
import { VoiceStatsContext } from './stats-context';
import { VolumeControlProvider } from './volume-control-context';

type AudioVideoRefs = {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  screenShareRef: React.RefObject<HTMLVideoElement | null>;
  screenShareAudioRef: React.RefObject<HTMLAudioElement | null>;
  externalAudioRef: React.RefObject<HTMLAudioElement | null>;
  externalVideoRef: React.RefObject<HTMLVideoElement | null>;
};

type TVideoProducerAppData = {
  kind: StreamKind;
  qualityLayers?: TStreamQualityLayer[];
};

type TPendingReconnectMedia = {
  videoStream?: MediaStream;
  screenShareStream?: MediaStream;
  screenShareOptions?: TScreenShareOptions;
};

type TRefsKey = number | `external:${number}`;

export type { AudioVideoRefs };

enum ConnectionStatus {
  DISCONNECTED = 'disconnected',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  FAILED = 'failed'
}

export type TVoiceProvider = {
  loading: boolean;
  connectionStatus: ConnectionStatus;
  audioVideoRefsMap: Map<TRefsKey, AudioVideoRefs>;
  ownVoiceState: TVoiceUserState;
  isScreenShareSupported: boolean;
  getOrCreateRefs: (remoteId: number, isExternal?: boolean) => AudioVideoRefs;
  getConsumerCodec: (remoteId: number, kind: StreamKind) => string | undefined;
  getStreamQuality: (remoteId: number, kind: StreamKind) => TStreamQuality;
  getStreamQualityLayers: (
    remoteId: number,
    kind: StreamKind
  ) => TStreamQualityLayer[];
  setStreamQuality: (
    remoteId: number,
    kind: StreamKind.VIDEO | StreamKind.SCREEN | StreamKind.EXTERNAL_VIDEO,
    quality: TStreamQuality
  ) => Promise<void>;
  isSimulcastConsumer: (remoteId: number, kind: StreamKind) => boolean;
  isStreamPaused: (remoteId: number, kind: StreamKind) => boolean;
  isStreamUnplayable: (remoteId: number, kind: StreamKind) => boolean;
  setStreamPaused: (
    remoteId: number,
    kind: TPausableStreamKind,
    paused: boolean
  ) => Promise<void>;
  setStreamVisible: (
    remoteId: number,
    kind: TPausableStreamKind,
    visible: boolean
  ) => Promise<void>;
  init: (
    routerRtpCapabilities: RtpCapabilities,
    channelId: number
  ) => Promise<void>;
} & Pick<
  ReturnType<typeof useLocalStreams>,
  | 'localAudioStream'
  | 'localVideoStream'
  | 'localScreenShareStream'
  | 'localScreenShareAudioStream'
> &
  Pick<
    ReturnType<typeof useRemoteStreams>,
    'remoteUserStreams' | 'externalStreams'
  > &
  ReturnType<typeof useVoiceControls>;

const VoiceProviderContext = createContext<TVoiceProvider>({
  loading: false,
  connectionStatus: ConnectionStatus.DISCONNECTED,
  audioVideoRefsMap: new Map(),
  isScreenShareSupported: false,
  getOrCreateRefs: () => ({
    videoRef: { current: null },
    audioRef: { current: null },
    screenShareRef: { current: null },
    screenShareAudioRef: { current: null },
    externalAudioRef: { current: null },
    externalVideoRef: { current: null }
  }),
  getConsumerCodec: () => undefined,
  getStreamQuality: () => ({ mode: 'auto' }),
  getStreamQualityLayers: () => [],
  setStreamQuality: () => Promise.resolve(),
  isSimulcastConsumer: () => false,
  isStreamPaused: () => false,
  isStreamUnplayable: () => false,
  setStreamPaused: () => Promise.resolve(),
  setStreamVisible: () => Promise.resolve(),
  init: () => Promise.resolve(),
  toggleMic: () => Promise.resolve(),
  toggleSound: () => Promise.resolve(),
  toggleWebcam: () => Promise.resolve(),
  toggleScreenShare: () => Promise.resolve(),
  ownVoiceState: {
    micMuted: false,
    soundMuted: false,
    webcamEnabled: false,
    sharingScreen: false,
    serverMuted: false
  },
  localAudioStream: undefined,
  localVideoStream: undefined,
  localScreenShareStream: undefined,
  localScreenShareAudioStream: undefined,

  remoteUserStreams: {},
  externalStreams: {}
});

type TVoiceProviderProps = {
  children: React.ReactNode;
};

const VoiceProvider = memo(({ children }: TVoiceProviderProps) => {
  const [loading, setLoading] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    ConnectionStatus.DISCONNECTED
  );
  const routerRtpCapabilities = useRef<RtpCapabilities | null>(null);
  const deviceRtpCapabilities = useRef<RtpCapabilities | null>(null);
  const sendRtpCapabilities = useRef<RtpCapabilities | null>(null);
  const audioVideoRefsMap = useRef<Map<TRefsKey, AudioVideoRefs>>(new Map());
  const previousVoiceChannelIdRef = useRef<number | undefined>(undefined);
  const [streamQualities, setStreamQualities] =
    useState<TStreamQualitySettings>(loadStreamQualitiesFromStorage);
  const [remoteConsumerTypes, setRemoteConsumerTypes] =
    useState<TRemoteConsumerTypes>({});
  const [remoteQualityLayers, setRemoteQualityLayers] =
    useState<TRemoteQualityLayers>({});
  const [remotePausedStreams, setRemotePausedStreams] = useState<
    Record<string, boolean>
  >({});
  const [remoteUnplayableStreams, setRemoteUnplayableStreams] = useState<
    Record<string, boolean>
  >({});
  const currentVoiceChannelId = useCurrentVoiceChannelId();
  const webRtcSimulcastEnabled = useWebRtcSimulcastEnabled();
  const ownVoiceState = useOwnVoiceState();
  const { devices } = useDevices();
  const { isScreenShareSupported } = useScreenShareSupport();

  const simulcastEnabled =
    !!webRtcSimulcastEnabled && !!devices.simulcastEnabled;

  const getStreamQuality = useCallback(
    (remoteId: number, kind: StreamKind): TStreamQuality => {
      const storageKey = getStreamQualityStorageKey(remoteId, kind);
      const consumerKey = getRemoteConsumerTypeKey(remoteId, kind);
      const layers = remoteQualityLayers[consumerKey] ?? [];

      return normalizeStreamQuality(streamQualities[storageKey], layers);
    },
    [remoteQualityLayers, streamQualities]
  );

  const getStreamQualityLayers = useCallback(
    (remoteId: number, kind: StreamKind): TStreamQualityLayer[] => {
      const consumerKey = getRemoteConsumerTypeKey(remoteId, kind);

      return remoteQualityLayers[consumerKey] ?? [];
    },
    [remoteQualityLayers]
  );

  const setRemoteStreamQualityLayers = useCallback(
    (remoteId: number, kind: StreamKind, layers: TStreamQualityLayer[]) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      setRemoteQualityLayers((prev) => {
        if (layers.length === 0) {
          const next = { ...prev };

          delete next[key];

          return next;
        }

        return { ...prev, [key]: layers };
      });
    },
    []
  );

  const setRemoteStreamPaused = useCallback(
    (remoteId: number, kind: StreamKind, paused: boolean) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      setRemotePausedStreams((prev) => setRecordFlag(prev, key, paused));
    },
    []
  );

  const setRemoteStreamUnplayable = useCallback(
    (remoteId: number, kind: StreamKind, unplayable: boolean) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      setRemoteUnplayableStreams((prev) =>
        setRecordFlag(prev, key, unplayable)
      );
    },
    []
  );

  const isStreamUnplayable = useCallback(
    (remoteId: number, kind: StreamKind): boolean => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      return !!remoteUnplayableStreams[key];
    },
    [remoteUnplayableStreams]
  );

  const remotePausedStreamsRef = useRef(remotePausedStreams);

  useEffect(() => {
    remotePausedStreamsRef.current = remotePausedStreams;
  }, [remotePausedStreams]);

  const streamViewerCounts = useRef(new Map<string, number>());

  const isStreamHidden = useCallback((remoteId: number, kind: StreamKind) => {
    if (!isVisibilityPausedKind(kind)) return false;

    const key = getRemoteConsumerTypeKey(remoteId, kind);

    return !streamViewerCounts.current.has(key);
  }, []);

  const isStreamPaused = useCallback(
    (remoteId: number, kind: StreamKind): boolean => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      return !!remotePausedStreams[key];
    },
    [remotePausedStreams]
  );

  const clearRemoteConsumerMetadata = useCallback(() => {
    setRemoteConsumerTypes({});
    setRemoteQualityLayers({});
    setRemotePausedStreams({});
    setRemoteUnplayableStreams({});
  }, []);

  const shouldShowQualityPicker = useCallback(
    (remoteId: number, kind: StreamKind): boolean => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      return (
        remoteConsumerTypes[key] === 'simulcast' &&
        (remoteQualityLayers[key]?.length ?? 0) > 0
      );
    },
    [remoteConsumerTypes, remoteQualityLayers]
  );

  const setRemoteConsumerType = useCallback(
    (
      remoteId: number,
      kind: StreamKind,
      consumerType: ConsumerType | undefined
    ) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);

      setRemoteConsumerTypes((prev) => {
        if (consumerType === undefined) {
          const next = { ...prev };

          delete next[key];

          return next;
        }

        return { ...prev, [key]: consumerType };
      });
    },
    []
  );

  const isSimulcastConsumer = useCallback(
    (remoteId: number, kind: StreamKind): boolean => {
      return shouldShowQualityPicker(remoteId, kind);
    },
    [shouldShowQualityPicker]
  );

  const setStreamQuality = useCallback(
    async (
      remoteId: number,
      kind: StreamKind.VIDEO | StreamKind.SCREEN | StreamKind.EXTERNAL_VIDEO,
      quality: TStreamQuality
    ) => {
      setStreamQualities((prev) => {
        const next = {
          ...prev,
          [getStreamQualityStorageKey(remoteId, kind)]: quality
        };

        saveStreamQualitiesToStorage(next);

        return next;
      });

      if (!shouldShowQualityPicker(remoteId, kind)) return;

      const client = getTRPCClient();

      try {
        await client.voice.setConsumerQuality.mutate({
          remoteId,
          kind,
          quality
        });

        voiceLogger.info('consumer: quality changed', {
          remoteId,
          kind,
          quality
        });
      } catch (error) {
        voiceLogger.error('consumer: quality change failed', error, {
          remoteId,
          kind,
          quality
        });
      }
    },
    [shouldShowQualityPicker]
  );

  const getOrCreateRefs = useCallback(
    (remoteId: number, isExternal = false): AudioVideoRefs => {
      const key: TRefsKey = isExternal ? `external:${remoteId}` : remoteId;

      if (!audioVideoRefsMap.current.has(key)) {
        audioVideoRefsMap.current.set(key, {
          videoRef: { current: null },
          audioRef: { current: null },
          screenShareRef: { current: null },
          screenShareAudioRef: { current: null },
          externalAudioRef: { current: null },
          externalVideoRef: { current: null }
        });
      }

      return audioVideoRefsMap.current.get(key)!;
    },
    []
  );

  const {
    addExternalStreamTrack,
    removeExternalStreamTrack,
    removeExternalStream,
    clearExternalStreams,
    addRemoteUserStream,
    removeRemoteUserStream,
    clearRemoteUserStreamsForUser,
    clearRemoteUserStreams,
    externalStreams,
    remoteUserStreams
  } = useRemoteStreams();

  const {
    localAudioProducer,
    localVideoProducer,
    localAudioStream,
    localVideoStream,
    localScreenShareStream,
    localScreenShareAudioStream,
    localScreenShareProducer,
    localScreenShareAudioProducer,
    setLocalAudioStream,
    setLocalVideoStream,
    setLocalScreenShare,
    setLocalScreenShareAudio,
    clearLocalStreams
  } = useLocalStreams();

  const {
    producerTransport,
    consumerTransport,
    consumers,
    createProducerTransport,
    createConsumerTransport,
    consume,
    consumeExistingProducers,
    cleanupTransports,
    getConsumerCodec
  } = useTransports({
    addExternalStreamTrack,
    removeExternalStreamTrack,
    addRemoteUserStream,
    removeRemoteUserStream,
    setRemoteConsumerType,
    setRemoteStreamQualityLayers,
    setRemoteStreamPaused,
    setRemoteStreamUnplayable,
    clearRemoteConsumerMetadata,
    isStreamHidden
  });

  const setStreamPaused = useCallback(
    async (remoteId: number, kind: TPausableStreamKind, paused: boolean) => {
      savePausedStreamToStorage(remoteId, kind, paused);

      const kinds: TPausableStreamKind[] = [kind];

      // screen audio shares the stored choice, but its consumer has to be paused separately
      if (
        kind === StreamKind.SCREEN &&
        consumers.current[remoteId]?.[StreamKind.SCREEN_AUDIO]
      ) {
        kinds.push(StreamKind.SCREEN_AUDIO);
      }

      try {
        const trpc = getTRPCClient();

        await Promise.all(
          kinds.map((consumerKind) =>
            trpc.voice.setConsumerPaused.mutate({
              remoteId,
              kind: consumerKind,
              paused: paused || isStreamHidden(remoteId, consumerKind)
            })
          )
        );

        kinds.forEach((consumerKind) => {
          setRemoteStreamPaused(remoteId, consumerKind, paused);
        });

        voiceLogger.info('consumer: paused changed', {
          remoteId,
          kind,
          paused
        });
      } catch (error) {
        voiceLogger.error('consumer: paused change failed', error, {
          remoteId,
          kind,
          paused
        });
      }
    },
    [consumers, setRemoteStreamPaused, isStreamHidden]
  );

  const setStreamVisible = useCallback(
    async (remoteId: number, kind: TPausableStreamKind, visible: boolean) => {
      const key = getRemoteConsumerTypeKey(remoteId, kind);
      const count = streamViewerCounts.current.get(key) ?? 0;
      const nextCount = Math.max(0, count + (visible ? 1 : -1));

      if (nextCount === 0) {
        streamViewerCounts.current.delete(key);
      } else {
        streamViewerCounts.current.set(key, nextCount);
      }

      if (count > 0 === nextCount > 0) return;

      if (remotePausedStreamsRef.current[key]) return;
      if (!consumers.current[remoteId]?.[kind]) return;

      try {
        const trpc = getTRPCClient();

        await trpc.voice.setConsumerPaused.mutate({
          remoteId,
          kind,
          paused: !visible
        });
      } catch (error) {
        voiceLogger.error('consumer: visibility change failed', error, {
          remoteId,
          kind,
          visible
        });
      }
    },
    [consumers]
  );

  const {
    stats: transportStats,
    subscribe: subscribeToStats,
    startMonitoring,
    stopMonitoring,
    resetStats,
    setScreenShareProducer
  } = useTransportStats();
  const rawMicrophoneStreamRef = useRef<MediaStream | null>(null);
  const transmitMicrophoneTrackRef = useRef<MediaStreamTrack | null>(null);
  const microphoneNoiseGateAudioContextRef = useRef<AudioContext | null>(null);
  const microphoneGainNodeRef = useRef<GainNode | null>(null);
  const microphoneNoiseGateWorkletNodeRef = useRef<AudioWorkletNode | null>(
    null
  );
  const nsAudioContextsRef = useRef<AudioContext[]>([]);
  const micMutedRef = useRef(ownVoiceState.micMuted);
  const micLostOnEndedRef = useRef(false);
  const devicesRef = useRef(devices);
  devicesRef.current = devices;
  const localAudioStreamRef = useRef<MediaStream | undefined>(localAudioStream);
  const localVideoStreamRef = useRef<MediaStream | undefined>(localVideoStream);
  const localScreenShareStreamRef = useRef<MediaStream | undefined>(
    localScreenShareStream
  );
  const localScreenShareAudioStreamRef = useRef<MediaStream | undefined>(
    localScreenShareAudioStream
  );
  const lastScreenShareOptionsRef = useRef<TScreenShareOptions | undefined>(
    undefined
  );
  const pendingReconnectMediaRef = useRef<TPendingReconnectMedia | null>(null);
  const prevMicrophoneIdRef = useRef(devices.microphoneId);
  const prevWebcamIdRef = useRef(devices.webcamId);

  useEffect(() => {
    localAudioStreamRef.current = localAudioStream;
  }, [localAudioStream]);

  useEffect(() => {
    localVideoStreamRef.current = localVideoStream;
  }, [localVideoStream]);

  useEffect(() => {
    localScreenShareStreamRef.current = localScreenShareStream;
  }, [localScreenShareStream]);

  useEffect(() => {
    localScreenShareAudioStreamRef.current = localScreenShareAudioStream;
  }, [localScreenShareAudioStream]);

  const syncTransmitMicrophoneTrackState = useCallback(() => {
    const track = transmitMicrophoneTrackRef.current;

    if (!track) return;

    const shouldEnable = !micMutedRef.current;

    if (track.enabled !== shouldEnable) {
      track.enabled = shouldEnable;
    }
  }, []);

  const cleanupMicProcessingResources = useCallback(() => {
    voiceLogger.info('mic: releasing capture resources');

    if (microphoneNoiseGateWorkletNodeRef.current) {
      microphoneNoiseGateWorkletNodeRef.current.disconnect();
      microphoneNoiseGateWorkletNodeRef.current = null;
    }

    if (microphoneGainNodeRef.current) {
      microphoneGainNodeRef.current.disconnect();
      microphoneGainNodeRef.current = null;
    }

    if (microphoneNoiseGateAudioContextRef.current) {
      microphoneNoiseGateAudioContextRef.current.close();
      microphoneNoiseGateAudioContextRef.current = null;
    }

    nsAudioContextsRef.current.forEach((ctx) => ctx.close());
    nsAudioContextsRef.current = [];

    rawMicrophoneStreamRef.current
      ?.getTracks()
      .forEach((track) => track.stop());
    rawMicrophoneStreamRef.current = null;

    transmitMicrophoneTrackRef.current?.stop();
    transmitMicrophoneTrackRef.current = null;
  }, []);

  useEffect(() => {
    micMutedRef.current = ownVoiceState.micMuted;
    syncTransmitMicrophoneTrackState();
  }, [ownVoiceState.micMuted, syncTransmitMicrophoneTrackState]);

  useEffect(() => {
    if (!microphoneNoiseGateWorkletNodeRef.current) return;

    postNoiseGateWorkletConfig(microphoneNoiseGateWorkletNodeRef.current, {
      enabled: devices.noiseGateEnabled ?? true,
      holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
    });
  }, [devices.noiseGateEnabled]);

  useEffect(() => {
    if (!microphoneNoiseGateWorkletNodeRef.current) return;

    postNoiseGateWorkletConfig(microphoneNoiseGateWorkletNodeRef.current, {
      thresholdDb: clampMicrophoneDecibels(
        devices.noiseGateThresholdDb ?? MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
      )
    });
  }, [devices.noiseGateThresholdDb]);

  const captureProcessedMicStream = useCallback(async () => {
    const useNsChain =
      devices.noiseSuppression === NoiseSuppression.DTLN ||
      devices.noiseSuppression === NoiseSuppression.RNNOISE;
    const useStandardNs =
      devices.noiseSuppression === NoiseSuppression.STANDARD;
    const useDtln = devices.noiseSuppression === NoiseSuppression.DTLN;

    const hasSpecificMic =
      !!devices.microphoneId && devices.microphoneId !== 'default';

    const micStreamConstraints: MediaStreamConstraints = {
      audio: {
        deviceId: hasSpecificMic ? { exact: devices.microphoneId } : undefined,
        autoGainControl: devices.autoGainControl,
        echoCancellation: devices.echoCancellation,
        noiseSuppression: useStandardNs,
        sampleRate: useDtln ? 16000 : undefined,
        channelCount: 1,
        // @ts-expect-error - Chromium-specific WebRTC constraint to prevent communication audio ducking
        googDucking: false
      },
      video: false
    };

    voiceLogger.info('mic: requesting stream', {
      constraints: micStreamConstraints
    });

    const rawStream =
      await navigator.mediaDevices.getUserMedia(micStreamConstraints);

    voiceLogger.info('mic: stream obtained', {
      trackId: rawStream.getAudioTracks()[0]?.id,
      label: rawStream.getAudioTracks()[0]?.label
    });

    const rawAudioTrack = rawStream.getAudioTracks()[0];

    if (!rawAudioTrack) {
      rawStream.getTracks().forEach((track) => track.stop());
      throw new Error('Failed to obtain audio track from microphone');
    }

    const micInputGain = devices.micInputGain ?? DEFAULT_MIC_INPUT_GAIN;
    const shouldUseGainNode = micInputGain !== DEFAULT_MIC_INPUT_GAIN;
    const shouldUseNoiseGate = !!devices.noiseGateEnabled;
    const noiseGateAvailability = getNoiseGateWorkletAvailabilitySnapshot();
    const canUseNoiseGate =
      shouldUseNoiseGate && noiseGateAvailability.available;
    let transmitTrack: MediaStreamTrack = rawAudioTrack;
    let transmitStream: MediaStream = rawStream;
    let audioContext: AudioContext | null = null;
    let gainNode: GainNode | null = null;
    let noiseGateNode: AudioWorkletNode | null = null;
    let nsAudioContexts: AudioContext[] = [];

    if (shouldUseNoiseGate && !noiseGateAvailability.available) {
      voiceLogger.warn('mic: noise gate unavailable, using ungated stream', {
        reason: noiseGateAvailability.reason
      });
    }

    if (shouldUseGainNode || canUseNoiseGate) {
      try {
        try {
          audioContext = new window.AudioContext({ sampleRate: 48000 });
        } catch {
          audioContext = new window.AudioContext();
        }

        if (audioContext.state === 'suspended') {
          await audioContext.resume();
        }

        const source = audioContext.createMediaStreamSource(rawStream);
        const createdGainNode = audioContext.createGain();
        createdGainNode.gain.value = percentToGain(micInputGain);
        const destination = audioContext.createMediaStreamDestination();

        source.connect(createdGainNode);

        if (canUseNoiseGate) {
          try {
            noiseGateNode = await createNoiseGateWorkletNode(audioContext, {
              enabled: true,
              thresholdDb: clampMicrophoneDecibels(
                devices.noiseGateThresholdDb ??
                  MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
              ),
              holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
            });

            createdGainNode.connect(noiseGateNode);
            noiseGateNode.connect(destination);
          } catch (error) {
            voiceLogger.error(
              'mic: noise gate worklet failed, using ungated stream',
              error
            );
            markNoiseGateWorkletUnavailable(
              'Failed to initialize the noise gate audio processor.'
            );
            createdGainNode.connect(destination);
          }
        } else {
          createdGainNode.connect(destination);
        }

        const processedTrack = destination.stream.getAudioTracks()[0];

        if (processedTrack) {
          gainNode = createdGainNode;
          transmitTrack = processedTrack;
          transmitStream = destination.stream;
        } else {
          noiseGateNode?.disconnect();
          noiseGateNode = null;
          createdGainNode.disconnect();
          audioContext.close();
          audioContext = null;
          voiceLogger.warn(
            'mic: audio processing produced no track, using raw stream'
          );
        }
      } catch (error) {
        if (audioContext) {
          audioContext.close();
          audioContext = null;
        }

        voiceLogger.error(
          'mic: audio processing graph failed, using raw stream',
          error
        );
      }
    }

    if (useNsChain) {
      voiceLogger.info('mic: setting up noise suppression', {
        type: devices.noiseSuppression
      });

      try {
        const chain = await createNsChain(
          devices.noiseSuppression,
          transmitStream
        );
        nsAudioContexts = chain.contexts;
        transmitTrack = chain.outputTrack;
        transmitStream = new MediaStream([chain.outputTrack]);
        voiceLogger.info('mic: noise suppression ready');
      } catch (nsError) {
        voiceLogger.warn('mic: noise suppression setup failed', {
          error: nsError
        });
      }
    }

    return {
      rawStream,
      rawAudioTrack,
      transmitStream,
      transmitTrack,
      audioContext,
      gainNode,
      noiseGateNode,
      nsAudioContexts
    };
  }, [
    devices.microphoneId,
    devices.autoGainControl,
    devices.echoCancellation,
    devices.micInputGain,
    devices.noiseSuppression,
    devices.noiseGateEnabled,
    devices.noiseGateThresholdDb
  ]);

  const releaseCapturedMicResources = useCallback(
    (captured: {
      rawStream: MediaStream;
      transmitTrack: MediaStreamTrack;
      audioContext: AudioContext | null;
      gainNode: GainNode | null;
      noiseGateNode: AudioWorkletNode | null;
      nsAudioContexts: AudioContext[];
    }) => {
      captured.noiseGateNode?.disconnect();
      captured.gainNode?.disconnect();
      captured.audioContext?.close();
      captured.nsAudioContexts.forEach((ctx) => ctx.close());
      captured.rawStream.getTracks().forEach((track) => track.stop());
      captured.transmitTrack.stop();
    },
    []
  );

  const applyCapturedMicResources = useCallback(
    (captured: {
      rawStream: MediaStream;
      rawAudioTrack: MediaStreamTrack;
      transmitStream: MediaStream;
      transmitTrack: MediaStreamTrack;
      audioContext: AudioContext | null;
      gainNode: GainNode | null;
      noiseGateNode: AudioWorkletNode | null;
      nsAudioContexts: AudioContext[];
    }) => {
      micLostOnEndedRef.current = false;
      rawMicrophoneStreamRef.current = captured.rawStream;
      microphoneNoiseGateAudioContextRef.current = captured.audioContext;
      microphoneGainNodeRef.current = captured.gainNode;
      microphoneNoiseGateWorkletNodeRef.current = captured.noiseGateNode;
      nsAudioContextsRef.current = captured.nsAudioContexts;
      transmitMicrophoneTrackRef.current = captured.transmitTrack;
      setLocalAudioStream(captured.transmitStream);
      syncTransmitMicrophoneTrackState();

      captured.rawAudioTrack.onended = () => {
        voiceLogger.warn('mic: track ended, cleaning up');

        micLostOnEndedRef.current = !micMutedRef.current;

        captured.transmitStream.getAudioTracks().forEach((track) => {
          track.stop();
        });
        cleanupMicProcessingResources();
        localAudioProducer.current?.close();

        setLocalAudioStream(undefined);
      };
    },
    [
      cleanupMicProcessingResources,
      localAudioProducer,
      setLocalAudioStream,
      syncTransmitMicrophoneTrackState
    ]
  );

  const captureProcessedMicStreamRef = useRef(captureProcessedMicStream);
  captureProcessedMicStreamRef.current = captureProcessedMicStream;

  useEffect(() => {
    const targetGain = percentToGain(
      devices.micInputGain ?? DEFAULT_MIC_INPUT_GAIN
    );

    if (microphoneGainNodeRef.current) {
      microphoneGainNodeRef.current.gain.value = targetGain;
      return;
    }

    const producer = localAudioProducer.current;

    if (!producer || producer.closed || targetGain === 1) {
      return;
    }

    let cancelled = false;

    const rebuildMicForGain = async () => {
      try {
        voiceLogger.info('mic: rebuilding stream for input gain change', {
          micInputGain: devices.micInputGain
        });

        const captured = await captureProcessedMicStream();

        if (
          cancelled ||
          producer.closed ||
          localAudioProducer.current !== producer
        ) {
          releaseCapturedMicResources(captured);
          return;
        }

        captured.transmitTrack.enabled = !micMutedRef.current;

        const replaced = await replaceLocalProducerTrack(
          producer,
          captured.transmitTrack
        );

        if (!replaced) {
          releaseCapturedMicResources(captured);
          voiceLogger.warn('mic: gain rebuild replaceTrack failed');
          return;
        }

        cleanupMicProcessingResources();
        applyCapturedMicResources(captured);
      } catch (error) {
        voiceLogger.error('mic: gain rebuild failed', error);
      }
    };

    rebuildMicForGain();

    return () => {
      cancelled = true;
    };
  }, [
    applyCapturedMicResources,
    captureProcessedMicStream,
    cleanupMicProcessingResources,
    devices.micInputGain,
    localAudioProducer,
    releaseCapturedMicResources
  ]);

  const startMicStream = useCallback(async () => {
    try {
      voiceLogger.info('mic: starting');
      cleanupMicProcessingResources();

      const captured = await captureProcessedMicStream();

      applyCapturedMicResources(captured);

      voiceLogger.info('mic: audio track obtained', {
        trackId: captured.rawAudioTrack.id,
        readyState: captured.rawAudioTrack.readyState,
        settings: captured.rawAudioTrack.getSettings()
      });

      if (!producerTransport.current) {
        throw new Error('Producer transport is not available');
      }

      localAudioProducer.current = await producerTransport.current.produce({
        track: captured.transmitTrack,
        encodings: [
          {
            priority: 'high',
            networkPriority: 'high',
            maxBitrate: 128000
          }
        ],
        codecOptions: {
          opusStereo: false,
          opusFec: true,
          opusDtx: false,
          opusMaxPlaybackRate: 48000,
          opusMaxAverageBitrate: 128000
        },
        appData: { kind: StreamKind.AUDIO }
      });

      voiceLogger.info('mic: producer created', {
        producerId: localAudioProducer.current.id
      });

      localAudioProducer.current?.observer.on('close', async () => {
        voiceLogger.info('mic: producer closed');

        const trpc = getTRPCClient();

        try {
          await trpc.voice.closeProducer.mutate({
            kind: StreamKind.AUDIO
          });
        } catch (error) {
          voiceLogger.error(
            'mic: closing producer on the server failed',
            error
          );
        }
      });
    } catch (error) {
      cleanupMicProcessingResources();
      setLocalAudioStream(undefined);
      voiceLogger.error('mic: start failed', error);
    }
  }, [
    applyCapturedMicResources,
    captureProcessedMicStream,
    cleanupMicProcessingResources,
    producerTransport,
    setLocalAudioStream,
    localAudioProducer
  ]);

  useEffect(() => {
    const targetMicrophoneId = devices.microphoneId;

    if (prevMicrophoneIdRef.current === targetMicrophoneId) return;

    const producer = localAudioProducer.current;

    if (!producer || producer.closed) {
      prevMicrophoneIdRef.current = targetMicrophoneId;

      if (micLostOnEndedRef.current && !micMutedRef.current) {
        micLostOnEndedRef.current = false;
        startMicStream();
      }

      return;
    }

    let cancelled = false;

    const hotSwapMicDevice = async () => {
      try {
        voiceLogger.info('mic: hot-swapping device', {
          deviceId: targetMicrophoneId
        });

        const captured = await captureProcessedMicStreamRef.current();

        if (
          cancelled ||
          producer.closed ||
          localAudioProducer.current !== producer
        ) {
          releaseCapturedMicResources(captured);
          return;
        }

        captured.transmitTrack.enabled = !micMutedRef.current;

        const replaced = await replaceLocalProducerTrack(
          producer,
          captured.transmitTrack
        );

        if (!replaced) {
          releaseCapturedMicResources(captured);
          voiceLogger.warn('mic: hot-swap replaceTrack failed');
          return;
        }

        prevMicrophoneIdRef.current = targetMicrophoneId;
        cleanupMicProcessingResources();
        applyCapturedMicResources(captured);

        voiceLogger.info('mic: hot-swap complete', {
          trackId: captured.rawAudioTrack.id
        });
      } catch (error) {
        voiceLogger.error('mic: hot-swap failed', error);
      }
    };

    hotSwapMicDevice();

    return () => {
      cancelled = true;
    };
  }, [
    applyCapturedMicResources,
    cleanupMicProcessingResources,
    devices.microphoneId,
    localAudioProducer,
    releaseCapturedMicResources,
    startMicStream
  ]);

  const produceWebcamStream = useCallback(
    async (stream: MediaStream) => {
      const videoTrack = stream.getVideoTracks()[0];

      if (!videoTrack || videoTrack.readyState !== 'live') {
        throw new Error('Failed to obtain video track from webcam');
      }

      voiceLogger.info('webcam: video track obtained', {
        trackId: videoTrack.id,
        readyState: videoTrack.readyState,
        settings: videoTrack.getSettings()
      });

      const simulcastCodec = simulcastEnabled
        ? getSimulcastCodec(routerRtpCapabilities.current)
        : undefined;

      const webcamProducerOptions: ProducerOptions<TVideoProducerAppData> = {
        track: videoTrack,
        appData: {
          kind: StreamKind.VIDEO
        }
      };
      let simulcastWebcamProducerOptions = webcamProducerOptions;

      if (simulcastCodec) {
        voiceLogger.info('webcam: using vp8 for simulcast', {
          codec: simulcastCodec.mimeType
        });

        const encodings = getSimulcastEncodings(SIMULCAST_WEBCAM_MAX_BITRATE);
        const qualityLayers = getSimulcastQualityLayers(encodings);

        simulcastWebcamProducerOptions = {
          ...webcamProducerOptions,
          appData: { kind: StreamKind.VIDEO, qualityLayers },
          codec: simulcastCodec,
          encodings
        };
      }

      try {
        localVideoProducer.current = await producerTransport.current?.produce(
          simulcastWebcamProducerOptions
        );
      } catch (error) {
        if (!simulcastCodec) throw error;

        voiceLogger.warn(
          'webcam: simulcast producer failed, retrying without simulcast',
          { error: getErrorMessage(error) }
        );

        localVideoProducer.current = await producerTransport.current?.produce(
          webcamProducerOptions
        );
      }

      voiceLogger.info('webcam: producer created', {
        producerId: localVideoProducer.current?.id
      });

      localVideoProducer.current?.observer.on('close', async () => {
        voiceLogger.info('webcam: producer closed');

        try {
          const trpc = getTRPCClient();

          await trpc.voice.closeProducer.mutate({
            kind: StreamKind.VIDEO
          });
        } catch (error) {
          voiceLogger.error(
            'webcam: closing producer on the server failed',
            error
          );
        }
      });

      videoTrack.onended = () => {
        voiceLogger.warn('webcam: track ended, cleaning up');

        stopMediaStreamTracks(stream);
        localVideoProducer.current?.close();
        localVideoProducer.current = undefined;

        setLocalVideoStream(undefined);
      };
    },
    [
      setLocalVideoStream,
      localVideoProducer,
      producerTransport,
      simulcastEnabled
    ]
  );

  const startWebcamStream = useCallback(async () => {
    try {
      voiceLogger.info('webcam: starting');

      const hasSpecificWebcam =
        !!devices?.webcamId && devices.webcamId !== 'default';

      const webcamConstraints: MediaStreamConstraints = {
        video: {
          deviceId: hasSpecificWebcam ? { exact: devices.webcamId } : undefined,
          frameRate: devices.webcamFramerate,
          ...getResWidthHeight(devices?.webcamResolution)
        },
        audio: false
      };

      voiceLogger.info('webcam: requesting stream', {
        constraints: webcamConstraints
      });

      const stream =
        await navigator.mediaDevices.getUserMedia(webcamConstraints);

      voiceLogger.info('webcam: stream obtained', {
        trackId: stream.getVideoTracks()[0]?.id,
        label: stream.getVideoTracks()[0]?.label
      });

      setLocalVideoStream(stream);

      await produceWebcamStream(stream);
    } catch (error) {
      voiceLogger.error('webcam: start failed', error);
      throw error;
    }
  }, [
    setLocalVideoStream,
    produceWebcamStream,
    devices.webcamId,
    devices.webcamFramerate,
    devices.webcamResolution
  ]);

  const stopWebcamStream = useCallback(() => {
    voiceLogger.info('webcam: stopping');

    localVideoStream?.getVideoTracks().forEach((track) => {
      voiceLogger.info('webcam: stopping track', { trackId: track.id });

      track.stop();
      localVideoStream.removeTrack(track);
    });

    localVideoProducer.current?.close();
    localVideoProducer.current = undefined;

    setLocalVideoStream(undefined);
  }, [localVideoStream, setLocalVideoStream, localVideoProducer]);

  useEffect(() => {
    const targetWebcamId = devices.webcamId;

    if (prevWebcamIdRef.current === targetWebcamId) return;

    const producer = localVideoProducer.current;

    if (!producer || producer.closed) {
      prevWebcamIdRef.current = targetWebcamId;
      return;
    }

    let cancelled = false;

    const hotSwapWebcamDevice = async () => {
      try {
        const currentDevices = devicesRef.current;
        const hasSpecificWebcam =
          !!targetWebcamId && targetWebcamId !== 'default';

        const webcamConstraints: MediaStreamConstraints = {
          video: {
            deviceId: hasSpecificWebcam ? { exact: targetWebcamId } : undefined,
            frameRate: currentDevices.webcamFramerate,
            ...getResWidthHeight(currentDevices.webcamResolution)
          },
          audio: false
        };

        voiceLogger.info('webcam: hot-swapping device', {
          deviceId: targetWebcamId
        });

        const stream =
          await navigator.mediaDevices.getUserMedia(webcamConstraints);
        const newVideoTrack = stream.getVideoTracks()[0];

        if (
          !newVideoTrack ||
          cancelled ||
          producer.closed ||
          localVideoProducer.current !== producer
        ) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        const replaced = await replaceLocalProducerTrack(
          producer,
          newVideoTrack
        );

        if (!replaced) {
          stream.getTracks().forEach((track) => track.stop());
          voiceLogger.warn('webcam: hot-swap replaceTrack failed');
          return;
        }

        prevWebcamIdRef.current = targetWebcamId;

        localVideoStreamRef.current?.getTracks().forEach((track) => {
          if (track !== newVideoTrack) {
            track.stop();
          }
        });

        setLocalVideoStream(stream);

        newVideoTrack.onended = () => {
          voiceLogger.warn('webcam: track ended, cleaning up');

          stream.getVideoTracks().forEach((track) => {
            track.stop();
          });
          localVideoProducer.current?.close();

          setLocalVideoStream(undefined);
        };

        voiceLogger.info('webcam: hot-swap complete', {
          trackId: newVideoTrack.id
        });
      } catch (error) {
        voiceLogger.error('webcam: hot-swap failed', error);
      }
    };

    hotSwapWebcamDevice();

    return () => {
      cancelled = true;
    };
  }, [devices.webcamId, localVideoProducer, setLocalVideoStream]);

  const stopScreenShareStream = useCallback(() => {
    voiceLogger.info('screen: stopping');

    stopDesktopSystemAudio();

    localScreenShareStream?.getTracks().forEach((track) => {
      voiceLogger.info('screen: stopping track', {
        trackId: track.id,
        kind: track.kind
      });

      track.stop();
      localScreenShareStream.removeTrack(track);
    });

    localScreenShareProducer.current?.close();
    localScreenShareProducer.current = undefined;

    localScreenShareAudioProducer.current?.close();
    localScreenShareAudioProducer.current = undefined;

    setScreenShareProducer(null);
    setLocalScreenShare(undefined);
    setLocalScreenShareAudio(undefined);
  }, [
    localScreenShareStream,
    setLocalScreenShare,
    setLocalScreenShareAudio,
    localScreenShareProducer,
    localScreenShareAudioProducer,
    setScreenShareProducer
  ]);

  const stopClosedOwnStream = useCallback(
    (kind: StreamKind, producerId: string) => {
      if (
        kind === StreamKind.VIDEO &&
        localVideoProducer.current?.id === producerId
      ) {
        voiceLogger.info('webcam: producer closed by the server');

        stopWebcamStream();
        updateOwnVoiceState({ webcamEnabled: false });
        playSound(SoundType.OWN_USER_STOPPED_WEBCAM);

        return;
      }

      if (
        kind === StreamKind.SCREEN &&
        localScreenShareProducer.current?.id === producerId
      ) {
        voiceLogger.info('screen: producer closed by the server');

        stopScreenShareStream();
        updateOwnVoiceState({ sharingScreen: false });
        playSound(SoundType.OWN_USER_STOPPED_SCREENSHARE);
      }
    },
    [
      localVideoProducer,
      localScreenShareProducer,
      stopWebcamStream,
      stopScreenShareStream
    ]
  );

  const stopClosedOwnStreamRef = useRef(stopClosedOwnStream);

  useEffect(() => {
    stopClosedOwnStreamRef.current = stopClosedOwnStream;
  }, [stopClosedOwnStream]);

  const produceScreenShareStream = useCallback(
    async (stream: MediaStream, options?: TScreenShareOptions) => {
      const screenSettings = options?.settings ?? devicesRef.current;
      const fps = screenSettings.screenFramerate || 30;
      const videoTrack = stream.getVideoTracks()[0];
      const audioTrack = stream.getAudioTracks()[0];

      if (!videoTrack || videoTrack.readyState !== 'live') {
        throw new Error('No video track obtained for screen share');
      }

      voiceLogger.info('screen: video track obtained', {
        trackId: videoTrack.id,
        readyState: videoTrack.readyState,
        settings: videoTrack.getSettings()
      });

      const effectiveHint =
        fps >= 60 &&
        screenSettings.screenContentHint === ScreenContentHint.DETAIL
          ? ScreenContentHint.MOTION
          : screenSettings.screenContentHint;
      videoTrack.contentHint = effectiveHint;

      let preferredCodec: RtpCodecCapability | undefined;

      if (!simulcastEnabled && screenSettings.screenCodec) {
        preferredCodec = getPreferredScreenCodec(
          sendRtpCapabilities.current,
          screenSettings.screenCodec
        );

        if (preferredCodec && !simulcastEnabled) {
          voiceLogger.info('screen: using preferred codec', {
            codec: preferredCodec.mimeType,
            parameters: preferredCodec.parameters
          });
        }
      }

      const maxBitrateKbps = screenSettings.screenBitrate ?? DEFAULT_BITRATE;
      const simulcastCodec = simulcastEnabled
        ? getSimulcastCodec(
            routerRtpCapabilities.current,
            screenSettings.screenCodec
          )
        : undefined;
      const screenCodec = simulcastCodec ?? preferredCodec;

      if (simulcastCodec) {
        voiceLogger.info('screen: using codec for simulcast', {
          codec: simulcastCodec.mimeType
        });
      } else if (simulcastEnabled) {
        voiceLogger.warn(
          'screen: simulcast codec unavailable, creating without simulcast'
        );
      }

      const screenShareProducerOptions: ProducerOptions<TVideoProducerAppData> =
        {
          track: videoTrack,
          codec: screenCodec,
          encodings: [getScreenShareSingleEncoding(maxBitrateKbps * 1000, fps)],
          codecOptions: {
            videoGoogleStartBitrate: getScreenShareStartBitrate(
              maxBitrateKbps,
              fps
            ),
            videoGoogleMaxBitrate: maxBitrateKbps,
            videoGoogleMinBitrate: Math.min(100, maxBitrateKbps)
          },
          appData: {
            kind: StreamKind.SCREEN
          }
        };
      const fallbackScreenShareProducerOptions = {
        ...screenShareProducerOptions,
        codec: preferredCodec
      };
      let simulcastScreenShareProducerOptions = screenShareProducerOptions;

      if (simulcastCodec) {
        const encodings = getScreenShareSimulcastEncodings(
          maxBitrateKbps * 1000,
          fps
        );
        const qualityLayers = getSimulcastQualityLayers(encodings);

        simulcastScreenShareProducerOptions = {
          ...screenShareProducerOptions,
          appData: { kind: StreamKind.SCREEN, qualityLayers },
          encodings
        };
      }

      try {
        localScreenShareProducer.current =
          await producerTransport.current?.produce(
            simulcastScreenShareProducerOptions
          );
      } catch (error) {
        if (!simulcastCodec) throw error;

        voiceLogger.warn(
          'screen: simulcast producer failed, retrying without simulcast',
          { error: getErrorMessage(error) }
        );

        localScreenShareProducer.current =
          await producerTransport.current?.produce(
            fallbackScreenShareProducerOptions
          );
      }

      await applyScreenShareDegradationPreference(
        localScreenShareProducer.current?.rtpSender ?? undefined
      );

      voiceLogger.info('screen: producer created', {
        producerId: localScreenShareProducer.current?.id,
        simulcast: !!simulcastCodec
      });

      setScreenShareProducer(localScreenShareProducer.current);

      localScreenShareProducer.current?.observer.on('close', async () => {
        voiceLogger.info('screen: producer closed');

        try {
          const trpc = getTRPCClient();

          await trpc.voice.closeProducer.mutate({
            kind: StreamKind.SCREEN
          });
        } catch (error) {
          voiceLogger.error(
            'screen: closing producer on the server failed',
            error
          );
        }
      });

      videoTrack.onended = () => {
        voiceLogger.info('screen: track ended, cleaning up');
        stopDesktopSystemAudio();

        stopMediaStreamTracks(stream);
        localScreenShareProducer.current?.close();
        localScreenShareProducer.current = undefined;
        localScreenShareAudioProducer.current?.close();
        localScreenShareAudioProducer.current = undefined;

        setScreenShareProducer(null);
        setLocalScreenShare(undefined);
        setLocalScreenShareAudio(undefined);
      };

      if (audioTrack && audioTrack.readyState === 'live') {
        voiceLogger.info('screen audio: audio track obtained', {
          trackId: audioTrack.id,
          settings: audioTrack.getSettings()
        });

        localScreenShareAudioProducer.current =
          await producerTransport.current?.produce({
            track: audioTrack,
            codecOptions: {
              opusStereo: true,
              opusFec: true,
              opusDtx: false,
              opusMaxPlaybackRate: 48000,
              opusMaxAverageBitrate: 128000
            },
            appData: { kind: StreamKind.SCREEN_AUDIO }
          });

        voiceLogger.info('screen audio: producer created', {
          producerId: localScreenShareAudioProducer.current?.id
        });

        setLocalScreenShareAudio(new MediaStream([audioTrack]));

        localScreenShareAudioProducer.current?.observer.on(
          'close',
          async () => {
            voiceLogger.info('screen audio: producer closed');

            try {
              const trpc = getTRPCClient();

              await trpc.voice.closeProducer.mutate({
                kind: StreamKind.SCREEN_AUDIO
              });
            } catch (error) {
              voiceLogger.error(
                'screen audio: closing producer on the server failed',
                error
              );
            }
          }
        );

        audioTrack.onended = () => {
          localScreenShareAudioProducer.current?.close();
          localScreenShareAudioProducer.current = undefined;
          setLocalScreenShareAudio(undefined);
        };
      } else {
        setLocalScreenShareAudio(undefined);
      }

      return videoTrack;
    },
    [
      setLocalScreenShare,
      setLocalScreenShareAudio,
      localScreenShareProducer,
      localScreenShareAudioProducer,
      producerTransport,
      setScreenShareProducer,
      simulcastEnabled
    ]
  );

  const startScreenShareStream = useCallback(
    async (options?: TScreenShareOptions) => {
      try {
        voiceLogger.info('screen: starting', options);
        lastScreenShareOptionsRef.current = options;
        const screenSettings = options?.settings ?? devices;
        const wantsSystemAudio = options?.systemAudio ?? true;
        const canRestrictOwnAudio = getRestrictOwnAudioSupport();
        const canSuppressLocalAudioPlayback =
          getSuppressLocalAudioPlaybackSupport();

        const { width, height } = getResWidthHeight(
          screenSettings.screenResolution
        );
        const fps = screenSettings.screenFramerate || 30;

        const displayMediaConstraints: MediaStreamConstraints = {
          video: getScreenShareVideoConstraints(
            width,
            height,
            fps,
            screenSettings.screenCursor
          ),
          audio: wantsSystemAudio && {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 2,
            sampleRate: 48000,
            // @ts-expect-error - experimental, not in types yet
            suppressLocalAudioPlayback: canSuppressLocalAudioPlayback
              ? (screenSettings.suppressLocalAudioPlayback ?? false)
              : undefined,
            restrictOwnAudio: canRestrictOwnAudio
              ? (screenSettings.restrictOwnAudio ?? false)
              : undefined
          }
        };

        voiceLogger.info('screen: requesting display media', {
          constraints: displayMediaConstraints
        });

        const stream = await navigator.mediaDevices.getDisplayMedia(
          displayMediaConstraints
        );

        if (wantsSystemAudio && stream.getAudioTracks().length === 0) {
          const systemAudioTrack = await getDesktopSystemAudioTrack();

          if (systemAudioTrack) {
            stream.addTrack(systemAudioTrack);
          }
        }

        voiceLogger.info('screen: stream obtained', {
          videoTrackId: stream.getVideoTracks()[0]?.id,
          hasAudio: stream.getAudioTracks().length > 0
        });
        setLocalScreenShare(stream);

        return await produceScreenShareStream(stream, options);
      } catch (error) {
        stopDesktopSystemAudio();

        localScreenShareAudioProducer.current?.close();
        localScreenShareAudioProducer.current = undefined;
        localScreenShareProducer.current?.close();
        localScreenShareProducer.current = undefined;

        setLocalScreenShare(undefined);
        setLocalScreenShareAudio(undefined);
        voiceLogger.error('screen: start failed', error);
        throw error;
      }
    },
    [
      setLocalScreenShare,
      setLocalScreenShareAudio,
      localScreenShareProducer,
      localScreenShareAudioProducer,
      produceScreenShareStream,
      devices
    ]
  );

  const teardownSession = useCallback(
    ({ preserveReconnectMedia }: { preserveReconnectMedia: boolean }) => {
      voiceLogger.info(
        preserveReconnectMedia
          ? 'session: suspending for reconnect'
          : 'session: cleanup'
      );

      stopMonitoring();
      resetStats();
      cleanupMicProcessingResources();

      if (preserveReconnectMedia) {
        stopMediaStreamTracks(localAudioStreamRef.current);
        setLocalAudioStream(undefined);

        localAudioProducer.current?.close();
        localVideoProducer.current?.close();
        localScreenShareProducer.current?.close();
        localScreenShareAudioProducer.current?.close();

        localAudioProducer.current = undefined;
        localVideoProducer.current = undefined;
        localScreenShareProducer.current = undefined;
        localScreenShareAudioProducer.current = undefined;
        setScreenShareProducer(null);

        if (!hasLiveMediaTrack(localVideoStreamRef.current, 'video')) {
          stopMediaStreamTracks(localVideoStreamRef.current);
          setLocalVideoStream(undefined);
        }

        if (!hasLiveMediaTrack(localScreenShareStreamRef.current, 'video')) {
          stopDesktopSystemAudio();
          stopMediaStreamTracks(localScreenShareStreamRef.current);
          stopMediaStreamTracks(localScreenShareAudioStreamRef.current);
          setLocalScreenShare(undefined);
          setLocalScreenShareAudio(undefined);
        }
      } else {
        stopDesktopSystemAudio();
        stopMediaStreamTracks(pendingReconnectMediaRef.current?.videoStream);
        stopMediaStreamTracks(
          pendingReconnectMediaRef.current?.screenShareStream
        );
        pendingReconnectMediaRef.current = null;
        lastScreenShareOptionsRef.current = undefined;
        setScreenShareProducer(null);
        clearLocalStreams();
      }

      clearRemoteUserStreams();
      clearExternalStreams();
      cleanupTransports();
      deviceRtpCapabilities.current = null;
      sendRtpCapabilities.current = null;

      setConnectionStatus(ConnectionStatus.DISCONNECTED);
    },
    [
      stopMonitoring,
      resetStats,
      cleanupMicProcessingResources,
      setLocalAudioStream,
      localAudioProducer,
      localVideoProducer,
      localScreenShareProducer,
      localScreenShareAudioProducer,
      setScreenShareProducer,
      setLocalVideoStream,
      setLocalScreenShare,
      setLocalScreenShareAudio,
      clearLocalStreams,
      clearRemoteUserStreams,
      clearExternalStreams,
      cleanupTransports
    ]
  );

  const cleanup = useCallback(() => {
    teardownSession({ preserveReconnectMedia: false });
  }, [teardownSession]);

  const suspendForReconnect = useCallback(() => {
    const videoStream = hasLiveMediaTrack(localVideoStreamRef.current, 'video')
      ? localVideoStreamRef.current
      : undefined;
    const screenShareStream = hasLiveMediaTrack(
      localScreenShareStreamRef.current,
      'video'
    )
      ? localScreenShareStreamRef.current
      : undefined;

    pendingReconnectMediaRef.current =
      videoStream || screenShareStream
        ? {
            videoStream,
            screenShareStream,
            screenShareOptions: lastScreenShareOptionsRef.current
          }
        : null;

    teardownSession({ preserveReconnectMedia: true });
  }, [teardownSession]);

  const resumeReconnectMedia = useCallback(
    async (pendingMedia: TPendingReconnectMedia | null) => {
      if (!pendingMedia) return;

      if (pendingMedia.videoStream) {
        if (hasLiveMediaTrack(pendingMedia.videoStream, 'video')) {
          try {
            voiceLogger.info('webcam: resuming after reconnect');
            setLocalVideoStream(pendingMedia.videoStream);
            await produceWebcamStream(pendingMedia.videoStream);
            updateOwnVoiceState({ webcamEnabled: true });
            const trpc = getTRPCClient();
            await trpc.voice.updateState.mutate({ webcamEnabled: true });
          } catch (error) {
            voiceLogger.error('webcam: resume after reconnect failed', error);
            stopMediaStreamTracks(pendingMedia.videoStream);
            localVideoProducer.current?.close();
            localVideoProducer.current = undefined;
            setLocalVideoStream(undefined);
            updateOwnVoiceState({ webcamEnabled: false });
          }
        } else {
          stopMediaStreamTracks(pendingMedia.videoStream);
          setLocalVideoStream(undefined);
          updateOwnVoiceState({ webcamEnabled: false });
        }
      }

      if (pendingMedia.screenShareStream) {
        if (hasLiveMediaTrack(pendingMedia.screenShareStream, 'video')) {
          try {
            voiceLogger.info('screen: resuming after reconnect');
            setLocalScreenShare(pendingMedia.screenShareStream);
            const videoTrack = await produceScreenShareStream(
              pendingMedia.screenShareStream,
              pendingMedia.screenShareOptions
            );

            videoTrack.onended = async () => {
              stopScreenShareStream();
              updateOwnVoiceState({ sharingScreen: false });

              try {
                const trpc = getTRPCClient();

                await trpc.voice.updateState.mutate({
                  sharingScreen: false
                });
              } catch {
                // ignore
              }
            };

            updateOwnVoiceState({ sharingScreen: true });
            const trpc = getTRPCClient();
            await trpc.voice.updateState.mutate({ sharingScreen: true });
          } catch (error) {
            voiceLogger.error('screen: resume after reconnect failed', error);
            stopDesktopSystemAudio();
            stopMediaStreamTracks(pendingMedia.screenShareStream);
            stopMediaStreamTracks(localScreenShareAudioStreamRef.current);
            localScreenShareAudioProducer.current?.close();
            localScreenShareAudioProducer.current = undefined;
            localScreenShareProducer.current?.close();
            localScreenShareProducer.current = undefined;
            setScreenShareProducer(null);
            setLocalScreenShare(undefined);
            setLocalScreenShareAudio(undefined);
            updateOwnVoiceState({ sharingScreen: false });
          }
        } else {
          stopDesktopSystemAudio();
          stopMediaStreamTracks(pendingMedia.screenShareStream);
          stopMediaStreamTracks(localScreenShareAudioStreamRef.current);
          setLocalScreenShare(undefined);
          setLocalScreenShareAudio(undefined);
          updateOwnVoiceState({ sharingScreen: false });
        }
      }
    },
    [
      setLocalVideoStream,
      produceWebcamStream,
      localVideoProducer,
      setLocalScreenShare,
      produceScreenShareStream,
      stopScreenShareStream,
      localScreenShareAudioProducer,
      localScreenShareProducer,
      setScreenShareProducer,
      setLocalScreenShareAudio
    ]
  );

  const init = useCallback(
    async (
      incomingRouterRtpCapabilities: RtpCapabilities,
      channelId: number
    ) => {
      voiceLogger.info('session: initializing', {
        channelId,
        routerCodecs: incomingRouterRtpCapabilities.codecs?.length ?? 0
      });

      const pendingReconnectMedia = pendingReconnectMediaRef.current;

      teardownSession({ preserveReconnectMedia: !!pendingReconnectMedia });

      try {
        setLoading(true);
        setConnectionStatus(ConnectionStatus.CONNECTING);

        routerRtpCapabilities.current = incomingRouterRtpCapabilities;

        // loaded on the first join, most sessions never open a call
        const { Device: MediasoupDevice } = await import('mediasoup-client');
        const device = new MediasoupDevice();

        await device.load({
          routerRtpCapabilities: incomingRouterRtpCapabilities
        });

        const loadedDevice = device as Device & {
          rtpCapabilities?: RtpCapabilities;
          recvRtpCapabilities?: RtpCapabilities;
        };

        const recvRtpCapabilities =
          loadedDevice.recvRtpCapabilities ?? loadedDevice.rtpCapabilities;

        if (!recvRtpCapabilities) {
          throw new Error('Failed to load device RTP capabilities');
        }

        sendRtpCapabilities.current = device.sendRtpCapabilities;

        await createProducerTransport(device);
        await createConsumerTransport(device);

        // start the microphone before consuming so firefox has an active
        // getUserMedia capture when the recv transport gathers candidates
        await startMicStream();

        deviceRtpCapabilities.current = recvRtpCapabilities;

        await consumeExistingProducers(recvRtpCapabilities);

        startMonitoring(producerTransport.current, consumerTransport.current);
        setConnectionStatus(ConnectionStatus.CONNECTED);
        setLoading(false);
        playSound(SoundType.OWN_USER_JOINED_VOICE_CHANNEL);

        pendingReconnectMediaRef.current = null;
        await resumeReconnectMedia(pendingReconnectMedia);
      } catch (error) {
        voiceLogger.error('session: init failed', error, { channelId });
        cleanup();

        setConnectionStatus(ConnectionStatus.FAILED);
        setLoading(false);

        throw error;
      }
    },
    [
      teardownSession,
      cleanup,
      resumeReconnectMedia,
      createProducerTransport,
      createConsumerTransport,
      consumeExistingProducers,
      startMicStream,
      startMonitoring,
      producerTransport,
      consumerTransport
    ]
  );

  const { toggleMic, toggleSound, toggleWebcam, toggleScreenShare } =
    useVoiceControls({
      startMicStream,
      localAudioStream,
      startWebcamStream,
      stopWebcamStream,
      startScreenShareStream,
      stopScreenShareStream
    });

  useVoiceHotkeys({ toggleMic, toggleSound });
  useVoiceSessionRecovery({ init, suspendForReconnect });

  const setMicMutedForBridge = useCallback(
    async (muted: boolean) => {
      if (ownVoiceState.micMuted === muted) return;
      await toggleMic();
    },
    [ownVoiceState.micMuted, toggleMic]
  );

  const setSoundMutedForBridge = useCallback(
    async (muted: boolean) => {
      if (ownVoiceState.soundMuted === muted) return;
      await toggleSound();
    },
    [ownVoiceState.soundMuted, toggleSound]
  );

  useEffect(() => {
    setVoiceControlsBridge({
      setMicMuted: setMicMutedForBridge,
      setSoundMuted: setSoundMutedForBridge
    });

    return () => {
      clearVoiceControlsBridge();
    };
  }, [setMicMutedForBridge, setSoundMutedForBridge]);

  useVoiceEvents({
    consume,
    removeRemoteUserStream,
    removeExternalStreamTrack,
    removeExternalStream,
    setRemoteStreamUnplayable,
    clearRemoteUserStreamsForUser,
    stopClosedOwnStreamRef,
    rtpCapabilitiesRef: deviceRtpCapabilities,
    isVoiceSessionActive:
      connectionStatus === ConnectionStatus.CONNECTING ||
      connectionStatus === ConnectionStatus.CONNECTED
  });

  const previousConnectionStatus = useRef(connectionStatus);

  useEffect(() => {
    if (previousConnectionStatus.current === connectionStatus) return;

    voiceLogger.info('session: connection status changed', {
      from: previousConnectionStatus.current,
      to: connectionStatus
    });

    previousConnectionStatus.current = connectionStatus;
  }, [connectionStatus]);

  useEffect(() => {
    const remoteStreams = Object.values(remoteUserStreams).flatMap(
      ({ [StreamKind.VIDEO]: video, [StreamKind.SCREEN]: screen }) => [
        video,
        screen
      ]
    );

    const externalVideoStreams = Object.values(externalStreams).map(
      ({ videoStream }) => videoStream
    );

    releaseStalePictureInPicture([
      localVideoStream,
      localScreenShareStream,
      ...remoteStreams,
      ...externalVideoStreams
    ]);
  }, [
    remoteUserStreams,
    externalStreams,
    localVideoStream,
    localScreenShareStream
  ]);

  const getVoiceDebugSource = useCallback(
    () => ({
      producerTransport: producerTransport.current,
      consumerTransport: consumerTransport.current,
      producers: [
        { kind: StreamKind.AUDIO, producer: localAudioProducer.current },
        { kind: StreamKind.VIDEO, producer: localVideoProducer.current },
        { kind: StreamKind.SCREEN, producer: localScreenShareProducer.current },
        {
          kind: StreamKind.SCREEN_AUDIO,
          producer: localScreenShareAudioProducer.current
        }
      ],
      consumers: Object.entries(consumers.current).flatMap(
        ([remoteId, byKind]) =>
          Object.entries(byKind).map(([kind, consumer]) => ({
            remoteId: +remoteId,
            kind,
            consumer
          }))
      ),
      routerRtpCapabilities: routerRtpCapabilities.current,
      deviceRtpCapabilities: deviceRtpCapabilities.current
    }),
    [
      producerTransport,
      consumerTransport,
      consumers,
      localAudioProducer,
      localVideoProducer,
      localScreenShareProducer,
      localScreenShareAudioProducer
    ]
  );

  useEffect(
    () => registerVoiceDebugSource(getVoiceDebugSource),
    [getVoiceDebugSource]
  );

  useEffect(() => {
    const previousVoiceChannelId = previousVoiceChannelIdRef.current;

    previousVoiceChannelIdRef.current = currentVoiceChannelId;

    if (
      previousVoiceChannelId !== undefined &&
      currentVoiceChannelId === undefined
    ) {
      voiceLogger.info('session: left voice channel, releasing resources', {
        channelId: previousVoiceChannelId
      });
      cleanup();
    }
  }, [currentVoiceChannelId, cleanup]);

  useEffect(() => {
    return () => {
      voiceLogger.info('session: provider unmounting');
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const contextValue = useMemo<TVoiceProvider>(
    () => ({
      loading,
      connectionStatus,
      audioVideoRefsMap: audioVideoRefsMap.current,
      isScreenShareSupported,
      getOrCreateRefs,
      getConsumerCodec,
      getStreamQuality,
      getStreamQualityLayers,
      setStreamQuality,
      isSimulcastConsumer,
      isStreamPaused,
      isStreamUnplayable,
      setStreamPaused,
      setStreamVisible,
      init,

      toggleMic,
      toggleSound,
      toggleWebcam,
      toggleScreenShare,
      ownVoiceState,

      localAudioStream,
      localVideoStream,
      localScreenShareStream,
      localScreenShareAudioStream,

      remoteUserStreams,
      externalStreams
    }),
    [
      loading,
      connectionStatus,
      isScreenShareSupported,
      getOrCreateRefs,
      getConsumerCodec,
      getStreamQuality,
      getStreamQualityLayers,
      setStreamQuality,
      isSimulcastConsumer,
      isStreamPaused,
      isStreamUnplayable,
      setStreamPaused,
      setStreamVisible,
      init,

      toggleMic,
      toggleSound,
      toggleWebcam,
      toggleScreenShare,
      ownVoiceState,

      localAudioStream,
      localVideoStream,
      localScreenShareStream,
      localScreenShareAudioStream,
      remoteUserStreams,
      externalStreams
    ]
  );

  const statsContextValue = useMemo(
    () => ({ stats: transportStats, subscribe: subscribeToStats }),
    [transportStats, subscribeToStats]
  );

  return (
    <VoiceProviderContext.Provider value={contextValue}>
      <VoiceStatsContext.Provider value={statsContextValue}>
        <VolumeControlProvider>
          <div className="relative">
            <FloatingPinnedCard
              remoteUserStreams={remoteUserStreams}
              externalStreams={externalStreams}
              localScreenShareStream={localScreenShareStream}
              localVideoStream={localVideoStream}
            />
            {children}
          </div>
        </VolumeControlProvider>
      </VoiceStatsContext.Provider>
    </VoiceProviderContext.Provider>
  );
});

export { VoiceProvider, VoiceProviderContext };
