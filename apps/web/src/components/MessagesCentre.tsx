import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, CheckCircle2, Clock, PlayCircle } from "lucide-react";
import { listSiteDirectory, type Site } from "../services/registry.js";
import {
  createConversation,
  getConversation,
  getConversationSummary,
  listConversations,
  markConversationRead,
  messageAttachmentUrl,
  replyConversation,
  updateConversationStatus,
  type ChatMessage,
  type ConversationDetail,
  type ConversationListResult,
  type ConversationStatus,
  type ConversationSummary
} from "../services/messages.js";

type Props = {
  hasPermission: (permission: string) => boolean;
  onUnreadChange: (count: number) => void;
  onNotification: (message: string) => void;
  initialConversationId?: number | null;
  onSelectConversation?: (id: number | null) => void;
  onOpenClient?: (clientId: number) => void;
  onOpenSite?: (siteId: number) => void;
};

type Filters = {
  search: string;
  status: ConversationStatus | "";
  dateFrom: string;
  dateTo: string;
  sortBy: "updatedAt" | "createdAt";
  sortDir: "asc" | "desc";
  page: number;
  pageSize: number;
};

const statusLabels: Record<ConversationStatus, string> = {
  open: "Open",
  in_progress: "In Progress",
  resolved: "Resolved"
};

const NOT_LINKED = "Not linked";
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_MESSAGE_LENGTH = 10000;
const allowedAttachmentExtensions = new Set(["pdf", "jpg", "jpeg", "png", "gif", "txt", "csv", "doc", "docx", "xls", "xlsx", "zip"]);
const attachmentAccept = Array.from(allowedAttachmentExtensions).map((extension) => `.${extension}`).join(",");
const statusMeta: Record<ConversationStatus, { key: "open" | "inProgress" | "resolved" }> = {
  open: { key: "open" },
  in_progress: { key: "inProgress" },
  resolved: { key: "resolved" }
};

function initials(value: string | null | undefined): string {
  const source = (value || "").trim();
  if (!source) return "?";
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.charAt(0) ?? "";
  const second = parts.length > 1 ? parts[parts.length - 1]?.charAt(0) ?? "" : "";
  return `${first}${second}`.toUpperCase() || "?";
}

function formatDateKey(value: string | null | undefined): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value).slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(parsed);
}

function siteLabel(siteName: string | null | undefined): string {
  return siteName?.trim() || NOT_LINKED;
}

function clientLabel(name: string | null | undefined, email: string | null | undefined): string {
  return name?.trim() || email?.trim() || "Client";
}

function senderLabel(name: string | null | undefined, email: string | null | undefined): string {
  return name?.trim() || email?.trim() || "Unknown sender";
}

function senderRoleLabel(role: string | undefined, isManagement: boolean): string {
  if (role === "client") return isManagement ? "Client" : "You";
  if (role === "management") return isManagement ? "You" : "Management";
  return "System";
}

function validateAttachment(file: File | null): string | null {
  if (!file) return null;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!allowedAttachmentExtensions.has(extension)) return "Unsupported attachment type.";
  if (file.size > MAX_ATTACHMENT_BYTES) return "Attachment must be 10 MB or smaller.";
  return null;
}

function formatDate(value: string | null | undefined, includeTime = true): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(includeTime ? { hour: "2-digit", minute: "2-digit", hour12: true } : {})
  }).format(parsed);
}

