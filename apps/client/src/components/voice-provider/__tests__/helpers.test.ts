import { ScreenCursor, VideoCodec } from '@/types';
import type { TExternalStreamsMap } from '@sharkord/shared';
import { StreamKind } from '@sharkord/shared';
import { describe, expect, test } from 'bun:test';
import type {
  RtpCapabilities,
  RtpCodecCapability
} from 'mediasoup-client/types';
import {
  applyScreenShareDegradationPreference,
  computeEffectiveGain,
  DEFAULT_MIC_INPUT_GAIN,
  getOwnedExternalVolumeKeys,
  getPreferredScreenCodec,
  getPreferredVideoCodec,
  getScreenShareSimulcastEncodings,
  getScreenShareSingleEncoding,
  getScreenShareStartBitrate,
  getScreenShareVideoConstraints,
  getSimulcastCodec,
  getUserScreenVolumeKey,
  hasLiveMediaTrack,
  isOwnProducerEvent,
  MASTER_VOLUME_KEY,
  MAX_MIC_INPUT_GAIN,
  MAX_VOLUME_PERCENT,
  percentToGain,
  replaceLocalProducerTrack,
  resolveVolume,
  stopMediaStreamTracks
} from '../helpers';

describe('isOwnProducerEvent', () => {
  test('should treat a producer with our own user id as ours', () => {
    expect(isOwnProducerEvent(1, 1, StreamKind.AUDIO)).toBe(true);
    expect(isOwnProducerEvent(1, 1, StreamKind.VIDEO)).toBe(true);
    expect(isOwnProducerEvent(1, 1, StreamKind.SCREEN)).toBe(true);
    expect(isOwnProducerEvent(1, 1, StreamKind.SCREEN_AUDIO)).toBe(true);
  });

  test('should treat another user as not ours', () => {
    expect(isOwnProducerEvent(2, 1, StreamKind.AUDIO)).toBe(false);
  });

  // the runtime hands out external stream ids from a counter starting at zero, so the
  // second stream in a channel is id 1, which is also the first user id. treating that as
  // our own producer drops the plugin's audio for exactly one unlucky listener
  test('should never treat an external stream as ours, even on an id collision', () => {
    expect(isOwnProducerEvent(1, 1, StreamKind.EXTERNAL_AUDIO)).toBe(false);
    expect(isOwnProducerEvent(1, 1, StreamKind.EXTERNAL_VIDEO)).toBe(false);
    expect(isOwnProducerEvent(0, 0, StreamKind.EXTERNAL_AUDIO)).toBe(false);
  });

  test('should treat nothing as ours before the own user id is known', () => {
    expect(isOwnProducerEvent(1, undefined, StreamKind.AUDIO)).toBe(false);
  });
});

const stream = (key: string, ownerUserId?: number) => ({
  title: key,
  key,
  pluginId: 'obs',
  ownerUserId,
  tracks: { audio: true, video: true }
});

const STREAMS: TExternalStreamsMap = {
  10: { 0: stream('mine', 1), 1: stream('theirs', 2), 2: stream('nobody') }
};

describe('external stream default volume', () => {
  test('should start the owner of a stream muted', () => {
    const owned = getOwnedExternalVolumeKeys(STREAMS, 1);

    expect(resolveVolume({}, 'external-obs-mine', owned)).toBe(0);
  });

  test('should play everyone else at full volume', () => {
    const owned = getOwnedExternalVolumeKeys(STREAMS, 1);

    expect(resolveVolume({}, 'external-obs-theirs', owned)).toBe(100);
    expect(resolveVolume({}, 'external-obs-nobody', owned)).toBe(100);
    expect(resolveVolume({}, 'user-2', owned)).toBe(100);
  });

  test('should let a volume the owner picked win over the muted default', () => {
    const owned = getOwnedExternalVolumeKeys(STREAMS, 1);

    expect(
      resolveVolume({ 'external-obs-mine': 40 }, 'external-obs-mine', owned)
    ).toBe(40);
  });

  test('should own nothing before the own user id is known', () => {
    expect(getOwnedExternalVolumeKeys(STREAMS, undefined).size).toBe(0);
  });
});

