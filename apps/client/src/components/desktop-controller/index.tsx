import { ServerScreen } from '@/components/server-screens/screens';
import { openServerScreen } from '@/features/server-screens/actions';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import {
  useDesktopConnectionState,
  useTotalHasUnreadMentions,
  useTotalUnreadCount
} from '@/features/server/hooks';
import { useOwnVoiceState } from '@/features/server/voice/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import {
  DEFAULT_DESKTOP_SETTINGS,
  type TVoiceTrayState
} from '@sharkord/shared';
import { memo, useEffect, useMemo, useState } from 'react';

const DesktopController = memo(() => {
  const desktopApi = getDesktopApi();
  const unreadCount = useTotalUnreadCount();
  const hasUnreadMentions = useTotalHasUnreadMentions();
  const connectionState = useDesktopConnectionState();
  const currentVoiceChannelId = useCurrentVoiceChannelId();
  const isInVoice = currentVoiceChannelId !== undefined;
  const ownVoiceState = useOwnVoiceState();
  const [dynamicTrayIcon, setDynamicTrayIcon] = useState(
    DEFAULT_DESKTOP_SETTINGS.dynamicTrayIcon
  );

  useEffect(() => {
    if (!desktopApi) {
      return;
    }

    let isMounted = true;

    desktopApi
      .getSettings()
      .then((settings) => {
        if (isMounted && settings) {
          setDynamicTrayIcon(settings.dynamicTrayIcon);
        }
      })
      .catch(() => {});

    const unsubscribe = desktopApi.onSettingsChanged?.((settings) => {
      if (isMounted && settings) {
        setDynamicTrayIcon(settings.dynamicTrayIcon);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe?.();
    };
  }, [desktopApi]);

  const voiceTrayState = useMemo<TVoiceTrayState>(() => {
    if (!dynamicTrayIcon || !isInVoice) {
      return 'idle';
    }

    if (ownVoiceState.soundMuted) {
      return 'deafened';
    }

    if (ownVoiceState.micMuted || ownVoiceState.serverMuted) {
      return 'muted';
    }

    return 'active';
  }, [
    dynamicTrayIcon,
    isInVoice,
    ownVoiceState.soundMuted,
    ownVoiceState.micMuted,
    ownVoiceState.serverMuted
  ]);

  useEffect(() => {
    if (!desktopApi) {
      return;
    }

    desktopApi.setUnreadState({
      count: unreadCount,
      mentioned: hasUnreadMentions
    });
  }, [desktopApi, unreadCount, hasUnreadMentions]);

  useEffect(() => {
    if (!desktopApi) {
      return;
    }

    desktopApi.setConnectionState(connectionState);
  }, [desktopApi, connectionState]);

  useEffect(() => {
    if (!desktopApi) {
      return;
    }

    desktopApi.setVoiceActive(isInVoice);
  }, [desktopApi, isInVoice]);

  useEffect(() => {
    if (!desktopApi) {
      return;
    }

    desktopApi.setVoiceState?.(voiceTrayState);
  }, [desktopApi, voiceTrayState]);

  useEffect(() => {
    if (!desktopApi || !desktopApi.onOpenSettings) {
      return;
    }

    return desktopApi.onOpenSettings(() => {
      openServerScreen(ServerScreen.USER_SETTINGS, { defaultTab: 'desktop' });
    });
  }, [desktopApi]);

  return null;
});

export { DesktopController };
