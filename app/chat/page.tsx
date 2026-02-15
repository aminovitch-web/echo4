"use client";

import {
  ChangeEvent,
  DragEvent,
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string | null;
  type: "text" | "image" | "audio";
  file_url: string | null;
  metadata?: Record<string, unknown> | null;
  attachments?: MessageAttachment[] | null;
  status?: "loading" | "done";
};

type MessageAttachment = {
  type: "image";
  url: string;
};

type Conversation = {
  id: string;
  title: string;
  updated_at: string;
  is_pinned: boolean | null;
  pinned_at: string | null;
  project_id: string | null;
};

type Project = {
  id: string;
  name: string;
  created_at: string | null;
};

type ProfileRow = {
  credits: number | null;
  context_memory: boolean | null;
  auto_title_generation: boolean | null;
};

type SubscriptionPlanRow = {
  display_name: string | null;
};

type SubscriptionRow = {
  plan_id: string | null;
  status: string | null;
  subscription_plans: SubscriptionPlanRow | SubscriptionPlanRow[] | null;
};

type ChatModelId = "gpt-4o-mini" | "gpt-4o" | "gpt-4.1";

type ChatModelOption = {
  id: ChatModelId;
  label: string;
  badgeLabel: string;
};

type VoiceInputState = "idle" | "recording" | "processing";

type PendingImageAttachment = {
  id: string;
  file: File;
  previewUrl: string;
};

type ChatStreamEvent =
  | {
      type: "meta" | "done";
      conversation_id?: string;
      credits_remaining?: number;
      model?: string;
    }
  | {
      type: "delta";
      text?: string;
    }
  | {
      type: "error";
      error?: string;
    };

type DeleteConversationModalProps = {
  conversation: Conversation | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
};

function DeleteConversationModal({
  conversation,
  deleting,
  onCancel,
  onConfirm,
}: DeleteConversationModalProps) {
  if (!conversation) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--danger-border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)]">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--danger-text)]">
          Confirm deletion
        </p>
        <h3 className="mt-2 text-lg font-semibold text-[var(--primary)]">
          Delete this conversation?
        </h3>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Are you sure you want to delete this conversation? This action cannot be
          undone.
        </p>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="btn-secondary rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              void onConfirm();
            }}
            disabled={deleting}
            className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2 text-sm font-medium text-[var(--danger-text)] transition hover:opacity-90 disabled:opacity-60"
          >
            {deleting ? "Deleting..." : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

type DeleteProjectModalProps = {
  project: Project | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
};

function DeleteProjectModal({
  project,
  deleting,
  onCancel,
  onConfirm,
}: DeleteProjectModalProps) {
  if (!project) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--danger-border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)]">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--danger-text)]">
          Confirm deletion
        </p>
        <h3 className="mt-2 text-lg font-semibold text-[var(--primary)]">
          Delete this project?
        </h3>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Conversations will not be deleted.
        </p>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="btn-secondary rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              void onConfirm();
            }}
            disabled={deleting}
            className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2 text-sm font-medium text-[var(--danger-text)] transition hover:opacity-90 disabled:opacity-60"
          >
            {deleting ? "Deleting..." : "Delete project"}
          </button>
        </div>
      </div>
    </div>
  );
}

type RenameProjectModalProps = {
  project: Project | null;
  loading: boolean;
  value: string;
  onChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
};

function RenameProjectModal({
  project,
  loading,
  value,
  onChange,
  onCancel,
  onConfirm,
}: RenameProjectModalProps) {
  if (!project) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)]">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Rename project
        </p>
        <h3 className="mt-2 text-lg font-semibold text-[var(--primary)]">
          Update project name
        </h3>

        <input
          autoFocus
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Project name"
          className="input-base mt-4 w-full rounded-xl px-3 py-2 text-sm"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void onConfirm();
            }
          }}
        />

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="btn-secondary rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              void onConfirm();
            }}
            disabled={loading}
            className="btn-primary rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
          >
            {loading ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

type CreateProjectModalProps = {
  open: boolean;
  loading: boolean;
  value: string;
  onChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
};

function CreateProjectModal({
  open,
  loading,
  value,
  onChange,
  onCancel,
  onConfirm,
}: CreateProjectModalProps) {
  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)]">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          New project
        </p>
        <h3 className="mt-2 text-lg font-semibold text-[var(--primary)]">
          Create project folder
        </h3>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Organize this conversation into a project.
        </p>

        <input
          autoFocus
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Project name"
          className="input-base mt-4 w-full rounded-xl px-3 py-2 text-sm"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void onConfirm();
            }
          }}
        />

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="btn-secondary rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              void onConfirm();
            }}
            disabled={loading}
            className="btn-primary rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
          >
            {loading ? "Creating..." : "Create project"}
          </button>
        </div>
      </div>
    </div>
  );
}

type ModelBadgeProps = {
  label: string;
};

function ModelBadge({ label }: ModelBadgeProps) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)]">
      <span className="h-2 w-2 rounded-full bg-emerald-500" />
      {label}
    </span>
  );
}

function AssistantLoader() {
  return (
    <span className="inline-flex items-center gap-1.5" aria-label="Assistant is typing">
      <span
        className="h-2 w-2 rounded-full bg-[var(--muted)]/80"
        style={{ animation: "chatTypingDot 900ms ease-in-out infinite" }}
      />
      <span
        className="h-2 w-2 rounded-full bg-[var(--muted)]/80"
        style={{ animation: "chatTypingDot 900ms ease-in-out infinite 120ms" }}
      />
      <span
        className="h-2 w-2 rounded-full bg-[var(--muted)]/80"
        style={{ animation: "chatTypingDot 900ms ease-in-out infinite 240ms" }}
      />
    </span>
  );
}

function UserPanelIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="h-4 w-4"
      fill="currentColor"
    >
      <path d="M10 2.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM3 16a5.5 5.5 0 0 1 11 0 1 1 0 1 1-2 0 3.5 3.5 0 1 0-7 0 1 1 0 1 1-2 0Zm13.2-9.2a1 1 0 0 1 1.4 0l.8.8.8-.8a1 1 0 1 1 1.4 1.4l-.8.8.8.8a1 1 0 1 1-1.4 1.4l-.8-.8-.8.8a1 1 0 1 1-1.4-1.4l.8-.8-.8-.8a1 1 0 0 1 0-1.4Z" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="h-4 w-4"
      fill="currentColor"
    >
      <path d="M10 2.5a3 3 0 0 0-3 3V10a3 3 0 1 0 6 0V5.5a3 3 0 0 0-3-3Zm-5 7.3a1 1 0 0 1 2 0 3 3 0 1 0 6 0 1 1 0 1 1 2 0A5 5 0 0 1 11 14.7V17a1 1 0 1 1-2 0v-2.3A5 5 0 0 1 5 9.8Z" />
    </svg>
  );
}

function RecorderWaveform({ animated }: { animated: boolean }) {
  const bars = Array.from({ length: 24 }, (_, index) => 8 + ((index * 7) % 14));

  return (
    <div className="flex h-10 w-full items-end gap-1" aria-hidden="true">
      {bars.map((height, index) => (
        <span
          key={`${height}-${index}`}
          className={`w-1.5 rounded-full bg-[var(--primary)]/80 ${
            animated ? "animate-pulse" : "opacity-65"
          }`}
          style={{
            height: `${height}px`,
            animationDelay: `${index * 45}ms`,
            animationDuration: `${760 + (index % 6) * 110}ms`,
          }}
        />
      ))}
    </div>
  );
}

function PinnedIndicator() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 text-[#D4A017]"
      fill="currentColor"
    >
      <path d="M12.6 2.2a1 1 0 0 1 1.2.2l4 4a1 1 0 0 1-.8 1.7l-2.1-.2-2.3 2.3 3.1 3.1a1 1 0 0 1-1.4 1.4L11.2 12l-2.7 2.7v2.1a1 1 0 0 1-1.7.7l-1.9-1.9a1 1 0 0 1 .7-1.7h2.1l2.7-2.7-2.8-2.8-2.2 2.2.2 2.1a1 1 0 0 1-1.7.8l-4-4a1 1 0 0 1 .2-1.6l11.5-5Z" />
    </svg>
  );
}

function FolderIndicator() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="h-4 w-4 shrink-0 text-[#E9B949] transition-colors group-hover/project:text-[#D4A017]"
      fill="currentColor"
    >
      <path d="M2.5 4.5a2 2 0 0 1 2-2h3.1c.5 0 1 .2 1.4.6l1.1 1h5.4a2 2 0 0 1 2 2v1H2.5v-2.7Zm0 4.2H17.5v6.8a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2V8.7Z" />
    </svg>
  );
}

type ConversationActionsMenuProps = {
  open: boolean;
  anchorRect: DOMRect | null;
  pinned: boolean;
  projectId: string | null;
  projects: Project[];
  moving: boolean;
  canMoveToProject: boolean;
  onRename: () => void;
  onTogglePin: () => void;
  onCreateProject: () => void;
  onMoveToProject: (projectId: string | null) => void;
  onDelete: () => void;
};

