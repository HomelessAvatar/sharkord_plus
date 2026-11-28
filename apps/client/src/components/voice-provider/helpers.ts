import {
  getLocalStorageItemAsJSON,
  LocalStorageKey,
  setLocalStorageItemAsJSON
} from '@/helpers/storage';
import { ScreenCursor, VideoCodec, type TStreamQuality } from '@/types';
import {
  PAUSABLE_STREAM_KINDS,
  StreamKind,
  type ConsumerType,
  type TExternalStreamsMap,
  type TPausableStreamKind,
  type TStreamQualityLayer
} from '@sharkord/shared';
import type {
  RtpCapabilities,
  RtpCodecCapability
} from 'mediasoup-client/types';
import {
  SIMULCAST_HIGH_LAYER_SCALE,
  SIMULCAST_LOW_LAYER_BITRATE_RATIO,
  SIMULCAST_LOW_LAYER_MAX_BITRATE,
  SIMULCAST_LOW_LAYER_MAX_FRAMERATE,
  SIMULCAST_LOW_LAYER_SCALE,
  SIMULCAST_MID_LAYER_BITRATE_RATIO,
  SIMULCAST_MID_LAYER_MAX_BITRATE,
  SIMULCAST_MID_LAYER_MAX_FRAMERATE,
  SIMULCAST_MID_LAYER_SCALE,
  SIMULCAST_MIN_MAX_BITRATE,
  SIMULCAST_SCREEN_LOW_LAYER_BITRATE_RATIO,
  SIMULCAST_SCREEN_LOW_LAYER_MAX_BITRATE,
  SIMULCAST_SCREEN_LOW_LAYER_MAX_FRAMERATE,
  SIMULCAST_SCREEN_MID_LAYER_BITRATE_RATIO,
  SIMULCAST_SCREEN_MID_LAYER_MAX_BITRATE,
  SIMULCAST_SCREEN_MID_LAYER_MAX_FRAMERATE
} from './statics';

type TStreamQualitySettings = Record<string, TStreamQuality>;
type TPausedStreamSettings = Record<string, boolean>;
type TRemoteConsumerTypes = Record<string, ConsumerType | undefined>;
type TRemoteQualityLayers = Record<string, TStreamQualityLayer[] | undefined>;

const loadStreamQualitiesFromStorage = (): TStreamQualitySettings => {
  try {
    return (
      getLocalStorageItemAsJSON<TStreamQualitySettings>(
        LocalStorageKey.STREAM_QUALITY_SETTINGS
      ) ?? {}
    );
  } catch {
    return {};
  }
};

const saveStreamQualitiesToStorage = (qualities: TStreamQualitySettings) => {
  try {
    setLocalStorageItemAsJSON(
      LocalStorageKey.STREAM_QUALITY_SETTINGS,
      qualities
    );
  } catch {
    // ignore
  }
};

const getStreamQualityStorageKey = (remoteId: number, kind: StreamKind) => {
  switch (kind) {
    case StreamKind.EXTERNAL_VIDEO:
      return `external-video-${remoteId}`;
    case StreamKind.SCREEN:
      return `user-screen-${remoteId}`;
    case StreamKind.VIDEO:
      return `user-video-${remoteId}`;
    default:
      return `${remoteId}-${kind}`;
  }
};

const isPausableStreamKind = (kind: StreamKind): kind is TPausableStreamKind =>
  PAUSABLE_STREAM_KINDS.some((pausableKind) => pausableKind === kind);

const VISIBILITY_PAUSED_KINDS: StreamKind[] = [
  StreamKind.VIDEO,
  StreamKind.SCREEN,
  StreamKind.EXTERNAL_VIDEO
];

const isVisibilityPausedKind = (kind: StreamKind) =>
  VISIBILITY_PAUSED_KINDS.includes(kind);

const getPausedStreamStorageKey = (remoteId: number, kind: StreamKind) =>
  getStreamQualityStorageKey(
    remoteId,
    kind === StreamKind.SCREEN_AUDIO ? StreamKind.SCREEN : kind
  );