function readStoredConversationId(): number | null {
  try {
    const raw = window.localStorage.getItem("sam.messages.selectedConversationId");
    if (!raw) return null;
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function attachmentType(name: string): string {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  const types: Record<string, string> = {
    pdf: "PDF document",
    jpg: "JPEG image",
    jpeg: "JPEG image",
    png: "PNG image",
    gif: "GIF image",
    txt: "Text file",
    csv: "CSV file",
    doc: "Word document",
    docx: "Word document",
    xls: "Excel workbook",
    xlsx: "Excel workbook",
    zip: "ZIP archive"
  };
  return types[extension] ?? "Attachment";
}

function orderedMessages(messages: ChatMessage[]): ChatMessage[] {
  const unique = new Map<number, ChatMessage>();
  messages.forEach((message) => unique.set(message.id, message));
  return Array.from(unique.values()).sort((left, right) => {
    const time = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
    return time || left.id - right.id;
  });
}

export default function MessagesCentre({
  hasPermission,
  onUnreadChange,
  onNotification,
  initialConversationId = null,
  onSelectConversation,
  onOpenClient,
  onOpenSite
}: Props) {
  const isManagement = hasPermission("clients.read") || hasPermission("reports.read");
  const canCreate = hasPermission("client_portal.read") && !isManagement;
  const canChangeStatus = isManagement;
  const [filters, setFilters] = useState<Filters>({ search: "", status: "", dateFrom: "", dateTo: "", sortBy: "updatedAt", sortDir: "desc", page: 1, pageSize: 20 });
  const [searchInput, setSearchInput] = useState("");
  const [summary, setSummary] = useState<ConversationSummary>({ total: 0, open: 0, inProgress: 0, resolved: 0, unread: 0 });
  const [list, setList] = useState<ConversationListResult>({ items: [], total: 0, page: 1, pageSize: 20 });
  const [selectedId, setSelectedId] = useState<number | null>(() => initialConversationId ?? readStoredConversationId());
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [newSending, setNewSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [newMessage, setNewMessage] = useState({ siteId: "", subject: "", body: "", file: null as File | null });
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [replyFileKey, setReplyFileKey] = useState(0);
  const [newFileKey, setNewFileKey] = useState(0);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const nearBottomRef = useRef(true);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const clearedSelectionRef = useRef(false);
  const selectedIdRef = useRef<number | null>(selectedId);
  const detailRequestRef = useRef(0);
  const listItemsRef = useRef(list.items);
  const onUnreadChangeRef = useRef(onUnreadChange);
  listItemsRef.current = list.items;
  onUnreadChangeRef.current = onUnreadChange;

  const refresh = useCallback(async () => {
    try {
      const [summaryResult, listResult] = await Promise.all([
        getConversationSummary(),
        listConversations({
          search: filters.search,
          status: filters.status,
          dateFrom: filters.dateFrom,
          dateTo: filters.dateTo,
          sortBy: filters.sortBy,
          sortDir: filters.sortDir,
          page: filters.page,
          pageSize: filters.pageSize
        })
      ]);
      setSummary(summaryResult);
      setList(listResult);
      onUnreadChangeRef.current(summaryResult.unread);
      return true;
    } catch (err) {
      setError(errorMessage(err, "Failed to load messages."));
      return false;
    }
  }, [filters]);

  const fetchThread = useCallback(async (id: number, options: { beforeId?: number } = {}): Promise<ConversationDetail> => {
    const result = await getConversation(id, { beforeId: options.beforeId, messageLimit: 200 });
    return { ...result, messages: orderedMessages(result.messages) };
  }, []);

  const loadDetail = useCallback(async (id: number, options: { beforeId?: number } = {}) => {
    const requestId = ++detailRequestRef.current;
    setDetailLoading(true);
    setDetailError(null);
    try {
      const result = await fetchThread(id, options);
      if (requestId !== detailRequestRef.current || selectedIdRef.current !== id) return;
      setDetail((current) => {
        if (!current || current.conversation.id !== id || !options.beforeId) return result;
        return { ...result, messages: orderedMessages([...result.messages, ...current.messages]) };
      });
      nearBottomRef.current = !options.beforeId;
    } catch (err) {
      if (requestId === detailRequestRef.current) setDetailError(errorMessage(err, "Failed to load conversation."));
    } finally {
      if (requestId === detailRequestRef.current) setDetailLoading(false);
    }
  }, [fetchThread]);

  const selectConversation = useCallback((id: number | null) => {
    selectedIdRef.current = id;
    setSelectedId(id);
    onSelectConversation?.(id);
  }, [onSelectConversation]);

  const openConversation = useCallback(async (id: number, options: { markRead?: boolean } = {}) => {
    const isNewSelection = selectedIdRef.current !== id;
    clearedSelectionRef.current = false;
    nearBottomRef.current = true;
    selectConversation(id);
    setActionsOpen(false);
    if (isNewSelection) {
      setReplyBody("");
      setReplyFile(null);
      setDetailsOpen(false);
    }
    if (options.markRead !== false) {
      try {
        await markConversationRead(id);
        const unread = listItemsRef.current.find((item) => item.id === id);
        const roleUnread = isManagement ? unread?.managementUnreadCount ?? 0 : unread?.clientUnreadCount ?? 0;
        setList((current) => ({
          ...current,
          items: current.items.map((item) => item.id === id ? { ...item, [isManagement ? "managementUnreadCount" : "clientUnreadCount"]: 0 } : item)
        }));
        if (roleUnread > 0) {
          setSummary((current) => {
            const next = { ...current, unread: Math.max(0, current.unread - roleUnread) };
            onUnreadChangeRef.current(next.unread);
            return next;
          });
        }
      } catch (err) {
        setError(errorMessage(err, "Failed to mark conversation as read."));
      }
    }
  }, [isManagement, selectConversation]);

  const applySearch = () => {
    setFilters((current) => current.search === searchInput ? current : { ...current, search: searchInput, page: 1 });
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) => current.search === searchInput ? current : { ...current, search: searchInput, page: 1 });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setListLoading(true);
    void refresh().finally(() => setListLoading(false));
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (listLoading || list.items.length === 0 || clearedSelectionRef.current) return;
    const activeId = selectedIdRef.current;
    if (activeId && (detail || list.items.some((item) => item.id === activeId))) return;
    const first = list.items[0];
    if (first) void openConversation(first.id);
  }, [detail, list.items, listLoading, openConversation]);

  useEffect(() => {
    if (!selectedId) {
      detailRequestRef.current += 1;
      setDetail(null);
      return;
    }
    void loadDetail(selectedId);
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadDetail(selectedId);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [loadDetail, selectedId]);

  useEffect(() => {
    if (!initialConversationId || initialConversationId === selectedIdRef.current) return;
    void openConversation(initialConversationId);
  }, [initialConversationId, openConversation]);

  useEffect(() => {
    try {
      if (selectedId) window.localStorage.setItem("sam.messages.selectedConversationId", String(selectedId));
      else window.localStorage.removeItem("sam.messages.selectedConversationId");
    } catch {
      return;
    }
  }, [selectedId]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container || !nearBottomRef.current) return;
    container.scrollTop = container.scrollHeight;
  }, [detail?.messages.length, selectedId]);

  useEffect(() => {
    if (!actionsOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!actionsMenuRef.current?.contains(event.target as Node)) setActionsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActionsOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [actionsOpen]);

  useEffect(() => {
    if (!canCreate) return;
    let cancelled = false;
    void listSiteDirectory({ pageSize: 200 })
      .then((result) => { if (!cancelled) setSites(result.items); })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Failed to load sites.")); });
    return () => { cancelled = true; };
  }, [canCreate]);

  const totalPages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const selectedConversation = detail?.conversation ?? list.items.find((item) => item.id === selectedId) ?? null;
  const activeMessages = detail ? orderedMessages(detail.messages) : [];
  const attachmentCount = activeMessages.filter((message) => message.hasAttachment).length;

  const quickStatus: ConversationStatus | null = detail ? (detail.conversation.status === "resolved" ? "open" : "resolved") : null;
  const statusActions = useMemo(() => {
    if (!detail) return [] as Array<{ label: string; status: ConversationStatus }>;
    if (detail.conversation.status === "open") return [{ label: "Mark In Progress", status: "in_progress" as ConversationStatus }, { label: "Resolve", status: "resolved" as ConversationStatus }];
    if (detail.conversation.status === "in_progress") return [{ label: "Mark Open", status: "open" as ConversationStatus }, { label: "Resolve", status: "resolved" as ConversationStatus }];
    return [{ label: "Reopen", status: "open" as ConversationStatus }];
  }, [detail]);
  const menuStatusActions = statusActions.filter((action) => action.status !== quickStatus);

  const updateSummaryForStatus = (from: ConversationStatus, to: ConversationStatus) => {
    setSummary((current) => {
      const next = { ...current };
      const fromKey = statusMeta[from].key;
      const toKey = statusMeta[to].key;
      next[fromKey] = Math.max(0, next[fromKey] - 1);
      next[toKey] += 1;
      return next;
    });
  };

  const sendReply = async () => {
    if (sending || !detail || (!replyBody.trim() && !replyFile)) return;
    const conversationId = detail.conversation.id;
    const body = replyBody.trim();
    const file = replyFile;
    const attachmentError = validateAttachment(file);
    if (attachmentError) {
      setError(attachmentError);
      return;
    }
    setError(null);
    setSending(true);
    detailRequestRef.current += 1;
    try {
      const saved = await replyConversation(conversationId, body, file);
      const latestMessage = saved.body || (saved.attachmentName ? "(attachment)" : "");
      const latestSender = senderLabel(saved.senderName, saved.senderEmail);
      setDetail((current) => {
        if (!current || current.conversation.id !== conversationId) return current;
        return {
          ...current,
          conversation: {
            ...current.conversation,
            updatedAt: saved.createdAt,
            latestMessage,
            latestSender,
            latestSenderEmail: saved.senderEmail ?? saved.senderName ?? latestSender
          },
          messages: orderedMessages([...current.messages, saved])
        };
      });
      setList((current) => ({
        ...current,
        items: current.items.map((item) => item.id === conversationId ? {
          ...item,
          updatedAt: saved.createdAt,
          latestMessage,
          latestSender,
          latestSenderEmail: saved.senderEmail ?? saved.senderName ?? latestSender
        } : item)
      }));
      setReplyBody("");
      setReplyFile(null);
      setReplyFileKey((current) => current + 1);
      nearBottomRef.current = true;
      onNotification("Reply sent successfully.");
      window.setTimeout(() => replyTextareaRef.current?.focus(), 0);
    } catch (err) {
      setError(errorMessage(err, "Failed to send reply."));
    } finally {
      setSending(false);
    }
  };

  const changeStatus = async (status: ConversationStatus) => {
    if (!detail || statusSaving) return;
    if (!window.confirm(`Change conversation status to ${statusLabels[status]}?`)) return;
    const conversationId = detail.conversation.id;
    const from = detail.conversation.status;
    setStatusSaving(true);
    detailRequestRef.current += 1;
    try {
      const updated = await updateConversationStatus(conversationId, status);
      setDetail((current) => current ? { ...current, conversation: { ...current.conversation, ...updated } } : current);
      setList((current) => ({
        ...current,
        items: current.items.map((item) => item.id === conversationId ? { ...item, ...updated } : item)
      }));
      if (from !== status) updateSummaryForStatus(from, status);
      onNotification(`Conversation marked ${statusLabels[status].toLowerCase()}.`);
    } catch (err) {
      setError(errorMessage(err, "Failed to update status."));
    } finally {
      setStatusSaving(false);
    }
  };

  const createNewConversation = async () => {
    if (newSending || !newMessage.subject.trim() || !newMessage.body.trim()) return;
    const attachmentError = validateAttachment(newMessage.file);
    if (attachmentError) {
      setError(attachmentError);
      return;
    }
    setError(null);
    setNewSending(true);
    try {
      const id = await createConversation(newMessage.siteId ? Number(newMessage.siteId) : null, newMessage.subject.trim(), newMessage.body.trim(), newMessage.file);
      setNewMessage({ siteId: "", subject: "", body: "", file: null });
      setNewFileKey((current) => current + 1);
      setNewOpen(false);
      clearedSelectionRef.current = false;
      nearBottomRef.current = true;
      selectConversation(id);
      setReplyBody("");
      setReplyFile(null);
      setReplyFileKey((current) => current + 1);
      await refresh();
      onNotification("Message sent successfully.");
    } catch (err) {
      setError(errorMessage(err, "Failed to send message."));
    } finally {
      setNewSending(false);
    }
  };

  const copyConversationId = async () => {
    if (!selectedConversation) return;
    try {
      if (!navigator.clipboard) {
        setError("Clipboard is not available in this browser.");
        return;
      }
      await navigator.clipboard.writeText(String(selectedConversation.id));
      onNotification(`Conversation ID ${selectedConversation.id} copied.`);
    } catch {
      setError("Could not copy the conversation ID.");
    }
  };

  const kpis: Array<{ key: string; label: string; value: number; status: ConversationStatus | ""; icon: typeof Activity }> = [
    { key: "all", label: "All Conversations", value: summary.total, status: "", icon: Activity },
    { key: "open", label: "Open", value: summary.open, status: "open", icon: Clock },
    { key: "in_progress", label: "In Progress", value: summary.inProgress, status: "in_progress", icon: PlayCircle },
    { key: "resolved", label: "Resolved", value: summary.resolved, status: "resolved", icon: CheckCircle2 }
  ];
  const noConversations = !listLoading && summary.total === 0 && list.items.length === 0;
  const headerDescription = "Communicate with clients, respond to enquiries and manage audit-related conversations.";

  return (
    <div className="adash-page mc-page">
      <section className="adash-hero mc-hero">
        <div className="adash-hero-copy">
          <p className="adash-eyebrow">Client Communication</p>
          <h1>Messages</h1>
          <p>{headerDescription}</p>
        </div>
        {canCreate ? <button type="button" className="adash-btn adash-btn-primary" onClick={() => { setError(null); setNewOpen(true); }}>New Message</button> : null}
      </section>
      <div className="adash-kpi-grid mc-kpi-grid" aria-label="Conversation summary">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.key}
              type="button"
              className={`adash-kpi mc-kpi ${filters.status === kpi.status ? "active" : ""}`}
              onClick={() => setFilters((current) => ({ ...current, status: kpi.status, page: 1 }))}
            >
              <span className="adash-kpi-top mc-kpi-top"><span>{kpi.label}</span><Icon size={18} aria-hidden="true" /></span>
              <strong>{kpi.value}</strong>
            </button>
          );
        })}
      </div>
      {error ? <section className="adash-panel mc-alert mc-alert-error" role="alert">{error}</section> : null}
      <div className={`mc-layout ${selectedId ? "has-active" : ""}`}>
        <aside className="adash-panel mc-sidebar">
          <div className="mc-sidebar-head">
            <div className="mc-search">
              <input aria-label="Search conversations" placeholder="Search conversations, clients, or messages" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") applySearch(); }} />
              <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" onClick={applySearch}>Search</button>
              <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" onClick={() => { setSearchInput(""); setFilters((current) => ({ ...current, search: "", page: 1 })); }}>Clear</button>
            </div>
            <div className="mc-toolbar">
              <label>From<input type="date" value={filters.dateFrom} onChange={(e) => setFilters((current) => ({ ...current, dateFrom: e.target.value, page: 1 }))} /></label>
              <label>To<input type="date" value={filters.dateTo} onChange={(e) => setFilters((current) => ({ ...current, dateTo: e.target.value, page: 1 }))} /></label>
              <label>Sort
                <select value={`${filters.sortBy}:${filters.sortDir}`} onChange={(e) => {
                  const [sortBy, sortDir] = e.target.value.split(":");
                  setFilters((current) => ({ ...current, sortBy: sortBy as Filters["sortBy"], sortDir: sortDir as Filters["sortDir"], page: 1 }));
                }}>
                  <option value="updatedAt:desc">Latest activity</option>
                  <option value="updatedAt:asc">Oldest activity</option>
                  <option value="createdAt:desc">Newest created</option>
                  <option value="createdAt:asc">Oldest created</option>
                </select>
              </label>
            </div>
          </div>
          <div className="mc-conversation-list">
            {listLoading && list.items.length === 0 ? <p className="mc-muted">Loading conversations...</p> : null}
            {noConversations ? <p className="mc-muted">No conversations yet.</p> : null}
            {!listLoading && !noConversations && list.items.length === 0 ? <p className="mc-muted">No conversations match the current filters.</p> : null}
            {list.items.map((conversation) => {
              const unread = isManagement ? conversation.managementUnreadCount : conversation.clientUnreadCount;
              return (
                <button
                  key={conversation.id}
                  type="button"
                  className={`mc-conversation ${selectedId === conversation.id ? "active" : ""}`}
                  onClick={() => void openConversation(conversation.id)}
                >
                  <span className="mc-avatar" aria-hidden="true">{initials(conversation.clientName || conversation.clientEmail)}</span>
                  <span className="mc-conversation-content">
                    <span className="mc-conversation-head">
                      <strong>{clientLabel(conversation.clientName, conversation.clientEmail)}</strong>
                      {unread > 0 ? <span className="mc-unread-badge">{unread > 99 ? "99+" : unread}</span> : null}
                    </span>
                    {conversation.clientEmail ? <small>{conversation.clientEmail}</small> : null}
                    <span className="mc-subject"><span>Subject</span> {conversation.subject || "No subject"}</span>
                    <small className="mc-site">Site: {siteLabel(conversation.siteName)}</small>
                    {conversation.latestSender ? <small className="mc-latest-sender">Last: {senderLabel(conversation.latestSender, conversation.latestSenderEmail)}</small> : null}
                    {conversation.latestMessage ? <small className="mc-preview">{conversation.latestMessage}</small> : null}
                    <span className="mc-conversation-foot">
                      <span className={`adash-badge mc-status-${conversation.status}`}>{statusLabels[conversation.status]}</span>
                      <small>{formatDate(conversation.updatedAt)}</small>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mc-pagination">
            <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" disabled={filters.page <= 1} onClick={() => setFilters((current) => ({ ...current, page: Math.max(1, current.page - 1) }))}>Previous</button>
            <span>Page {filters.page} of {totalPages}</span>
            <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" disabled={filters.page >= totalPages} onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}>Next</button>
          </div>
        </aside>
        <section className="adash-panel mc-main">
          {detail ? (
            <>
              <header className="mc-header">
                <button type="button" className="mc-back" onClick={() => { clearedSelectionRef.current = true; selectConversation(null); setDetail(null); }}>Back</button>
                <span className="mc-avatar mc-avatar-lg" aria-hidden="true">{initials(detail.conversation.clientName || detail.conversation.clientEmail)}</span>
                <div className="mc-header-info">
                  <strong>{clientLabel(detail.conversation.clientName, detail.conversation.clientEmail)}</strong>
                  {detail.conversation.clientEmail ? <small>{detail.conversation.clientEmail}</small> : null}
                  <small className="mc-site">Site: {siteLabel(detail.conversation.siteName)}</small>
                  <h2><span>Subject</span> {detail.conversation.subject || "No subject"}</h2>
                  <small>Last activity: {formatDate(detail.conversation.updatedAt)}</small>
                </div>
                <span className={`adash-badge mc-status-${detail.conversation.status}`}>{statusLabels[detail.conversation.status]}</span>
                {canChangeStatus && quickStatus ? (
                  <button
                    type="button"
                    className="adash-btn adash-btn-secondary adash-btn-xs"
                    disabled={statusSaving}
                    onClick={() => void changeStatus(quickStatus)}
                  >
                    {statusSaving ? "Saving..." : quickStatus === "open" ? "Reopen" : "Resolve"}
                  </button>
                ) : null}
                <div className="mc-actions" ref={actionsMenuRef}>
                  <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((current) => !current)}>Details</button>
                  <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" aria-expanded={actionsOpen} onClick={() => setActionsOpen((current) => !current)}>Actions</button>
                  {actionsOpen ? (
                    <div className="mc-menu">
                      <button type="button" onClick={() => { setDetailsOpen(true); setActionsOpen(false); }}>View details</button>
                      {canChangeStatus ? menuStatusActions.map((action) => (
                        <button key={action.status} type="button" disabled={statusSaving} onClick={() => { setActionsOpen(false); void changeStatus(action.status); }}>{action.label}</button>
                      )) : null}
                      <button type="button" onClick={() => void copyConversationId()}>Copy conversation ID</button>
                      {isManagement && onOpenClient ? <button type="button" onClick={() => { setActionsOpen(false); onOpenClient(detail.conversation.clientId); }}>Open client record</button> : null}
                    </div>
                  ) : null}
                </div>
              </header>
              <div
                className="mc-messages"
                ref={messagesContainerRef}
                onScroll={(event) => {
                  const element = event.currentTarget;
                  nearBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 120;
                }}
              >
                {detail.hasMore ? <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs mc-load-older" disabled={detailLoading} onClick={() => void loadDetail(detail.conversation.id, { beforeId: detail.oldestMessageId ?? undefined })}>{detailLoading ? "Loading..." : "Load older messages"}</button> : null}
                {detailLoading && activeMessages.length === 0 ? <p className="mc-muted">Loading messages...</p> : null}
                {detailError ? <div className="mc-alert mc-alert-error mc-detail-error" role="alert">{detailError}<button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" onClick={() => void loadDetail(detail.conversation.id)}>Retry</button></div> : null}
                {activeMessages.length === 0 && !detailLoading && !detailError ? <p className="mc-muted">No messages in this conversation yet.</p> : null}
                {activeMessages.map((message, index) => {
                  const previous = index > 0 ? activeMessages[index - 1] : null;
                  const showDate = !previous || formatDateKey(previous.createdAt) !== formatDateKey(message.createdAt);
                  const isSelf = isManagement ? message.senderRole === "management" : message.senderRole === "client";
                  const type = message.attachmentName ? attachmentType(message.attachmentName) : "";
                  const isImage = /image/i.test(type);
                  const sender = senderLabel(message.senderName, message.senderEmail);
                  return (
                    <div key={message.id} className="mc-message-group">
                      {showDate ? <div className="mc-date-separator">{formatDate(message.createdAt, false)}</div> : null}
                      <div className={`mc-bubble-row ${isSelf ? "self" : "other"}`}>
                        <div className="mc-bubble">
                          <div className="mc-bubble-meta">
                            <strong>{sender}</strong>
                            <small>{formatDate(message.createdAt)}</small>
                          </div>
                          <small className="mc-sender-role">{senderRoleLabel(message.senderRole, isManagement)}</small>
                          <p className="mc-message-body">{message.body}</p>
                          {message.hasAttachment ? (
                            <div className="mc-attachment">
                              {isImage ? <img className="mc-attachment-image" src={messageAttachmentUrl(message.id)} alt={message.attachmentName || "Attachment preview"} onError={(event) => { event.currentTarget.style.display = "none"; }} /> : null}
                              <a className="adash-btn adash-btn-secondary adash-btn-xs" href={messageAttachmentUrl(message.id)} download={isImage ? undefined : message.attachmentName || undefined} target={isImage ? "_blank" : undefined} rel="noreferrer">
                                {message.attachmentName || "Attachment"}{type ? ` · ${type}` : ""}
                              </a>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mc-composer">
                <textarea
                  ref={replyTextareaRef}
                  aria-label="Reply message"
                  value={replyBody}
                  onChange={(e) => { setReplyBody(e.target.value); if (error) setError(null); }}
                  placeholder="Type a message"
                  rows={2}
                  maxLength={MAX_MESSAGE_LENGTH}
                  disabled={sending}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void sendReply();
                    }
                  }}
                />
                <div className="mc-composer-actions">
                  <label className="mc-attach">Attach<input key={replyFileKey} type="file" accept={attachmentAccept} disabled={sending} onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    const validationError = validateAttachment(file);
                    if (validationError) { setError(validationError); e.target.value = ""; return; }
                    if (error) setError(null);
                    setReplyFile(file);
                  }} /></label>
                  <small className="mc-char-count">{replyBody.length.toLocaleString("en-IN")} / {MAX_MESSAGE_LENGTH.toLocaleString("en-IN")}</small>
                  <button type="button" className="adash-btn adash-btn-primary" disabled={sending || (!replyBody.trim() && !replyFile)} onClick={() => void sendReply()}>
                    {sending ? "Sending..." : "Send"}
                  </button>
                </div>
                {replyFile ? <small className="mc-file-chip">{replyFile.name}<button type="button" disabled={sending} onClick={() => { setReplyFile(null); setReplyFileKey((current) => current + 1); }}>Remove</button></small> : null}
                <small className="mc-composer-hint">Enter sends · Shift + Enter adds a new line · Max 10,000 characters</small>
              </div>
            </>
          ) : (
            <div className="mc-empty">
              {noConversations ? "No conversations yet." : "Choose a conversation from the list to read its history."}
            </div>
          )}
        </section>
        <aside className={`mc-info ${detailsOpen ? "open" : ""}`} aria-label="Conversation details">
          <button type="button" className="mc-info-toggle" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((current) => !current)}>
            {detailsOpen ? "Hide details" : "Show details"}
          </button>
          {selectedConversation ? (
            <>
              <h2>Conversation details</h2>
              <section className="mc-info-section">
                <h3>Client information</h3>
                <dl>
                  <dt>Client</dt><dd>{clientLabel(selectedConversation.clientName, selectedConversation.clientEmail)}</dd>
                  <dt>Email</dt><dd>{selectedConversation.clientEmail || "—"}</dd>
                  {selectedConversation.clientContactPerson ? <><dt>Contact person</dt><dd>{selectedConversation.clientContactPerson}</dd></> : null}
                  {selectedConversation.clientPhone ? <><dt>Phone</dt><dd>{selectedConversation.clientPhone}</dd></> : null}
                </dl>
              </section>
              <section className="mc-info-section">
                <h3>Conversation information</h3>
                <dl>
                  <dt>Subject</dt><dd>{selectedConversation.subject || "No subject"}</dd>
                  <dt>Site</dt><dd>{siteLabel(selectedConversation.siteName)}</dd>
                  <dt>Conversation ID</dt><dd>#{selectedConversation.id}</dd>
                  <dt>Status</dt><dd>{statusLabels[selectedConversation.status]}</dd>
                  <dt>Created</dt><dd>{formatDate(selectedConversation.createdAt)}</dd>
                  <dt>Last activity</dt><dd>{formatDate(selectedConversation.updatedAt)}</dd>
                  <dt>Messages</dt><dd>{activeMessages.length}</dd>
                  <dt>Attachments</dt><dd>{attachmentCount}</dd>
                </dl>
              </section>
              <section className="mc-info-section">
                <h3>Linked records</h3>
                <dl><dt>Inspection</dt><dd>{selectedConversation.inspectionId ? `Inspection #${selectedConversation.inspectionId}` : NOT_LINKED}</dd></dl>
              </section>
              {canChangeStatus && statusActions.length > 0 ? (
                <div className="mc-status-actions">
                  {statusActions.map((action) => (
                    <button key={action.status} type="button" className="adash-btn adash-btn-secondary adash-btn-xs" disabled={statusSaving} onClick={() => void changeStatus(action.status)}>{action.label}</button>
                  ))}
                </div>
              ) : null}
              <div className="mc-info-links">
                <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" onClick={() => void copyConversationId()}>Copy conversation ID</button>
                {isManagement && onOpenClient ? <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" onClick={() => onOpenClient(selectedConversation.clientId)}>Open client</button> : null}
                {selectedConversation.siteId && onOpenSite ? <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" onClick={() => onOpenSite(selectedConversation.siteId!)}>Open site</button> : null}
              </div>
            </>
          ) : (
            <div className="mc-muted">Conversation details appear here.</div>
          )}
        </aside>
      </div>
      {newOpen && canCreate ? (
        <div className="mc-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setNewOpen(false); }}>
          <section className="adash-panel mc-modal" aria-label="New Message">
            <div className="mc-modal-head">
              <h2>New Message</h2>
              <button type="button" className="adash-btn adash-btn-secondary adash-btn-xs" onClick={() => setNewOpen(false)}>Close</button>
            </div>
            <label>Site
              <select value={newMessage.siteId} onChange={(e) => setNewMessage((current) => ({ ...current, siteId: e.target.value }))}>
                <option value="">No site linked</option>
                {sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
              </select>
            </label>
            <label>Subject<input value={newMessage.subject} maxLength={255} onChange={(e) => setNewMessage((current) => ({ ...current, subject: e.target.value }))} /></label>
            <label>Message<textarea value={newMessage.body} maxLength={MAX_MESSAGE_LENGTH} rows={4} onChange={(e) => setNewMessage((current) => ({ ...current, body: e.target.value }))} /></label>
            <label>Attachment<input key={newFileKey} type="file" accept={attachmentAccept} onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              const validationError = validateAttachment(file);
              if (validationError) { setError(validationError); e.target.value = ""; return; }
              if (error) setError(null);
              setNewMessage((current) => ({ ...current, file }));
            }} /></label>
            {newMessage.file ? <small className="mc-file-chip">{newMessage.file.name}<button type="button" onClick={() => { setNewMessage((current) => ({ ...current, file: null })); setNewFileKey((current) => current + 1); }}>Remove</button></small> : null}
            <div className="mc-modal-actions">
              <button type="button" className="adash-btn adash-btn-secondary" onClick={() => setNewOpen(false)}>Cancel</button>
              <button type="button" className="adash-btn adash-btn-primary" disabled={newSending || !newMessage.subject.trim() || !newMessage.body.trim()} onClick={() => void createNewConversation()}>
                {newSending ? "Sending..." : "Send Message"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
