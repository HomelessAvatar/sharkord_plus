import { PluginSlotRenderer } from '@/components/plugin-slot-renderer';
import { ResizableSidebar } from '@/components/resizable-sidebar';
import { UserAvatar } from '@/components/user-avatar';
import { useSelectedDmChannelId } from '@/features/app/hooks';
import {
  useChannelById,
  useChannelPermissionsById,
  useSelectedChannelId
} from '@/features/server/channels/hooks';
import { useDmsOpen } from '@/features/server/hooks';
import { useUsers } from '@/features/server/users/hooks';
import { LocalStorageKey } from '@/helpers/storage';
import { getTRPCClient } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import {
  DELETED_USER_IDENTITY_AND_NAME,
  PluginSlot,
  TestId,
  UserStatus
} from '@sharkord/shared';
import { memo, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UserPopover } from '../user-popover';

const MAX_USERS_TO_SHOW = 100;
const MIN_WIDTH = 180;
const MAX_WIDTH = 360;
const DEFAULT_WIDTH = 240; // w-60 = 240px

type TUserProps = {
  userId: number;
  name: string;
  banned: boolean;
};

const User = memo(({ userId, name, banned }: TUserProps) => {
  const pluginProps = useMemo(() => ({ userId }), [userId]);

  return (
    <UserPopover userId={userId}>
      <div
        data-testid={TestId.MEMBER_ITEM}
        className="flex items-center gap-3 rounded-md min-h-[44px] md:min-h-0 px-2.5 py-2 md:px-2 md:py-1.5 hover:bg-accent select-none min-w-0 cursor-pointer"
      >
        <UserAvatar userId={userId} className="h-8 w-8 shrink-0" />
        <span
          className={cn(
            'text-[15px] md:text-sm text-foreground truncate',
            banned && 'line-through text-muted-foreground'
          )}
        >
          {name}
        </span>

        <PluginSlotRenderer
          slotId={PluginSlot.MEMBER_LIST_ITEM}
          props={pluginProps}
        />
      </div>
    </UserPopover>
  );
});

type TRightSidebarProps = {
  className?: string;
  isOpen?: boolean;
};

const RightSidebar = memo(
  ({ className, isOpen = true }: TRightSidebarProps) => {
    const { t } = useTranslation('sidebar');
    const users = useUsers();
    const dmsOpen = useDmsOpen();
    const selectedDmChannelId = useSelectedDmChannelId();
    const selectedChannelId = useSelectedChannelId();
    const activeChannelId = dmsOpen ? selectedDmChannelId : selectedChannelId;
    const activeChannel = useChannelById(activeChannelId ?? -1);
    const channelPermissions = useChannelPermissionsById(
      activeChannel?.id ?? -1
    );
    const [channelMembers, setChannelMembers] = useState<{
      channelId: number;
      ids: number[];
    } | null>(null);

    const isRestrictedChannel = Boolean(
      activeChannel?.private || activeChannel?.isDm
    );

    useEffect(() => {
      if (!activeChannel?.id || !isRestrictedChannel) {
        setChannelMembers(null);
        return;
      }

      let cancelled = false;
      const targetChannelId = activeChannel.id;

      const fetchMembers = async () => {
        try {
          const trpc = getTRPCClient();
          const { memberIds } = await trpc.channels.getMembers.query({
            channelId: targetChannelId
          });

          if (!cancelled) {
            setChannelMembers({
              channelId: targetChannelId,
              ids: memberIds
            });
          }
        } catch {
          // ignore transient reconnect or access errors; keep existing list
        }
      };

      fetchMembers();

      return () => {
        cancelled = true;
      };
    }, [activeChannel?.id, isRestrictedChannel, channelPermissions]);

    const memberIdSet = useMemo(() => {
      if (!isRestrictedChannel) {
        return null;
      }

      if (!channelMembers || channelMembers.channelId !== activeChannel?.id) {
        return new Set<number>();
      }

      return new Set(channelMembers.ids);
    }, [isRestrictedChannel, channelMembers, activeChannel?.id]);

    const { onlineUsers, offlineUsers, usersCount } = useMemo(() => {
      const filtered = users.filter(
        (user) =>
          user.name !== DELETED_USER_IDENTITY_AND_NAME &&
          (memberIdSet === null || memberIdSet.has(user.id))
      );

      const online: typeof filtered = [];
      const offline: typeof filtered = [];

      filtered.forEach((user) => {
        if (
          user.status === UserStatus.ONLINE ||
          user.status === UserStatus.IDLE ||
          user.status === UserStatus.DND
        ) {
          online.push(user);
        } else {
          offline.push(user);
        }
      });

      const onlineSlice = online.slice(0, MAX_USERS_TO_SHOW);
      const remainingSlots = Math.max(
        0,
        MAX_USERS_TO_SHOW - onlineSlice.length
      );
      const offlineSlice = offline.slice(0, remainingSlots);

      return {
        onlineUsers: onlineSlice,
        offlineUsers: offlineSlice,
        usersCount: filtered.length
      };
    }, [users, memberIdSet]);

    const hasHiddenUsers = usersCount > MAX_USERS_TO_SHOW;

    return (
      <ResizableSidebar
        storageKey={LocalStorageKey.RIGHT_SIDEBAR_WIDTH}
        minWidth={MIN_WIDTH}
        maxWidth={MAX_WIDTH}
        defaultWidth={DEFAULT_WIDTH}
        edge="left"
        isOpen={isOpen}
        className={cn('h-full', className)}
      >
        <div className="flex h-12 items-center border-b border-border px-4">
          <h3 className="text-sm font-semibold text-foreground">
            {t('membersHeader', { count: usersCount })}
          </h3>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {onlineUsers.length > 0 && (
            <div className="mb-3">
              <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                {t('online', { count: onlineUsers.length })}
              </div>
              <div className="space-y-0.5">
                {onlineUsers.map((user) => (
                  <User
                    key={user.id}
                    userId={user.id}
                    name={user.name}
                    banned={user.banned}
                  />
                ))}
              </div>
            </div>
          )}

          {offlineUsers.length > 0 && (
            <div className="mb-3">
              <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                {t('offline', { count: offlineUsers.length })}
              </div>
              <div className="space-y-0.5">
                {offlineUsers.map((user) => (
                  <User
                    key={user.id}
                    userId={user.id}
                    name={user.name}
                    banned={user.banned}
                  />
                ))}
              </div>
            </div>
          )}

          {hasHiddenUsers && (
            <div className="text-xs text-muted-foreground px-2 py-1.5">
              +{usersCount - MAX_USERS_TO_SHOW} more...
            </div>
          )}
        </div>
      </ResizableSidebar>
    );
  }
);

export { RightSidebar };