const loadPausedStreamsFromStorage = (): TPausedStreamSettings =>
  getLocalStorageItemAsJSON<TPausedStreamSettings>(
    LocalStorageKey.PAUSED_STREAMS
  ) ?? {};

const savePausedStreamToStorage = (
  remoteId: number,
  kind: StreamKind,
  paused: boolean
) => {
  setLocalStorageItemAsJSON(LocalStorageKey.PAUSED_STREAMS, {
    ...loadPausedStreamsFromStorage(),
    [getPausedStreamStorageKey(remoteId, kind)]: paused
  });
};

const getInitialStreamPaused = (
  remoteId: number,
  kind: StreamKind,
  pauseByDefault: boolean
) => {
  if (!isPausableStreamKind(kind)) return false;

  const pausedStreams = loadPausedStreamsFromStorage();

  return (
    pausedStreams[getPausedStreamStorageKey(remoteId, kind)] ?? pauseByDefault
  );
};

const getRemoteConsumerTypeKey = (remoteId: number, kind: StreamKind) => {
  return `${remoteId}-${kind}`;
};

const normalizeStreamQuality = (
  quality: TStreamQuality | undefined,
  layers: TStreamQualityLayer[]
): TStreamQuality => {
  if (!quality) return { mode: 'auto' };

  if (
    quality.mode === 'layer' &&
    layers.length > 0 &&
    !layers.some((layer) => layer.spatialLayer === quality.spatialLayer)
  ) {
    return { mode: 'auto' };
  }

  return quality;
};

const getStreamQualityDropdownValue = (quality: TStreamQuality) => {
  return quality.mode === 'auto' ? 'auto' : `layer-${quality.spatialLayer}`;
};

const parseStreamQualityDropdownValue = (value: string): TStreamQuality => {
  if (value === 'auto') return { mode: 'auto' };

  return {
    mode: 'layer',
    spatialLayer: Number(value.replace('layer-', ''))
  };
};

const getStoredStreamQuality = (
  remoteId: number,
  kind: StreamKind,
  layers: TStreamQualityLayer[]
): TStreamQuality => {
  const qualities = loadStreamQualitiesFromStorage();

  return normalizeStreamQuality(
    qualities[getStreamQualityStorageKey(remoteId, kind)],
    layers
  );
};

const getSimulcastEncodings = (
  maxBitrate: number
): RTCRtpEncodingParameters[] => {
  const safeMaxBitrate = Math.max(SIMULCAST_MIN_MAX_BITRATE, maxBitrate);

  return [
    {
      maxBitrate: Math.min(
        SIMULCAST_LOW_LAYER_MAX_BITRATE,
        Math.round(safeMaxBitrate * SIMULCAST_LOW_LAYER_BITRATE_RATIO)
      ),
      maxFramerate: SIMULCAST_LOW_LAYER_MAX_FRAMERATE,
      scaleResolutionDownBy: SIMULCAST_LOW_LAYER_SCALE
    },
    {
      maxBitrate: Math.min(
        SIMULCAST_MID_LAYER_MAX_BITRATE,
        Math.round(safeMaxBitrate * SIMULCAST_MID_LAYER_BITRATE_RATIO)
      ),
      maxFramerate: SIMULCAST_MID_LAYER_MAX_FRAMERATE,
      scaleResolutionDownBy: SIMULCAST_MID_LAYER_SCALE
    },
    {
      maxBitrate: safeMaxBitrate,
      scaleResolutionDownBy: SIMULCAST_HIGH_LAYER_SCALE
    }
  ];
};

const getScreenShareVideoConstraints = (
  width: number,
  height: number,
  fps: number,
  cursor: ScreenCursor | undefined
): MediaTrackConstraints => ({
  width: { ideal: width, max: width },
  height: { ideal: height, max: height },
  // Avoid strict `max` framerate at >= 60fps: Chromium's VideoTrackAdapter
  // drops frames unevenly on 100/144/165Hz displays (~48-50fps instead of 60fps).
  frameRate: fps >= 60 ? { ideal: fps } : { ideal: fps, max: fps },
  // @ts-expect-error - display capture only, not in MediaTrackConstraints
  cursor
});

