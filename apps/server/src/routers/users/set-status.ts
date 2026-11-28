import { ServerEvents, UserStatus } from '@sharkord/shared';
import { z } from 'zod';
import { getPublicUserById } from '../../db/queries/users';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';
import { getOnlineUserIds, setUserPreferredStatus } from '../../utils/wss';

const setStatusRoute = protectedProcedure
  .input(
    z.object({
      status: z.nativeEnum(UserStatus).refine((s) => s !== UserStatus.OFFLINE)
    })
  )
  .mutation(async ({ input, ctx }) => {
    const publicUser = await getPublicUserById(ctx.user.id);

    invariant(publicUser, {
      code: 'NOT_FOUND',
      message: 'User not found'
    });

    setUserPreferredStatus(ctx.user.id, input.status);

    ctx.pubsub.publishFor(ctx.user.id, ServerEvents.USER_UPDATE, {
      ...publicUser,
      status: input.status
    });

    const otherOnlineUserIds = getOnlineUserIds().filter(
      (id) => id !== ctx.user.id
    );

    if (otherOnlineUserIds.length > 0) {
      const visibleStatus =
        input.status === UserStatus.INVISIBLE
          ? UserStatus.OFFLINE
          : input.status;

      ctx.pubsub.publishFor(otherOnlineUserIds, ServerEvents.USER_UPDATE, {
        ...publicUser,
        status: visibleStatus
      });
    }

    return {
      status: input.status
    };
  });

export { setStatusRoute };
