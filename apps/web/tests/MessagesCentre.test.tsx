import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import MessagesCentre from "../src/components/MessagesCentre.js";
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
  type Conversation,
  type ConversationDetail,
  type ConversationListResult,
  type ConversationSummary
} from "../src/services/messages.js";
import { listSiteDirectory } from "../src/services/registry.js";

vi.mock("../src/services/messages.js", () => ({
  createConversation: vi.fn(),
  getConversation: vi.fn(),
  getConversationSummary: vi.fn(),
  listConversations: vi.fn(),
  markConversationRead: vi.fn(async () => undefined),
  messageAttachmentUrl: vi.fn((id: number) => `/api/messages/attachments/${id}`),
  replyConversation: vi.fn(),
  updateConversationStatus: vi.fn(),
  getUnreadCount: vi.fn(async () => 0)
}));

vi.mock("../src/services/registry.js", () => ({
  listSiteDirectory: vi.fn()
}));

const summary: ConversationSummary = { total: 4, open: 2, inProgress: 1, resolved: 1, unread: 3 };

const conversation: Conversation = {
  id: 42,
  clientId: 7,
  siteId: 12,
  subject: "kggkglkh",
  status: "in_progress" as const,
  clientUnreadCount: 1,
  managementUnreadCount: 2,
  createdByUserId: 7,
  createdAt: "2026-11-20T16:06:59",
  updatedAt: "2026-11-20T16:06:59",
  clientName: "bhuvan",
  clientEmail: "aisynova.tanvi@gmail.com",
  clientPhone: "9876543210",
  clientContactPerson: "Bhuvan Sharma",
  siteName: "Kopar Khairane",
  latestMessage: "kggkglkh",
  latestSender: "aisynova.tanvi@gmail.com",
  latestSenderEmail: "aisynova.tanvi@gmail.com"
};

const secondConversation: Conversation = {
  ...conversation,
  id: 43,
  siteId: null,
  siteName: null,
  subject: "Second enquiry",
  status: "open",
  latestMessage: "Second thread body",
  latestSender: "aisynova.tanvi@gmail.com",
  latestSenderEmail: "aisynova.tanvi@gmail.com"
};

const listResult: ConversationListResult = { items: [conversation, secondConversation], total: 2, page: 1, pageSize: 20 };

const clientMessage: ChatMessage = {
  id: 101,
  conversationId: 42,
  senderUserId: 7,
  senderName: "aisynova.tanvi@gmail.com",
  senderEmail: "aisynova.tanvi@gmail.com",
  senderRole: "client",
  body: "kggkglkh",
  attachmentName: null,
  hasAttachment: false,
  createdAt: "2026-11-20T16:06:59"
};

const managementMessage: ChatMessage = {
  id: 102,
  conversationId: 42,
  senderUserId: 1,
  senderName: "manager@example.com",
  senderEmail: "manager@example.com",
  senderRole: "management",
  body: "ig8gi",
  attachmentName: "note.txt",
  hasAttachment: true,
  createdAt: "2026-11-20T16:10:00"
};

const savedMessage: ChatMessage = {
  id: 103,
  conversationId: 42,
  senderUserId: 1,
  senderName: "manager@example.com",
  senderEmail: "manager@example.com",
  senderRole: "management",
  body: "Follow-up note",
  attachmentName: null,
  hasAttachment: false,
  createdAt: "2026-11-20T16:12:00"
};

const detail: ConversationDetail = {
  conversation: { ...conversation, status: "open" },
  hasMore: false,
  oldestMessageId: 101,
  messages: [clientMessage, managementMessage]
};

const secondDetail: ConversationDetail = {
  conversation: secondConversation,
  hasMore: false,
  oldestMessageId: 201,
  messages: [{ ...clientMessage, id: 201, conversationId: 43, body: "Second thread body" }]
};

