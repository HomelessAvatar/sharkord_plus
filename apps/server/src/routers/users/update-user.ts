import { validateUsername } from '@sharkord/shared';
import { z } from 'zod';
import {
  updateUserProfile,
  zBio,
  zName,
  zProfileColor
} from '../../helpers/update-user-profile';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const updateUserRoute = protectedProcedure
  .input(
    z.object({
      name: zName,
      profileColor: zProfileColor,
      bio: zBio.optional()
    })
  )
  .mutation(async ({ ctx, input }) => {
    const check = validateUsername(input.name);

    if (!check.valid) {
      invariant(false, {
        code: 'BAD_REQUEST',
        message: check.reason
      });
    }

    await updateUserProfile(ctx.userId, {
      ...input,
      name: check.normalized,
      bio: input.bio ?? null
    });
  });

export { updateUserRoute };