const getScreenShareSingleEncoding = (
  maxBitrateBps: number,
  fps: number
): RTCRtpEncodingParameters => ({
  priority: fps >= 60 ? 'high' : 'medium',
  networkPriority: fps >= 60 ? 'high' : 'medium',
  maxBitrate: maxBitrateBps,
  // Give a 15% jitter margin at >= 60fps so minor DWM/VSync timing variance
  // does not trigger WebRTC's frame dropper down to ~50fps.
  maxFramerate: fps >= 60 ? Math.round(fps * 1.15) : fps
});

const getScreenShareStartBitrate = (
  maxBitrateKbps: number,
  fps: number
): number =>
  fps >= 60
    ? Math.min(Math.max(2500, Math.round(maxBitrateKbps * 0.5)), maxBitrateKbps)
    : Math.min(1000, maxBitrateKbps);

const applyScreenShareDegradationPreference = async (
  rtpSender: RTCRtpSender | undefined
): Promise<void> => {
  if (!rtpSender) return;

  try {
    const params = rtpSender.getParameters();

    params.degradationPreference = 'maintain-framerate';
    await rtpSender.setParameters(params);
  } catch {
    // Some browsers and WebViews omit or reject degradationPreference on RTCRtpSendParameters.
  }
};

const getScreenShareSimulcastEncodings = (
  maxBitrate: number,
  targetFramerate?: number
): RTCRtpEncodingParameters[] => {
  const safeMaxBitrate = Math.max(SIMULCAST_MIN_MAX_BITRATE, maxBitrate);
  const highFramerate = Math.max(30, targetFramerate ?? 60);
  const midFramerate = Math.min(
    SIMULCAST_SCREEN_MID_LAYER_MAX_FRAMERATE,
    highFramerate
  );
  const lowFramerate = Math.min(
    SIMULCAST_SCREEN_LOW_LAYER_MAX_FRAMERATE,
    highFramerate
  );

  return [
    {
      priority: 'low',
      networkPriority: 'low',
      maxBitrate: Math.min(
        SIMULCAST_SCREEN_LOW_LAYER_MAX_BITRATE,
        Math.round(safeMaxBitrate * SIMULCAST_SCREEN_LOW_LAYER_BITRATE_RATIO)
      ),
      maxFramerate: lowFramerate,
      scaleResolutionDownBy: SIMULCAST_LOW_LAYER_SCALE
    },
    {
      priority: 'low',
      networkPriority: 'low',
      maxBitrate: Math.min(
        SIMULCAST_SCREEN_MID_LAYER_MAX_BITRATE,
        Math.round(safeMaxBitrate * SIMULCAST_SCREEN_MID_LAYER_BITRATE_RATIO)
      ),
      maxFramerate: midFramerate,
      scaleResolutionDownBy: SIMULCAST_MID_LAYER_SCALE
    },
    {
      priority: 'low',
      networkPriority: 'low',
      maxBitrate: safeMaxBitrate,
      maxFramerate: highFramerate,
      scaleResolutionDownBy: SIMULCAST_HIGH_LAYER_SCALE
    }
  ];
};

const getSimulcastQualityLayers = (
  encodings: RTCRtpEncodingParameters[]
): TStreamQualityLayer[] => {
  return encodings.map((_, index) => {
    return {
      spatialLayer: index,
      label:
        index === 0 ? 'Low' : index === encodings.length - 1 ? 'High' : 'Medium'
    };
  });
};

const EXTERNAL_STREAM_KINDS: StreamKind[] = [
  StreamKind.EXTERNAL_AUDIO,
  StreamKind.EXTERNAL_VIDEO
];

const isOwnProducerEvent = (
  remoteId: number,
  ownUserId: number | undefined,
  kind: StreamKind
): boolean => {
  if (EXTERNAL_STREAM_KINDS.includes(kind)) return false;

  return ownUserId !== undefined && remoteId === ownUserId;
};

