import { UserStatus } from '@sharkord/shared';

const getStatusLabelKey = (status: UserStatus | undefined) => {
  switch (status) {
    case UserStatus.ONLINE:
      return 'sidebar:statusOnline';
    case UserStatus.IDLE:
      return 'sidebar:statusIdle';
    case UserStatus.DND:
      return 'sidebar:statusDnd';
    case UserStatus.INVISIBLE:
      return 'sidebar:statusInvisible';
    case UserStatus.OFFLINE:
    default:
      return 'sidebar:statusOffline';
  }
};

export { getStatusLabelKey };
