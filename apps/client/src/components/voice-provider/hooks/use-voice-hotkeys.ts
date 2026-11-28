import { useCanHoldHotkeys, usePushToTalkActive } from '@/features/app/hooks';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { ownVoiceStateSelector } from '@/features/server/voice/selectors';
import { store } from '@/features/store';
import { hotkeysLogger } from '@/helpers/browser-logger';
import { useHotkeyAction } from '@/hooks/use-hotkeys';
import { CoreHotkeyAction } from '@/lib/hotkeys/actions';
import type { THotkeyPhase } from '@/lib/hotkeys/types';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

type TUseVoiceHotkeysParams = {
  toggleMic: () => Promise<void>;
  toggleSound: () => Promise<void>;
};

type TPushToMuteTransitionResult = {
  mutedByPushToMute: boolean;
  wantMicMuted?: boolean;
};

const MAX_RECONCILE_ATTEMPTS = 4;

const getPushToMuteTransition = (
  phase: THotkeyPhase,
  currentMicMuted: boolean,
  mutedByPushToMute: boolean
): TPushToMuteTransitionResult => {
  if (phase === 'down') {
    if (!currentMicMuted) {
      return {
        mutedByPushToMute: true,
        wantMicMuted: true
      };
    }

    return { mutedByPushToMute };
  }

  if (mutedByPushToMute) {
    return {
      mutedByPushToMute: false,
      wantMicMuted: false
    };
  }

  return { mutedByPushToMute: false };
};

const useVoiceHotkeys = ({
  toggleMic,
  toggleSound
}: TUseVoiceHotkeysParams) => {
  const { t } = useTranslation('settings');
  const currentVoiceChannelId = useCurrentVoiceChannelId();
  const isPushToTalk = usePushToTalkActive();
  const canHoldHotkeys = useCanHoldHotkeys();

  const toggleMicRef = useRef(toggleMic);
  const wantMicMutedRef = useRef(true);
  const isReconcilingRef = useRef(false);
  const mutedByPushToMuteRef = useRef(false);

  toggleMicRef.current = toggleMic;

  // toggleMic ignores a call while a previous one is still in flight, so a quick
  // release would be lost and leave the mic open. this keeps toggling until the
  // mic matches what the key says, reading the store because the closures
  // captured by toggleMic go stale during the awaits
  const reconcileMic = useCallback(async () => {
    if (isReconcilingRef.current) {
      return;
    }

    isReconcilingRef.current = true;

    try {
      for (let attempt = 0; attempt < MAX_RECONCILE_ATTEMPTS; attempt++) {
        const { micMuted: before } = ownVoiceStateSelector(store.getState());

        if (before === wantMicMutedRef.current) {
          break;
        }

        await toggleMicRef.current();

        const { micMuted: after } = ownVoiceStateSelector(store.getState());

        // the toggle was refused (deafened, or busy elsewhere): retrying cannot help
        if (after === before) {
          break;
        }
      }
    } finally {
      isReconcilingRef.current = false;
    }
  }, []);

  // push to talk keeps the mic closed unless the key is held
  useEffect(() => {
    if (!isPushToTalk || !currentVoiceChannelId) {
      return;
    }

    mutedByPushToMuteRef.current = false;
    wantMicMutedRef.current = true;
    reconcileMic();
  }, [isPushToTalk, currentVoiceChannelId, reconcileMic]);

  const handleToggleMic = useCallback(() => {
    // push to talk owns the mic, a toggle would fight it
    if (isPushToTalk) {
      hotkeysLogger.info('toggle mic ignored, push to talk is on');

      return;
    }

    mutedByPushToMuteRef.current = false;
    toggleMic();
  }, [isPushToTalk, toggleMic]);

  const handleToggleSound = useCallback(() => {
    toggleSound();
  }, [toggleSound]);

  const handlePushToTalk = useCallback(
    (phase: THotkeyPhase) => {
      wantMicMutedRef.current = phase === 'up';
      reconcileMic();
    },
    [reconcileMic]
  );

  useEffect(() => {
    if (canHoldHotkeys || !mutedByPushToMuteRef.current) {
      return;
    }

    mutedByPushToMuteRef.current = false;
    wantMicMutedRef.current = false;
    reconcileMic();
  }, [canHoldHotkeys, reconcileMic]);

  const handlePushToMute = useCallback(
    (phase: THotkeyPhase) => {
      const { micMuted } = ownVoiceStateSelector(store.getState());
      const next = getPushToMuteTransition(
        phase,
        micMuted,
        mutedByPushToMuteRef.current
      );

      mutedByPushToMuteRef.current = next.mutedByPushToMute;

      if (next.wantMicMuted !== undefined) {
        wantMicMutedRef.current = next.wantMicMuted;
        reconcileMic();
      }
    },
    [reconcileMic]
  );

  useHotkeyAction(
    {
      id: CoreHotkeyAction.TOGGLE_MIC,
      label: t('hotkeyToggleMic'),
      mode: 'press'
    },
    handleToggleMic
  );

  useHotkeyAction(
    {
      id: CoreHotkeyAction.TOGGLE_SOUND,
      label: t('hotkeyToggleSound'),
      mode: 'press'
    },
    handleToggleSound
  );

  useHotkeyAction(
    {
      id: CoreHotkeyAction.PUSH_TO_TALK,
      label: t('hotkeyPushToTalk'),
      mode: 'hold'
    },
    handlePushToTalk,
    isPushToTalk
  );

  useHotkeyAction(
    {
      id: CoreHotkeyAction.PUSH_TO_MUTE,
      label: t('hotkeyPushToMute'),
      mode: 'hold'
    },
    handlePushToMute,
    !isPushToTalk && canHoldHotkeys
  );
};

export { getPushToMuteTransition, useVoiceHotkeys };
