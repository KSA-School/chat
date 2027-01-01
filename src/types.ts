export type RoomMemberRole = 'owner' | 'member';

export interface ReplyPreview {
  id: string;
  senderId?: string;
  senderName?: string;
  text?: string;
  hasImage?: boolean;
}

export type SupportedImageMimeType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif';

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  isMine: boolean;
  text?: string;
  hasImage?: boolean;
  image?: string;
  imageName?: string;
  edited?: boolean;
  ownerReaction?: string;
  memberReaction?: string;
  replyTo?: ReplyPreview;
  timestamp: number;
}

export interface PendingImage {
  id: string;
  dataUrl: string;
  mimeType: SupportedImageMimeType;
  name: string;
  caption: string;
}

export interface RoomMemberInfo {
  userId: string;
  role: RoomMemberRole;
  displayName: string;
  avatarDataUrl?: string;
  isTyping?: boolean;
  typingUpdatedAt?: number;
  isOnline?: boolean;
  lastSeenAt?: number;
}