function ConversationActionsMenu({
  open,
  anchorRect,
  pinned,
  projectId,
  projects,
  moving,
  canMoveToProject,
  onRename,
  onTogglePin,
  onCreateProject,
  onMoveToProject,
  onDelete,
}: ConversationActionsMenuProps) {
  const [moveSubmenuOpen, setMoveSubmenuOpen] = useState(false);

  if (!open || !anchorRect || typeof window === "undefined") {
    return null;
  }

  const MENU_WIDTH = 160;
  const SUBMENU_WIDTH = 208;
  const VIEWPORT_PADDING = 8;

  let menuLeft = anchorRect.right - MENU_WIDTH;
  menuLeft = Math.max(VIEWPORT_PADDING, menuLeft);
  menuLeft = Math.min(menuLeft, window.innerWidth - MENU_WIDTH - VIEWPORT_PADDING);

  let menuTop = anchorRect.bottom + 6;
  menuTop = Math.max(VIEWPORT_PADDING, menuTop);
  menuTop = Math.min(menuTop, window.innerHeight - VIEWPORT_PADDING);

  const openSubmenuOnLeft =
    menuLeft + MENU_WIDTH + SUBMENU_WIDTH + VIEWPORT_PADDING > window.innerWidth;

  return createPortal(
    <div
      data-conversation-menu
      className="fixed z-[10000] w-40 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[var(--shadow-card)]"
      style={{ top: menuTop, left: menuLeft }}
    >
      <button
        type="button"
        onClick={onRename}
        className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-[var(--foreground)] transition hover:bg-[var(--surface-soft)]"
      >
        Rename
      </button>
      <button
        type="button"
        onClick={onTogglePin}
        className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-[var(--foreground)] transition hover:bg-[var(--surface-soft)]"
      >
        {pinned ? "Unpin" : "Pin"}
      </button>
      <div
        className="relative"
        onMouseEnter={() => {
          if (canMoveToProject) {
            setMoveSubmenuOpen(true);
          }
        }}
        onMouseLeave={() => setMoveSubmenuOpen(false)}
      >
        <button
          type="button"
          onClick={() => {
            if (!canMoveToProject) {
              return;
            }

            setMoveSubmenuOpen((previous) => !previous);
          }}
          disabled={!canMoveToProject}
          title={!canMoveToProject ? "Unpin before moving to a project" : undefined}
          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition ${
            canMoveToProject
              ? "text-[var(--foreground)] hover:bg-[var(--surface-soft)]"
              : "cursor-not-allowed text-[var(--muted)] opacity-60"
          }`}
        >
          <span>Move to project</span>
          <span className="text-xs text-[var(--muted)]">{" > "}</span>
        </button>
        <div
          className={`absolute top-0 z-[10001] w-52 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[var(--shadow-card)] ${
            openSubmenuOnLeft ? "right-full mr-1" : "left-full ml-0"
          } ${
            moveSubmenuOpen && canMoveToProject ? "block" : "hidden"
          }`}
        >
          <button
            type="button"
            onClick={onCreateProject}
            disabled={moving}
            className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-[var(--foreground)] transition hover:bg-[var(--surface-soft)] disabled:opacity-60"
          >
            New project
          </button>
          <button
            type="button"
            onClick={() => onMoveToProject(null)}
            disabled={moving}
            className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition disabled:opacity-60 ${
              projectId === null
                ? "bg-[var(--surface-soft)] text-[var(--primary)]"
                : "text-[var(--foreground)] hover:bg-[var(--surface-soft)]"
            }`}
          >
            No project
          </button>
          {projects.map((project) => (
            <button
              key={project.id}
              type="button"
              onClick={() => onMoveToProject(project.id)}
              disabled={moving}
              className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition disabled:opacity-60 ${
                projectId === project.id
                  ? "bg-[var(--surface-soft)] text-[var(--primary)]"
                  : "text-[var(--foreground)] hover:bg-[var(--surface-soft)]"
              }`}
            >
              <span className="truncate">{project.name}</span>
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        onClick={onDelete}
        className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-[var(--danger-text)] transition hover:bg-[var(--danger-bg)]"
      >
        Delete
      </button>
    </div>,
    document.body
  );
}

type ProjectActionsMenuProps = {
  open: boolean;
  anchorRect: DOMRect | null;
  onRename: () => void;
  onDelete: () => void;
};

function ProjectActionsMenu({
  open,
  anchorRect,
  onRename,
  onDelete,
}: ProjectActionsMenuProps) {
  if (!open || !anchorRect || typeof window === "undefined") {
    return null;
  }

  const MENU_WIDTH = 160;
  const VIEWPORT_PADDING = 8;
  let menuLeft = anchorRect.right - MENU_WIDTH;
  menuLeft = Math.max(VIEWPORT_PADDING, menuLeft);
  menuLeft = Math.min(menuLeft, window.innerWidth - MENU_WIDTH - VIEWPORT_PADDING);

  let menuTop = anchorRect.bottom + 6;
  menuTop = Math.max(VIEWPORT_PADDING, menuTop);
  menuTop = Math.min(menuTop, window.innerHeight - VIEWPORT_PADDING);

  return createPortal(
    <div
      data-project-menu
      className="fixed z-[10000] w-40 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[var(--shadow-card)]"
      style={{ top: menuTop, left: menuLeft }}
    >
      <button
        type="button"
        onClick={onRename}
        className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-[var(--foreground)] transition hover:bg-[var(--surface-soft)]"
      >
        Rename
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-[var(--danger-text)] transition hover:bg-[var(--danger-bg)]"
      >
        Delete
      </button>
    </div>,
    document.body
  );
}

const extractSubscriptionPlan = (
  relation: SubscriptionRow["subscription_plans"]
): SubscriptionPlanRow | null => {
  if (!relation) {
    return null;
  }

  if (Array.isArray(relation)) {
    return relation[0] ?? null;
  }

  return relation;
};

const CHAT_MODEL_OPTIONS: ChatModelOption[] = [
  {
    id: "gpt-4o-mini",
    label: "GPT-4o mini",
    badgeLabel: "GPT-4o mini",
  },
  {
    id: "gpt-4o",
    label: "GPT-4o",
    badgeLabel: "GPT-4o",
  },
  {
    id: "gpt-4.1",
    label: "GPT-4.1",
    badgeLabel: "GPT-4.1",
  },
];
const DEFAULT_CHAT_MODEL: ChatModelId = "gpt-4o-mini";
const CHAT_MODEL_STORAGE_KEY = "echo4.chat.selected_model";
const CHAT_MODEL_ID_SET = new Set<ChatModelId>(
  CHAT_MODEL_OPTIONS.map((option) => option.id)
);
const MAX_PINNED_CONVERSATIONS = 10;
const VOICE_RECORDER_PREFERRED_MIME = "audio/webm;codecs=opus";
const VOICE_RECORDER_FALLBACK_MIME = "audio/webm";
const VOICE_MIN_RECORDING_MS = 700;
const CHAT_IMAGE_BUCKET = process.env.NEXT_PUBLIC_CHAT_IMAGE_BUCKET ?? "chat-images";
const MAX_PENDING_IMAGES = 10;
const MAX_CHAT_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_ATTACHMENT_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);
const IMAGE_FILE_INPUT_ACCEPT = "image/png,image/jpeg,image/webp";

const parseTimestamp = (value: string | null | undefined) => {
  if (!value) {
    return 0;
  }

  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const sortConversations = (items: Conversation[]) =>
  [...items].sort((left, right) => {
    const leftPinned = left.is_pinned ? 1 : 0;
    const rightPinned = right.is_pinned ? 1 : 0;

    if (leftPinned !== rightPinned) {
      return rightPinned - leftPinned;
    }

    if (leftPinned === 1 && rightPinned === 1) {
      const leftPinnedAt = parseTimestamp(left.pinned_at);
      const rightPinnedAt = parseTimestamp(right.pinned_at);
      if (leftPinnedAt !== rightPinnedAt) {
        return rightPinnedAt - leftPinnedAt;
      }
    }

    const leftUpdatedAt = parseTimestamp(left.updated_at);
    const rightUpdatedAt = parseTimestamp(right.updated_at);
    return rightUpdatedAt - leftUpdatedAt;
  });

const sortProjects = (items: Project[]) =>
  [...items].sort(
    (left, right) => parseTimestamp(left.created_at) - parseTimestamp(right.created_at)
  );

const isChatModelId = (value: string): value is ChatModelId =>
  CHAT_MODEL_ID_SET.has(value as ChatModelId);

const getChatModelOption = (model: ChatModelId): ChatModelOption =>
  CHAT_MODEL_OPTIONS.find((option) => option.id === model) ?? CHAT_MODEL_OPTIONS[0];

const resolveVoiceRecorderMimeType = () => {
  if (typeof MediaRecorder === "undefined") {
    return null;
  }

  if (MediaRecorder.isTypeSupported(VOICE_RECORDER_PREFERRED_MIME)) {
    return VOICE_RECORDER_PREFERRED_MIME;
  }

  if (MediaRecorder.isTypeSupported(VOICE_RECORDER_FALLBACK_MIME)) {
    return VOICE_RECORDER_FALLBACK_MIME;
  }

  return null;
};

const isSupportedImageMimeType = (mimeType: string) =>
  IMAGE_ATTACHMENT_MIME_TYPES.has(mimeType);

const hasFilesInDataTransfer = (types: ReadonlyArray<string>) =>
  types.includes("Files");

const parseMessageAttachments = (value: unknown): MessageAttachment[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((entry) => {
      if (!entry || typeof entry !== "object") {
        return null;
      }

      const type =
        "type" in entry && entry.type === "image" ? "image" : null;
      const url = "url" in entry && typeof entry.url === "string" ? entry.url : null;

      if (!type || !url) {
        return null;
      }

      return { type, url } as MessageAttachment;
    })
    .filter((entry): entry is MessageAttachment => Boolean(entry));
};

const formatFileSize = (bytes: number) => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatRecordingTimer = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes.toString().padStart(2, "0")}:${remainingSeconds
    .toString()
    .padStart(2, "0")}`;
};

const sanitizeFileName = (name: string) =>
  name.replace(/[^a-zA-Z0-9.\-_]/g, "-").replace(/-+/g, "-");

const parseChatStreamEvent = (line: string): ChatStreamEvent | null => {
  let parsed: unknown;

  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object") {
    return null;
  }

  const eventType = "type" in parsed ? parsed.type : null;
  if (typeof eventType !== "string") {
    return null;
  }

  if (
    eventType === "meta" ||
    eventType === "done" ||
    eventType === "delta" ||
    eventType === "error"
  ) {
    return parsed as ChatStreamEvent;
  }

  return null;
};

export default function ChatPage() {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [selectedModel, setSelectedModel] = useState<ChatModelId>(DEFAULT_CHAT_MODEL);
  const [isModelSelectorOpen, setIsModelSelectorOpen] = useState(false);
  const [modelSelectorAnchorRect, setModelSelectorAnchorRect] = useState<DOMRect | null>(
    null
  );
  const [credits, setCredits] = useState<number | null>(null);
  const [subscriptionName, setSubscriptionName] = useState<string | null>(null);
  const [subscriptionStatus, setSubscriptionStatus] = useState<string | null>(null);
  const [contextMemoryEnabled, setContextMemoryEnabled] = useState<boolean | null>(
    null
  );
  const [autoTitleEnabled, setAutoTitleEnabled] = useState<boolean | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(
    null
  );
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(true);
  const [isSidebarHoverExpanded, setIsSidebarHoverExpanded] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isUserPanelOpen, setIsUserPanelOpen] = useState(false);
  const [openActionsConversationId, setOpenActionsConversationId] = useState<
    string | null
  >(null);
  const [actionsAnchorRect, setActionsAnchorRect] = useState<DOMRect | null>(null);
  const [openProjectActionsProjectId, setOpenProjectActionsProjectId] = useState<
    string | null
  >(null);
  const [projectActionsAnchorRect, setProjectActionsAnchorRect] =
    useState<DOMRect | null>(null);
  const [renamingConversationId, setRenamingConversationId] = useState<string | null>(
    null
  );
  const [renamingTitle, setRenamingTitle] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  const [projectToRename, setProjectToRename] = useState<Project | null>(null);
  const [projectRenameValue, setProjectRenameValue] = useState("");
  const [renamingProject, setRenamingProject] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [deletingProject, setDeletingProject] = useState(false);
  const [movingConversationId, setMovingConversationId] = useState<string | null>(null);
  const [updatingPinConversationId, setUpdatingPinConversationId] = useState<
    string | null
  >(null);
  const [collapsedProjectIds, setCollapsedProjectIds] = useState<Record<string, boolean>>(
    {}
  );
  const [draggingConversationId, setDraggingConversationId] = useState<string | null>(
    null
  );
  const [dragOverProjectId, setDragOverProjectId] = useState<string | null>(null);
  const [isCreateProjectModalOpen, setIsCreateProjectModalOpen] = useState(false);
  const [projectModalConversationId, setProjectModalConversationId] = useState<
    string | null
  >(null);
  const [newProjectName, setNewProjectName] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const [voiceInputState, setVoiceInputState] = useState<VoiceInputState>("idle");
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [pendingImageAttachments, setPendingImageAttachments] = useState<
    PendingImageAttachment[]
  >([]);
  const [isGlobalDropOverlayVisible, setIsGlobalDropOverlayVisible] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [previewImageName, setPreviewImageName] = useState<string>("");
  const [conversationToDelete, setConversationToDelete] = useState<Conversation | null>(
    null
  );
  const [deletingConversation, setDeletingConversation] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordingStartedAtRef = useRef<number>(0);
  const shouldDiscardRecordingRef = useRef(false);
  const dragDepthRef = useRef(0);
  const pendingImageAttachmentsRef = useRef<PendingImageAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const skipInitialLoadConversationIdRef = useRef<string | null>(null);
  const modelSelectorButtonRef = useRef<HTMLButtonElement | null>(null);
  const modelSelectorMenuRef = useRef<HTMLDivElement | null>(null);

  const currentConversationTitle = useMemo(() => {
    const conversation = conversations.find((item) => item.id === currentConversationId);
    return conversation?.title ?? "New chat";
  }, [conversations, currentConversationId]);
  const selectedModelOption = useMemo(
    () => getChatModelOption(selectedModel),
    [selectedModel]
  );
  const modelSelectorMenuPosition = useMemo(() => {
    if (!isModelSelectorOpen || !modelSelectorAnchorRect || typeof window === "undefined") {
      return null;
    }

    const MENU_WIDTH = 144;
    const MENU_HEIGHT = 132;
    const VIEWPORT_PADDING = 8;
    let left = modelSelectorAnchorRect.right - MENU_WIDTH;
    left = Math.max(VIEWPORT_PADDING, left);
    left = Math.min(left, window.innerWidth - MENU_WIDTH - VIEWPORT_PADDING);

    let top = modelSelectorAnchorRect.bottom + 8;
    if (top + MENU_HEIGHT > window.innerHeight - VIEWPORT_PADDING) {
      top = Math.max(VIEWPORT_PADDING, modelSelectorAnchorRect.top - MENU_HEIGHT - 8);
    }

    return { top, left };
  }, [isModelSelectorOpen, modelSelectorAnchorRect]);
  const sidebarExpanded = !isSidebarCollapsed || isSidebarHoverExpanded;

  const conversationsByProjectId = useMemo(() => {
    const map = new Map<string, Conversation[]>();

    for (const project of projects) {
      map.set(project.id, []);
    }

    for (const conversation of conversations) {
      if (!conversation.project_id || conversation.is_pinned) {
        continue;
      }

      const projectConversations = map.get(conversation.project_id);
      if (!projectConversations) {
        continue;
      }

      projectConversations.push(conversation);
    }

    for (const [projectId, projectConversations] of map.entries()) {
      map.set(projectId, sortConversations(projectConversations));
    }

    return map;
  }, [conversations, projects]);

  const unassignedConversations = useMemo(
    () =>
      conversations.filter(
        (conversation) => !conversation.project_id && !conversation.is_pinned
      ),
    [conversations]
  );

  const pinnedConversations = useMemo(
    () => conversations.filter((conversation) => conversation.is_pinned),
    [conversations]
  );

  const regularConversations = useMemo(() => unassignedConversations, [unassignedConversations]);

  const loadProfile = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError) {
      setError(sessionError.message);
      return;
    }

    if (!session) {
      setCredits(null);
      setSubscriptionName(null);
      setSubscriptionStatus(null);
      setContextMemoryEnabled(null);
      setAutoTitleEnabled(null);
      setUserEmail(null);
      return;
    }

    setUserEmail(session.user.email ?? null);

    const [profileResult, subscriptionResult] = await Promise.all([
      supabase
        .from("profiles")
        .select("credits, context_memory, auto_title_generation")
        .eq("id", session.user.id)
        .maybeSingle(),
      supabase
        .from("user_subscriptions")
        .select("plan_id, status, subscription_plans(display_name)")
        .eq("user_id", session.user.id)
        .in("status", ["trialing", "active", "past_due"])
        .order("current_period_end", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (profileResult.error) {
      setError(profileResult.error.message);
    } else {
      const profile = (profileResult.data as ProfileRow | null) ?? null;
      setCredits(typeof profile?.credits === "number" ? profile.credits : 0);
      setContextMemoryEnabled(
        typeof profile?.context_memory === "boolean" ? profile.context_memory : null
      );
      setAutoTitleEnabled(
        typeof profile?.auto_title_generation === "boolean"
          ? profile.auto_title_generation
          : null
      );
    }

    if (subscriptionResult.error) {
      setError((current) => current || subscriptionResult.error.message);
    } else {
      const subscription = (subscriptionResult.data as SubscriptionRow | null) ?? null;

      if (!subscription) {
        setSubscriptionName(null);
        setSubscriptionStatus(null);
      } else {
        const plan = extractSubscriptionPlan(subscription.subscription_plans);
        setSubscriptionName(plan?.display_name ?? subscription.plan_id ?? null);
        setSubscriptionStatus(subscription.status ?? null);
      }
    }
  }, []);

  const loadProjects = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError) {
      setError(sessionError.message);
      return;
    }

    if (!session) {
      setProjects([]);
      return;
    }

    const { data, error: projectsError } = await supabase
      .from("projects")
      .select("id, name, created_at")
      .eq("user_id", session.user.id)
      .order("created_at", { ascending: true });

    if (projectsError) {
      setError(projectsError.message);
      return;
    }

    const nextProjects = sortProjects((data as Project[] | null) ?? []);
    setProjects(nextProjects);
    setCollapsedProjectIds((previous) => {
      const nextState: Record<string, boolean> = {};

      for (const project of nextProjects) {
        nextState[project.id] = previous[project.id] ?? false;
      }

      return nextState;
    });
  }, []);

  const loadConversations = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError) {
      setError(sessionError.message);
      return;
    }

    if (!session) {
      setConversations([]);
      setMessages([]);
      setCurrentConversationId(null);
      return;
    }

    const { data, error: conversationsError } = await supabase
      .from("conversations")
      .select("id, title, updated_at, is_pinned, pinned_at, project_id")
      .eq("user_id", session.user.id)
      .order("is_pinned", { ascending: false })
      .order("pinned_at", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false });

    if (conversationsError) {
      setError(conversationsError.message);
      return;
    }

    const nextConversations = sortConversations((data as Conversation[] | null) ?? []);
    setConversations(nextConversations);

    setCurrentConversationId((previousId) => {
      if (nextConversations.length === 0) {
        return null;
      }

      if (previousId && nextConversations.some((item) => item.id === previousId)) {
        return previousId;
      }

      return nextConversations[0].id;
    });
  }, []);

  const loadMessages = useCallback(async (conversationId: string | null) => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError) {
      setError(sessionError.message);
      return;
    }

    if (!session || !conversationId) {
      setMessages([]);
      return;
    }

    const { data, error: messagesError } = await supabase
      .from("messages")
      .select("id, role, content, type, file_url, metadata, attachments, created_at")
      .eq("user_id", session.user.id)
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });

    if (messagesError) {
      setError(messagesError.message);
      return;
    }

    setMessages(
      (data ?? []).map((message) => ({
        id: message.id as string,
        role: message.role as "user" | "assistant",
        content: typeof message.content === "string" ? message.content : "",
        type:
          message.type === "image" || message.type === "audio"
            ? message.type
            : "text",
        file_url: typeof message.file_url === "string" ? message.file_url : null,
        metadata:
          typeof message.metadata === "object"
            ? (message.metadata as Record<string, unknown>)
            : null,
        attachments: parseMessageAttachments(
          (message as { attachments?: unknown }).attachments
        ),
        status: "done" as const,
      }))
    );
  }, []);

  const ensureConversationForOutgoingMessage = useCallback(async (userId: string) => {
    if (currentConversationId) {
      return currentConversationId;
    }

    const { data, error: createError } = await supabase
      .from("conversations")
      .insert({
        user_id: userId,
        title: "New chat",
      })
      .select("id, title, updated_at, is_pinned, pinned_at, project_id")
      .single();

    if (createError || !data?.id) {
      throw new Error(createError?.message || "Failed to create conversation.");
    }

    const newConversation = data as Conversation;
    setConversations((previous) =>
      sortConversations([
        newConversation,
        ...previous.filter((item) => item.id !== newConversation.id),
      ])
    );
    skipInitialLoadConversationIdRef.current = newConversation.id;
    setCurrentConversationId(newConversation.id);
    setMobileSidebarOpen(false);
    return newConversation.id;
  }, [currentConversationId]);

  const revokePendingImagePreviewUrls = useCallback(
    (attachments: PendingImageAttachment[]) => {
      for (const attachment of attachments) {
        URL.revokeObjectURL(attachment.previewUrl);
      }
    },
    []
  );

  const addPendingImageFiles = useCallback((incomingFiles: File[]) => {
    if (incomingFiles.length === 0) {
      return;
    }

    let invalidTypeCount = 0;
    let oversizedCount = 0;
    const validFiles: File[] = [];

    for (const file of incomingFiles) {
      if (!isSupportedImageMimeType(file.type)) {
        invalidTypeCount += 1;
        continue;
      }

      if (file.size > MAX_CHAT_IMAGE_BYTES) {
        oversizedCount += 1;
        continue;
      }

      validFiles.push(file);
    }

    if (validFiles.length === 0) {
      if (oversizedCount > 0) {
        setError("Each image must be 10MB or less.");
        return;
      }

      setError("Only PNG, JPEG, and WEBP images are supported.");
      return;
    }

    let clippedByLimit = false;
    setPendingImageAttachments((previous) => {
      const remainingSlots = MAX_PENDING_IMAGES - previous.length;

      if (remainingSlots <= 0) {
        clippedByLimit = true;
        return previous;
      }

      const selectedFiles = validFiles.slice(0, remainingSlots);
      if (selectedFiles.length < validFiles.length) {
        clippedByLimit = true;
      }

      const mapped = selectedFiles.map((file, index) => ({
        id: `pending-image-${Date.now()}-${index}-${Math.random()
          .toString(36)
          .slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));

      return [...previous, ...mapped];
    });

    const feedbackChunks: string[] = [];
    if (clippedByLimit) {
      feedbackChunks.push(`Maximum ${MAX_PENDING_IMAGES} images per message.`);
    }
    if (invalidTypeCount > 0) {
      feedbackChunks.push(
        `${invalidTypeCount} file${invalidTypeCount > 1 ? "s were" : " was"} ignored (unsupported format).`
      );
    }
    if (oversizedCount > 0) {
      feedbackChunks.push(
        `${oversizedCount} image${oversizedCount > 1 ? "s were" : " was"} ignored (over 10MB).`
      );
    }

    setError(feedbackChunks.join(" ").trim());
  }, []);

  const handleRemovePendingImage = useCallback((attachmentId: string) => {
    setPendingImageAttachments((previous) => {
      const target = previous.find((attachment) => attachment.id === attachmentId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }

      return previous.filter((attachment) => attachment.id !== attachmentId);
    });
  }, []);

  const handleOpenImagePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleImagePickerChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = "";
      addPendingImageFiles(files);
    },
    [addPendingImageFiles]
  );

  const uploadPendingImages = useCallback(
    async (
      userId: string,
      conversationId: string,
      pendingImages: PendingImageAttachment[]
    ) => {
      if (pendingImages.length === 0) {
        return [] as MessageAttachment[];
      }

      const uploadedAttachments: MessageAttachment[] = [];

      for (const pendingImage of pendingImages) {
        const filePath = `${userId}/${conversationId}/${Date.now()}-${sanitizeFileName(
          pendingImage.file.name
        )}`;

        const { error: uploadError } = await supabase.storage
          .from(CHAT_IMAGE_BUCKET)
          .upload(filePath, pendingImage.file, {
            contentType: pendingImage.file.type,
            upsert: false,
          });

        if (uploadError) {
          throw new Error(uploadError.message);
        }

        const {
          data: { publicUrl },
        } = supabase.storage.from(CHAT_IMAGE_BUCKET).getPublicUrl(filePath);

        if (!publicUrl) {
          throw new Error("Failed to retrieve uploaded image URL.");
        }

        uploadedAttachments.push({
          type: "image",
          url: publicUrl,
        });
      }

      return uploadedAttachments;
    },
    []
  );

  const transcribeAudioFile = useCallback(async (audioFile: File) => {
    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.access_token) {
        throw new Error("Unauthorized. Please log in again.");
      }

      const formData = new FormData();
      formData.append("audio", audioFile);

      const response = await fetch("/api/transcribe", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
        body: formData,
      });

      const data = (await response.json()) as { text?: string; error?: string };

      if (!response.ok) {
        throw new Error(data.error || "Failed to transcribe audio.");
      }

      const transcriptionText = (data.text ?? "").trim();
      if (!transcriptionText) {
        throw new Error("No speech detected. Please try again.");
      }

      setInput((previous) =>
        previous.trim().length > 0
          ? `${previous}${/\s$/.test(previous) ? "" : " "}${transcriptionText}`
          : transcriptionText
      );
    } catch (transcriptionError) {
      const messageText =
        transcriptionError instanceof Error
          ? transcriptionError.message
          : "Failed to transcribe audio.";
      setError(messageText);
    } finally {
      setVoiceInputState("idle");
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const storedModel = window.localStorage.getItem(CHAT_MODEL_STORAGE_KEY);
    if (storedModel && isChatModelId(storedModel)) {
      setSelectedModel(storedModel);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    window.localStorage.setItem(CHAT_MODEL_STORAGE_KEY, selectedModel);
  }, [selectedModel]);

  const handleStartVoiceRecording = useCallback(async () => {
    if (voiceInputState !== "idle") {
      return;
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Microphone is not supported in this browser.");
      return;
    }

    if (typeof MediaRecorder === "undefined") {
      setError("Audio recording is not supported in this browser.");
      return;
    }

    try {
      setError("");
      setRecordingSeconds(0);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const resolvedMimeType = resolveVoiceRecorderMimeType();
      const recorder = resolvedMimeType
        ? new MediaRecorder(stream, { mimeType: resolvedMimeType })
        : new MediaRecorder(stream);

      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recordedChunksRef.current = [];
      shouldDiscardRecordingRef.current = false;
      recordingStartedAtRef.current = Date.now();

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const chunks = [...recordedChunksRef.current];
        const recordingDurationMs = Date.now() - recordingStartedAtRef.current;
        const shouldDiscard = shouldDiscardRecordingRef.current;

        recordedChunksRef.current = [];
        stream.getTracks().forEach((track) => track.stop());
        if (mediaStreamRef.current === stream) {
          mediaStreamRef.current = null;
        }
        if (mediaRecorderRef.current === recorder) {
          mediaRecorderRef.current = null;
        }
        recordingStartedAtRef.current = 0;
        shouldDiscardRecordingRef.current = false;

        if (shouldDiscard) {
          setVoiceInputState("idle");
          return;
        }

        if (recordingDurationMs < VOICE_MIN_RECORDING_MS) {
          setVoiceInputState("idle");
          setError("Recording too short.");
          return;
        }

        const recordedBlob = new Blob(chunks, { type: VOICE_RECORDER_FALLBACK_MIME });
        if (recordedBlob.size === 0) {
          setVoiceInputState("idle");
          setError("No audio captured. Please try again.");
          return;
        }

        const audioFile = new File([recordedBlob], `voice-${Date.now()}.webm`, {
          type: VOICE_RECORDER_FALLBACK_MIME,
        });

        setVoiceInputState("processing");
        void transcribeAudioFile(audioFile);
      };

      recorder.start(250);
      setVoiceInputState("recording");
    } catch (recordingError) {
      const isPermissionDenied =
        recordingError instanceof DOMException &&
        (recordingError.name === "NotAllowedError" ||
          recordingError.name === "PermissionDeniedError");

      setError(
        isPermissionDenied
          ? "Microphone permission denied."
          : "Unable to start voice recording."
      );

      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }

      mediaRecorderRef.current = null;
      recordedChunksRef.current = [];
      recordingStartedAtRef.current = 0;
      shouldDiscardRecordingRef.current = false;
      setVoiceInputState("idle");
    }
  }, [transcribeAudioFile, voiceInputState]);

  const handleStopVoiceRecording = useCallback(() => {
    if (voiceInputState !== "recording") {
      return;
    }

    const activeRecorder = mediaRecorderRef.current;
    if (!activeRecorder || activeRecorder.state !== "recording") {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      recordedChunksRef.current = [];
      recordingStartedAtRef.current = 0;
      shouldDiscardRecordingRef.current = false;
      setVoiceInputState("idle");
      return;
    }

    try {
      activeRecorder.requestData();
    } catch {
      // no-op
    }

    setVoiceInputState("processing");
    activeRecorder.stop();
  }, [voiceInputState]);

  const handleCancelVoiceInput = useCallback(() => {
    if (voiceInputState !== "recording") {
      return;
    }

    shouldDiscardRecordingRef.current = true;
    const activeRecorder = mediaRecorderRef.current;

    if (activeRecorder && activeRecorder.state === "recording") {
      try {
        activeRecorder.stop();
      } catch {
        // no-op
      }
    } else {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      recordedChunksRef.current = [];
      recordingStartedAtRef.current = 0;
      shouldDiscardRecordingRef.current = false;
    }

    setVoiceInputState("idle");
  }, [voiceInputState]);

  useEffect(() => {
    let isMounted = true;

    const checkSession = async () => {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (!isMounted) {
        return;
      }

      if (sessionError) {
        setError(sessionError.message);
        router.replace("/login");
        return;
      }

      if (!session) {
        router.replace("/login");
        return;
      }

      setIsAuthenticated(true);
      setCheckingSession(false);
    };

    void checkSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setIsAuthenticated(false);
        setCheckingSession(false);
        router.replace("/login");
        return;
      }

      setIsAuthenticated(true);
      setCheckingSession(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [router]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  useEffect(() => {
    if (voiceInputState !== "recording") {
      setRecordingSeconds(0);
      return;
    }

    const intervalId = window.setInterval(() => {
      const elapsedMs = Date.now() - recordingStartedAtRef.current;
      const elapsedSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
      setRecordingSeconds(elapsedSeconds);
    }, 250);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [voiceInputState]);

  useEffect(() => {
    pendingImageAttachmentsRef.current = pendingImageAttachments;
  }, [pendingImageAttachments]);

  useEffect(() => {
    const handleWindowDragEnter = (event: globalThis.DragEvent) => {
      const dataTransferTypes = Array.from(event.dataTransfer?.types ?? []);
      if (!hasFilesInDataTransfer(dataTransferTypes)) {
        return;
      }

      event.preventDefault();
      dragDepthRef.current += 1;
      setIsGlobalDropOverlayVisible(true);
    };

    const handleWindowDragOver = (event: globalThis.DragEvent) => {
      const dataTransferTypes = Array.from(event.dataTransfer?.types ?? []);
      if (!hasFilesInDataTransfer(dataTransferTypes)) {
        return;
      }

      event.preventDefault();
    };

    const handleWindowDragLeave = (event: globalThis.DragEvent) => {
      if (!isGlobalDropOverlayVisible) {
        return;
      }

      event.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsGlobalDropOverlayVisible(false);
      }
    };

    const handleWindowDrop = (event: globalThis.DragEvent) => {
      event.preventDefault();
      dragDepthRef.current = 0;
      setIsGlobalDropOverlayVisible(false);
      const droppedFiles = Array.from(event.dataTransfer?.files ?? []);
      if (droppedFiles.length > 0) {
        addPendingImageFiles(droppedFiles);
      }
    };

    window.addEventListener("dragenter", handleWindowDragEnter);
    window.addEventListener("dragover", handleWindowDragOver);
    window.addEventListener("dragleave", handleWindowDragLeave);
    window.addEventListener("drop", handleWindowDrop);

    return () => {
      window.removeEventListener("dragenter", handleWindowDragEnter);
      window.removeEventListener("dragover", handleWindowDragOver);
      window.removeEventListener("dragleave", handleWindowDragLeave);
      window.removeEventListener("drop", handleWindowDrop);
    };
  }, [addPendingImageFiles, isGlobalDropOverlayVisible]);

  useEffect(() => {
    return () => {
      const activeRecorder = mediaRecorderRef.current;
      if (activeRecorder) {
        activeRecorder.ondataavailable = null;
        activeRecorder.onstop = null;
        if (activeRecorder.state !== "inactive") {
          try {
            activeRecorder.stop();
          } catch {
            // no-op
          }
        }
      }

      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }

      mediaRecorderRef.current = null;
      mediaStreamRef.current = null;
      recordedChunksRef.current = [];
      recordingStartedAtRef.current = 0;
      shouldDiscardRecordingRef.current = false;
      dragDepthRef.current = 0;
      revokePendingImagePreviewUrls(pendingImageAttachmentsRef.current);
    };
  }, [revokePendingImagePreviewUrls]);

  useEffect(() => {
    const handleOutsideMenuClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }

      const clickedInsideModelSelector =
        (modelSelectorButtonRef.current?.contains(target) ?? false) ||
        (modelSelectorMenuRef.current?.contains(target) ?? false);

      if (clickedInsideModelSelector) {
        return;
      }

      if (!(target instanceof Element)) {
        return;
      }

      if (
        target.closest("[data-conversation-menu]") ||
        target.closest("[data-conversation-menu-button]") ||
        target.closest("[data-project-menu]") ||
        target.closest("[data-project-menu-button]") ||
        target.closest("[data-model-selector-menu]") ||
        target.closest("[data-model-selector-button]")
      ) {
        return;
      }

      setOpenActionsConversationId(null);
      setActionsAnchorRect(null);
      setOpenProjectActionsProjectId(null);
      setProjectActionsAnchorRect(null);
      setIsModelSelectorOpen(false);
      setModelSelectorAnchorRect(null);
    };

    document.addEventListener("mousedown", handleOutsideMenuClick);
    return () => document.removeEventListener("mousedown", handleOutsideMenuClick);
  }, []);

  useEffect(() => {
    if (!openActionsConversationId) {
      return;
    }

    const updateAnchor = () => {
      const anchorButton = document.querySelector<HTMLElement>(
        `[data-conversation-menu-button-id="${openActionsConversationId}"]`
      );

      if (!anchorButton) {
        setOpenActionsConversationId(null);
        setActionsAnchorRect(null);
        return;
      }

      setActionsAnchorRect(anchorButton.getBoundingClientRect());
    };

    updateAnchor();
    window.addEventListener("resize", updateAnchor);
    window.addEventListener("scroll", updateAnchor, true);

    return () => {
      window.removeEventListener("resize", updateAnchor);
      window.removeEventListener("scroll", updateAnchor, true);
    };
  }, [openActionsConversationId]);

  useEffect(() => {
    if (!openProjectActionsProjectId) {
      return;
    }

    const updateAnchor = () => {
      const anchorButton = document.querySelector<HTMLElement>(
        `[data-project-menu-button-id="${openProjectActionsProjectId}"]`
      );

      if (!anchorButton) {
        setOpenProjectActionsProjectId(null);
        setProjectActionsAnchorRect(null);
        return;
      }

      setProjectActionsAnchorRect(anchorButton.getBoundingClientRect());
    };

    updateAnchor();
    window.addEventListener("resize", updateAnchor);
    window.addEventListener("scroll", updateAnchor, true);

    return () => {
      window.removeEventListener("resize", updateAnchor);
      window.removeEventListener("scroll", updateAnchor, true);
    };
  }, [openProjectActionsProjectId]);

  useEffect(() => {
    if (!isModelSelectorOpen) {
      return;
    }

    const updateAnchor = () => {
      const anchorButton = modelSelectorButtonRef.current;
      if (!anchorButton) {
        setIsModelSelectorOpen(false);
        setModelSelectorAnchorRect(null);
        return;
      }

      setModelSelectorAnchorRect(anchorButton.getBoundingClientRect());
    };

    updateAnchor();
    window.addEventListener("resize", updateAnchor);
    window.addEventListener("scroll", updateAnchor, true);

    return () => {
      window.removeEventListener("resize", updateAnchor);
      window.removeEventListener("scroll", updateAnchor, true);
    };
  }, [isModelSelectorOpen]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    void loadConversations();
    void loadProjects();
    void loadProfile();
  }, [isAuthenticated, loadConversations, loadProfile, loadProjects]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    if (
      currentConversationId &&
      skipInitialLoadConversationIdRef.current === currentConversationId
    ) {
      skipInitialLoadConversationIdRef.current = null;
      return;
    }

    void loadMessages(currentConversationId);
  }, [currentConversationId, isAuthenticated, loadMessages]);

  const handleSelectConversation = (conversationId: string) => {
    setCurrentConversationId(conversationId);
    setMobileSidebarOpen(false);
    setIsSidebarHoverExpanded(false);
    setIsUserPanelOpen(false);
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);
    setOpenProjectActionsProjectId(null);
    setProjectActionsAnchorRect(null);
    setIsModelSelectorOpen(false);
    setModelSelectorAnchorRect(null);
  };

  const handleToggleProjectCollapse = (projectId: string) => {
    setCollapsedProjectIds((previous) => ({
      ...previous,
      [projectId]: !(previous[projectId] ?? false),
    }));
  };

  const handleOpenCreateProjectModal = (conversationId: string | null) => {
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);
    setOpenProjectActionsProjectId(null);
    setProjectActionsAnchorRect(null);
    setIsCreateProjectModalOpen(true);
    setProjectModalConversationId(conversationId);
    setNewProjectName("");
  };

  const handleCloseCreateProjectModal = () => {
    if (creatingProject) {
      return;
    }

    setIsCreateProjectModalOpen(false);
    setProjectModalConversationId(null);
    setNewProjectName("");
  };

  const handleAssignConversationToProject = async (
    conversationId: string,
    projectId: string | null
  ) => {
    if (movingConversationId) {
      return;
    }

    const targetConversation = conversations.find(
      (conversation) => conversation.id === conversationId
    );

    if (!targetConversation || targetConversation.project_id === projectId) {
      setOpenActionsConversationId(null);
      setActionsAnchorRect(null);
      return;
    }

    if (projectId && targetConversation.is_pinned) {
      setOpenActionsConversationId(null);
      setActionsAnchorRect(null);
      setError("Unpin before moving to a project.");
      return;
    }

    const previousConversations = conversations;
    setMovingConversationId(conversationId);
    setError("");
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);

    setConversations((previous) =>
      sortConversations(
        previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, project_id: projectId }
            : conversation
        )
      )
    );

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to move a conversation.");
      }

      const { error: moveError } = await supabase
        .from("conversations")
        .update({ project_id: projectId })
        .eq("id", conversationId)
        .eq("user_id", session.user.id);

      if (moveError) {
        throw new Error(moveError.message);
      }
    } catch (moveConversationError) {
      setConversations(previousConversations);
      const messageText =
        moveConversationError instanceof Error
          ? moveConversationError.message
          : "Failed to move conversation.";
      setError(messageText);
    } finally {
      setMovingConversationId(null);
      setDragOverProjectId(null);
      setDraggingConversationId(null);
    }
  };

  const handleConfirmCreateProject = async () => {
    if (creatingProject) {
      return;
    }

    const projectName = newProjectName.trim();
    if (!projectName) {
      setError("Project name is required.");
      return;
    }

    setCreatingProject(true);
    setError("");

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to create a project.");
      }

      const { data: newProjectData, error: createProjectError } = await supabase
        .from("projects")
        .insert({
          user_id: session.user.id,
          name: projectName,
        })
        .select("id, name, created_at")
        .single();

      if (createProjectError || !newProjectData?.id) {
        throw new Error(createProjectError?.message || "Failed to create project.");
      }

      const newProject = newProjectData as Project;
      setProjects((previous) => sortProjects([...previous, newProject]));
      setCollapsedProjectIds((previous) => ({
        ...previous,
        [newProject.id]: false,
      }));

      const targetConversationId = projectModalConversationId;
      setIsCreateProjectModalOpen(false);
      setProjectModalConversationId(null);
      setNewProjectName("");

      if (targetConversationId) {
        await handleAssignConversationToProject(targetConversationId, newProject.id);
      }
    } catch (createProjectError) {
      const messageText =
        createProjectError instanceof Error
          ? createProjectError.message
          : "Failed to create project.";
      setError(messageText);
    } finally {
      setCreatingProject(false);
    }
  };

  const handleStartRenameProject = (project: Project) => {
    setOpenProjectActionsProjectId(null);
    setProjectActionsAnchorRect(null);
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);
    setProjectToRename(project);
    setProjectRenameValue(project.name);
    setError("");
  };

  const handleConfirmRenameProject = async () => {
    if (!projectToRename || renamingProject) {
      return;
    }

    const targetProject = projectToRename;
    const nextName = projectRenameValue.trim();
    if (!nextName) {
      setError("Project name is required.");
      return;
    }

    if (nextName === targetProject.name) {
      setProjectToRename(null);
      setProjectRenameValue("");
      return;
    }

    const previousProjects = projects;
    setRenamingProject(true);
    setError("");
    setProjectToRename(null);
    setProjectRenameValue("");

    setProjects((previous) =>
      sortProjects(
        previous.map((project) =>
          project.id === targetProject.id
            ? { ...project, name: nextName }
            : project
        )
      )
    );

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to rename a project.");
      }

      const { error: renameError } = await supabase
        .from("projects")
        .update({ name: nextName })
        .eq("id", targetProject.id)
        .eq("user_id", session.user.id);

      if (renameError) {
        throw new Error(renameError.message);
      }
    } catch (renameProjectError) {
      setProjects(previousProjects);
      setProjectToRename(targetProject);
      setProjectRenameValue(targetProject.name);
      const messageText =
        renameProjectError instanceof Error
          ? renameProjectError.message
          : "Failed to rename project.";
      setError(messageText);
    } finally {
      setRenamingProject(false);
    }
  };

  const handleStartDeleteProject = (project: Project) => {
    setOpenProjectActionsProjectId(null);
    setProjectActionsAnchorRect(null);
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);
    setProjectToDelete(project);
    setError("");
  };

  const handleConfirmDeleteProject = async () => {
    if (!projectToDelete || deletingProject) {
      return;
    }

    const targetProject = projectToDelete;
    const previousProjects = projects;
    const previousConversations = conversations;
    const previousCollapsed = collapsedProjectIds;

    setDeletingProject(true);
    setError("");
    setOpenProjectActionsProjectId(null);
    setProjectActionsAnchorRect(null);
    setProjectToDelete(null);
    setProjects((previous) => previous.filter((project) => project.id !== targetProject.id));
    setConversations((previous) =>
      sortConversations(
        previous.map((conversation) =>
          conversation.project_id === targetProject.id
            ? { ...conversation, project_id: null }
            : conversation
        )
      )
    );
    setCollapsedProjectIds((previous) => {
      const next = { ...previous };
      delete next[targetProject.id];
      return next;
    });

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to delete a project.");
      }

      const { error: unassignError } = await supabase
        .from("conversations")
        .update({ project_id: null })
        .eq("project_id", targetProject.id)
        .eq("user_id", session.user.id);

      if (unassignError) {
        throw new Error(unassignError.message);
      }

      const { error: deleteError } = await supabase
        .from("projects")
        .delete()
        .eq("id", targetProject.id)
        .eq("user_id", session.user.id);

      if (deleteError) {
        throw new Error(deleteError.message);
      }
    } catch (deleteProjectError) {
      setProjects(previousProjects);
      setConversations(previousConversations);
      setCollapsedProjectIds(previousCollapsed);
      setProjectToDelete(targetProject);
      const messageText =
        deleteProjectError instanceof Error
          ? deleteProjectError.message
          : "Failed to delete project.";
      setError(messageText);
    } finally {
      setDeletingProject(false);
    }
  };

  const handleConversationDragStart = (
    event: DragEvent<HTMLDivElement>,
    conversationId: string
  ) => {
    event.dataTransfer.setData("text/plain", conversationId);
    event.dataTransfer.effectAllowed = "move";
    setDraggingConversationId(conversationId);
  };

  const handleConversationDragEnd = () => {
    setDraggingConversationId(null);
    setDragOverProjectId(null);
  };

  const handleProjectDragOver = (
    event: DragEvent<HTMLButtonElement>,
    projectId: string
  ) => {
    if (!draggingConversationId) {
      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDragOverProjectId(projectId);
  };

  const handleProjectDrop = async (
    event: DragEvent<HTMLButtonElement>,
    projectId: string
  ) => {
    event.preventDefault();
    const conversationId =
      event.dataTransfer.getData("text/plain") || draggingConversationId;
    setDragOverProjectId(null);

    if (!conversationId) {
      return;
    }

    await handleAssignConversationToProject(conversationId, projectId);
  };

  const handleNewChat = async () => {
    setCreatingConversation(true);
    setError("");

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session) {
        throw new Error("You must be logged in to create a conversation.");
      }

      const { data, error: createError } = await supabase
        .from("conversations")
        .insert({
          user_id: session.user.id,
          title: "New chat",
        })
        .select("id, title, updated_at, is_pinned, pinned_at, project_id")
        .single();

      if (createError || !data?.id) {
        throw new Error(createError?.message || "Failed to create conversation.");
      }

      const newConversation = data as Conversation;

      setConversations((previous) =>
        sortConversations([
          newConversation,
          ...previous.filter((item) => item.id !== newConversation.id),
        ])
      );
      setCurrentConversationId(newConversation.id);
      setMessages([]);
      setMobileSidebarOpen(false);
      setOpenActionsConversationId(null);
      setActionsAnchorRect(null);
      setOpenProjectActionsProjectId(null);
      setProjectActionsAnchorRect(null);
      setRenamingConversationId(null);
    } catch (createConversationError) {
      const messageText =
        createConversationError instanceof Error
          ? createConversationError.message
          : "Failed to create conversation.";
      setError(messageText);
    } finally {
      setCreatingConversation(false);
    }
  };

  const handleStartRenameConversation = (conversation: Conversation) => {
    setError("");
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);
    setIsSidebarCollapsed(false);
    setRenamingConversationId(conversation.id);
    setRenamingTitle(conversation.title);
  };

  const handleCancelRenameConversation = () => {
    if (savingRename) {
      return;
    }

    setRenamingConversationId(null);
    setRenamingTitle("");
  };

  const handleCommitRenameConversation = async (conversation: Conversation) => {
    if (savingRename) {
      return;
    }

    const nextTitle = renamingTitle.trim();
    if (!nextTitle) {
      setError("Conversation title cannot be empty.");
      setRenamingTitle(conversation.title);
      return;
    }

    if (nextTitle === conversation.title) {
      setRenamingConversationId(null);
      setRenamingTitle("");
      return;
    }

    const previousConversations = conversations;
    setSavingRename(true);
    setError("");
    setRenamingConversationId(null);

    setConversations((previous) =>
      sortConversations(
        previous.map((item) =>
          item.id === conversation.id ? { ...item, title: nextTitle } : item
        )
      )
    );

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to rename a conversation.");
      }

      const { error: renameError } = await supabase
        .from("conversations")
        .update({ title: nextTitle })
        .eq("id", conversation.id)
        .eq("user_id", session.user.id);

      if (renameError) {
        throw new Error(renameError.message);
      }
    } catch (renameConversationError) {
      setConversations(previousConversations);
      setRenamingConversationId(conversation.id);
      setRenamingTitle(conversation.title);
      const messageText =
        renameConversationError instanceof Error
          ? renameConversationError.message
          : "Failed to rename conversation.";
      setError(messageText);
    } finally {
      setSavingRename(false);
    }
  };

  const handleTogglePinConversation = async (conversation: Conversation) => {
    if (updatingPinConversationId) {
      return;
    }

    const nextPinnedState = !conversation.is_pinned;
    if (nextPinnedState) {
      const pinnedCount = conversations.filter((item) => item.is_pinned).length;
      if (pinnedCount >= MAX_PINNED_CONVERSATIONS) {
        setError("You can pin up to 10 conversations.");
        setOpenActionsConversationId(null);
        setActionsAnchorRect(null);
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const previousConversations = conversations;
    setUpdatingPinConversationId(conversation.id);
    setError("");
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);

    setConversations((previous) =>
      sortConversations(
        previous.map((item) =>
          item.id === conversation.id
            ? {
                ...item,
                is_pinned: nextPinnedState,
                pinned_at: nextPinnedState ? nowIso : null,
                project_id: nextPinnedState ? null : item.project_id,
              }
            : item
        )
      )
    );

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to pin a conversation.");
      }

      const { error: pinError } = await supabase
        .from("conversations")
        .update(
          nextPinnedState
            ? {
                is_pinned: true,
                pinned_at: nowIso,
                project_id: null,
              }
            : {
                is_pinned: false,
                pinned_at: null,
              }
        )
        .eq("id", conversation.id)
        .eq("user_id", session.user.id);

      if (pinError) {
        throw new Error(pinError.message);
      }
    } catch (pinConversationError) {
      setConversations(previousConversations);
      const messageText =
        pinConversationError instanceof Error
          ? pinConversationError.message
          : "Failed to update pin status.";
      setError(messageText);
    } finally {
      setUpdatingPinConversationId(null);
    }
  };

  const handleConfirmDeleteConversation = async () => {
    if (!conversationToDelete || deletingConversation) {
      return;
    }

    const targetConversation = conversationToDelete;
    const targetConversationId = targetConversation.id;
    const wasActiveConversation = currentConversationId === targetConversationId;

    const previousConversations = conversations;
    const previousMessages = messages;
    const previousCurrentConversationId = currentConversationId;

    const nextConversations = conversations.filter(
      (conversation) => conversation.id !== targetConversationId
    );
    const nextCurrentConversationId = wasActiveConversation
      ? (nextConversations[0]?.id ?? null)
      : currentConversationId;

    setDeletingConversation(true);
    setError("");
    setConversationToDelete(null);
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);
    setConversations(nextConversations);
    setCurrentConversationId(nextCurrentConversationId);

    if (wasActiveConversation) {
      setMessages([]);
    }

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to delete a conversation.");
      }

      const { error: deleteMessagesError } = await supabase
        .from("messages")
        .delete()
        .eq("conversation_id", targetConversationId)
        .eq("user_id", session.user.id);

      if (deleteMessagesError) {
        throw new Error(deleteMessagesError.message);
      }

      const { error: deleteError } = await supabase
        .from("conversations")
        .delete()
        .eq("id", targetConversationId)
        .eq("user_id", session.user.id);

      if (deleteError) {
        throw new Error(deleteError.message);
      }
    } catch (deleteConversationError) {
      setConversations(previousConversations);
      setMessages(previousMessages);
      setCurrentConversationId(previousCurrentConversationId);
      setConversationToDelete(targetConversation);

      const messageText =
        deleteConversationError instanceof Error
          ? deleteConversationError.message
          : "Failed to delete conversation.";
      setError(messageText);
    } finally {
      setDeletingConversation(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const message = input.trim();
    const pendingImagesToSend = [...pendingImageAttachments];
    if (
      (message.length === 0 && pendingImagesToSend.length === 0) ||
      loading ||
      voiceInputState !== "idle"
    ) {
      return;
    }

    const optimisticBaseId = Date.now();
    const optimisticUserMessageId = `temp-user-${optimisticBaseId}`;
    const optimisticAssistantMessageId = `temp-assistant-${optimisticBaseId}`;
    const optimisticAttachments: MessageAttachment[] = pendingImagesToSend.map(
      (attachment) => ({
        type: "image",
        url: attachment.previewUrl,
      })
    );

    setMessages((previous) => [
      ...previous,
      {
        id: optimisticUserMessageId,
        role: "user",
        content: message.length > 0 ? message : "",
        type: optimisticAttachments.length > 0 ? "image" : "text",
        file_url: null,
        metadata: null,
        attachments: optimisticAttachments,
        status: "done",
      },
      {
        id: optimisticAssistantMessageId,
        role: "assistant",
        content: null,
        type: "text",
        file_url: null,
        metadata: null,
        attachments: null,
        status: "loading",
      },
    ]);

    setInput("");
    setPendingImageAttachments([]);
    setLoading(true);
    setError("");

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.access_token) {
        throw new Error("Unauthorized. Please log in again.");
      }

      const ensuredConversationId = await ensureConversationForOutgoingMessage(
        session.user.id
      );
      const uploadedAttachments = await uploadPendingImages(
        session.user.id,
        ensuredConversationId,
        pendingImagesToSend
      );

      const formData = new FormData();
      formData.append("message", message);
      formData.append("conversation_id", ensuredConversationId);
      formData.append("selected_model", selectedModel);
      if (uploadedAttachments.length > 0) {
        formData.append("attachments_json", JSON.stringify(uploadedAttachments));
      }

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
        body: formData,
      });

      if (!response.ok) {
        let errorText = "Failed to get a response.";
        try {
          const errorPayload = (await response.json()) as { error?: string };
          if (typeof errorPayload.error === "string" && errorPayload.error.trim()) {
            errorText = errorPayload.error;
          }
        } catch {
          // no-op
        }
        throw new Error(errorText);
      }

      if (!response.body) {
        throw new Error("Streaming is unavailable in this browser.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffered = "";
      let streamedAnyDelta = false;
      let finalConversationId = ensuredConversationId;
      let streamCompleted = false;

      const applyStreamEvent = (event: ChatStreamEvent) => {
        if (event.type === "delta") {
          if (typeof event.text !== "string" || event.text.length === 0) {
            return;
          }

          streamedAnyDelta = true;
          setMessages((previous) =>
            previous.map((chatMessage) =>
              chatMessage.id === optimisticAssistantMessageId
                ? {
                    ...chatMessage,
                    content: `${chatMessage.content ?? ""}${event.text}`,
                    status: "loading",
                  }
                : chatMessage
            )
          );
          return;
        }

        if (event.type === "error") {
          throw new Error(
            typeof event.error === "string" && event.error.trim().length > 0
              ? event.error
              : "Failed to generate response."
          );
        }

        if (
          typeof event.conversation_id === "string" &&
          event.conversation_id.trim().length > 0
        ) {
          finalConversationId = event.conversation_id;
        }

        if (typeof event.credits_remaining === "number") {
          setCredits(event.credits_remaining);
        }

        if (typeof event.model === "string" && isChatModelId(event.model)) {
          setSelectedModel(event.model);
        }

        if (event.type === "done") {
          streamCompleted = true;
        }
      };

      const flushBufferedLine = (line: string) => {
        const parsedEvent = parseChatStreamEvent(line);
        if (!parsedEvent) {
          return;
        }
        applyStreamEvent(parsedEvent);
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }

        buffered += decoder.decode(value, { stream: true });
        const lines = buffered.split("\n");
        buffered = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) {
            continue;
          }
          flushBufferedLine(trimmed);
        }
      }

      buffered += decoder.decode();
      const trailing = buffered.trim();
      if (trailing.length > 0) {
        flushBufferedLine(trailing);
      }

      if (!streamCompleted || !streamedAnyDelta) {
        throw new Error("Model returned an empty response.");
      }

      setMessages((previous) =>
        previous.map((chatMessage) =>
          chatMessage.id === optimisticAssistantMessageId
            ? {
                ...chatMessage,
                content: chatMessage.content ?? "",
                status: "done",
              }
            : chatMessage
        )
      );
      setCurrentConversationId(finalConversationId);
      void loadMessages(finalConversationId);
      void loadConversations();
      revokePendingImagePreviewUrls(pendingImagesToSend);
    } catch (requestError) {
      const messageText =
        requestError instanceof Error
          ? requestError.message
          : "Something went wrong. Please try again.";
      setMessages((previous) =>
        previous.filter(
          (chatMessage) =>
            chatMessage.id !== optimisticAssistantMessageId &&
            chatMessage.id !== optimisticUserMessageId
        )
      );
      setInput(message);
      setPendingImageAttachments(pendingImagesToSend);
      setError(messageText);
    } finally {
      setLoading(false);
    }
  };

  const renderConversationItem = (conversation: Conversation) => {
    const isActive = conversation.id === currentConversationId;
    const isRenaming = renamingConversationId === conversation.id;
    const isActionsOpen = openActionsConversationId === conversation.id;
    const isDragging = draggingConversationId === conversation.id;
    const rowTone = isActive
      ? "bg-[#f0e5cd] text-[var(--primary)]"
      : conversation.is_pinned
        ? "bg-[rgba(233,185,73,0.12)] text-[#e7ebdf] hover:bg-[rgba(212,160,23,0.18)]"
        : "text-[#e7ebdf] hover:bg-[var(--sidebar-hover)]";

    return (
      <div
        key={conversation.id}
        draggable={!isRenaming && !conversation.is_pinned}
        onDragStart={(event) => handleConversationDragStart(event, conversation.id)}
        onDragEnd={handleConversationDragEnd}
        className={`group/conversation relative w-full rounded-xl px-3 py-2 text-left text-sm transition ${rowTone} ${
          isDragging ? "opacity-60" : ""
        }`}
      >
        <div
          onClick={() => handleSelectConversation(conversation.id)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              handleSelectConversation(conversation.id);
            }
          }}
          role="button"
          tabIndex={0}
          className="pr-8"
          title={conversation.title}
        >
          {!sidebarExpanded ? (
            <div className="flex flex-col items-center gap-1">
              <span className="block text-center font-semibold">
                {conversation.title.slice(0, 1).toUpperCase()}
              </span>
              {conversation.is_pinned && <PinnedIndicator />}
            </div>
          ) : (
            <div className="min-w-0">
              {isRenaming ? (
                <input
                  autoFocus
                  value={renamingTitle}
                  onChange={(event) => setRenamingTitle(event.target.value)}
                  onBlur={() => {
                    void handleCommitRenameConversation(conversation);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void handleCommitRenameConversation(conversation);
                    }

                    if (event.key === "Escape") {
                      event.preventDefault();
                      handleCancelRenameConversation();
                    }
                  }}
                  className="input-base w-full rounded-lg px-2 py-1 text-sm"
                />
              ) : (
                <div className="flex min-w-0 items-center gap-2">
                  <p className="truncate font-medium">{conversation.title}</p>
                  {conversation.is_pinned && <PinnedIndicator />}
                </div>
              )}
              <p
                className={`mt-1 text-xs ${
                  isActive ? "text-[var(--muted)]" : "text-[#bcc4b1]"
                }`}
              >
                {new Date(conversation.updated_at).toLocaleString()}
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          data-conversation-menu-button
          data-conversation-menu-button-id={conversation.id}
          onClick={(event) => {
            event.stopPropagation();
            const anchorRect = event.currentTarget.getBoundingClientRect();
            setOpenProjectActionsProjectId(null);
            setProjectActionsAnchorRect(null);
            setOpenActionsConversationId((previous) => {
              const isClosing = previous === conversation.id;
              if (isClosing) {
                setActionsAnchorRect(null);
                return null;
              }

              setActionsAnchorRect(anchorRect);
              return conversation.id;
            });
          }}
          className={`absolute right-2 top-2 rounded-md px-1.5 py-1 text-sm font-semibold leading-none transition ${
            isActionsOpen
              ? "bg-[var(--surface)] text-[var(--foreground)] opacity-100"
              : isActive
                ? "text-[var(--foreground)] opacity-100 hover:bg-[#e8d7bd]"
              : "text-[#d8dece] opacity-0 group-hover/conversation:opacity-100 hover:bg-[var(--sidebar-hover)]"
          }`}
          title="Conversation actions"
        >
          ...
        </button>

        <ConversationActionsMenu
          open={isActionsOpen}
          anchorRect={isActionsOpen ? actionsAnchorRect : null}
          pinned={Boolean(conversation.is_pinned)}
          projectId={conversation.project_id}
          projects={projects}
          moving={movingConversationId === conversation.id || creatingProject}
          canMoveToProject={!conversation.is_pinned}
          onRename={() => handleStartRenameConversation(conversation)}
          onTogglePin={() => {
            void handleTogglePinConversation(conversation);
          }}
          onCreateProject={() => handleOpenCreateProjectModal(conversation.id)}
          onMoveToProject={(projectId) => {
            void handleAssignConversationToProject(conversation.id, projectId);
          }}
          onDelete={() => {
            setOpenActionsConversationId(null);
            setActionsAnchorRect(null);
            setConversationToDelete(conversation);
          }}
        />
      </div>
    );
  };

  if (checkingSession || !isAuthenticated) {
    return (
      <main className="app-shell flex min-h-screen items-center justify-center">
        <p className="text-sm text-[var(--muted)]">Checking session...</p>
      </main>
    );
  }

  return (
    <main className="app-shell py-4 sm:py-6">
      {isGlobalDropOverlayVisible && (
        <div className="pointer-events-none fixed inset-0 z-[10020] flex items-center justify-center bg-black/45 p-6">
          <div className="rounded-2xl border border-white/30 bg-black/55 px-6 py-5 text-center backdrop-blur-sm">
            <p className="text-base font-semibold text-white">
              Drop files to add to the conversation
            </p>
            <p className="mt-1 text-xs text-white/80">
              PNG, JPEG, WEBP up to 10MB, max 10 images
            </p>
          </div>
        </div>
      )}

      <section className="relative mx-auto flex h-[calc(100vh-10.75rem)] w-full max-w-[1680px] overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
        <div
          className={`fixed inset-0 z-20 bg-black/30 transition lg:hidden ${
            mobileSidebarOpen ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
          onClick={() => setMobileSidebarOpen(false)}
        />
        <div
          className={`absolute inset-0 z-30 bg-black/25 transition ${
            isUserPanelOpen ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
          onClick={() => setIsUserPanelOpen(false)}
        />

        <aside
          onMouseEnter={() => {
            if (isSidebarCollapsed) {
              setIsSidebarHoverExpanded(true);
            }
          }}
          onMouseLeave={() => {
            if (isSidebarCollapsed) {
              setIsSidebarHoverExpanded(false);
            }
          }}
          className={`absolute left-0 top-0 z-30 flex h-full flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar)] transition-all duration-300 lg:relative lg:z-0 ${
            mobileSidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
          } ${sidebarExpanded ? "w-80" : "w-80 lg:w-20"} ${
            sidebarExpanded ? "opacity-100" : "lg:opacity-95"
          }`}
        >
          <div className="flex items-center gap-2 border-b border-[var(--sidebar-border)] p-3">
            <button
              type="button"
              onClick={handleNewChat}
              disabled={creatingConversation}
              className="rounded-xl border border-[var(--accent-soft)] bg-[var(--accent)] px-3 py-2 text-sm font-medium text-[#f8f3e7] transition hover:bg-[#5f412e] disabled:cursor-not-allowed disabled:opacity-70"
            >
              {!sidebarExpanded ? "+" : creatingConversation ? "Creating..." : "New Chat"}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSidebarHoverExpanded(false);
                setIsSidebarCollapsed((value) => !value);
              }}
              className="ml-auto rounded-lg border border-[var(--sidebar-border)] px-2 py-1 text-xs text-[#dae3d8] transition hover:bg-[var(--sidebar-hover)]"
            >
              {sidebarExpanded ? "<" : ">"}
            </button>
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {projects.length === 0 &&
              pinnedConversations.length === 0 &&
              regularConversations.length === 0 &&
              sidebarExpanded && (
              <p className="px-2 py-3 text-sm text-[#d5dacd]">No conversations yet.</p>
            )}

            {sidebarExpanded && (
              <div className="flex items-center justify-between px-2 pb-1 pt-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#b7c1ae]">
                  Projects
                </span>
                <button
                  type="button"
                  onClick={() => handleOpenCreateProjectModal(null)}
                  className="rounded-md border border-[var(--sidebar-border)] px-1.5 py-0.5 text-xs text-[#d8dece] transition hover:bg-[var(--sidebar-hover)]"
                  title="New project"
                >
                  +
                </button>
              </div>
            )}

            {projects.length === 0 && sidebarExpanded && (
              <p className="px-2 pb-2 text-xs text-[#b7c1ae]">No projects yet.</p>
            )}

                        {projects.map((project) => {
              const projectConversations = conversationsByProjectId.get(project.id) ?? [];
              const isCollapsed = collapsedProjectIds[project.id] ?? false;
              const isDropTarget = dragOverProjectId === project.id;
              const isProjectActionsOpen = openProjectActionsProjectId === project.id;

              return (
                <div
                  key={project.id}
                  className="group/project relative rounded-xl border border-transparent"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleProjectCollapse(project.id)}
                    onDragOver={(event) => handleProjectDragOver(event, project.id)}
                    onDrop={(event) => {
                      void handleProjectDrop(event, project.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverProjectId === project.id) {
                        setDragOverProjectId(null);
                      }
                    }}
                    className={`flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm transition ${
                      isDropTarget
                        ? "bg-[#214535] text-[#f0e5cd] ring-1 ring-[var(--accent)]"
                        : "text-[#e7ebdf] hover:bg-[var(--sidebar-hover)]"
                    }`}
                    title={project.name}
                  >
                    <FolderIndicator />
                    {sidebarExpanded && (
                      <>
                        <span className="min-w-0 flex-1 truncate pr-7 font-medium">
                          {project.name}
                        </span>
                        <span className="text-xs text-[#bcc4b1]">
                          {projectConversations.length}
                        </span>
                        <span className="text-xs text-[#bcc4b1]">
                          {isCollapsed ? "+" : "-"}
                        </span>
                      </>
                    )}
                  </button>

                  {sidebarExpanded && (
                    <button
                      type="button"
                      data-project-menu-button
                      data-project-menu-button-id={project.id}
                      onClick={(event) => {
                        event.stopPropagation();
                        const anchorRect = event.currentTarget.getBoundingClientRect();
                        setOpenActionsConversationId(null);
                        setActionsAnchorRect(null);
                        setOpenProjectActionsProjectId((previous) => {
                          const isClosing = previous === project.id;
                          if (isClosing) {
                            setProjectActionsAnchorRect(null);
                            return null;
                          }

                          setProjectActionsAnchorRect(anchorRect);
                          return project.id;
                        });
                      }}
                      className={`absolute right-8 top-2 rounded-md px-1.5 py-1 text-sm font-semibold leading-none transition ${
                        isProjectActionsOpen
                          ? "bg-[var(--surface)] text-[var(--foreground)] opacity-100"
                          : "text-[#d8dece] opacity-0 group-hover/project:opacity-100 hover:bg-[var(--sidebar-hover)]"
                      }`}
                      title="Project actions"
                    >
                      ...
                    </button>
                  )}

                  <ProjectActionsMenu
                    open={isProjectActionsOpen}
                    anchorRect={isProjectActionsOpen ? projectActionsAnchorRect : null}
                    onRename={() => handleStartRenameProject(project)}
                    onDelete={() => handleStartDeleteProject(project)}
                  />

                  {!isCollapsed && (
                    <div className={`mt-1 space-y-1 ${sidebarExpanded ? "pl-2" : ""}`}>
                      {projectConversations.map((conversation) =>
                        renderConversationItem(conversation)
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {sidebarExpanded && pinnedConversations.length > 0 && (
              <div className="px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#b7c1ae]">
                Pinned chats
              </div>
            )}

            {pinnedConversations.map((conversation) => renderConversationItem(conversation))}

            {sidebarExpanded && regularConversations.length > 0 && (
              <div className="px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#b7c1ae]">
                Chats
              </div>
            )}

            {regularConversations.map((conversation) => renderConversationItem(conversation))}
          </div>

          {sidebarExpanded && (
            <div className="space-y-2 border-t border-[var(--sidebar-border)] p-3">
              <Link
                href="/settings"
                onClick={() => setMobileSidebarOpen(false)}
                className="btn-secondary inline-flex w-full items-center justify-center rounded-lg px-3 py-2 text-sm font-medium transition"
              >
                Settings
              </Link>
              <Link
                href="/dashboard"
                onClick={() => setMobileSidebarOpen(false)}
                className="inline-flex w-full items-center justify-center rounded-lg border border-[var(--sidebar-border)] px-3 py-2 text-sm font-medium text-[#e7ebdf] transition hover:bg-[var(--sidebar-hover)]"
              >
                Dashboard
              </Link>
            </div>
          )}
        </aside>

        <div className="relative flex min-w-0 flex-1 flex-col bg-[color:var(--surface)]">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,rgba(255,255,255,0.14)_0%,rgba(255,255,255,0.06)_44%,transparent_82%)] opacity-35" />

          <header className="relative z-10 flex items-center gap-2 border-b border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 sm:px-6 sm:py-3.5">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="rounded-lg border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted)] transition hover:bg-white lg:hidden"
            >
              Menu
            </button>
            <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
              <div className="min-w-0 flex-1 pr-2">
                <h1
                  title={currentConversationTitle}
                  className="break-words text-base font-semibold leading-snug text-[var(--primary)] sm:text-[17px]"
                >
                  {currentConversationTitle}
                </h1>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <button
                    ref={modelSelectorButtonRef}
                    type="button"
                    data-model-selector-button
                    onClick={(event) => {
                      const anchorRect = event.currentTarget.getBoundingClientRect();
                      setIsUserPanelOpen(false);
                      setIsModelSelectorOpen((previous) => {
                        const isOpening = !previous;
                        setModelSelectorAnchorRect(isOpening ? anchorRect : null);
                        return isOpening;
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-full transition hover:opacity-90"
                    title="Select model"
                  >
                    <ModelBadge label={selectedModelOption.badgeLabel} />
                    <span className="text-xs text-[var(--muted)]">
                      {isModelSelectorOpen ? "^" : "v"}
                    </span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsModelSelectorOpen(false);
                    setModelSelectorAnchorRect(null);
                    setIsUserPanelOpen((previous) => !previous);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition hover:text-[var(--primary)]"
                  title="Toggle user panel"
                >
                  <UserPanelIcon />
                </button>
              </div>
            </div>
          </header>

          {isModelSelectorOpen &&
            modelSelectorMenuPosition &&
            typeof window !== "undefined" &&
            createPortal(
              <div
                ref={modelSelectorMenuRef}
                data-model-selector-menu
                onMouseDown={(event) => event.stopPropagation()}
                className="fixed z-[10060] w-36 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[var(--shadow-card)]"
                style={{
                  top: modelSelectorMenuPosition.top,
                  left: modelSelectorMenuPosition.left,
                }}
              >
                {CHAT_MODEL_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setSelectedModel(option.id);
                      setIsModelSelectorOpen(false);
                      setModelSelectorAnchorRect(null);
                    }}
                    onClick={(event) => {
                      event.preventDefault();
                      setSelectedModel(option.id);
                      setIsModelSelectorOpen(false);
                      setModelSelectorAnchorRect(null);
                    }}
                    className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition ${
                      selectedModel === option.id
                        ? "bg-[var(--surface-soft)] text-[var(--primary)]"
                        : "text-[var(--foreground)] hover:bg-[var(--surface-soft)]"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>,
              document.body
            )}

          <div className="relative z-10 flex-1 overflow-y-auto px-4 py-4 sm:px-8">
            <div className="mx-auto w-full max-w-[1080px] space-y-0">
              {!currentConversationId && (
                <p className="text-sm text-[var(--muted)]">
                  Select a conversation or create a new one.
                </p>
              )}

              {currentConversationId && messages.length === 0 && (
                <p className="text-sm text-[var(--muted)]">Start by sending your first message.</p>
              )}

              {messages.map((message, index) => {
                const previousMessage = index > 0 ? messages[index - 1] : null;
                const isGroupedWithPrevious =
                  previousMessage?.role === message.role;
                const imageAttachments = [
                  ...((message.attachments ?? []).filter(
                    (attachment) => attachment.type === "image"
                  ) as MessageAttachment[]),
                ];

                if (
                  imageAttachments.length === 0 &&
                  message.type === "image" &&
                  message.file_url
                ) {
                  imageAttachments.push({
                    type: "image",
                    url: message.file_url,
                  });
                }

                const hasVisibleText =
                  typeof message.content === "string" &&
                  message.content.trim().length > 0 &&
                  !message.content.trim().startsWith("[Image]");
                const assistantIsStreaming =
                  message.role === "assistant" && message.status === "loading";

                return (
                  <div
                    key={message.id}
                    className={`flex ${message.role === "user" ? "justify-end" : "justify-start"} ${
                      index === 0 ? "" : isGroupedWithPrevious ? "mt-2.5" : "mt-6"
                    }`}
                    style={{ animation: "chatMessageIn 200ms ease-out" }}
                  >
                    <div
                      className={`max-w-[94%] rounded-[1.35rem] transition-[box-shadow,filter,transform] duration-200 hover:brightness-[1.01] sm:max-w-[86%] lg:max-w-[74%] ${
                        message.role === "user"
                          ? "bg-[var(--primary)] text-[#f7f2e5] shadow-[0_8px_18px_rgba(27,68,47,0.20)] hover:shadow-[0_11px_22px_rgba(27,68,47,0.24)]"
                          : "border border-[var(--border)]/95 bg-[var(--surface-soft)] text-[var(--foreground)] shadow-[0_10px_24px_rgba(17,35,28,0.09)] hover:shadow-[0_12px_28px_rgba(17,35,28,0.12)]"
                      }`}
                    >
                      <div className="space-y-2.5 px-4 py-4">
                        {imageAttachments.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {imageAttachments.map((attachment, index) => (
                              <button
                                key={`${message.id}-image-${index}`}
                                type="button"
                                onClick={() => {
                                  setPreviewImageUrl(attachment.url);
                                  setPreviewImageName(
                                    typeof message.content === "string" &&
                                      message.content.trim().length > 0
                                      ? message.content
                                      : "Image"
                                  );
                                }}
                                className="overflow-hidden rounded-xl border border-[var(--border)]/60 bg-black/10"
                                title="Open image preview"
                              >
                                <Image
                                  src={attachment.url}
                                  alt={message.content ?? "Uploaded image"}
                                  unoptimized
                                  width={320}
                                  height={240}
                                  className="h-auto max-h-[260px] w-auto max-w-[320px] object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                        {hasVisibleText && (
                          <p
                            className={`max-w-[68ch] whitespace-pre-wrap ${
                              message.role === "assistant"
                                ? "text-[15px] leading-[1.78]"
                                : "text-[14px] leading-[1.65]"
                            }`}
                          >
                            {message.content}
                          </p>
                        )}
                        {assistantIsStreaming && (
                          <div className={hasVisibleText ? "pt-1" : ""}>
                            <AssistantLoader />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              <div ref={bottomRef} />
            </div>
          </div>

          <div className="sticky bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface-soft)] px-4 py-5 shadow-[0_-10px_24px_rgba(17,35,28,0.07)] backdrop-blur-sm sm:px-8">
            <div className="mx-auto w-full max-w-[1080px]">
              {error && (
                <p className="alert-error mb-3 rounded-xl px-3 py-2 text-sm">{error}</p>
              )}

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={IMAGE_FILE_INPUT_ACCEPT}
                onChange={handleImagePickerChange}
                className="hidden"
              />

              {pendingImageAttachments.length > 0 && (
                <div className="mb-3 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
                  <div className="flex min-w-max items-center gap-2">
                    {pendingImageAttachments.map((attachment) => (
                      <div
                        key={attachment.id}
                        className="group relative overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-soft)]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewImageUrl(attachment.previewUrl);
                            setPreviewImageName(attachment.file.name);
                          }}
                          className="block"
                          title={attachment.file.name}
                        >
                          <Image
                            src={attachment.previewUrl}
                            alt={attachment.file.name}
                            unoptimized
                            width={76}
                            height={76}
                            className="h-[76px] w-[76px] object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemovePendingImage(attachment.id)}
                          className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-[11px] font-semibold text-white opacity-90 transition hover:bg-black"
                          title="Remove image"
                          aria-label="Remove image"
                        >
                          X
                        </button>
                        <div className="absolute bottom-0 left-0 right-0 truncate bg-black/50 px-1.5 py-1 text-[10px] text-white">
                          {formatFileSize(attachment.file.size)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <form
                onSubmit={handleSubmit}
                className="flex gap-3 rounded-2xl border border-[var(--border)]/90 bg-[var(--surface)]/95 p-2 shadow-[0_10px_26px_rgba(17,35,28,0.08)]"
              >
                {voiceInputState === "recording" || voiceInputState === "processing" ? (
                  <div className="flex w-full items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 shadow-[0_8px_20px_rgba(17,35,28,0.06)]">
                    <div className="inline-flex items-center gap-2 text-sm font-medium text-[var(--danger-text)]">
                      <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--danger-text)]" />
                      {formatRecordingTimer(recordingSeconds)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <RecorderWaveform animated={voiceInputState === "recording"} />
                    </div>

                    {voiceInputState === "recording" ? (
                      <>
                        <button
                          type="button"
                          onClick={handleCancelVoiceInput}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] text-sm font-semibold text-[var(--muted)] transition hover:text-[var(--primary)]"
                          title="Cancel recording"
                          aria-label="Cancel recording"
                        >
                          X
                        </button>
                        <button
                          type="button"
                          onClick={handleStopVoiceRecording}
                          className="inline-flex h-10 items-center justify-center rounded-xl border border-red-300 bg-red-50 px-4 text-xs font-semibold text-red-600 transition hover:opacity-90"
                          title="Stop and transcribe"
                          aria-label="Stop and transcribe"
                        >
                          Stop
                        </button>
                      </>
                    ) : (
                      <span className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--border)] border-t-[var(--primary)]" />
                    )}
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleOpenImagePicker}
                      disabled={loading || creatingConversation}
                      aria-label="Upload image"
                      title="Upload image"
                      className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--muted)] transition hover:text-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      +
                    </button>
                    <input
                      type="text"
                      value={input}
                      onChange={(event) => setInput(event.target.value)}
                      placeholder="Type your message..."
                      className="input-base flex-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[15px] leading-6 shadow-[0_6px_16px_rgba(17,35,28,0.05)] transition focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void handleStartVoiceRecording();
                      }}
                      disabled={loading || creatingConversation}
                      aria-label="Start voice recording"
                      title="Start voice recording"
                      className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--muted)] transition hover:text-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <MicIcon />
                    </button>
                    <button
                      type="submit"
                      disabled={
                        loading ||
                        creatingConversation ||
                        (input.trim().length === 0 &&
                          pendingImageAttachments.length === 0) ||
                        voiceInputState !== "idle"
                      }
                      className="btn-primary h-12 min-w-[102px] rounded-2xl px-6 py-3 text-sm font-semibold shadow-[0_11px_26px_rgba(27,68,47,0.28)] transition disabled:cursor-not-allowed disabled:opacity-70"
                    >
                      {loading ? "Sending..." : "Send"}
                    </button>
                  </>
                )}
              </form>
            </div>
          </div>
        </div>

        <aside
          className={`absolute inset-y-0 right-0 z-40 flex w-80 max-w-[92vw] flex-col border-l border-[var(--border)] bg-[var(--surface-soft)] shadow-[var(--shadow-card)] transition-transform duration-300 ${
            isUserPanelOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between border-b border-[var(--border)] p-4">
            <div>
              <p className="text-sm font-semibold text-[var(--primary)]">User Panel</p>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Account and quick settings
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsUserPanelOpen(false)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] text-xs text-[var(--muted)] transition hover:bg-[var(--surface)]"
              title="Close panel"
            >
              X
            </button>
          </div>

          <div className="space-y-3 overflow-y-auto p-4">
            <article className="app-card rounded-xl p-4">
              <p className="text-xs uppercase tracking-[0.14em] text-[var(--muted)]">Email</p>
              <p className="mt-1 truncate text-sm font-semibold text-[var(--primary)]">
                {userEmail ?? "-"}
              </p>
            </article>

            <article className="app-card rounded-xl p-4">
              <p className="text-xs uppercase tracking-[0.14em] text-[var(--muted)]">Credits</p>
              <p className="mt-1 text-2xl font-semibold text-[var(--primary)]">{credits ?? 0}</p>
            </article>

            <article className="app-card rounded-xl p-4">
              <p className="text-xs uppercase tracking-[0.14em] text-[var(--muted)]">Plan</p>
              <p className="mt-1 text-sm font-semibold text-[var(--primary)]">
                {subscriptionName ?? "-"}
              </p>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Status: {subscriptionStatus ?? "-"}
              </p>
            </article>

            <article className="app-card rounded-xl p-4">
              <p className="text-xs uppercase tracking-[0.14em] text-[var(--muted)]">
                Quick Settings
              </p>
              <div className="mt-3 space-y-2 text-sm text-[var(--foreground)]">
                <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                  Context memory:{" "}
                  <span className="font-medium">
                    {contextMemoryEnabled === null
                      ? "-"
                      : contextMemoryEnabled
                        ? "On"
                        : "Off"}
                  </span>
                </p>
                <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                  Auto-title generation:{" "}
                  <span className="font-medium">
                    {autoTitleEnabled === null
                      ? "-"
                      : autoTitleEnabled
                        ? "On"
                        : "Off"}
                  </span>
                </p>
              </div>
            </article>

            <Link
              href="/dashboard"
              onClick={() => setIsUserPanelOpen(false)}
              className="btn-primary inline-flex w-full justify-center rounded-lg px-3 py-2 text-sm font-medium transition"
            >
              Back to Dashboard
            </Link>
            <Link
              href="/settings"
              onClick={() => setIsUserPanelOpen(false)}
              className="btn-secondary inline-flex w-full justify-center rounded-lg px-3 py-2 text-sm font-medium transition"
            >
              Settings
            </Link>
          </div>
        </aside>
      </section>

      <style jsx global>{`
        @keyframes chatMessageIn {
          from {
            opacity: 0;
            transform: translateY(3px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes chatTypingDot {
          0%,
          100% {
            opacity: 0.35;
            transform: translateY(0);
          }
          50% {
            opacity: 1;
            transform: translateY(-2px);
          }
        }
      `}</style>

      {previewImageUrl && (
        <div
          className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/70 p-4"
          onClick={() => {
            setPreviewImageUrl(null);
            setPreviewImageName("");
          }}
        >
          <div
            className="w-full max-w-4xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-card)]"
            onClick={(event) => event.stopPropagation()}
          >
            <Image
              src={previewImageUrl}
              alt={previewImageName || "Image preview"}
              unoptimized
              width={1600}
              height={1000}
              className="max-h-[75vh] w-full rounded-xl object-contain"
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="truncate text-sm text-[var(--foreground)]">
                {previewImageName}
              </p>
              <button
                type="button"
                onClick={() => {
                  setPreviewImageUrl(null);
                  setPreviewImageName("");
                }}
                className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <DeleteConversationModal
        conversation={conversationToDelete}
        deleting={deletingConversation}
        onCancel={() => {
          if (!deletingConversation) {
            setConversationToDelete(null);
          }
        }}
        onConfirm={handleConfirmDeleteConversation}
      />

      <CreateProjectModal
        open={isCreateProjectModalOpen}
        loading={creatingProject}
        value={newProjectName}
        onChange={setNewProjectName}
        onCancel={handleCloseCreateProjectModal}
        onConfirm={handleConfirmCreateProject}
      />

      <RenameProjectModal
        project={projectToRename}
        loading={renamingProject}
        value={projectRenameValue}
        onChange={setProjectRenameValue}
        onCancel={() => {
          if (!renamingProject) {
            setProjectToRename(null);
            setProjectRenameValue("");
          }
        }}
        onConfirm={handleConfirmRenameProject}
      />

      <DeleteProjectModal
        project={projectToDelete}
        deleting={deletingProject}
        onCancel={() => {
          if (!deletingProject) {
            setProjectToDelete(null);
          }
        }}
        onConfirm={handleConfirmDeleteProject}
      />
    </main>
  );
}