describe('screen share audio default volume', () => {
  const screenKey = getUserScreenVolumeKey(2);

  test('should play screen share audio at full volume by default', () => {
    expect(resolveVolume({}, screenKey, new Set())).toBe(100);
  });

  test('should start screen share audio muted when the setting is on', () => {
    expect(resolveVolume({}, screenKey, new Set(), true)).toBe(0);
  });

  test('should only mute screen share audio, never voices or external streams', () => {
    expect(resolveVolume({}, 'user-2', new Set(), true)).toBe(100);
    expect(resolveVolume({}, 'external-obs-theirs', new Set(), true)).toBe(100);
  });

  test('should let a volume the user picked win over the muted default', () => {
    expect(resolveVolume({ [screenKey]: 60 }, screenKey, new Set(), true)).toBe(
      60
    );
  });
});

const videoCodec = (
  mimeType: string,
  parameters: RtpCodecCapability['parameters'] = {}
): RtpCodecCapability => ({
  kind: 'video',
  mimeType,
  preferredPayloadType: 96,
  clockRate: 90000,
  parameters
});

const createVideoCodec = (
  mimeType: string,
  profileLevelId?: string
): RtpCodecCapability =>
  videoCodec(
    mimeType,
    profileLevelId ? { 'profile-level-id': profileLevelId } : {}
  );

describe('getPreferredVideoCodec', () => {
  const h264Baseline = createVideoCodec('video/H264', '42e01f');
  const h264Main = createVideoCodec('video/H264', '4d0032');
  const h264High = createVideoCodec('video/H264', '640032');
  const vp8 = createVideoCodec('video/VP8');
  const vp9 = createVideoCodec('video/VP9');
  const av1 = createVideoCodec('video/AV1');

  test('should select High profile H264 over Baseline profile when VideoCodec.H264 is preferred', () => {
    const codecs = [vp8, h264Baseline, h264High];
    const selected = getPreferredVideoCodec(codecs, VideoCodec.H264);

    expect(selected).toBe(h264High);
  });

  test('should select High profile H264 when VideoCodec.AUTO is preferred', () => {
    const codecs = [vp8, h264Baseline, h264High];
    const selected = getPreferredVideoCodec(codecs, VideoCodec.AUTO);

    expect(selected).toBe(h264High);
  });

  test('should select Main profile H264 if High profile is not present when VideoCodec.H264 is preferred', () => {
    const codecs = [vp8, h264Baseline, h264Main];
    const selected = getPreferredVideoCodec(codecs, VideoCodec.H264);

    expect(selected).toBe(h264Main);
  });

  test('should select any matching H264 codec if neither High nor Main profile is present', () => {
    const codecs = [vp8, h264Baseline];
    const selected = getPreferredVideoCodec(codecs, VideoCodec.H264);

    expect(selected).toBe(h264Baseline);
  });

  test('should select matching codec when another codec like AV1 or VP9 is preferred', () => {
    const codecs = [vp8, h264High, vp9, av1];

    expect(getPreferredVideoCodec(codecs, VideoCodec.AV1)).toBe(av1);
    expect(getPreferredVideoCodec(codecs, VideoCodec.VP9)).toBe(vp9);
    expect(getPreferredVideoCodec(codecs, VideoCodec.VP8)).toBe(vp8);
  });

  test('should return undefined if preferred codec is not available in codecs list', () => {
    const codecs = [vp8, h264High];

    expect(getPreferredVideoCodec(codecs, VideoCodec.AV1)).toBeUndefined();
    expect(getPreferredVideoCodec(codecs, VideoCodec.H265)).toBeUndefined();
  });

  test('should return undefined for empty codecs list', () => {
    expect(getPreferredVideoCodec([], VideoCodec.H264)).toBeUndefined();
    expect(getPreferredVideoCodec([], VideoCodec.AUTO)).toBeUndefined();
    expect(getPreferredVideoCodec([], VideoCodec.VP8)).toBeUndefined();
  });

  test('should handle uppercase profile-level-id case-insensitively', () => {
    const h264HighUpper = createVideoCodec('video/H264', '64002A');
    const codecs = [h264Baseline, h264HighUpper];

    expect(getPreferredVideoCodec(codecs, VideoCodec.H264)).toBe(h264HighUpper);
  });
});

