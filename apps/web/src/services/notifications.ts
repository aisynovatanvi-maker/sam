const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface NotificationItem {
  id: number;
  userId: number;
  title: string;
  message: string;
  notificationType: string;
  relatedType: string | null;
  relatedId: number | null;
  isRead: boolean;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationOverview {
  items: NotificationItem[];
  total: number;
  unreadCount: number;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { ...options, credentials: "include" });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed."); }
  return response.json() as Promise<T>;
}

export async function fetchNotifications(unreadOnly = false): Promise<NotificationOverview> {
  const suffix = unreadOnly ? "?unread=true" : "";
  const result = await request<NotificationOverview>(`/api/notifications${suffix}`);
  return {
    items: result.items ?? [],
    total: Number(result.total ?? result.items?.length ?? 0),
    unreadCount: Number(result.unreadCount ?? result.items?.filter((item) => !item.isRead).length ?? 0)
  };
}

export async function listNotifications(unreadOnly = false): Promise<NotificationItem[]> {
  return (await fetchNotifications(unreadOnly)).items;
}

export async function getUnreadNotificationCount(): Promise<number> {
  const result = await request<{ unreadCount: number }>("/api/notifications/unread-count");
  return Number(result.unreadCount ?? 0);
}

export async function markNotificationRead(id: number): Promise<number> {
  const result = await request<{ unreadCount: number }>(`/api/notifications/${id}/read`, { method: "POST" });
  return Number(result.unreadCount ?? 0);
}

export async function markAllNotificationsRead(): Promise<number> {
  const result = await request<{ unreadCount: number }>("/api/notifications/read-all", { method: "POST" });
  return Number(result.unreadCount ?? 0);
}