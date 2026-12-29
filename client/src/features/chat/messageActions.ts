import type { ChatMessage } from "@/stores/chat";

export interface MessageActions {
  reply: (id: bigint) => void;
  edit: (id: bigint, text: string) => Promise<boolean>;
  remove: (id: bigint) => unknown;
  toggleReaction: (id: bigint, emoji: string) => unknown;
  reactors: (id: bigint, emoji: string) => Promise<bigint[]>;
  loadUntil: (id: bigint) => Promise<boolean | undefined>;
  retry?: (nonce: string) => unknown;
  dismiss?: (nonce: string) => void;
  report?: (message: ChatMessage) => void;
}