const getPreferredVideoCodec = (
  codecs: RtpCodecCapability[],
  preferredCodec?: VideoCodec
): RtpCodecCapability | undefined => {
  if (
    preferredCodec === VideoCodec.H264 ||
    preferredCodec === VideoCodec.AUTO
  ) {
    const h264Codecs = codecs.filter(
      (c) => c.mimeType.toLowerCase() === VideoCodec.H264.toLowerCase()
    );

    const highProfile = h264Codecs.find((c) =>
      c.parameters?.['profile-level-id']
        ?.toString()
        .toLowerCase()
        .startsWith('64')
    );
    if (highProfile) return highProfile;

    const mainProfile = h264Codecs.find((c) =>
      c.parameters?.['profile-level-id']
        ?.toString()
        .toLowerCase()
        .startsWith('4d')
    );
    if (mainProfile) return mainProfile;

    return h264Codecs[0];
  }

  if (preferredCodec) {
    return codecs.find(
      (c) => c.mimeType.toLowerCase() === preferredCodec.toLowerCase()
    );
  }

  return undefined;
};

const getSimulcastCodec = (
  rtpCapabilities: RtpCapabilities | null,
  preferredCodec?: VideoCodec
): RtpCodecCapability | undefined => {
  const codecs = rtpCapabilities?.codecs ?? [];

  if (preferredCodec && preferredCodec !== VideoCodec.AUTO) {
    const matchingCodec = getPreferredVideoCodec(codecs, preferredCodec);
    if (matchingCodec) return matchingCodec;
  }

  return codecs.find(
    (c) => c.mimeType.toLowerCase() === VideoCodec.VP8.toLowerCase()
  );
};

const isH264MainOrHigh = (codec: RtpCodecCapability) => {
  const profileLevelId = String(codec.parameters?.['profile-level-id'] ?? '');

  return /^(64|4d)/i.test(profileLevelId);
};

const getPreferredScreenCodec = (
  sendRtpCapabilities: RtpCapabilities | null,
  screenCodec: VideoCodec
): RtpCodecCapability | undefined => {
  if (screenCodec === VideoCodec.AUTO) return undefined;

  const codecs = sendRtpCapabilities?.codecs ?? [];

  if (screenCodec !== VideoCodec.H264_HIGH) {
    return codecs.find(
      (c) => c.mimeType.toLowerCase() === screenCodec.toLowerCase()
    );
  }

  const h264Codecs = codecs.filter(
    (c) => c.mimeType.toLowerCase() === VideoCodec.H264.toLowerCase()
  );

  return h264Codecs.find(isH264MainOrHigh) ?? h264Codecs[0];
};

const setRecordFlag = (
  record: Record<string, boolean>,
  key: string,
  value: boolean
): Record<string, boolean> => {
  if (value) return { ...record, [key]: true };

  if (!record[key]) return record;

  const next = { ...record };

  delete next[key];

  return next;
};

const getExternalVolumeKey = (pluginId: string, key: string) =>
  `external-${pluginId}-${key}`;

const USER_SCREEN_VOLUME_KEY_PREFIX = 'userscreen-';

const getUserScreenVolumeKey = (userId: number) =>
  `${USER_SCREEN_VOLUME_KEY_PREFIX}${userId}`;

const getOwnedExternalVolumeKeys = (
  externalStreamsMap: TExternalStreamsMap,
  ownUserId: number | undefined
) => {
  const keys = new Set<string>();

  if (ownUserId === undefined) return keys;

  for (const streams of Object.values(externalStreamsMap)) {
    for (const stream of Object.values(streams)) {
      if (stream.ownerUserId !== ownUserId) continue;

      keys.add(getExternalVolumeKey(stream.pluginId, stream.key));
    }
  }

  return keys;
};

const MAX_VOLUME_PERCENT = 200;
const MASTER_VOLUME_KEY = '__master__';
const DEFAULT_MIC_INPUT_GAIN = 100;
const MAX_MIC_INPUT_GAIN = 200;