describe('getSimulcastCodec', () => {
  const h264Baseline = createVideoCodec('video/H264', '42e01f');
  const h264High = createVideoCodec('video/H264', '640032');
  const vp8 = createVideoCodec('video/VP8');
  const vp9 = createVideoCodec('video/VP9');

  const capabilitiesWithAll: RtpCapabilities = {
    codecs: [vp8, h264Baseline, h264High, vp9],
    headerExtensions: []
  };

  const capabilitiesOnlyVp8: RtpCapabilities = {
    codecs: [vp8],
    headerExtensions: []
  };

  const capabilitiesNoVp8: RtpCapabilities = {
    codecs: [h264High],
    headerExtensions: []
  };

  test('should select the preferred codec (e.g. H264 High) if present in router capabilities', () => {
    const selected = getSimulcastCodec(capabilitiesWithAll, VideoCodec.H264);

    expect(selected).toBe(h264High);
  });

  test('should fall back to VP8 if preferred codec is not present in router capabilities', () => {
    const selected = getSimulcastCodec(capabilitiesOnlyVp8, VideoCodec.H264);

    expect(selected).toBe(vp8);
  });

  test('should select VP8 when VideoCodec.AUTO is preferred', () => {
    const selected = getSimulcastCodec(capabilitiesWithAll, VideoCodec.AUTO);

    expect(selected).toBe(vp8);
  });

  test('should select VP8 when preferredCodec is omitted', () => {
    const selected = getSimulcastCodec(capabilitiesWithAll);

    expect(selected).toBe(vp8);
  });

  test('should return undefined if neither preferred codec nor VP8 is present in router capabilities', () => {
    const selected = getSimulcastCodec(capabilitiesNoVp8, VideoCodec.AV1);

    expect(selected).toBeUndefined();
  });

  test('should handle null or undefined capabilities safely', () => {
    expect(getSimulcastCodec(null, VideoCodec.H264)).toBeUndefined();
    expect(getSimulcastCodec(null)).toBeUndefined();
  });
});

const vp9 = videoCodec('video/VP9');
const h264ConstrainedBaseline = videoCodec('video/H264', {
  'profile-level-id': '42e01f'
});
const h264High = videoCodec('video/H264', { 'profile-level-id': '640032' });
const h264Main = videoCodec('video/H264', { 'profile-level-id': '4d0032' });

const chromiumCapabilities: RtpCapabilities = {
  codecs: [vp9, h264ConstrainedBaseline, h264High, h264Main]
};
const firefoxCapabilities: RtpCapabilities = {
  codecs: [vp9, h264ConstrainedBaseline]
};

describe('getPreferredScreenCodec', () => {
  test('should leave the choice to mediasoup on auto', () => {
    expect(
      getPreferredScreenCodec(chromiumCapabilities, VideoCodec.AUTO)
    ).toBeUndefined();
  });

  test('should keep plain h264 on constrained baseline so firefox can watch', () => {
    expect(getPreferredScreenCodec(chromiumCapabilities, VideoCodec.H264)).toBe(
      h264ConstrainedBaseline
    );
  });

  test('should pick high for h264 high when the device can send it', () => {
    expect(
      getPreferredScreenCodec(chromiumCapabilities, VideoCodec.H264_HIGH)
    ).toBe(h264High);
  });

  test('should pick main for h264 high when high is not available', () => {
    expect(
      getPreferredScreenCodec(
        { codecs: [h264ConstrainedBaseline, h264Main] },
        VideoCodec.H264_HIGH
      )
    ).toBe(h264Main);
  });

  test('should fall back to constrained baseline for h264 high on firefox', () => {
    expect(
      getPreferredScreenCodec(firefoxCapabilities, VideoCodec.H264_HIGH)
    ).toBe(h264ConstrainedBaseline);
  });

  test('should return nothing for a codec the device cannot send', () => {
    expect(
      getPreferredScreenCodec(firefoxCapabilities, VideoCodec.AV1)
    ).toBeUndefined();
  });

  test('should return nothing before the device is loaded', () => {
    expect(getPreferredScreenCodec(null, VideoCodec.VP9)).toBeUndefined();
  });
});