describe("MessagesCentre", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(getConversationSummary).mockResolvedValue(summary);
    vi.mocked(listConversations).mockResolvedValue(listResult);
    vi.mocked(getConversation).mockImplementation(async (id: number) => id === 43 ? secondDetail : detail);
    vi.mocked(createConversation).mockResolvedValue(43);
    vi.mocked(markConversationRead).mockResolvedValue(undefined);
    vi.mocked(replyConversation).mockResolvedValue(savedMessage);
    vi.mocked(updateConversationStatus).mockResolvedValue({ ...conversation, status: "in_progress" });
    vi.mocked(listSiteDirectory).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 200, summary: {} as never });
    window.confirm = vi.fn(() => true);
  });

  it("renders DB-backed KPIs and automatically opens the most recent conversation", async () => {
    const onUnreadChange = vi.fn();
    render(<MessagesCentre hasPermission={() => true} onUnreadChange={onUnreadChange} onNotification={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "Messages" })).toBeInTheDocument();
    expect(screen.getByText(/Communicate with clients, respond to enquiries/)).toBeInTheDocument();
    const kpis = await screen.findByLabelText("Conversation summary");
    expect(within(kpis).getByRole("button", { name: /All Conversations/ })).toHaveTextContent("4");
    expect(within(kpis).getByRole("button", { name: /Open/ })).toHaveTextContent("2");
    expect(within(kpis).getByRole("button", { name: /In Progress/ })).toHaveTextContent("1");
    expect(within(kpis).getByRole("button", { name: /Resolved/ })).toHaveTextContent("1");
    expect(await screen.findByText("ig8gi")).toBeInTheDocument();
    expect(screen.getAllByText("kggkglkh").length).toBeGreaterThan(0);
    expect(screen.getByText("note.txt · Text file")).toBeInTheDocument();
    expect(messageAttachmentUrl).toHaveBeenCalledWith(102);
    expect(screen.queryByText("Select a conversation to start chatting.")).not.toBeInTheDocument();
    await waitFor(() => expect(getConversation).toHaveBeenCalledWith(42, { messageLimit: 200 }));
    await waitFor(() => expect(markConversationRead).toHaveBeenCalledWith(42));
    await waitFor(() => expect(onUnreadChange).toHaveBeenCalledWith(3));
    expect(screen.getByText("9876543210")).toBeInTheDocument();
    expect(screen.getByText("Bhuvan Sharma")).toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();
    expect(screen.getAllByText("Client").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: /Subject kggkglkh/ })).toBeInTheDocument();
    expect(screen.getAllByText("Site: Kopar Khairane").length).toBeGreaterThan(0);
    expect(screen.queryByText("General enquiry")).not.toBeInTheDocument();
  });

  it("loads a different conversation when selected", async () => {
    render(<MessagesCentre hasPermission={() => true} onUnreadChange={vi.fn()} onNotification={vi.fn()} />);
    await screen.findByText("ig8gi");
    fireEvent.click(screen.getByRole("button", { name: /Second enquiry/ }));
    expect(await screen.findByText("Second thread body")).toBeInTheDocument();
    expect(screen.getAllByText("Site: Not linked").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Not linked").length).toBeGreaterThan(1);
    await waitFor(() => expect(getConversation).toHaveBeenCalledWith(43, { messageLimit: 200 }));
    await waitFor(() => expect(markConversationRead).toHaveBeenCalledWith(43));
  });

  it("appends the saved message returned by the API and clears the composer", async () => {
    render(<MessagesCentre hasPermission={() => true} onUnreadChange={vi.fn()} onNotification={vi.fn()} />);
    await screen.findByText("ig8gi");
    fireEvent.change(screen.getByLabelText("Reply message"), { target: { value: "Follow-up note" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(replyConversation).toHaveBeenCalledWith(42, "Follow-up note", null));
    expect((await screen.findAllByText("Follow-up note")).length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Reply message")).toHaveValue("");
  });

  it("applies workflow actions and refreshes the KPI summary", async () => {
    const onNotification = vi.fn();
    render(<MessagesCentre hasPermission={() => true} onUnreadChange={vi.fn()} onNotification={onNotification} />);
    await screen.findByText("ig8gi");
    expect(screen.getAllByRole("button", { name: "Resolve" }).length).toBeGreaterThan(0);
    const chatHeader = screen.getByRole("heading", { name: /Subject kggkglkh/ }).closest("header");
    if (!chatHeader) throw new Error("Chat header was not rendered.");
    fireEvent.click(within(chatHeader).getByRole("button", { name: "Actions" }));
    fireEvent.click(within(chatHeader).getByRole("button", { name: "Mark In Progress" }));
    await waitFor(() => expect(updateConversationStatus).toHaveBeenCalledWith(42, "in_progress"));
    expect(onNotification).toHaveBeenCalledWith("Conversation marked in progress.");
  });

  it("supports explicit search, sorting, and KPI filters", async () => {
    render(<MessagesCentre hasPermission={() => true} onUnreadChange={vi.fn()} onNotification={vi.fn()} />);
    await screen.findByText("ig8gi");
    fireEvent.change(screen.getByLabelText("Search conversations"), { target: { value: "bhuvan" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(listConversations).toHaveBeenCalledWith(expect.objectContaining({ search: "bhuvan", page: 1 })));

    fireEvent.change(screen.getByLabelText("Sort"), { target: { value: "createdAt:asc" } });
    await waitFor(() => expect(listConversations).toHaveBeenCalledWith(expect.objectContaining({ sortBy: "createdAt", sortDir: "asc" })));

    const kpis = screen.getByLabelText("Conversation summary");
    fireEvent.click(within(kpis).getByRole("button", { name: /Resolved/ }));
    await waitFor(() => expect(listConversations).toHaveBeenCalledWith(expect.objectContaining({ status: "resolved", page: 1 })));
  });

  it("shows API errors instead of silently failing", async () => {
    vi.mocked(listConversations).mockRejectedValueOnce(new Error("Backend unavailable"));
    render(<MessagesCentre hasPermission={() => true} onUnreadChange={vi.fn()} onNotification={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Backend unavailable");
  });

  it("only shows the empty state when there are no conversations or the user clears the selection", async () => {
    vi.mocked(getConversationSummary).mockResolvedValue({ total: 0, open: 0, inProgress: 0, resolved: 0, unread: 0 });
    vi.mocked(listConversations).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
    const { unmount } = render(<MessagesCentre hasPermission={() => true} onUnreadChange={vi.fn()} onNotification={vi.fn()} />);
    expect((await screen.findAllByText("No conversations yet.")).length).toBeGreaterThan(0);
    unmount();

    vi.mocked(getConversationSummary).mockResolvedValue(summary);
    vi.mocked(listConversations).mockResolvedValue(listResult);
    render(<MessagesCentre hasPermission={() => true} onUnreadChange={vi.fn()} onNotification={vi.fn()} />);
    await screen.findByText("ig8gi");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Choose a conversation from the list to read its history.")).toBeInTheDocument();
  });

  it("gives clients a new-message form backed by the same service", async () => {
    const permission = (key: string) => key === "client_portal.read";
    render(<MessagesCentre hasPermission={permission} onUnreadChange={vi.fn()} onNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "New Message" }));
    expect(await screen.findByRole("heading", { name: "New Message" })).toBeInTheDocument();
    const newMessageSection = screen.getByRole("heading", { name: "New Message" }).closest("section");
    if (!newMessageSection) throw new Error("New message form was not rendered.");
    const subjectInput = within(newMessageSection).getByLabelText("Subject");
    const bodyInput = within(newMessageSection).getByLabelText("Message");
    fireEvent.change(subjectInput, { target: { value: "Client subject" } });
    fireEvent.change(bodyInput, { target: { value: "Client message body" } });
    fireEvent.click(screen.getByRole("button", { name: "Send Message" }));
    await waitFor(() => expect(createConversation).toHaveBeenCalledWith(null, "Client subject", "Client message body", null));
  });

  it("rejects unsupported attachments before submitting a new conversation", async () => {
    const permission = (key: string) => key === "client_portal.read";
    render(<MessagesCentre hasPermission={permission} onUnreadChange={vi.fn()} onNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "New Message" }));
    expect(await screen.findByRole("heading", { name: "New Message" })).toBeInTheDocument();
    const newMessageSection = screen.getByRole("heading", { name: "New Message" }).closest("section");
    if (!newMessageSection) throw new Error("New message form was not rendered.");
    const file = new File(["MZ"], "unsafe.exe", { type: "application/octet-stream" });
    fireEvent.change(within(newMessageSection).getByLabelText("Attachment"), { target: { files: [file] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Unsupported attachment type.");
    expect(createConversation).not.toHaveBeenCalled();
  });
});
