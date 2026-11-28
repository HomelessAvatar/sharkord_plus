import { ChannelPermission } from '@sharkord/shared';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db';
import { getAffectedUserIdsForChannel } from '../../db/queries/channels';
import { channels } from '../../db/schema';
import { assertChannelAccess } from '../../helpers/assert-channel-access';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const getMembersRoute = protectedProcedure
  .input(
    z.object({
      channelId: z.number()
    })
  )
  .query(async ({ ctx, input }) => {
    const channel = await db
      .select({
        id: channels.id
      })
      .from(channels)
      .where(eq(channels.id, input.channelId))
      .limit(1)
      .get();

    invariant(channel, {
      code: 'NOT_FOUND',
      message: 'Channel not found'
    });

    await assertChannelAccess(ctx, input.channelId);

    const memberIds = await getAffectedUserIdsForChannel(
      input.channelId,
      ChannelPermission.VIEW_CHANNEL
    );

    return { memberIds };
  });

export { getMembersRoute };