describe('getScreenShareSimulcastEncodings', () => {
  test('should set target framerate on the high layer and cap lower layers appropriately for 60 fps', () => {
    const encodings = getScreenShareSimulcastEncodings(3_000_000, 60);

    expect(encodings).toHaveLength(3);
    // low layer
    expect(encodings[0].maxFramerate).toBe(30);
    expect(encodings[0].scaleResolutionDownBy).toBe(4);
    expect(encodings[0].priority).toBe('low');
    expect(encodings[0].networkPriority).toBe('low');
    // mid layer
    expect(encodings[1].maxFramerate).toBe(60);
    expect(encodings[1].scaleResolutionDownBy).toBe(2);
    expect(encodings[1].priority).toBe('low');
    expect(encodings[1].networkPriority).toBe('low');
    // high layer
    expect(encodings[2].maxFramerate).toBe(60);
    expect(encodings[2].scaleResolutionDownBy).toBe(1);
    expect(encodings[2].maxBitrate).toBe(3_000_000);
    expect(encodings[2].priority).toBe('low');
    expect(encodings[2].networkPriority).toBe('low');
  });

  test('should default target framerate to 60 when omitted', () => {
    const encodings = getScreenShareSimulcastEncodings(3_000_000);

    expect(encodings[2].maxFramerate).toBe(60);
    expect(encodings[1].maxFramerate).toBe(60);
    expect(encodings[0].maxFramerate).toBe(30);
  });

  test('should cap mid and low layers when target framerate is 30 fps', () => {
    const encodings = getScreenShareSimulcastEncodings(3_000_000, 30);

    expect(encodings[0].maxFramerate).toBe(30);
    expect(encodings[1].maxFramerate).toBe(30);
    expect(encodings[2].maxFramerate).toBe(30);
  });

  test('should support high framerates like 120 fps while capping lower layers', () => {
    const encodings = getScreenShareSimulcastEncodings(3_000_000, 120);

    expect(encodings[0].maxFramerate).toBe(30);
    expect(encodings[1].maxFramerate).toBe(60);
    expect(encodings[2].maxFramerate).toBe(120);
  });
});

describe('getScreenShareVideoConstraints', () => {
  test('should omit strict max frameRate at 60 fps and above to prevent VideoTrackAdapter drops', () => {
    const constraints60 = getScreenShareVideoConstraints(
      2560,
      1440,
      60,
      ScreenCursor.ALWAYS
    );

    expect(constraints60.width).toEqual({ ideal: 2560, max: 2560 });
    expect(constraints60.height).toEqual({ ideal: 1440, max: 1440 });
    expect(constraints60.frameRate).toEqual({ ideal: 60 });
  });

  test('should preserve ideal and max frameRate below 60 fps', () => {
    const constraints30 = getScreenShareVideoConstraints(
      1920,
      1080,
      30,
      ScreenCursor.MOTION
    );

    expect(constraints30.frameRate).toEqual({ ideal: 30, max: 30 });
  });
});

describe('getScreenShareSingleEncoding and getScreenShareStartBitrate', () => {
  test('should prioritize high network and encoding priority for 60 fps screen share', () => {
    const encoding = getScreenShareSingleEncoding(8_000_000, 60);

    expect(encoding.priority).toBe('high');
    expect(encoding.networkPriority).toBe('high');
    expect(encoding.maxBitrate).toBe(8_000_000);
    expect(encoding.maxFramerate).toBe(69);
  });

  test('should boost start bitrate for 60 fps without exceeding maxBitrateKbps', () => {
    expect(getScreenShareStartBitrate(8000, 60)).toBe(4000);
    expect(getScreenShareStartBitrate(2000, 60)).toBe(2000);
    expect(getScreenShareStartBitrate(4000, 30)).toBe(1000);
  });
});

