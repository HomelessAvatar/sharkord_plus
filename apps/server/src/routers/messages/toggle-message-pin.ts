import { Permission } from '@sharkord/shared';
import { z } from 'zod';
import { isDirectMessageChannel } from '../../db/queries/dms';
import { loadMessageForWrite } from '../../helpers/load-message-for-write';
import { setMessagePinned } from '../../helpers/message-pin';
import { protectedProcedure } from '../../utils/trpc';

const toggleMessagePinRoute = protectedProcedure
  .input(z.object({ messageId: z.number() }))
  .mutation(async ({ ctx, input }) => {
    const message = await loadMessageForWrite(ctx, input.messageId);
    const isDm = await isDirectMessageChannel(message.channelId);

    await ctx.needsPermission(
      isDm ? Permission.PIN_DM_MESSAGES : Permission.PIN_MESSAGES
    );

    await setMessagePinned(message, !message.pinned, ctx.user.id);
  });

export { toggleMessagePinRoute };
