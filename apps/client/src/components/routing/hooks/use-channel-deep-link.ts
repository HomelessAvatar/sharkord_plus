import { setSelectedChannelId } from '@/features/server/channels/actions';
import { useSelectedChannelId } from '@/features/server/channels/hooks';
import {
  useIsConnected,
  useReferenceableChannels
} from '@/features/server/hooks';
import { useEffect, useMemo, useRef } from 'react';
import { buildChannelSearch, parseChannelIdFromSearch } from '../helpers';

const useChannelDeepLink = () => {
  const isConnected = useIsConnected();
  const selectedChannelId = useSelectedChannelId();
  const visibleChannels = useReferenceableChannels();
  const hasAppliedInitialRef = useRef(false);
  const pendingDeepLinkIdRef = useRef<number | undefined>(undefined);

  const visibleChannelIds = useMemo(
    () => new Set(visibleChannels.map((channel) => channel.id)),
    [visibleChannels]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !isConnected) {
      return;
    }

    if (!hasAppliedInitialRef.current) {
      hasAppliedInitialRef.current = true;

      const initialChannelId = parseChannelIdFromSearch(window.location.search);

      if (
        initialChannelId !== null &&
        visibleChannelIds.has(initialChannelId) &&
        selectedChannelId !== initialChannelId
      ) {
        pendingDeepLinkIdRef.current = initialChannelId;
        setSelectedChannelId(initialChannelId);
        return;
      }
    }

    if (pendingDeepLinkIdRef.current !== undefined) {
      const pendingId = pendingDeepLinkIdRef.current;

      pendingDeepLinkIdRef.current = undefined;

      if (selectedChannelId !== pendingId) {
        return;
      }
    }

    const nextSearch = buildChannelSearch(
      window.location.search,
      selectedChannelId ?? null
    );

    if (
      nextSearch !== window.location.search &&
      typeof window.history?.replaceState === 'function'
    ) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${nextSearch}${window.location.hash}`
      );
    }
  }, [isConnected, selectedChannelId, visibleChannelIds]);
};

export { useChannelDeepLink };