const percentToGain = (pct: number): number => {
  if (!Number.isFinite(pct)) return 1;

  return Math.max(0, Math.min(MAX_MIC_INPUT_GAIN, pct)) / 100;
};

const clampVolumePercent = (volume: number): number => {
  if (!Number.isFinite(volume)) return 0;

  return Math.max(0, Math.min(MAX_VOLUME_PERCENT, volume));
};

const computeEffectiveGain = (
  streamVolumePct: number,
  masterVolumePct: number
): number => {
  const clampedStream = clampVolumePercent(streamVolumePct);
  const clampedMaster = clampVolumePercent(masterVolumePct);

  return (clampedStream / 100) * (clampedMaster / 100);
};

const resolveVolume = (
  volumes: Record<string, number>,
  key: string,
  ownedKeys: Set<string>,
  muteStreamAudioByDefault = false
) => {
  const stored = volumes[key];

  if (stored !== undefined) return clampVolumePercent(stored);

  if (ownedKeys.has(key)) return 0;

  if (
    muteStreamAudioByDefault &&
    key.startsWith(USER_SCREEN_VOLUME_KEY_PREFIX)
  ) {
    return 0;
  }

  return 100;
};

const replaceLocalProducerTrack = async (
  producer:
    | {
        closed?: boolean;
        track?: MediaStreamTrack | null;
        replaceTrack: (options: { track: MediaStreamTrack }) => Promise<void>;
      }
    | undefined,
  newTrack: MediaStreamTrack
): Promise<boolean> => {
  if (!producer || producer.closed) return false;

  const oldTrack = producer.track;

  try {
    await producer.replaceTrack({ track: newTrack });

    if (oldTrack && oldTrack !== newTrack) {
      oldTrack.stop();
    }

    return true;
  } catch {
    return false;
  }
};

const hasLiveMediaTrack = (
  stream: MediaStream | undefined,
  kind?: 'audio' | 'video'
): boolean => {
  if (!stream) return false;

  const tracks =
    kind === 'audio'
      ? stream.getAudioTracks()
      : kind === 'video'
        ? stream.getVideoTracks()
        : stream.getTracks();

  return tracks.some((track) => track.readyState === 'live');
};

const stopMediaStreamTracks = (stream: MediaStream | undefined): void => {
  stream?.getTracks().forEach((track) => {
    track.stop();
  });
};

export {
  applyScreenShareDegradationPreference,
  clampVolumePercent,
  computeEffectiveGain,
  DEFAULT_MIC_INPUT_GAIN,
  getExternalVolumeKey,
  getInitialStreamPaused,
  getOwnedExternalVolumeKeys,
  getPreferredScreenCodec,
  getPreferredVideoCodec,
  getRemoteConsumerTypeKey,
  getScreenShareSimulcastEncodings,
  getScreenShareSingleEncoding,
  getScreenShareStartBitrate,
  getScreenShareVideoConstraints,
  getSimulcastCodec,
  getSimulcastEncodings,
  getSimulcastQualityLayers,
  getStoredStreamQuality,
  getStreamQualityDropdownValue,
  getStreamQualityStorageKey,
  getUserScreenVolumeKey,
  hasLiveMediaTrack,
  isOwnProducerEvent,
  isPausableStreamKind,
  isVisibilityPausedKind,
  loadStreamQualitiesFromStorage,
  MASTER_VOLUME_KEY,
  MAX_MIC_INPUT_GAIN,
  MAX_VOLUME_PERCENT,
  normalizeStreamQuality,
  parseStreamQualityDropdownValue,
  percentToGain,
  replaceLocalProducerTrack,
  resolveVolume,
  savePausedStreamToStorage,
  saveStreamQualitiesToStorage,
  setRecordFlag,
  stopMediaStreamTracks
};

export type {
  TRemoteConsumerTypes,
  TRemoteQualityLayers,
  TStreamQualitySettings
};
