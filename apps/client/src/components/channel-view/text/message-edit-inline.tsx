import { TiptapInput } from '@/components/tiptap-input';
import { useChannelById } from '@/features/server/channels/hooks';
import {
  useCan,
  useChannelCan,
  usePublicServerSettings
} from '@/features/server/hooks';
import { getFileUrl } from '@/helpers/get-file-url';
import { useUploadFiles, type TDisplayItem } from '@/hooks/use-upload-files';
import { getTRPCClient } from '@/lib/trpc';
import {
  ChannelPermission,
  getTrpcError,
  isEmptyMessage,
  MESSAGE_MAX_LENGTH,
  Permission,
  prepareMessageHtml,
  type TFile,
  type TJoinedMessage
} from '@sharkord/shared';
import { AutoFocus, Button, Spinner } from '@sharkord/ui';
import { filesize } from 'filesize';
import { Paperclip } from 'lucide-react';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { FileCard } from './file-card';
import { PreviewFile } from './preview-file';

type TExistingAttachmentItemProps = {
  file: TFile;
  onRemove: (fileId: number) => void;
};

const ExistingAttachmentItem = memo(
  ({ file, onRemove }: TExistingAttachmentItemProps) => {
    const handleRemove = useCallback(() => {
      onRemove(file.id);
    }, [file.id, onRemove]);

    return (
      <FileCard
        name={file.originalName}
        extension={file.extension}
        size={file.size}
        href={getFileUrl(file)}
        onRemove={handleRemove}
      />
    );
  }
);

type TNewAttachmentItemProps = {
  item: TDisplayItem;
  onRemove: (fileId: string) => void;
};

const NewAttachmentItem = memo(
  ({ item, onRemove }: TNewAttachmentItemProps) => {
    const handleRemove = useCallback(() => {
      if (item.file) {
        onRemove(item.file.id);
      }
    }, [item.file, onRemove]);

    return (
      <PreviewFile
        item={item}
        onRemove={item.file ? handleRemove : undefined}
      />
    );
  }
);

type TMessageEditInlineProps = {
  message: TJoinedMessage;
  onBlur: () => void;
};

