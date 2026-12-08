import { API_BASE, fetchCsrfToken } from "./api.js";

export type ConversationStatus = "open" | "in_progress" | "resolved";

export interface Conversation {
  id: number;
  clientId: number;
  siteId: number | null;
  subject: string;
  status: ConversationStatus;
  clientUnreadCount: number;
  managementUnreadCount: number;
  createdByUserId: number;
  createdAt: string;
  updatedAt: string;
  clientName?: string;
  clientEmail?: string | null;
  clientPhone?: string | null;
  clientContactPerson?: string | null;
  siteName?: string | null;
  inspectionId?: number | null;
  latestMessage?: string | null;
  latestSender?: string | null;
  latestSenderEmail?: string | null;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  senderUserId: number;
  senderEmail?: string;
  senderName?: string;
  senderRole?: string;
  body: string;
  attachmentName: string | null;
  hasAttachment: boolean;
  createdAt: string;
}

export interface ConversationListParams {
  search?: string;
  status?: ConversationStatus | "";
  dateFrom?: string;
  dateTo?: string;
  sortBy?: "updatedAt" | "createdAt";
  sortDir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export interface ConversationListResult {
  items: Conversation[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ConversationSummary {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
  unread: number;
}

export interface ConversationDetail {
  conversation: Conversation;
  messages: ChatMessage[];
  hasMore: boolean;
  oldestMessageId: number | null;
}

function errorMessage(body: unknown, status: number): string {
  if (body && typeof body === "object") {
    const record = body as { error?: unknown; message?: unknown };
    if (record.error && typeof record.error === "object") {
      const error = record.error as { message?: unknown };
      if (typeof error.message === "string" && error.message.trim()) return error.message;
    }
    if (typeof record.message === "string" && record.message.trim()) return record.message;
  }
  return `Request failed (${status}).`;
}

async function req<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { ...options, credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(errorMessage(body, res.status));
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

function queryString(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") query.set(key, String(value));
  });
  return query.toString();
}

async function multipartRequest<T>(path: string, form: FormData, method: "POST" = "POST"): Promise<T> {
  const csrfToken = await fetchCsrfToken();
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    body: form,
    credentials: "include",
    headers: { "X-CSRF-Token": csrfToken }
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(errorMessage(body, res.status));
  }
  return res.json() as Promise<T>;
}

export async function listConversations(params: ConversationListParams = {}): Promise<ConversationListResult> {
  const query = queryString({
    search: params.search,
    status: params.status,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    sortBy: params.sortBy,
    sortDir: params.sortDir,
    page: params.page,
    pageSize: params.pageSize
  });
  return req<ConversationListResult>(`/api/messages/conversations?${query}`);
}

export async function getConversationSummary(): Promise<ConversationSummary> {
  return req<ConversationSummary>("/api/messages/summary");
}

export async function getConversation(id: number, options: { beforeId?: number; messageLimit?: number } = {}): Promise<ConversationDetail> {
  const query = queryString({ beforeId: options.beforeId, messageLimit: options.messageLimit });
  return req<ConversationDetail>(`/api/messages/conversations/${id}${query ? `?${query}` : ""}`);
}

export async function createConversation(siteId: number | null, subject: string, body: string, file: File | null): Promise<number> {
  const form = new FormData();
  if (siteId) form.append("siteId", String(siteId));
  form.append("subject", subject);
  form.append("body", body);
  if (file) form.append("attachment", file);
  const result = await multipartRequest<{ id: number }>("/api/messages/conversations", form);
  return result.id;
}

export async function replyConversation(id: number, body: string, file: File | null): Promise<ChatMessage> {
  const form = new FormData();
  form.append("body", body);
  if (file) form.append("attachment", file);
  const result = await multipartRequest<{ ok: boolean; message: ChatMessage }>(`/api/messages/conversations/${id}/messages`, form);
  return result.message;
}

export async function updateConversationStatus(id: number, status: ConversationStatus): Promise<Conversation> {
  const csrfToken = await fetchCsrfToken();
  const result = await req<{ ok: boolean; conversation: Conversation }>(`/api/messages/conversations/${id}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify({ status })
  });
  return result.conversation;
}

export async function markConversationRead(id: number): Promise<void> {
  const csrfToken = await fetchCsrfToken();
  await req<void>(`/api/messages/conversations/${id}/read`, {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken }
  });
}

export async function getUnreadCount(): Promise<number> {
  const result = await req<{ count: number }>("/api/messages/unread-count");
  return result.count;
}

export function messageAttachmentUrl(messageId: number): string {
  return `${API_BASE}/api/messages/attachments/${messageId}`;
}