describe('applyScreenShareDegradationPreference', () => {
  test('should set degradationPreference to maintain-framerate and call setParameters', async () => {
    const params: RTCRtpSendParameters = {
      codecs: [],
      headerExtensions: [],
      rtcp: {},
      transactionId: 'tx-1',
      encodings: [{ maxBitrate: 4_000_000 }],
      degradationPreference: 'balanced'
    };
    let receivedParams: RTCRtpSendParameters | undefined;
    const rtpSender = {
      getParameters: () => params,
      setParameters: async (nextParams: RTCRtpSendParameters) => {
        receivedParams = nextParams;
      }
    } as unknown as RTCRtpSender;

    await applyScreenShareDegradationPreference(rtpSender);

    expect(receivedParams).toBe(params);
    expect(receivedParams?.degradationPreference).toBe('maintain-framerate');
  });

  test('should ignore undefined rtpSender', async () => {
    await expect(
      applyScreenShareDegradationPreference(undefined)
    ).resolves.toBeUndefined();
  });

  test('should safely catch and ignore errors when getParameters throws', async () => {
    const rtpSender = {
      getParameters: () => {
        throw new Error('getParameters unsupported');
      },
      setParameters: async () => {}
    } as unknown as RTCRtpSender;

    await expect(
      applyScreenShareDegradationPreference(rtpSender)
    ).resolves.toBeUndefined();
  });

  test('should safely catch and ignore errors when setParameters rejects', async () => {
    const params: RTCRtpSendParameters = {
      codecs: [],
      headerExtensions: [],
      rtcp: {},
      transactionId: 'tx-2',
      encodings: []
    };
    const rtpSender = {
      getParameters: () => params,
      setParameters: async () => {
        throw new Error('setParameters rejected');
      }
    } as unknown as RTCRtpSender;

    await expect(
      applyScreenShareDegradationPreference(rtpSender)
    ).resolves.toBeUndefined();
  });
});

describe('computeEffectiveGain', () => {
  test('should expose volume constants', () => {
    expect(MAX_VOLUME_PERCENT).toBe(200);
    expect(MASTER_VOLUME_KEY).toBe('__master__');
  });

  test('should compute gain from stream and master percentages', () => {
    expect(computeEffectiveGain(100, 100)).toBe(1);
    expect(computeEffectiveGain(200, 100)).toBe(2);
    expect(computeEffectiveGain(150, 50)).toBe(0.75);
    expect(computeEffectiveGain(0, 200)).toBe(0);
    expect(computeEffectiveGain(200, 200)).toBe(4);
  });

  test('should clamp negative values to 0 and values above 200 to 200', () => {
    expect(computeEffectiveGain(-50, 100)).toBe(0);
    expect(computeEffectiveGain(100, -10)).toBe(0);
    expect(computeEffectiveGain(300, 100)).toBe(2);
    expect(computeEffectiveGain(100, 300)).toBe(2);
    expect(computeEffectiveGain(300, 300)).toBe(4);
  });
});

describe('percentToGain', () => {
  test('should expose mic input gain constants', () => {
    expect(DEFAULT_MIC_INPUT_GAIN).toBe(100);
    expect(MAX_MIC_INPUT_GAIN).toBe(200);
  });

  test('should convert percentage to linear gain multiplier', () => {
    expect(percentToGain(0)).toBe(0);
    expect(percentToGain(100)).toBe(1);
    expect(percentToGain(200)).toBe(2);
  });

  test('should clamp out-of-range values to 0..200%', () => {
    expect(percentToGain(-20)).toBe(0);
    expect(percentToGain(300)).toBe(2);
  });

  test('should default non-finite values to 1', () => {
    expect(percentToGain(Number.NaN)).toBe(1);
    expect(percentToGain(Number.POSITIVE_INFINITY)).toBe(1);
    expect(percentToGain(Number.NEGATIVE_INFINITY)).toBe(1);
  });
});

