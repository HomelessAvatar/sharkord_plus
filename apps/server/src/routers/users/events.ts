import { ServerEvents, type TJoinedPublicUser } from '@sharkord/shared';
import { observable } from '@trpc/server/observable';
import { protectedProcedure } from '../../utils/trpc';

const onUserJoinRoute = protectedProcedure.subscription(async ({ ctx }) => {
  return observable<TJoinedPublicUser>((observer) => {
    const globalSub = ctx.pubsub.subscribe(ServerEvents.USER_JOIN).subscribe({
      next: (data) => observer.next(data)
    });
    const userSub = ctx.pubsub
      .subscribeFor(ctx.userId, ServerEvents.USER_JOIN)
      .subscribe({
        next: (data) => observer.next(data)
      });

    return () => {
      globalSub.unsubscribe();
      userSub.unsubscribe();
    };
  });
});

const onUserLeaveRoute = protectedProcedure.subscription(async ({ ctx }) => {
  return observable<number>((observer) => {
    const globalSub = ctx.pubsub.subscribe(ServerEvents.USER_LEAVE).subscribe({
      next: (data) => observer.next(data)
    });
    const userSub = ctx.pubsub
      .subscribeFor(ctx.userId, ServerEvents.USER_LEAVE)
      .subscribe({
        next: (data) => observer.next(data)
      });

    return () => {
      globalSub.unsubscribe();
      userSub.unsubscribe();
    };
  });
});

const onUserUpdateRoute = protectedProcedure.subscription(async ({ ctx }) => {
  return observable<TJoinedPublicUser>((observer) => {
    const globalSub = ctx.pubsub.subscribe(ServerEvents.USER_UPDATE).subscribe({
      next: (data) => observer.next(data)
    });
    const userSub = ctx.pubsub
      .subscribeFor(ctx.userId, ServerEvents.USER_UPDATE)
      .subscribe({
        next: (data) => observer.next(data)
      });

    return () => {
      globalSub.unsubscribe();
      userSub.unsubscribe();
    };
  });
});

const onUserCreateRoute = protectedProcedure.subscription(async ({ ctx }) => {
  return ctx.pubsub.subscribe(ServerEvents.USER_CREATE);
});

const onUserDeleteRoute = protectedProcedure.subscription(async ({ ctx }) => {
  return ctx.pubsub.subscribe(ServerEvents.USER_DELETE);
});

export {
  onUserCreateRoute,
  onUserDeleteRoute,
  onUserJoinRoute,
  onUserLeaveRoute,
  onUserUpdateRoute
};
