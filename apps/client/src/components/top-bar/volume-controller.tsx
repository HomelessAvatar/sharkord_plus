import { UserAvatar } from '@/components/user-avatar';
import { MAX_VOLUME_PERCENT } from '@/components/voice-provider/helpers';
import {
  useVolumeControl,
  type TVolumeKey
} from '@/components/voice-provider/volume-control-context';
import { useVoiceUsersByChannelId } from '@/features/server/hooks';
import { useOwnUserId, useUserById } from '@/features/server/users/hooks';
import { useVoiceChannelAudioExternalStreams } from '@/features/server/voice/hooks';
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Slider,
  Tooltip
} from '@sharkord/ui';
import { Headphones, Monitor, Volume2, VolumeX } from 'lucide-react';
import { memo, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

type AudioStreamControlProps = {
  userId?: number;
  volumeKey: TVolumeKey;
  name: string;
  type: AudioStreamType;
};

type VolumeControllerProps = {
  channelId: number;
};

enum AudioStreamType {
  Voice = 0,
  External = 1,
  ScreenShare = 2
}

type AudioStream = {
  volumeKey: TVolumeKey;
  userId?: number;
  name: string;
  type: AudioStreamType;
};

const AudioStreamControl = memo(
  ({ userId, volumeKey, type, name }: AudioStreamControlProps) => {
    const user = useUserById(userId || 0);
    const { getVolume, setVolume, toggleMute } = useVolumeControl();
    const volume = getVolume(volumeKey);
    const isMuted = volume === 0;

    const handleToggleMute = useCallback(() => {
      toggleMute(volumeKey);
    }, [toggleMute, volumeKey]);

    const handleVolumeChange = useCallback(
      (values: number[]) => {
        setVolume(volumeKey, values[0] ?? 0);
      },
      [setVolume, volumeKey]
    );

    return (
      <div className="flex items-center gap-3 py-2">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          {userId && user ? (
            <UserAvatar userId={user.id} className="h-6 w-6" />
          ) : (
            <div className="h-6 w-6 rounded-full bg-muted flex items-center justify-center flex-shrink-0">
              <Headphones className="h-3 w-3 text-muted-foreground" />
            </div>
          )}
          <span className="text-sm truncate flex-1">{name}</span>
          {type === AudioStreamType.ScreenShare && (
            <Monitor className="h-3 w-3 text-muted-foreground" />
          )}
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleToggleMute}
            className="h-6 w-6 p-0"
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4 text-muted-foreground" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </Button>

          <div className="w-24">
            <Slider
              value={[volume]}
              onValueChange={handleVolumeChange}
              min={0}
              max={MAX_VOLUME_PERCENT}
              step={1}
              className="cursor-pointer"
            />
          </div>

          <span className="text-xs text-muted-foreground w-10 text-right">
            {volume}%
          </span>
        </div>
      </div>
    );
  }
);

const VolumeController = memo(({ channelId }: VolumeControllerProps) => {
  const { t } = useTranslation('topbar');
  const voiceUsers = useVoiceUsersByChannelId(channelId);
  const externalAudioStreams = useVoiceChannelAudioExternalStreams(channelId);
  const {
    masterVolume,
    setMasterVolume,
    toggleMasterMute,
    getUserVolumeKey,
    getUserScreenVolumeKey,
    getExternalVolumeKey
  } = useVolumeControl();
  const ownUserId = useOwnUserId();
  const isMasterMuted = masterVolume === 0;

  const handleMasterVolumeChange = useCallback(
    (values: number[]) => {
      setMasterVolume(values[0] ?? 0);
    },
    [setMasterVolume]
  );

  const audioStreams = useMemo(() => {
    const streams: AudioStream[] = [];

    voiceUsers.forEach((voiceUser) => {
      if (voiceUser.id === ownUserId) return;

      streams.push({
        volumeKey: getUserVolumeKey(voiceUser.id),
        userId: voiceUser.id,
        name: voiceUser.name,
        type: AudioStreamType.Voice
      });

      if (voiceUser.state.sharingScreen) {
        streams.push({
          volumeKey: getUserScreenVolumeKey(voiceUser.id),
          userId: voiceUser.id,
          name: voiceUser.name,
          type: AudioStreamType.ScreenShare
        });
      }
    });

    externalAudioStreams.forEach((stream) => {
      streams.push({
        volumeKey: getExternalVolumeKey(stream.pluginId, stream.key),
        name: stream.title || t('externalAudio'),
        type: AudioStreamType.External
      });
    });

    return streams;
  }, [
    voiceUsers,
    externalAudioStreams,
    ownUserId,
    getUserVolumeKey,
    getUserScreenVolumeKey,
    getExternalVolumeKey,
    t
  ]);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 transition-all duration-200 ease-in-out"
        >
          <Tooltip content={t('volumeControls')} asChild={false}>
            <Volume2 className="w-4 h-4" />
          </Tooltip>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <div className="space-y-2">
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-medium text-sm">{t('audioControls')}</h4>
            <span className="text-xs text-muted-foreground">
              {t('stream', { count: audioStreams.length })}
            </span>
          </div>

          <div className="flex items-center gap-3 py-2 border-b">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <span className="text-sm font-medium truncate flex-1">
                {t('masterVolume')}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleMasterMute}
                className="h-6 w-6 p-0"
              >
                {isMasterMuted ? (
                  <VolumeX className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </Button>

              <div className="w-24">
                <Slider
                  value={[masterVolume]}
                  onValueChange={handleMasterVolumeChange}
                  min={0}
                  max={MAX_VOLUME_PERCENT}
                  step={1}
                  className="cursor-pointer"
                />
              </div>

              <span className="text-xs text-muted-foreground w-10 text-right">
                {masterVolume}%
              </span>
            </div>
          </div>

          <div className="space-y-1 max-h-96 overflow-y-auto">
            {audioStreams.map((stream) => (
              <AudioStreamControl
                key={stream.volumeKey}
                userId={stream.userId}
                volumeKey={stream.volumeKey}
                name={stream.name}
                type={stream.type}
              />
            ))}
            {audioStreams.length === 0 && (
              <div className="text-sm text-muted-foreground py-4 text-center">
                {t('noRemoteAudioStreams')}
              </div>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
});

export { VolumeController };
