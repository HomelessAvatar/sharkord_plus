import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import { computeEffectiveGain } from '@/components/voice-provider/helpers';
import { useVolumeControl } from '@/components/voice-provider/volume-control-context';
import { useIsOwnUser } from '@/features/server/users/hooks';
import { useVoice } from '@/features/server/voice/hooks';
import { applyAudioOutputDevice } from '@/helpers/audio-output';
import { StreamKind } from '@sharkord/shared';
import type { RefObject } from 'react';
import { useEffect, useMemo, useRef } from 'react';

let sharedAudioContext: AudioContext | null = null;

const getSharedAudioContext = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;

  if (sharedAudioContext && sharedAudioContext.state !== 'closed') {
    return sharedAudioContext;
  }

  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) return null;

  try {
    sharedAudioContext = new AudioCtx();
    return sharedAudioContext;
  } catch {
    return null;
  }
};

const useAudioElementRouting = (
  audioRef: RefObject<HTMLAudioElement | null>,
  stream: MediaStream | undefined,
  effectiveGain: number,
  soundMuted: boolean,
  playbackId: string | undefined,
  enabled: boolean
) => {
  const gainNodeRef = useRef<GainNode | null>(null);
  const latestGainRef = useRef(effectiveGain);
  latestGainRef.current = effectiveGain;

  useEffect(() => {
    if (!enabled) return;

    const audioEl = audioRef.current;

    if (!stream || !audioEl) return;

    const audioCtx = getSharedAudioContext();

    if (!audioCtx) {
      gainNodeRef.current = null;

      if (audioEl.srcObject !== stream) {
        audioEl.srcObject = stream;
      }

      audioEl.volume = Math.min(1, latestGainRef.current);

      return () => {
        if (audioEl.srcObject === stream) {
          audioEl.srcObject = null;
        }
      };
    }

    const resumeAudioContext = () => {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
    };

    resumeAudioContext();
    audioEl.addEventListener('play', resumeAudioContext);

    const source = audioCtx.createMediaStreamSource(stream);
    const gainNode = audioCtx.createGain();
    const compressor = audioCtx.createDynamicsCompressor();
    const destination = audioCtx.createMediaStreamDestination();

    gainNode.gain.value = latestGainRef.current;
    compressor.threshold.value = -3;
    compressor.knee.value = 6;
    compressor.ratio.value = 12;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.1;

    source.connect(gainNode);
    gainNode.connect(compressor);
    compressor.connect(destination);

    gainNodeRef.current = gainNode;

    if (audioEl.srcObject !== destination.stream) {
      audioEl.srcObject = destination.stream;
    }

    audioEl.volume = 1;

    return () => {
      audioEl.removeEventListener('play', resumeAudioContext);
      gainNodeRef.current = null;
      source.disconnect();
      gainNode.disconnect();
      compressor.disconnect();
      destination.disconnect();

      if (audioEl.srcObject === destination.stream) {
        audioEl.srcObject = null;
      }
    };
  }, [enabled, stream, audioRef]);

  useEffect(() => {
    if (!enabled) return;

    const audioEl = audioRef.current;

    if (!stream || !audioEl) return;

    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = effectiveGain;
      audioEl.volume = 1;
    } else {
      audioEl.volume = Math.min(1, effectiveGain);
    }
  }, [enabled, effectiveGain, stream, audioRef]);

  useEffect(() => {
    if (!enabled) return;

    const audioEl = audioRef.current;

    if (!audioEl) return;

    audioEl.muted = soundMuted;

    if (stream) {
      applyAudioOutputDevice(audioEl, playbackId);
    }
  }, [enabled, soundMuted, playbackId, stream, audioRef]);
};

type TUseVoiceRefsOptions = {
  attachAudio?: boolean;
  attachScreenAudio?: boolean;
  attachExternalAudio?: boolean;
};

