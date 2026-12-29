import type { File, Message, PhotoSize, Sticker, User, Video, VideoNote } from '@telegraf/types';
import { z } from 'zod';

const id = z.int().positive();
const name = z.string().min(1);
const sender = {
  chatId: z.int().optional(),
  userId: id.optional(),
  firstName: name.optional(),
  replyTo: id.optional(),
};
const thumbnail = name.optional();
const caption = z.string().optional();
const size = z.strictObject({ fileId: name, width: id, height: id });
const member = z.strictObject({ id, firstName: name, isBot: z.boolean().optional() });

// Raw Telegram summaries never supply sender, routing or simulator-owned file fields.
const attachmentTypes = z.enum([
  'animation',
  'audio',
  'contact',
  'dice',
  'document',
  'game',
  'checklist',
  'giveaway',
  'giveaway_completed',
  'giveaway_winners',
  'gift',
  'gift_upgrade_sent',
  'invoice',
  'live_photo',
  'location',
  'paid_media',
  'passport_data',
  'poll',
  'refunded_payment',
  'story',
  'successful_payment',
  'unique_gift',
  'voice',
  'venue',
  'web_app_data',
  'forum_topic_created',
]);
const attachment = z
  .partialRecord(attachmentTypes, z.record(z.string(), z.json()))
  .refine((value) => {
    const keys = Object.keys(value);
    return (
      keys.length === 1 ||
      (keys.length === 2 &&
        ((value.animation && value.document) || (value.venue && value.location)))
    );
  });

export const inputSchema = z.union([
  z.strictObject({
    ...sender,
    text: name,
    entities: z
      .array(
        z.strictObject({
          type: z.enum(['bold', 'italic', 'code']),
          offset: z.int().nonnegative(),
          length: id,
        }),
      )
      .optional(),
  }),
  z.strictObject({ ...sender, attachment, caption }),
  z.strictObject({ ...sender, sticker: name, thumbnail }),
  z.strictObject({ ...sender, newMembers: z.array(member).min(1) }),
  z.strictObject({ ...sender, photo: z.array(size).min(1), caption }),
  z.strictObject({ ...sender, video: name, thumbnail, caption }),
  z.strictObject({ ...sender, videoNote: name, thumbnail }),
]);
export type Input = z.infer<typeof inputSchema>;

const user = z.object({ id, is_bot: z.boolean(), first_name: name, username: name.optional() });
const file = z.object({ file_id: name, file_unique_id: name });
const photo = file.extend({ width: id, height: id });
const withThumbnail = file.extend({ thumbnail: photo.optional() });
const entity = z.object({
  type: name,
  offset: z.int().nonnegative(),
  length: id,
  url: z.string().optional(),
  language: z.string().optional(),
  custom_emoji_id: name.optional(),
  unix_time: z.int().optional(),
  date_time_format: z.string().optional(),
});
const message = z.object({
  ...Object.fromEntries(attachmentTypes.options.map((key) => [key, z.unknown().optional()])),
  message_id: id,
  date: z.int(),
  chat: z.object({ id: z.int(), type: name }),
  from: user,
  text: z.string().optional(),
  entities: z.array(entity).optional(),
  caption,
  photo: z.array(photo).optional(),
  sticker: withThumbnail.optional(),
  video: withThumbnail.optional(),
  video_note: withThumbnail.optional(),
  new_chat_members: z.array(user).optional(),
  dice: z.object({ emoji: name, value: id }).optional(),
});
export const messageSchema = message.extend({
  reply_to_message: message.partial({ from: true }).optional(),
});

export type Content =
  | (z.infer<typeof attachment> & { caption?: string })
  | Pick<Message.TextMessage, 'text' | 'entities'>
  | { sticker: Sticker }
  | { photo: PhotoSize[]; caption?: string }
  | { video: Video; caption?: string }
  | { video_note: VideoNote }
  | { new_chat_members: User[] }
  | Pick<Message.DiceMessage, 'dice'>;

function fileInfo(fileId: string): File {
  return { file_id: fileId, file_unique_id: 'unique-' + fileId };
}

function photoSize(fileId: string, width = 128, height = 128): PhotoSize {
  return { ...fileInfo(fileId), width, height };
}

export function photoContent(input: Extract<Input, { photo: unknown }>) {
  return {
    photo: input.photo.map(({ fileId, width, height }) => photoSize(fileId, width, height)),
    caption: input.caption,
  };
}

export function stickerContent(input: Extract<Input, { sticker: string }>) {
  return {
    sticker: {
      ...fileInfo(input.sticker),
      ...(input.thumbnail ? { thumbnail: photoSize(input.thumbnail) } : {}),
      type: 'regular',
      width: 512,
      height: 512,
      is_animated: false,
      is_video: false,
    } satisfies Sticker,
  };
}

export function content(input: Input): Content {
  if ('attachment' in input) return { ...input.attachment, caption: input.caption };
  if ('text' in input) {
    const command = input.text.match(/^\/\w+(?:@\w+)?(?=\s|$)/)?.[0];
    return {
      text: input.text,
      entities:
        input.entities ??
        (command ? [{ type: 'bot_command', offset: 0, length: command.length }] : undefined),
    };
  }
  if ('newMembers' in input) {
    return {
      new_chat_members: input.newMembers.map(({ id: userId, firstName, isBot }) => ({
        id: userId,
        first_name: firstName,
        is_bot: isBot ?? false,
      })),
    };
  }
  if ('photo' in input) return photoContent(input);
  if ('sticker' in input) return stickerContent(input);
  const preview = input.thumbnail ? { thumbnail: photoSize(input.thumbnail) } : {};
  if ('video' in input) {
    return {
      video: { ...fileInfo(input.video), ...preview, width: 640, height: 480, duration: 5 },
      caption: input.caption,
    };
  }
  return { video_note: { ...fileInfo(input.videoNote), ...preview, length: 256, duration: 5 } };
}

export function attachments(body: Content): File[] {
  if ('photo' in body) return body.photo;
  if (!('sticker' in body || 'video' in body || 'video_note' in body)) return [];
  const media = 'sticker' in body ? body.sticker : 'video' in body ? body.video : body.video_note;
  return media.thumbnail ? [media, media.thumbnail] : [media];
}
