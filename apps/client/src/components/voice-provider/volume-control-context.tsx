import { useMuteStreamAudioByDefault } from '@/features/app/hooks';
import { useOwnUserId } from '@/features/server/users/hooks';
import { externalStreamsMapSelector } from '@/features/server/voice/selectors';
import {
  getLocalStorageItemAsJSON,
  LocalStorageKey,
  setLocalStorageItemAsJSON
} from '@/helpers/storage';
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState
} from 'react';
import { useSelector } from 'react-redux';
import {
  getExternalVolumeKey as buildExternalVolumeKey,
  getUserScreenVolumeKey as buildUserScreenVolumeKey,
  clampVolumePercent,
  getOwnedExternalVolumeKeys,
  MASTER_VOLUME_KEY,
  resolveVolume
} from './helpers';

// volume keys are string-based for persistence
// user volumes: "user-{userId}"
// external stream volumes: "external-{pluginId}-{key}"
// master volume: "__master__"
type TVolumeKey = string;

type TVolumeSettings = Record<TVolumeKey, number>;

type TVolumeControlContext = {
  volumes: TVolumeSettings;
  masterVolume: number;
  getVolume: (key: TVolumeKey) => number;
  setVolume: (key: TVolumeKey, volume: number) => void;
  setMasterVolume: (volume: number) => void;
  toggleMute: (key: TVolumeKey) => void;
  toggleMasterMute: () => void;
  getUserVolumeKey: (userId: number) => TVolumeKey;
  getUserScreenVolumeKey: (userId: number) => TVolumeKey;
  getExternalVolumeKey: (pluginId: string, key: string) => TVolumeKey;
};

const VolumeControlContext = createContext<TVolumeControlContext | null>(null);

type TVolumeControlProviderProps = {
  children: React.ReactNode;
};

const loadVolumesFromStorage = (): TVolumeSettings => {
  try {
    return (
      getLocalStorageItemAsJSON<TVolumeSettings>(
        LocalStorageKey.VOLUME_SETTINGS
      ) ?? {}
    );
  } catch {
    return {};
  }
};

const saveVolumesToStorage = (volumes: TVolumeSettings) => {
  try {
    setLocalStorageItemAsJSON(LocalStorageKey.VOLUME_SETTINGS, volumes);
  } catch {
    // ignore
  }
};

const VolumeControlProvider = memo(
  ({ children }: TVolumeControlProviderProps) => {
    const [volumes, setVolumes] = useState<TVolumeSettings>(
      loadVolumesFromStorage
    );

    const previousVolumesRef = useRef<TVolumeSettings>({});
    const ownUserId = useOwnUserId();
    const externalStreamsMap = useSelector(externalStreamsMapSelector);
    const muteStreamAudioByDefault = useMuteStreamAudioByDefault();

    const ownedKeys = useMemo(
      () => getOwnedExternalVolumeKeys(externalStreamsMap, ownUserId),
      [externalStreamsMap, ownUserId]
    );

    const getVolume = useCallback(
      (key: TVolumeKey): number =>
        resolveVolume(volumes, key, ownedKeys, muteStreamAudioByDefault),
      [volumes, ownedKeys, muteStreamAudioByDefault]
    );

    const masterVolume = useMemo(
      () => clampVolumePercent(volumes[MASTER_VOLUME_KEY] ?? 100),
      [volumes]
    );

    const setVolume = useCallback((key: TVolumeKey, volume: number) => {
      const clampedVolume = clampVolumePercent(volume);

      setVolumes((prev) => {
        const next = { ...prev, [key]: clampedVolume };
        saveVolumesToStorage(next);
        return next;
      });

      if (clampedVolume > 0) {
        previousVolumesRef.current[key] = clampedVolume;
      }
    }, []);

    const setMasterVolume = useCallback(
      (volume: number) => {
        setVolume(MASTER_VOLUME_KEY, volume);
      },
      [setVolume]
    );

    const toggleMute = useCallback(
      (key: TVolumeKey) => {
        setVolumes((prev) => {
          const currentVolume = resolveVolume(
            prev,
            key,
            ownedKeys,
            muteStreamAudioByDefault
          );
          const isMuted = currentVolume === 0;
          const newVolume = isMuted
            ? clampVolumePercent(previousVolumesRef.current[key] ?? 100)
            : 0;

          if (!isMuted) {
            previousVolumesRef.current[key] = currentVolume;
          }

          const next = { ...prev, [key]: newVolume };
          saveVolumesToStorage(next);
          return next;
        });
      },
      [ownedKeys, muteStreamAudioByDefault]
    );

    const toggleMasterMute = useCallback(() => {
      toggleMute(MASTER_VOLUME_KEY);
    }, [toggleMute]);

    const getUserVolumeKey = useCallback((userId: number): TVolumeKey => {
      return `user-${userId}`;
    }, []);

    const getUserScreenVolumeKey = useCallback(
      (userId: number): TVolumeKey => buildUserScreenVolumeKey(userId),
      []
    );

    const getExternalVolumeKey = useCallback(
      (pluginId: string, key: string): TVolumeKey =>
        buildExternalVolumeKey(pluginId, key),
      []
    );

    const value = useMemo<TVolumeControlContext>(
      () => ({
        volumes,
        masterVolume,
        getVolume,
        setVolume,
        setMasterVolume,
        toggleMute,
        toggleMasterMute,
        getUserVolumeKey,
        getUserScreenVolumeKey,
        getExternalVolumeKey
      }),
      [
        volumes,
        masterVolume,
        getVolume,
        setVolume,
        setMasterVolume,
        toggleMute,
        toggleMasterMute,
        getUserVolumeKey,
        getUserScreenVolumeKey,
        getExternalVolumeKey
      ]
    );

    return (
      <VolumeControlContext.Provider value={value}>
        {children}
      </VolumeControlContext.Provider>
    );
  }
);

const useVolumeControl = () => {
  const context = useContext(VolumeControlContext);

  if (!context) {
    throw new Error(
      'useVolumeControl must be used within VolumeControlProvider'
    );
  }

  return context;
};

export { useVolumeControl, VolumeControlContext, VolumeControlProvider };
export type { TVolumeControlContext, TVolumeKey };
