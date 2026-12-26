import type { Credentials } from "zca-js";

export type LoginState =
  | "idle"
  | "qr_ready"
  | "qr_scanned"
  | "qr_expired"
  | "qr_declined"
  | "logging_in"
  | "connected"
  | "error";

export type ThreadKind = "user" | "group";

export interface StoredMessage {
  id: string;
  msgId: string;
  cliMsgId: string;
  threadId: string;
  threadType: ThreadKind;
  senderId: string;
  senderName: string;
  content: string;
  rawContent: unknown;
  msgType: string;
  timestamp: number;
  isSelf: boolean;
  read: boolean;
}

export interface AccountSummary {
  uid: string;
  name: string;
  avatar?: string;
}

export interface ZaloStatus {
  state: LoginState;
  listenerRunning: boolean;
  account: AccountSummary | null;
  qrImageDataUrl: string | null;
  scannedProfile: {
    displayName: string;
    avatar: string;
  } | null;
  lastError: string | null;
  unreadCount: number;
  totalStoredMessages: number;
  daemonUrl: string;
  mcpStdioPath: string;
}

export interface FriendSummary {
  userId: string;
  displayName: string;
  zaloName: string;
  avatar?: string;
  phoneNumber?: string;
}

export interface GroupSummary {
  groupId: string;
  name: string;
  totalMember?: number;
  avatar?: string;
}

export type PersistedSession = Credentials;
