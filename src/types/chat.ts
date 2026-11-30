export type PicChannelId =
  | 'ALL_PIC'
  | 'SECURITY'
  | 'TIMBANG_MASUK'
  | 'BONGKAR'
  | 'TIMBANG_KELUAR'
  | 'QC_LAB';

export type PicSenderRole =
  | 'ADMIN'
  | 'SECURITY'
  | 'TIMBANG_MASUK'
  | 'BONGKAR'
  | 'TIMBANG_KELUAR'
  | 'QC_LAB';

export type PicAttachmentKind = 'IMAGE' | 'PDF' | 'WORD' | 'EXCEL' | 'PPT';

export interface PicChatAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: PicAttachmentKind;
  url: string;
}

export interface PicChatReference {
  type: 'TRUCK';
  id: string;
  label: string;
  sublabel?: string;
}

export interface PicChatMessage {
  id: string;
  channelId: PicChannelId;
  senderClientId: string;
  senderName: string;
  senderRole: PicSenderRole;
  text: string;
  reference?: PicChatReference;
  attachment?: PicChatAttachment;
  createdAt: string; // ISO string
}

export interface OnlinePicParticipant {
  clientId: string;
  name: string;
  role: PicSenderRole;
  connectedAt: string;
}

export type ChatServerEvent =
  | {
      type: 'chat:init';
      messages: PicChatMessage[];
      onlineUsers: OnlinePicParticipant[];
    }
  | {
      type: 'chat:message:created';
      message: PicChatMessage;
    }
  | {
      type: 'chat:message:deleted';
      messageId: string;
    }
  | {
      type: 'chat:channel:cleared';
      channelId?: PicChannelId;
    }
  | {
      type: 'chat:presence:update';
      onlineUsers: OnlinePicParticipant[];
    };

export type ChatClientEvent =
  | {
      type: 'presence:join';
      clientId: string;
      name: string;
      role: PicSenderRole;
    }
  | {
      type: 'message:create';
      id: string;
      channelId: PicChannelId;
      senderClientId: string;
      senderName: string;
      senderRole: PicSenderRole;
      text: string;
      reference?: PicChatReference;
      attachment?: PicChatAttachment;
    }
  | {
      type: 'message:delete';
      messageId: string;
      requesterClientId: string;
    }
  | {
      type: 'messages:clear';
      channelId?: PicChannelId;
    };