describe('replaceLocalProducerTrack', () => {
  const createMockTrack = (id: string) => {
    let stopped = false;

    return {
      track: {
        id,
        stop: () => {
          stopped = true;
        }
      } as unknown as MediaStreamTrack,
      isStopped: () => stopped
    };
  };

  test('should return false when producer is undefined or closed', async () => {
    const newTrack = createMockTrack('new').track;

    expect(await replaceLocalProducerTrack(undefined, newTrack)).toBe(false);

    let replaceCalled = false;
    const closedProducer = {
      closed: true,
      track: createMockTrack('old').track,
      replaceTrack: async () => {
        replaceCalled = true;
      }
    };

    expect(await replaceLocalProducerTrack(closedProducer, newTrack)).toBe(
      false
    );
    expect(replaceCalled).toBe(false);
  });

  test('should call replaceTrack, stop oldTrack when different, and return true', async () => {
    const oldTrackMock = createMockTrack('old');
    const newTrackMock = createMockTrack('new');
    let replacedWith: MediaStreamTrack | undefined;

    const producer = {
      closed: false,
      track: oldTrackMock.track,
      replaceTrack: async ({ track }: { track: MediaStreamTrack }) => {
        replacedWith = track;
      }
    };

    const result = await replaceLocalProducerTrack(
      producer,
      newTrackMock.track
    );

    expect(result).toBe(true);
    expect(replacedWith).toBe(newTrackMock.track);
    expect(oldTrackMock.isStopped()).toBe(true);
    expect(newTrackMock.isStopped()).toBe(false);
  });

  test('should not stop oldTrack and should return false if replaceTrack rejects', async () => {
    const oldTrackMock = createMockTrack('old');
    const newTrackMock = createMockTrack('new');

    const producer = {
      closed: false,
      track: oldTrackMock.track,
      replaceTrack: async () => {
        throw new Error('replaceTrack failed');
      }
    };

    const result = await replaceLocalProducerTrack(
      producer,
      newTrackMock.track
    );

    expect(result).toBe(false);
    expect(oldTrackMock.isStopped()).toBe(false);
  });

  test('should not stop oldTrack when oldTrack === newTrack', async () => {
    const sameTrackMock = createMockTrack('same');

    const producer = {
      closed: false,
      track: sameTrackMock.track,
      replaceTrack: async () => {}
    };

    const result = await replaceLocalProducerTrack(
      producer,
      sameTrackMock.track
    );

    expect(result).toBe(true);
    expect(sameTrackMock.isStopped()).toBe(false);
  });
});

describe('hasLiveMediaTrack', () => {
  const createTrack = (
    kind: 'audio' | 'video',
    readyState: MediaStreamTrackState
  ) => {
    let stopped = false;

    return {
      track: {
        kind,
        readyState,
        stop: () => {
          stopped = true;
        }
      } as unknown as MediaStreamTrack,
      isStopped: () => stopped
    };
  };

  const createStream = (tracks: MediaStreamTrack[]) =>
    ({
      getTracks: () => tracks,
      getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
      getVideoTracks: () => tracks.filter((t) => t.kind === 'video')
    }) as unknown as MediaStream;

  test('should return false for undefined stream or stream with no tracks', () => {
    expect(hasLiveMediaTrack(undefined)).toBe(false);
    expect(hasLiveMediaTrack(undefined, 'video')).toBe(false);
    expect(hasLiveMediaTrack(createStream([]))).toBe(false);
    expect(hasLiveMediaTrack(createStream([]), 'audio')).toBe(false);
  });

  test('should return true only when a matching track has readyState === live', () => {
    const liveVideo = createTrack('video', 'live').track;
    const endedVideo = createTrack('video', 'ended').track;
    const liveAudio = createTrack('audio', 'live').track;
    const endedAudio = createTrack('audio', 'ended').track;

    expect(hasLiveMediaTrack(createStream([liveVideo]))).toBe(true);
    expect(hasLiveMediaTrack(createStream([endedVideo]))).toBe(false);
    expect(hasLiveMediaTrack(createStream([endedVideo, liveVideo]))).toBe(true);

    expect(hasLiveMediaTrack(createStream([liveVideo]), 'video')).toBe(true);
    expect(hasLiveMediaTrack(createStream([liveVideo]), 'audio')).toBe(false);
    expect(
      hasLiveMediaTrack(createStream([endedAudio, liveVideo]), 'audio')
    ).toBe(false);
    expect(
      hasLiveMediaTrack(createStream([liveAudio, endedVideo]), 'audio')
    ).toBe(true);
    expect(
      hasLiveMediaTrack(createStream([liveAudio, endedVideo]), 'video')
    ).toBe(false);
  });
});

describe('stopMediaStreamTracks', () => {
  test('should handle undefined stream safely', () => {
    expect(() => stopMediaStreamTracks(undefined)).not.toThrow();
  });

  test('should stop all tracks in the stream', () => {
    let stopped1 = false;
    let stopped2 = false;
    const stream = {
      getTracks: () => [
        {
          stop: () => {
            stopped1 = true;
          }
        },
        {
          stop: () => {
            stopped2 = true;
          }
        }
      ]
    } as unknown as MediaStream;

    stopMediaStreamTracks(stream);

    expect(stopped1).toBe(true);
    expect(stopped2).toBe(true);
  });
});
