type TAutoRedirectState = {
  isAppLoading: boolean;
  isPluginsLoading: boolean;
  isConnected: boolean;
  hasDisconnectInfo: boolean;
  isLocalLoginDisabled: boolean;
  hasSavedToken: boolean;
  isHandlingCallback: boolean;
  isSuppressed: boolean;
};

const shouldAutoRedirectToOidc = ({
  isAppLoading,
  isPluginsLoading,
  isConnected,
  hasDisconnectInfo,
  isLocalLoginDisabled,
  hasSavedToken,
  isHandlingCallback,
  isSuppressed
}: TAutoRedirectState): boolean => {
  if (isAppLoading || isPluginsLoading || isConnected || hasDisconnectInfo) {
    return false;
  }

  if (!isLocalLoginDisabled) return false;

  if (hasSavedToken) return false;

  if (isHandlingCallback) return false;

  return !isSuppressed;
};

const isHandlingOidcCallback = (search: string, hash: string) => {
  const params = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ''));

  return fragment.has('oidc') || params.has('oidc_error');
};

const CHANNEL_ID_PATTERN = /^\d+$/;

const parseChannelIdFromSearch = (search: string): number | null => {
  const raw = new URLSearchParams(search).get('channelId');

  if (!raw || !CHANNEL_ID_PATTERN.test(raw)) {
    return null;
  }

  const parsed = Number(raw);

  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

const buildChannelSearch = (
  search: string,
  channelId: number | null
): string => {
  const params = new URLSearchParams(search);

  if (channelId !== null && Number.isSafeInteger(channelId) && channelId > 0) {
    params.set('channelId', String(channelId));
  } else {
    params.delete('channelId');
  }

  const next = params.toString();

  return next ? `?${next}` : '';
};

const getDocumentTitle = (
  isConnected: boolean,
  serverName: string | undefined,
  unreadCount: number
): string => {
  if (!isConnected || !serverName) return 'Sharkord';

  return unreadCount > 0 ? `${serverName} (${unreadCount})` : serverName;
};

export {
  buildChannelSearch,
  getDocumentTitle,
  isHandlingOidcCallback,
  parseChannelIdFromSearch,
  shouldAutoRedirectToOidc
};
export type { TAutoRedirectState };
