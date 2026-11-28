import { openServerScreen } from '@/features/server-screens/actions';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { useChannelCan } from '@/features/server/hooks';
import { useOwnPublicUser } from '@/features/server/users/hooks';
import { useVoice } from '@/features/server/voice/hooks';
import { getTRPCClient } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import {
  ChannelPermission,
  getTrpcError,
  TestId,
  UserStatus
} from '@sharkord/shared';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@sharkord/ui';
import {
  ChevronUp,
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  Settings
} from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ServerScreen } from '../server-screens/screens';
import { UserAvatar } from '../user-avatar';
import { UserPopover } from '../user-popover';
import { UserStatusBadge } from '../user-status';

const SELECTABLE_STATUSES = [
  UserStatus.ONLINE,
  UserStatus.IDLE,
  UserStatus.DND,
  UserStatus.INVISIBLE
] as const;

type TStatusMenuItemProps = {
  status: UserStatus;
  label: string;
  isSelected: boolean;
  onSelect: (status: UserStatus) => void;
};

const StatusMenuItem = memo(
  ({ status, label, isSelected, onSelect }: TStatusMenuItemProps) => {
    const handleClick = useCallback(() => {
      onSelect(status);
    }, [onSelect, status]);

    return (
      <DropdownMenuItem
        onClick={handleClick}
        className={cn(
          'flex items-center gap-2 cursor-pointer',
          isSelected && 'bg-accent'
        )}
      >
        <UserStatusBadge status={status} className="h-2.5 w-2.5" />
        <span>{label}</span>
      </DropdownMenuItem>
    );
  }
);

const UserControl = memo(() => {
  const { t } = useTranslation('sidebar');
  const ownPublicUser = useOwnPublicUser();
  const currentVoiceChannelId = useCurrentVoiceChannelId();
  const { ownVoiceState, toggleMic, toggleSound } = useVoice();
  const channelCan = useChannelCan(currentVoiceChannelId);

  const handleSettingsClick = useCallback(() => {
    openServerScreen(ServerScreen.USER_SETTINGS);
  }, []);

  const handleStatusChange = useCallback(
    async (status: UserStatus) => {
      try {
        const trpc = getTRPCClient();

        await trpc.users.setStatus.mutate({ status });
      } catch (error) {
        toast.error(getTrpcError(error, t('failedUpdateStatus')));
      }
    },
    [t]
  );

  const getStatusLabel = useCallback(
    (status: UserStatus | undefined) => {
      switch (status) {
        case UserStatus.ONLINE:
          return t('statusOnline');
        case UserStatus.IDLE:
          return t('statusIdle');
        case UserStatus.DND:
          return t('statusDnd');
        case UserStatus.INVISIBLE:
          return t('statusInvisible');
        default:
          return status ?? UserStatus.OFFLINE;
      }
    },
    [t]
  );

  let micTitle = ownVoiceState.micMuted ? t('unmuteMic') : t('muteMic');

  if (ownVoiceState.serverMuted) {
    micTitle = t('common:mutedByModerator');
  }

  if (!ownPublicUser) return null;

  return (
    <div className="flex items-center justify-between h-14 px-2 bg-muted/20 border-t border-border">
      <UserPopover userId={ownPublicUser.id}>
        <div className="flex items-center space-x-2 min-w-0 flex-1 cursor-pointer hover:bg-muted/30 rounded-md p-1 transition-colors">
          <UserAvatar
            userId={ownPublicUser.id}
            className="h-8 w-8 flex-shrink-0"
            showUserPopover={false}
          />
          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-sm font-medium text-foreground truncate">
              {ownPublicUser.name}
            </span>
            <div className="flex items-center space-x-1">
              <span className="text-xs text-muted-foreground">
                {getStatusLabel(ownPublicUser.status)}
              </span>
            </div>
          </div>
        </div>
      </UserPopover>

      <div className="flex items-center space-x-0.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted/50"
              title={t('setStatus')}
            >
              <ChevronUp className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top">
            <DropdownMenuLabel>{t('setStatus')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {SELECTABLE_STATUSES.map((status) => (
              <StatusMenuItem
                key={status}
                status={status}
                label={getStatusLabel(status)}
                isSelected={ownPublicUser.status === status}
                onSelect={handleStatusChange}
              />
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            'h-8 w-8 hover:bg-muted/50',
            ownVoiceState.micMuted
              ? 'text-red-500 hover:text-red-400 bg-red-500/10 hover:bg-red-500/20'
              : 'text-muted-foreground hover:text-foreground'
          )}
          onClick={toggleMic}
          title={micTitle}
          disabled={
            !channelCan(ChannelPermission.SPEAK) ||
            ownVoiceState.soundMuted ||
            ownVoiceState.serverMuted
          }
        >
          {ownVoiceState.micMuted ? (
            <MicOff className="h-4 w-4" />
          ) : (
            <Mic className="h-4 w-4" />
          )}
        </Button>

        <Button
          variant="ghost"
          size="icon"
          className={cn(
            'h-8 w-8 hover:bg-muted/50',
            ownVoiceState.soundMuted
              ? 'text-red-500 hover:text-red-400 bg-red-500/10 hover:bg-red-500/20'
              : 'text-muted-foreground hover:text-foreground'
          )}
          onClick={toggleSound}
          title={ownVoiceState.soundMuted ? t('undeafen') : t('deafen')}
        >
          {ownVoiceState.soundMuted ? (
            <HeadphoneOff className="h-4 w-4" />
          ) : (
            <Headphones className="h-4 w-4" />
          )}
        </Button>

        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted/50"
          data-testid={TestId.USER_SETTINGS_TRIGGER}
          onClick={handleSettingsClick}
          title={t('userSettings')}
        >
          <Settings className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
});

export { UserControl };
