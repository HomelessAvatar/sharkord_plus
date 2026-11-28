import {
  FileSaveType,
  getPlainTextFromHtml,
  isEmptyMessage,
  MESSAGE_MAX_LENGTH,
  MessageSaveType,
  Permission,
  RateLimiter,
  STORAGE_MAX_FILES_PER_MESSAGE
} from '@sharkord/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db';
import { removeFile } from '../../db/mutations/files';
import { publishMessage } from '../../db/publishers';
import { isDirectMessageChannel } from '../../db/queries/dms';
import { getSettings } from '../../db/queries/server';
import { messageFiles, messages } from '../../db/schema';
import { fileManager } from '../../helpers/file-manager';
import {
  assertCanModifyMessage,
  loadMessageForWrite
} from '../../helpers/load-message-for-write';
import { runBeforeMessageSaveHooks } from '../../helpers/run-before-message-save-hooks';
import { sanitizeMessageHtml } from '../../helpers/sanitize-html';
import { followThreadOnEdit } from '../../helpers/threads';
import { eventBus } from '../../plugins/event-bus';
import { enqueueProcessMetadata } from '../../queues/message-metadata';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const editMessageRoute = protectedProcedure
  .meta({ rateLimit: RateLimiter.SEND_MESSAGE })
  .input(
    z.object({
      messageId: z.number(),
      content: z.string().max(MESSAGE_MAX_LENGTH),
      removeFileIds: z.array(z.number()).optional(),
      files: z.array(z.string()).max(STORAGE_MAX_FILES_PER_MESSAGE).optional()
    })
  )
  .mutation(async ({ input, ctx }) => {
    const newFiles = Array.from(new Set(input.files ?? []));

    if (newFiles.length > 0) {
      await ctx.needsPermission(Permission.UPLOAD_FILES);
    }

    const message = await loadMessageForWrite(ctx, input.messageId);

    invariant(message.editable, {
      code: 'FORBIDDEN',
      message: 'This message is not editable'
    });

    await assertCanModifyMessage(ctx, message, 'edit this message');

    const [existingFiles, settings, isDmChannel] = await Promise.all([
      db
        .select({ fileId: messageFiles.fileId })
        .from(messageFiles)
        .where(eq(messageFiles.messageId, input.messageId)),
      getSettings(),
      isDirectMessageChannel(message.channelId)
    ]);

    const existingFileIds = new Set(existingFiles.map((file) => file.fileId));
    const removeFileIds = [...new Set(input.removeFileIds ?? [])];
    const validRemoveFileIds = removeFileIds.filter((fileId) =>
      existingFileIds.has(fileId)
    );
    const remainingExistingCount =
      existingFiles.length - validRemoveFileIds.length;
    const remainingCount = remainingExistingCount + newFiles.length;

    if (newFiles.length > 0) {
      invariant(settings.storageUploadEnabled, {
        code: 'FORBIDDEN',
        message: 'File uploads are disabled on this server'
      });

      if (isDmChannel) {
        invariant(settings.storageFileSharingInDirectMessages, {
          code: 'FORBIDDEN',
          message: 'File sharing in direct messages is disabled on this server'
        });
      }

      invariant(
        remainingCount <= Math.max(0, settings.storageMaxFilesPerMessage),
        {
          code: 'BAD_REQUEST',
          message: `You can attach at most ${settings.storageMaxFilesPerMessage} file(s) per message.`
        }
      );
    }

    invariant(!isEmptyMessage(input.content) || remainingCount > 0, {
      code: 'BAD_REQUEST',
      message: 'Message cannot be empty.'
    });

    let sanitizedContent = sanitizeMessageHtml(input.content);

    invariant(!isEmptyMessage(sanitizedContent) || remainingCount > 0, {
      code: 'BAD_REQUEST',
      message: 'Message cannot be empty.'
    });

    if (settings.enablePlugins) {
      sanitizedContent = await runBeforeMessageSaveHooks({
        content: sanitizedContent,
        channelId: message.channelId,
        userId: ctx.userId,
        type: MessageSaveType.EDIT,
        messageId: input.messageId
      });
    }

    const savedFileIds: number[] = [];

    for (const tempFileId of newFiles) {
      const newFile = await fileManager.saveFile(
        tempFileId,
        ctx.userId,
        FileSaveType.MESSAGE
      );

      savedFileIds.push(newFile.id);
    }

    const editedAt = Date.now();

    db.transaction((tx) => {
      tx.update(messages)
        .set({
          content: sanitizedContent,
          updatedAt: editedAt,
          editedAt,
          editedBy: ctx.user.id
        })
        .where(eq(messages.id, input.messageId))
        .run();

      if (validRemoveFileIds.length > 0) {
        tx.delete(messageFiles)
          .where(
            and(
              eq(messageFiles.messageId, input.messageId),
              inArray(messageFiles.fileId, validRemoveFileIds)
            )
          )
          .run();
      }

      if (savedFileIds.length > 0) {
        tx.insert(messageFiles)
          .values(
            savedFileIds.map((fileId) => ({
              messageId: input.messageId,
              fileId,
              createdAt: editedAt
            }))
          )
          .run();
      }
    });

    if (validRemoveFileIds.length > 0) {
      const stillReferencedRows = await db
        .select({ fileId: messageFiles.fileId })
        .from(messageFiles)
        .where(inArray(messageFiles.fileId, validRemoveFileIds));

      const stillReferencedIds = new Set(
        stillReferencedRows.map((row) => row.fileId)
      );
      const orphanedFileIds = validRemoveFileIds.filter(
        (fileId) => !stillReferencedIds.has(fileId)
      );

      await Promise.all(orphanedFileIds.map((fileId) => removeFile(fileId)));
    }

    if (message.parentMessageId) {
      await followThreadOnEdit({
        id: input.messageId,
        parentMessageId: message.parentMessageId,
        channelId: message.channelId,
        userId: message.userId,
        content: sanitizedContent
      });
    }

    publishMessage(input.messageId, message.channelId, 'update');
    enqueueProcessMetadata(sanitizedContent, input.messageId);

    eventBus.emit('message:updated', {
      messageId: input.messageId,
      channelId: message.channelId,
      userId: message.userId,
      editedBy: ctx.user.id,
      pluginId: message.pluginId,
      content: sanitizedContent,
      textContent: getPlainTextFromHtml(sanitizedContent)
    });
  });

export { editMessageRoute };