const useVoiceRefs = (
  remoteId: number,
  externalStream?: { pluginId: string; streamKey: string },
  options: TUseVoiceRefsOptions = {}
) => {
  const {
    attachAudio = false,
    attachScreenAudio = false,
    attachExternalAudio = false
  } = options;
  const isExternalStream = !!externalStream;
  const {
    remoteUserStreams,
    externalStreams,
    localVideoStream,
    localScreenShareStream,
    ownVoiceState,
    getOrCreateRefs
  } = useVoice();
  // an external stream has no owner, and its id is not from the user id space
  const isOwnUser = useIsOwnUser(isExternalStream ? null : remoteId);
  const {
    masterVolume,
    getVolume,
    getUserVolumeKey,
    getUserScreenVolumeKey,
    getExternalVolumeKey
  } = useVolumeControl();
  const { devices } = useDevices();

  const {
    videoRef,
    audioRef,
    screenShareRef,
    screenShareAudioRef,
    externalAudioRef,
    externalVideoRef
  } = getOrCreateRefs(remoteId, isExternalStream);

  const videoStream = useMemo(() => {
    if (isOwnUser) return localVideoStream;

    return remoteUserStreams[remoteId]?.[StreamKind.VIDEO];
  }, [remoteUserStreams, remoteId, isOwnUser, localVideoStream]);

  const audioStream = useMemo(() => {
    if (isOwnUser) return undefined;

    return remoteUserStreams[remoteId]?.[StreamKind.AUDIO];
  }, [remoteUserStreams, remoteId, isOwnUser]);

  const screenShareStream = useMemo(() => {
    if (isOwnUser) return localScreenShareStream;

    return remoteUserStreams[remoteId]?.[StreamKind.SCREEN];
  }, [remoteUserStreams, remoteId, isOwnUser, localScreenShareStream]);

  const screenShareAudioStream = useMemo(() => {
    if (isOwnUser) return undefined;

    return remoteUserStreams[remoteId]?.[StreamKind.SCREEN_AUDIO];
  }, [remoteUserStreams, remoteId, isOwnUser]);

  const externalAudioStream = useMemo(
    () => externalStreams[remoteId]?.audioStream,
    [externalStreams, remoteId]
  );

  const externalVideoStream = useMemo(
    () => externalStreams[remoteId]?.videoStream,
    [externalStreams, remoteId]
  );

  const userVolumeKey = getUserVolumeKey(remoteId);
  const userVolume = getVolume(userVolumeKey);

  const userScreenVolumeKey = getUserScreenVolumeKey(remoteId);
  const userScreenVolume = getVolume(userScreenVolumeKey);

  const externalVolumeKey = externalStream
    ? getExternalVolumeKey(externalStream.pluginId, externalStream.streamKey)
    : null;

  const externalVolume = externalVolumeKey ? getVolume(externalVolumeKey) : 100;

  const userGain = useMemo(
    () => computeEffectiveGain(userVolume, masterVolume),
    [userVolume, masterVolume]
  );

  const userScreenGain = useMemo(
    () => computeEffectiveGain(userScreenVolume, masterVolume),
    [userScreenVolume, masterVolume]
  );

  const externalGain = useMemo(
    () => computeEffectiveGain(externalVolume, masterVolume),
    [externalVolume, masterVolume]
  );

  useEffect(() => {
    if (!videoStream || !videoRef.current) return;

    videoRef.current.srcObject = videoStream;
  }, [videoStream, videoRef]);

  useAudioElementRouting(
    audioRef,
    audioStream,
    userGain,
    ownVoiceState.soundMuted,
    devices.playbackId,
    attachAudio
  );

  useAudioElementRouting(
    screenShareAudioRef,
    screenShareAudioStream,
    userScreenGain,
    ownVoiceState.soundMuted,
    devices.playbackId,
    attachScreenAudio
  );

  useEffect(() => {
    if (!screenShareStream || !screenShareRef.current) return;

    if (screenShareRef.current.srcObject !== screenShareStream) {
      screenShareRef.current.srcObject = screenShareStream;
    }
  }, [screenShareStream, screenShareRef]);

  useAudioElementRouting(
    externalAudioRef,
    externalAudioStream,
    externalGain,
    ownVoiceState.soundMuted,
    devices.playbackId,
    attachExternalAudio
  );

  useEffect(() => {
    if (!externalVideoStream || !externalVideoRef.current) return;

    if (externalVideoRef.current.srcObject !== externalVideoStream) {
      externalVideoRef.current.srcObject = externalVideoStream;
    }
  }, [externalVideoStream, externalVideoRef]);

  return {
    videoRef,
    audioRef,
    screenShareRef,
    screenShareAudioRef,
    externalAudioRef,
    externalVideoRef,
    hasAudioStream: !!audioStream,
    hasVideoStream: !!videoStream,
    hasScreenShareStream: !!screenShareStream,
    hasScreenShareAudioStream: !!screenShareAudioStream,
    hasExternalAudioStream: !!externalAudioStream,
    hasExternalVideoStream: !!externalVideoStream
  };
};

export { useVoiceRefs };