const MessageEditInline = memo(
  ({ message, onBlur }: TMessageEditInlineProps) => {
    const { t } = useTranslation('common');
    const [value, setValue] = useState<string>(message.content ?? '');
    const [removedFileIds, setRemovedFileIds] = useState<number[]>([]);
    const [saving, setSaving] = useState(false);
    const containerRef = useRef<HTMLDivElement | null>(null);

    const can = useCan();
    const channelCan = useChannelCan(message.channelId);
    const channel = useChannelById(message.channelId);
    const publicSettings = usePublicServerSettings();

    const canUploadFiles = useMemo(() => {
      const canShareFilesInDm =
        !channel?.isDm || !!publicSettings?.storageFileSharingInDirectMessages;

      return (
        !!publicSettings?.storageUploadEnabled &&
        can(Permission.SEND_MESSAGES) &&
        can(Permission.UPLOAD_FILES) &&
        channelCan(ChannelPermission.SEND_MESSAGES) &&
        canShareFilesInDm
      );
    }, [can, channelCan, channel, publicSettings]);

    const remainingExistingFiles = useMemo(
      () => message.files.filter((file) => !removedFileIds.includes(file.id)),
      [message.files, removedFileIds]
    );

    const maxNewFiles = useMemo(() => {
      const maxFilesPerMessage =
        publicSettings?.storageMaxFilesPerMessage ?? Number.MAX_SAFE_INTEGER;

      return Math.max(0, maxFilesPerMessage - remainingExistingFiles.length);
    }, [
      publicSettings?.storageMaxFilesPerMessage,
      remainingExistingFiles.length
    ]);

    const {
      files,
      displayItems,
      removeFile,
      clearFiles,
      uploading,
      uploadingSize,
      uploadSpeed,
      openFileDialog,
      fileInputProps
    } = useUploadFiles(
      message.channelId,
      containerRef,
      !canUploadFiles,
      maxNewFiles
    );

    const handleRemoveExistingFile = useCallback((fileId: number) => {
      setRemovedFileIds((prev) =>
        prev.includes(fileId) ? prev : [...prev, fileId]
      );
    }, []);

    const handleRemoveNewFile = useCallback(
      async (fileId: string) => {
        removeFile(fileId);

        try {
          const trpc = getTRPCClient();

          await trpc.files.deleteTemporary.mutate({ fileId });
        } catch {
          // ignore cleanup failure
        }
      },
      [removeFile]
    );

    const handleCancel = useCallback(() => {
      if (files.length > 0) {
        try {
          const trpc = getTRPCClient();

          for (const file of files) {
            trpc.files.deleteTemporary
              .mutate({ fileId: file.id })
              .catch(() => {});
          }
        } catch {
          // ignore cleanup failure
        }
      }

      clearFiles();
      onBlur();
    }, [files, clearFiles, onBlur]);

    const onSubmit = useCallback(
      async (newValue: string | undefined) => {
        if (uploading || saving) return;

        const remainingAttachmentCount =
          remainingExistingFiles.length + files.length;
        const maxFilesPerMessage =
          publicSettings?.storageMaxFilesPerMessage ?? Number.MAX_SAFE_INTEGER;

        if (
          files.length > 0 &&
          remainingAttachmentCount > Math.max(0, maxFilesPerMessage)
        ) {
          toast.error(t('maxAttachmentsReached', { max: maxFilesPerMessage }));

          return;
        }

        const contentToSend = newValue ?? '';

        if (isEmptyMessage(contentToSend) && remainingAttachmentCount === 0) {
          toast.error(t('messageCannotBeEmpty'));

          return;
        }

        if (contentToSend.length > MESSAGE_MAX_LENGTH) {
          toast.error(t('messageTooLong', { max: MESSAGE_MAX_LENGTH }));

          return;
        }

        setSaving(true);

        try {
          const trpc = getTRPCClient();

          await trpc.messages.edit.mutate({
            messageId: message.id,
            content: prepareMessageHtml(contentToSend),
            removeFileIds:
              removedFileIds.length > 0 ? removedFileIds : undefined,
            files: files.length > 0 ? files.map((file) => file.id) : undefined
          });

          clearFiles();
          toast.success(t('messageEdited'));
          onBlur();
        } catch (error) {
          toast.error(getTrpcError(error, t('failedEditMessage')));
        } finally {
          setSaving(false);
        }
      },
      [
        uploading,
        saving,
        remainingExistingFiles.length,
        files,
        publicSettings?.storageMaxFilesPerMessage,
        message.id,
        removedFileIds,
        clearFiles,
        onBlur,
        t
      ]
    );

    const handleSubmit = useCallback(() => onSubmit(value), [onSubmit, value]);

    return (
      <div ref={containerRef} className="flex flex-col gap-2">
        <div className="rounded-md border border-border bg-background/60 min-h-[4.5rem] max-h-[50vh] overflow-y-auto">
          <AutoFocus>
            <TiptapInput
              value={value}
              onChange={setValue}
              onSubmit={handleSubmit}
              onCancel={handleCancel}
              disabled={saving}
            />
          </AutoFocus>
        </div>

        {uploading && (
          <div className="flex items-center gap-2 px-1">
            <div className="text-xs text-muted-foreground">
              {t('uploadingFilesWithSize', { size: filesize(uploadingSize) })}
              {uploadSpeed > 0 && ` - ${filesize(uploadSpeed)}/s`}
            </div>
            <Spinner size="xxs" />
          </div>
        )}

        {remainingExistingFiles.length > 0 && (
          <div className="flex gap-1.5 flex-wrap">
            {remainingExistingFiles.map((file) => (
              <ExistingAttachmentItem
                key={file.id}
                file={file}
                onRemove={handleRemoveExistingFile}
              />
            ))}
          </div>
        )}

        {displayItems.length > 0 && (
          <div className="flex gap-1.5 flex-wrap">
            {displayItems.map((item) => (
              <NewAttachmentItem
                key={item.id}
                item={item}
                onRemove={handleRemoveNewFile}
              />
            ))}
          </div>
        )}

        <input {...fileInputProps} />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {canUploadFiles && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={uploading || saving}
                onClick={openFileDialog}
                title={t('addAttachment')}
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <Paperclip className="h-3.5 w-3.5 mr-1" />
                {t('addAttachment')}
              </Button>
            )}
            <span className="text-xs text-primary/60">
              {t('pressEnterToSave')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={handleCancel}
              className="h-7 px-2.5 text-xs"
            >
              {t('cancelEdit')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={uploading || saving}
              onClick={handleSubmit}
              className="h-7 px-2.5 text-xs"
            >
              {t('saveChanges')}
            </Button>
          </div>
        </div>
      </div>
    );
  }
);

export { MessageEditInline };
