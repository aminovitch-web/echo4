"use client";

import {
  ClipboardEvent,
  ChangeEvent,
  DragEvent,
  FormEvent,
  KeyboardEvent,
  TouchEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { supabase } from "@/lib/supabase";
import CreditPacksChooser from "@/components/credit-packs-chooser";
import PricingSection from "@/components/pricing-section";

export const dynamic = "force-dynamic";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string | null;
  type: "text" | "image" | "audio";
  file_url: string | null;
  created_at?: string | null;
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
  conversation_type: "chat" | "arena";
  is_pinned: boolean | null;
  pinned_at: string | null;
  project_id: string | null;
  is_archived: boolean | null;
  archived_at: string | null;
};

type Project = {
  id: string;
  name: string;
  created_at: string | null;
};

type ProfileRow = {
  credits: number | null;
  default_language: string | null;
  context_memory: boolean | null;
  custom_instructions: string | null;
  custom_instructions_enabled: boolean | null;
};

type SubscriptionPlanRow = {
  display_name: string | null;
  monthly_credits: number | null;
  price_cents: number | null;
  currency: string | null;
};

type SubscriptionRow = {
  plan_id: string | null;
  status: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  subscription_plans: SubscriptionPlanRow | SubscriptionPlanRow[] | null;
};

type ChatModelId = "gpt-4o-mini" | "gpt-4o" | "gpt-4.1";

type ChatTheme = "dark" | "light";
type SettingsTabId = "general" | "ai_behavior" | "memory" | "conversations" | "account";

type SettingsTabOption = {
  id: SettingsTabId;
  label: string;
};

type VoiceInputState = "idle" | "recording" | "processing";

type PendingImageAttachment = {
  id: string;
  file: File;
  previewUrl: string;
};

type MobileSwipeGesture = {
  startX: number;
  startY: number;
  startedAt: number;
  viewportWidth: number;
  mode: "open" | "close";
  intentLocked: boolean;
  horizontalIntent: boolean;
};

type ChatStreamEvent =
  | {
      type: "meta" | "done";
      conversation_id?: string;
      credits_remaining?: number;
      model?: string;
      assistant_message_id?: string;
      edited_message_id?: string;
      removed_message_count?: number;
      telemetry?: {
        request_tokens?: number;
        response_tokens?: number;
        total_tokens?: number;
        request_cost_usd?: number;
        response_cost_usd?: number;
        total_cost_usd?: number;
      };
      projection?: {
        projected_messages?: number;
        projected_total_tokens?: number;
        projected_total_cost_usd?: number;
      };
    }
  | {
      type: "delta";
      text?: string;
      assistant_message_id?: string;
    }
  | {
      type: "error";
      error?: string;
      assistant_message_id?: string;
    };

type ChatAccessResponse = {
  allowed?: boolean;
  reason?: string;
  credits_remaining?: number;
  enforced_model?: string | null;
  allowed_models?: string[] | null;
  trial_messages_limit?: number;
  trial_messages_used?: number;
  trial_messages_remaining?: number;
  active_plan?: {
    id?: string;
    display_name?: string | null;
    status?: string | null;
    current_period_start?: string | null;
    current_period_end?: string | null;
    monthly_credits?: number | null;
    price_cents?: number | null;
    currency?: string | null;
  } | null;
  paywall?: boolean;
  error?: string;
  is_super_admin?: boolean;
};

type SuperAdminTokenTelemetry = {
  requestTokens: number;
  responseTokens: number;
  totalTokens: number;
  requestCostUsd: number;
  responseCostUsd: number;
  totalCostUsd: number;
  projectedMessages: number;
  projectedTotalTokens: number;
  projectedTotalCostUsd: number;
  capturedAt: string;
  model: string;
};

type StripeSubscriptionStateResponse = {
  subscription?: {
    stripe_subscription_id?: string | null;
    status?: string | null;
    cancel_at_period_end?: boolean;
    can_resume?: boolean;
    current_period_start?: string | null;
    current_period_end?: string | null;
  } | null;
  error?: string;
};

type BillingInvoice = {
  id: string;
  provider_invoice_id: string | null;
  amount_due_cents: number | null;
  amount_paid_cents: number | null;
  currency: string | null;
  status: string | null;
  period_start: string | null;
  period_end: string | null;
  hosted_invoice_url: string | null;
  invoice_pdf_url: string | null;
  created_at: string | null;
};

type BillingInvoicesResponse = {
  invoices?: BillingInvoice[];
  error?: string;
};

type CreditLedgerEntry = {
  id: number | null;
  operation: string | null;
  reason: string | null;
  source: string | null;
  credits_delta: number | null;
  balance_before: number | null;
  balance_after: number | null;
  stripe_event_id: string | null;
  stripe_reference: string | null;
  metadata: Record<string, unknown>;
  created_at: string | null;
};

type CreditLedgerResponse = {
  entries?: CreditLedgerEntry[];
  error?: string;
};

type AdminRoleResponse = {
  role?: string | null;
  is_admin?: boolean;
  is_super_admin?: boolean;
  error?: string;
};

type PendingQueryAction = {
  checkoutSuccess: boolean;
  creditsSuccess: boolean;
  openSubscriptions: boolean;
  openSettingsAccount: boolean;
};

type MemoryProfileResponse = {
  profile_text?: string;
  profile_updated_at?: string | null;
  source_message_count?: number;
  error?: string;
};

type AccountSessionEntry = {
  id: string;
  created_at: string | null;
  updated_at: string | null;
  refreshed_at: string | null;
  not_after: string | null;
  ip: string | null;
  user_agent: string | null;
  factor_id: string | null;
  is_current: boolean;
  is_active: boolean;
  last_seen_at: string | null;
  device_label: string;
};

type AccountSessionsResponse = {
  available?: boolean;
  current_session_id?: string | null;
  sessions?: AccountSessionEntry[];
  error?: string;
};

type RevokeAccountSessionsResponse = {
  ok?: boolean;
  session_version?: number;
  auth_table_invalidation_skipped?: boolean;
  error?: string;
};

type UsageAnalyticsPreset = "7d" | "30d" | "90d" | "365d" | "custom";

type UsageAnalyticsChartMode = "line" | "bar";
type UsageAnalyticsViewMode = "credits" | "mixed";

type UsageAnalyticsPoint = {
  date: string;
  credits_consumed: number;
  requests: number;
  tokens: number;
};

type UsageAnalyticsKpis = {
  credits_consumed_total: number;
  credits_consumed_7d: number;
  credits_consumed_30d: number;
  trend_7d_percent: number;
  trend_30d_percent: number;
  average_daily_credits: number;
  requests_total: number;
  tokens_total: number;
  avg_tokens_per_request: number;
  avg_credits_per_request: number;
};

type UsageAnalyticsMonthToDate = {
  from: string;
  to: string;
  days_elapsed: number;
  total_days: number;
  credits_consumed: number;
  projected_credits: number;
};

type UsageAnalyticsResponse = {
  range?: {
    preset?: string;
    from?: string;
    to?: string;
    days?: number;
  };
  kpis?: UsageAnalyticsKpis;
  month_to_date?: UsageAnalyticsMonthToDate;
  plan_limit_credits?: number | null;
  series?: UsageAnalyticsPoint[];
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
  if (!conversation || typeof window === "undefined") {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-[10090] flex items-center justify-center bg-black/40 p-4">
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
    </div>,
    document.body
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
  if (!project || typeof window === "undefined") {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-[10090] flex items-center justify-center bg-black/40 p-4">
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
    </div>,
    document.body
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

function ChatIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4" fill="none">
      <path
        d="M4 4.5h8.5a3 3 0 0 1 3 3V9a3 3 0 0 1-3 3H8.8L5 15.8V12A3 3 0 0 1 4 9.8V4.5Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
      <path d="M8 7h4.5M8 9.5h3.2" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
    </svg>
  );
}

function SidebarToggleIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4" fill="none">
      <rect
        x="3"
        y="4"
        width="14"
        height="12"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <rect
        x="4.7"
        y="5.7"
        width="4.3"
        height="8.6"
        rx="1.3"
        fill="currentColor"
        opacity={collapsed ? 0.35 : 0.85}
      />
      <rect
        x="11"
        y="5.7"
        width="4.3"
        height="8.6"
        rx="1.3"
        fill="currentColor"
        opacity={collapsed ? 0.85 : 0.35}
      />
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

function PencilIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-3.5 w-3.5" fill="none">
      <path
        d="m13.9 3.1 3 3L7.6 15.4l-3.5.6.6-3.5 9.2-9.4Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.4"
      />
      <path d="m11.5 5.5 3 3" stroke="currentColor" strokeLinecap="round" strokeWidth="1.4" />
    </svg>
  );
}

function CopyConversationIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-3.5 w-3.5" fill="none">
      <rect
        x="4.2"
        y="3.8"
        width="9.6"
        height="12.2"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M8.4 2.6h5a2 2 0 0 1 2 2v9.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.4"
      />
      <path d="M6.7 7.3h4.8M6.7 10h4.8" stroke="currentColor" strokeLinecap="round" strokeWidth="1.3" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4" fill="none">
      <path
        d="M13.9 13.5a6 6 0 1 1-4.1-10.9 5 5 0 1 0 4.1 10.9Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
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
  theme: ChatTheme;
  open: boolean;
  anchorRect: DOMRect | null;
  pinned: boolean;
  archiving: boolean;
  projectId: string | null;
  projects: Project[];
  moving: boolean;
  canMoveToProject: boolean;
  onRename: () => void;
  onTogglePin: () => void;
  onArchive: () => void;
  onCreateProject: () => void;
  onMoveToProject: (projectId: string | null) => void;
  onDelete: () => void;
};

function ConversationActionsMenu({
  theme,
  open,
  anchorRect,
  pinned,
  archiving,
  projectId,
  projects,
  moving,
  canMoveToProject,
  onRename,
  onTogglePin,
  onArchive,
  onCreateProject,
  onMoveToProject,
  onDelete,
}: ConversationActionsMenuProps) {
  const [moveSubmenuOpen, setMoveSubmenuOpen] = useState(false);

  if (!open || !anchorRect || typeof window === "undefined") {
    return null;
  }

  const handleDeleteAction = (event?: { stopPropagation?: () => void; preventDefault?: () => void }) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    onDelete();
  };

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

  const menuContainerClass =
    theme === "light"
      ? "border-slate-300 bg-white text-slate-900 shadow-[0_16px_34px_rgba(15,23,42,0.18)]"
      : "border-slate-700/90 bg-slate-950/95 text-slate-100 shadow-[0_16px_34px_rgba(2,6,23,0.62)]";
  const menuItemClass =
    theme === "light"
      ? "text-slate-800 hover:bg-slate-100"
      : "text-slate-100 hover:bg-slate-800/80";
  const menuMutedClass =
    theme === "light"
      ? "cursor-not-allowed text-slate-400 opacity-70"
      : "cursor-not-allowed text-slate-500 opacity-70";
  const menuDangerClass =
    theme === "light"
      ? "text-rose-700 hover:bg-rose-50"
      : "text-rose-300 hover:bg-rose-500/15";
  const activeMoveClass =
    theme === "light"
      ? "bg-slate-100 text-emerald-700"
      : "bg-slate-800/80 text-emerald-200";

  return createPortal(
    <div
      data-conversation-menu
      data-swipe-ignore="true"
      onMouseDown={(event) => {
        event.stopPropagation();
      }}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
      onTouchStart={(event) => {
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
      }}
      className={`fixed z-[10000] w-40 rounded-xl border p-1 ${menuContainerClass}`}
      style={{ top: menuTop, left: menuLeft }}
    >
      <button
        type="button"
        onClick={onRename}
        className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition ${menuItemClass}`}
      >
        Rename
      </button>
      <button
        type="button"
        onClick={onTogglePin}
        className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition ${menuItemClass}`}
      >
        {pinned ? "Unpin" : "Pin"}
      </button>
      <button
        type="button"
        onClick={onArchive}
        disabled={archiving}
        className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition disabled:opacity-60 ${menuItemClass}`}
      >
        {archiving ? "Archiving..." : "Archive"}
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
              ? menuItemClass
              : menuMutedClass
          }`}
        >
          <span>Move to project</span>
          <span className={`text-xs ${theme === "light" ? "text-slate-500" : "text-slate-400"}`}>{" > "}</span>
        </button>
        <div
          className={`absolute top-0 z-[10001] w-52 rounded-xl border p-1 ${menuContainerClass} ${
            openSubmenuOnLeft ? "right-full mr-1" : "left-full ml-0"
          } ${
            moveSubmenuOpen && canMoveToProject ? "block" : "hidden"
          }`}
        >
          <button
            type="button"
            onClick={onCreateProject}
            disabled={moving}
            className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition disabled:opacity-60 ${menuItemClass}`}
          >
            New project
          </button>
          {projectId !== null && (
            <button
              type="button"
              onClick={() => onMoveToProject(null)}
              disabled={moving}
              className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition disabled:opacity-60 ${
                projectId === null ? activeMoveClass : menuItemClass
              }`}
            >
              No project
            </button>
          )}
          {projects.map((project) => (
            <button
              key={project.id}
              type="button"
              onClick={() => onMoveToProject(project.id)}
              disabled={moving}
              className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition disabled:opacity-60 ${
                projectId === project.id
                  ? activeMoveClass
                  : menuItemClass
              }`}
            >
              <span className="truncate">{project.name}</span>
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        onClick={handleDeleteAction}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            handleDeleteAction(event);
          }
        }}
        className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition ${menuDangerClass}`}
      >
        Delete
      </button>
    </div>,
    document.body
  );
}

type ProjectActionsMenuProps = {
  theme: ChatTheme;
  open: boolean;
  anchorRect: DOMRect | null;
  onRename: () => void;
  onDelete: () => void;
};

function ProjectActionsMenu({
  theme,
  open,
  anchorRect,
  onRename,
  onDelete,
}: ProjectActionsMenuProps) {
  if (!open || !anchorRect || typeof window === "undefined") {
    return null;
  }

  const handleDeleteAction = (event?: { stopPropagation?: () => void }) => {
    event?.stopPropagation?.();
    onDelete();
  };

  const MENU_WIDTH = 160;
  const VIEWPORT_PADDING = 8;
  let menuLeft = anchorRect.right - MENU_WIDTH;
  menuLeft = Math.max(VIEWPORT_PADDING, menuLeft);
  menuLeft = Math.min(menuLeft, window.innerWidth - MENU_WIDTH - VIEWPORT_PADDING);

  let menuTop = anchorRect.bottom + 6;
  menuTop = Math.max(VIEWPORT_PADDING, menuTop);
  menuTop = Math.min(menuTop, window.innerHeight - VIEWPORT_PADDING);

  const menuContainerClass =
    theme === "light"
      ? "border-slate-300 bg-white text-slate-900 shadow-[0_16px_34px_rgba(15,23,42,0.18)]"
      : "border-slate-700/90 bg-slate-950/95 text-slate-100 shadow-[0_16px_34px_rgba(2,6,23,0.62)]";
  const menuItemClass =
    theme === "light"
      ? "text-slate-800 hover:bg-slate-100"
      : "text-slate-100 hover:bg-slate-800/80";
  const menuDangerClass =
    theme === "light"
      ? "text-rose-700 hover:bg-rose-50"
      : "text-rose-300 hover:bg-rose-500/15";

  return createPortal(
    <div
      data-project-menu
      data-swipe-ignore="true"
      onMouseDown={(event) => {
        event.stopPropagation();
      }}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
      onTouchStart={(event) => {
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
      }}
      className={`fixed z-[10000] w-40 rounded-xl border p-1 ${menuContainerClass}`}
      style={{ top: menuTop, left: menuLeft }}
    >
      <button
        type="button"
        onClick={onRename}
        className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition ${menuItemClass}`}
      >
        Rename
      </button>
      <button
        type="button"
        onPointerUp={handleDeleteAction}
        onTouchEnd={handleDeleteAction}
        onClick={handleDeleteAction}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            handleDeleteAction(event);
          }
        }}
        className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition ${menuDangerClass}`}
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

const DEFAULT_CHAT_MODEL: ChatModelId = "gpt-4o-mini";
const CHAT_THEME_STORAGE_KEY = "echo4.chat.theme";
const LAST_CHAT_CONVERSATION_STORAGE_KEY = "echo4_last_chat_conversation_id";
const CHAT_MODEL_ID_SET = new Set<ChatModelId>(["gpt-4o-mini", "gpt-4o", "gpt-4.1"]);
const MAX_PINNED_CONVERSATIONS = 10;
const VOICE_RECORDER_PREFERRED_MIME = "audio/webm;codecs=opus";
const VOICE_RECORDER_FALLBACK_MIME = "audio/webm";
const VOICE_MIN_RECORDING_MS = 700;
const CHAT_IMAGE_BUCKET = process.env.NEXT_PUBLIC_CHAT_IMAGE_BUCKET ?? "chat-images";
const MAX_PENDING_IMAGES = 10;
const MAX_CHAT_IMAGE_BYTES = 10 * 1024 * 1024;
const CHAT_MESSAGE_CHAR_LIMIT = 15_000;
const IMAGE_ATTACHMENT_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);
const IMAGE_FILE_INPUT_ACCEPT = "image/png,image/jpeg,image/webp";
const LANGUAGE_OPTIONS = ["English", "French", "Spanish", "German", "Arabic"];
const ACTIVE_SUBSCRIPTION_STATUSES = new Set(["active", "trialing", "past_due"]);
const CUSTOM_INSTRUCTIONS_MAX_CHARS = 4_000;
const MEMORY_PROFILE_TEXT_MAX_CHARS = 1_800;
const MOBILE_SIDEBAR_BREAKPOINT = 1024;
const MOBILE_SWIPE_SAFE_EDGE_PX = 12;
const MOBILE_SWIPE_OPEN_ZONE_PX = 80;
const MOBILE_SWIPE_OPEN_PX = 52;
const MOBILE_SWIPE_CLOSE_PX = 44;
const MOBILE_SWIPE_MAX_DURATION_MS = 850;
const MOBILE_SIDEBAR_MAX_WIDTH_PX = 320;
const MOBILE_SIDEBAR_MARGIN_PX = 8;
const SETTINGS_TAB_OPTIONS: SettingsTabOption[] = [
  { id: "general", label: "General" },
  { id: "ai_behavior", label: "AI Behavior" },
  { id: "memory", label: "Memory" },
  { id: "conversations", label: "Conversations" },
  { id: "account", label: "Account" },
];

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

const normalizeConversation = (row: Partial<Conversation>): Conversation => ({
  id: typeof row.id === "string" ? row.id : "",
  title:
    typeof row.title === "string" && row.title.trim().length > 0
      ? row.title
      : "New chat",
  updated_at:
    typeof row.updated_at === "string" && row.updated_at.trim().length > 0
      ? row.updated_at
      : new Date().toISOString(),
  conversation_type: row.conversation_type === "arena" ? "arena" : "chat",
  is_pinned: Boolean(row.is_pinned),
  pinned_at: typeof row.pinned_at === "string" ? row.pinned_at : null,
  project_id: typeof row.project_id === "string" ? row.project_id : null,
  is_archived: Boolean(row.is_archived),
  archived_at: typeof row.archived_at === "string" ? row.archived_at : null,
});

const sortProjects = (items: Project[]) =>
  [...items].sort(
    (left, right) => parseTimestamp(left.created_at) - parseTimestamp(right.created_at)
  );

const isChatModelId = (value: string): value is ChatModelId =>
  CHAT_MODEL_ID_SET.has(value as ChatModelId);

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

const formatMessageTimestamp = (value: string | null | undefined) => {
  if (!value) {
    return "";
  }

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) {
    return "";
  }

  return parsedDate.toLocaleString();
};

const formatConversationExportTimestamp = (value: string | null | undefined) => {
  const parsedDate = value ? new Date(value) : new Date();
  if (Number.isNaN(parsedDate.getTime())) {
    return "";
  }

  const year = parsedDate.getFullYear();
  const month = String(parsedDate.getMonth() + 1).padStart(2, "0");
  const day = String(parsedDate.getDate()).padStart(2, "0");
  const hours = String(parsedDate.getHours()).padStart(2, "0");
  const minutes = String(parsedDate.getMinutes()).padStart(2, "0");
  const seconds = String(parsedDate.getSeconds()).padStart(2, "0");

  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
};

const formatPlanPrice = (
  priceCents: number | null | undefined,
  currency: string | null | undefined
) => {
  if (typeof priceCents !== "number" || Number.isNaN(priceCents)) {
    return "-";
  }

  const normalizedCurrency = (currency || "eur").toLowerCase();
  const amount = (priceCents / 100).toFixed(2);

  if (normalizedCurrency === "eur") {
    return `EUR ${amount}`;
  }

  return `${normalizedCurrency.toUpperCase()} ${amount}`;
};

const formatUsageChartDay = (value: string) => {
  const parsedDate = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsedDate.getTime())) {
    return value;
  }

  return parsedDate.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
};

const formatUsageTrend = (percent: number | null | undefined) => {
  if (typeof percent !== "number" || Number.isNaN(percent)) {
    return "0.00%";
  }
  const prefix = percent > 0 ? "+" : "";
  return `${prefix}${percent.toFixed(2)}%`;
};

const getUsageTrendClass = (percent: number | null | undefined) => {
  if (typeof percent !== "number" || Number.isNaN(percent) || percent === 0) {
    return "text-slate-200";
  }
  return percent > 0 ? "text-emerald-200" : "text-red-200";
};

const formatUsageInteger = (value: number | null | undefined) =>
  new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 0,
  }).format(typeof value === "number" && Number.isFinite(value) ? value : 0);

const formatUsageDecimal = (value: number | null | undefined, fractionDigits = 2) => {
  const safeValue = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return safeValue.toFixed(fractionDigits);
};

const getDefaultCustomUsageFrom = () => {
  const now = new Date();
  now.setDate(now.getDate() - 29);
  return now.toISOString().slice(0, 10);
};

const getDefaultCustomUsageTo = () => new Date().toISOString().slice(0, 10);

const sanitizeFileName = (name: string) =>
  name.replace(/[^a-zA-Z0-9.\-_]/g, "-").replace(/-+/g, "-");

const isMissingRelationError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (
    maybeError.code === "42P01" ||
    maybeError.code === "PGRST205" ||
    maybeError.code === "42703"
  ) {
    return true;
  }

  const errorText = [
    maybeError.message ?? "",
    maybeError.details ?? "",
    maybeError.hint ?? "",
  ]
    .join(" ")
    .toLowerCase();

  return (
    (errorText.includes("relation") && errorText.includes("does not exist")) ||
    (errorText.includes("could not find the table") &&
      errorText.includes("schema cache")) ||
    (errorText.includes("column") && errorText.includes("does not exist"))
  );
};

const parseMemoryProfilePayload = (payload: MemoryProfileResponse | null) => {
  const text =
    typeof payload?.profile_text === "string"
      ? payload.profile_text.slice(0, MEMORY_PROFILE_TEXT_MAX_CHARS)
      : "";

  const updatedAt =
    typeof payload?.profile_updated_at === "string" ? payload.profile_updated_at : null;

  return {
    text,
    updatedAt,
  };
};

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

const toFinitePositiveNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;

const parseSuperAdminTelemetryFromEvent = (
  event: ChatStreamEvent,
  fallbackModel: string
): SuperAdminTokenTelemetry | null => {
  if (!("telemetry" in event) || !event.telemetry || typeof event.telemetry !== "object") {
    return null;
  }

  const telemetry = event.telemetry;
  const projection =
    "projection" in event && event.projection && typeof event.projection === "object"
      ? event.projection
      : null;

  const requestTokens = Math.floor(toFinitePositiveNumber(telemetry.request_tokens));
  const responseTokens = Math.floor(toFinitePositiveNumber(telemetry.response_tokens));
  const totalTokensRaw = Math.floor(toFinitePositiveNumber(telemetry.total_tokens));
  const totalTokens = Math.max(totalTokensRaw, requestTokens + responseTokens);
  const requestCostUsd = Number(toFinitePositiveNumber(telemetry.request_cost_usd).toFixed(6));
  const responseCostUsd = Number(toFinitePositiveNumber(telemetry.response_cost_usd).toFixed(6));
  const totalCostUsd = Number(
    Math.max(
      toFinitePositiveNumber(telemetry.total_cost_usd),
      requestCostUsd + responseCostUsd
    ).toFixed(6)
  );
  const projectedMessages = Math.max(
    1,
    Math.floor(toFinitePositiveNumber(projection?.projected_messages)) || 30
  );
  const projectedTotalTokens = Math.max(
    0,
    Math.floor(toFinitePositiveNumber(projection?.projected_total_tokens)) ||
      totalTokens * projectedMessages
  );
  const projectedTotalCostUsd = Number(
    Math.max(
      toFinitePositiveNumber(projection?.projected_total_cost_usd),
      totalCostUsd * projectedMessages
    ).toFixed(6)
  );

  return {
    requestTokens,
    responseTokens,
    totalTokens,
    requestCostUsd,
    responseCostUsd,
    totalCostUsd,
    projectedMessages,
    projectedTotalTokens,
    projectedTotalCostUsd,
    capturedAt: new Date().toISOString(),
    model: typeof event.model === "string" && event.model.trim().length > 0 ? event.model : fallbackModel,
  };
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
  const [superAdminModelCatalog, setSuperAdminModelCatalog] = useState<string[]>([]);
  const [superAdminSelectedModel, setSuperAdminSelectedModel] = useState("gpt-4o");
  const [loadingSuperAdminModels, setLoadingSuperAdminModels] = useState(false);
  const [superAdminModelError, setSuperAdminModelError] = useState("");
  const [isSuperAdminMonitorOpen, setIsSuperAdminMonitorOpen] = useState(true);
  const [latestSuperAdminTelemetry, setLatestSuperAdminTelemetry] =
    useState<SuperAdminTokenTelemetry | null>(null);
  const [superAdminTelemetryHistory, setSuperAdminTelemetryHistory] = useState<
    SuperAdminTokenTelemetry[]
  >([]);
  const [chatTheme, setChatTheme] = useState<ChatTheme>("dark");
  const [isAccountDropdownOpen, setIsAccountDropdownOpen] = useState(false);
  const [accountDropdownAnchorRect, setAccountDropdownAnchorRect] =
    useState<DOMRect | null>(null);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTabId>("general");
  const [isManageAccountModalOpen, setIsManageAccountModalOpen] = useState(false);
  const [isSubscriptionPlansModalOpen, setIsSubscriptionPlansModalOpen] = useState(false);
  const [isBuyCreditsModalOpen, setIsBuyCreditsModalOpen] = useState(false);
  const [credits, setCredits] = useState<number | null>(null);
  const [subscriptionName, setSubscriptionName] = useState<string | null>(null);
  const [subscriptionStatus, setSubscriptionStatus] = useState<string | null>(null);
  const [cancelAtPeriodEnd, setCancelAtPeriodEnd] = useState(false);
  const [resumingSubscription, setResumingSubscription] = useState(false);
  const [openingBillingPortal, setOpeningBillingPortal] = useState(false);
  const [billingInvoices, setBillingInvoices] = useState<BillingInvoice[]>([]);
  const [loadingBillingInvoices, setLoadingBillingInvoices] = useState(false);
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<string | null>(null);
  const [creditLedgerEntries, setCreditLedgerEntries] = useState<CreditLedgerEntry[]>([]);
  const [loadingCreditLedger, setLoadingCreditLedger] = useState(false);
  const [usageAnalyticsPreset, setUsageAnalyticsPreset] = useState<UsageAnalyticsPreset>("30d");
  const [usageAnalyticsChartMode, setUsageAnalyticsChartMode] =
    useState<UsageAnalyticsChartMode>("line");
  const [usageAnalyticsViewMode, setUsageAnalyticsViewMode] =
    useState<UsageAnalyticsViewMode>("mixed");
  const [usageAnalyticsCustomFrom, setUsageAnalyticsCustomFrom] = useState(
    getDefaultCustomUsageFrom
  );
  const [usageAnalyticsCustomTo, setUsageAnalyticsCustomTo] = useState(
    getDefaultCustomUsageTo
  );
  const [usageAnalyticsSeries, setUsageAnalyticsSeries] = useState<UsageAnalyticsPoint[]>([]);
  const [usageAnalyticsKpis, setUsageAnalyticsKpis] = useState<UsageAnalyticsKpis | null>(
    null
  );
  const [usageAnalyticsMonthToDate, setUsageAnalyticsMonthToDate] =
    useState<UsageAnalyticsMonthToDate | null>(null);
  const [usageAnalyticsPlanLimitCredits, setUsageAnalyticsPlanLimitCredits] = useState<
    number | null
  >(null);
  const [loadingUsageAnalytics, setLoadingUsageAnalytics] = useState(false);
  const [subscriptionPriceCents, setSubscriptionPriceCents] = useState<number | null>(null);
  const [subscriptionCurrency, setSubscriptionCurrency] = useState<string | null>(null);
  const [subscriptionPeriodStart, setSubscriptionPeriodStart] = useState<string | null>(null);
  const [subscriptionRenewalDate, setSubscriptionRenewalDate] = useState<string | null>(
    null
  );
  const [isCheckoutSuccessModalOpen, setIsCheckoutSuccessModalOpen] = useState(false);
  const [isCreditsTopUpSuccessModalOpen, setIsCreditsTopUpSuccessModalOpen] =
    useState(false);
  const [creditsTopUpApplied, setCreditsTopUpApplied] = useState(true);
  const [pendingQueryAction, setPendingQueryAction] = useState<PendingQueryAction | null>(
    null
  );
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userDisplayName, setUserDisplayName] = useState<string | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [defaultLanguage, setDefaultLanguage] = useState("English");
  const [globalMemoryEnabled, setGlobalMemoryEnabled] = useState(false);
  const [customInstructionsEnabled, setCustomInstructionsEnabled] = useState(false);
  const [customInstructions, setCustomInstructions] = useState("");
  const [savedCustomInstructions, setSavedCustomInstructions] = useState("");
  const [savedCustomInstructionsEnabled, setSavedCustomInstructionsEnabled] =
    useState(false);
  const [isCustomInstructionsEditing, setIsCustomInstructionsEditing] = useState(false);
  const [memoryProfileText, setMemoryProfileText] = useState("");
  const [memoryProfileUpdatedAt, setMemoryProfileUpdatedAt] = useState<string | null>(null);
  const [loadingMemoryItems, setLoadingMemoryItems] = useState(false);
  const [manageName, setManageName] = useState("");
  const [manageEmail, setManageEmail] = useState("");
  const [isManageProfileEditing, setIsManageProfileEditing] = useState(false);
  const [isManagePasswordModalOpen, setIsManagePasswordModalOpen] = useState(false);
  const [manageCurrentPassword, setManageCurrentPassword] = useState("");
  const [manageNewPassword, setManageNewPassword] = useState("");
  const [manageConfirmPassword, setManageConfirmPassword] = useState("");
  const [updatingLanguage, setUpdatingLanguage] = useState(false);
  const [savingMemoryPreferences, setSavingMemoryPreferences] = useState(false);
  const [clearingGlobalMemory, setClearingGlobalMemory] = useState(false);
  const [clearingConversationMemory, setClearingConversationMemory] = useState(false);
  const [savingManageName, setSavingManageName] = useState(false);
  const [savingManageEmail, setSavingManageEmail] = useState(false);
  const [savingManagePassword, setSavingManagePassword] = useState(false);
  const [accountSessions, setAccountSessions] = useState<AccountSessionEntry[]>([]);
  const [loadingAccountSessions, setLoadingAccountSessions] = useState(false);
  const [revokingAllSessions, setRevokingAllSessions] = useState(false);
  const [sessionsFeatureAvailable, setSessionsFeatureAvailable] = useState(true);
  const [cancelingSubscription, setCancelingSubscription] = useState(false);
  const [settingsStatusMessage, setSettingsStatusMessage] = useState("");
  const [manageStatusMessage, setManageStatusMessage] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [hasChatAccess, setHasChatAccess] = useState(true);
  const [isUpgradeOverlayOpen, setIsUpgradeOverlayOpen] = useState(false);
  const [chatAccessReason, setChatAccessReason] = useState<string | null>(null);
  const [trialMessagesUsed, setTrialMessagesUsed] = useState<number | null>(null);
  const [trialMessagesRemaining, setTrialMessagesRemaining] = useState<number | null>(
    null
  );
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [copiedConversation, setCopiedConversation] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingMessageValue, setEditingMessageValue] = useState("");
  const [regeneratingMessageId, setRegeneratingMessageId] = useState<string | null>(null);
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(
    null
  );
  const [isNewChatDraft, setIsNewChatDraftState] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileViewportWidth, setMobileViewportWidth] = useState(0);
  const [mobileSidebarDragOffset, setMobileSidebarDragOffset] = useState<number | null>(null);
  const [isMobileSidebarDragging, setIsMobileSidebarDragging] = useState(false);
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
  const [archivingConversationId, setArchivingConversationId] = useState<string | null>(
    null
  );
  const [archivedConversations, setArchivedConversations] = useState<Conversation[]>([]);
  const [loadingArchivedConversations, setLoadingArchivedConversations] = useState(false);
  const [openArchivedConversationId, setOpenArchivedConversationId] = useState<string | null>(
    null
  );
  const [archivedConversationMessagesById, setArchivedConversationMessagesById] = useState<
    Record<string, ChatMessage[]>
  >({});
  const [loadingArchivedConversationId, setLoadingArchivedConversationId] = useState<
    string | null
  >(null);
  const [restoringArchivedConversationId, setRestoringArchivedConversationId] = useState<
    string | null
  >(null);
  const [deletingArchivedConversationId, setDeletingArchivedConversationId] = useState<
    string | null
  >(null);
  const [deletingAllConversations, setDeletingAllConversations] = useState(false);
  const [isDeleteAllConversationsModalOpen, setIsDeleteAllConversationsModalOpen] =
    useState(false);
  const [isDeleteAccountModalOpen, setIsDeleteAccountModalOpen] = useState(false);
  const [deleteAccountConfirmText, setDeleteAccountConfirmText] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordingStartedAtRef = useRef<number>(0);
  const shouldDiscardRecordingRef = useRef(false);
  const dragDepthRef = useRef(0);
  const pendingImageAttachmentsRef = useRef<PendingImageAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const creditsRef = useRef<number | null>(null);
  const skipInitialLoadConversationIdRef = useRef<string | null>(null);
  const isNewChatDraftRef = useRef(false);
  const accountDropdownButtonRef = useRef<HTMLButtonElement | null>(null);
  const accountDropdownMenuRef = useRef<HTMLDivElement | null>(null);
  const actionsAnchorButtonRef = useRef<HTMLButtonElement | null>(null);
  const mobileSwipeGestureRef = useRef<MobileSwipeGesture | null>(null);
  const setIsNewChatDraft = useCallback((value: boolean) => {
    isNewChatDraftRef.current = value;
    setIsNewChatDraftState(value);
  }, []);

  const accountDisplayName = useMemo(() => {
    if (userDisplayName && userDisplayName.trim().length > 0) {
      return userDisplayName.trim();
    }
    if (userEmail && userEmail.includes("@")) {
      const emailLocalPart = userEmail.split("@")[0];
      if (emailLocalPart.trim().length > 0) {
        return emailLocalPart.trim();
      }
    }
    return "Account";
  }, [userDisplayName, userEmail]);
  const profileBubbleLabel = useMemo(
    () => accountDisplayName.charAt(0).toUpperCase() || "A",
    [accountDisplayName]
  );
  const hasActiveSubscription = useMemo(() => {
    if (!subscriptionStatus) {
      return false;
    }

    return ACTIVE_SUBSCRIPTION_STATUSES.has(subscriptionStatus.toLowerCase());
  }, [subscriptionStatus]);
  const resolvedSubscriptionName = useMemo(() => {
    if (typeof subscriptionName === "string" && subscriptionName.trim().length > 0) {
      return subscriptionName;
    }
    return hasActiveSubscription ? "Active plan" : null;
  }, [hasActiveSubscription, subscriptionName]);
  const isSubscriptionCreditsExhausted = chatAccessReason === "subscription_credits_exhausted";
  const upgradeOverlayTitle = isSubscriptionCreditsExhausted
    ? "No credits remaining on your plan"
    : "Upgrade to continue";
  const upgradeOverlayDescription = isSubscriptionCreditsExhausted
    ? "Your subscription is active, but your monthly credits are exhausted. Buy a credit pack now or wait for your renewal."
    : "Your free trial is exhausted. Choose a plan to keep chatting with full access.";
  const effectiveSelectedModel = isSuperAdmin
    ? superAdminSelectedModel.trim() || "gpt-4o"
    : selectedModel;
  const averageTelemetryCostUsd = useMemo(() => {
    if (superAdminTelemetryHistory.length === 0) {
      return 0;
    }
    const total = superAdminTelemetryHistory.reduce(
      (sum, item) => sum + item.totalCostUsd,
      0
    );
    return Number((total / superAdminTelemetryHistory.length).toFixed(6));
  }, [superAdminTelemetryHistory]);
  const usageProjection = useMemo(() => {
    const monthToDate = usageAnalyticsMonthToDate;
    const planLimit =
      typeof usageAnalyticsPlanLimitCredits === "number" &&
      Number.isFinite(usageAnalyticsPlanLimitCredits) &&
      usageAnalyticsPlanLimitCredits > 0
        ? usageAnalyticsPlanLimitCredits
        : null;

    const monthConsumed =
      typeof monthToDate?.credits_consumed === "number" && Number.isFinite(monthToDate.credits_consumed)
        ? monthToDate.credits_consumed
        : 0;
    const projected =
      typeof monthToDate?.projected_credits === "number" && Number.isFinite(monthToDate.projected_credits)
        ? monthToDate.projected_credits
        : 0;
    const daysElapsed =
      typeof monthToDate?.days_elapsed === "number" && Number.isFinite(monthToDate.days_elapsed)
        ? Math.max(1, Math.floor(monthToDate.days_elapsed))
        : 1;
    const totalDays =
      typeof monthToDate?.total_days === "number" && Number.isFinite(monthToDate.total_days)
        ? Math.max(daysElapsed, Math.floor(monthToDate.total_days))
        : daysElapsed;
    const daysRemainingInMonth = Math.max(totalDays - daysElapsed, 0);
    const avgDailyRate = monthConsumed / Math.max(daysElapsed, 1);

    const utilizationPercent = planLimit
      ? Number(Math.min(999, (monthConsumed / Math.max(planLimit, 1)) * 100).toFixed(2))
      : null;
    const projectionPercent = planLimit
      ? Number(Math.min(999, (projected / Math.max(planLimit, 1)) * 100).toFixed(2))
      : null;
    const dailyPlanAllowance = planLimit
      ? Number((planLimit / Math.max(totalDays, 1)).toFixed(2))
      : null;

    let daysUntilPlanExhaustion: number | null = null;
    if (planLimit && avgDailyRate > 0) {
      const remaining = planLimit - monthConsumed;
      if (remaining <= 0) {
        daysUntilPlanExhaustion = 0;
      } else {
        const estimated = Math.ceil(remaining / avgDailyRate);
        daysUntilPlanExhaustion = estimated <= daysRemainingInMonth ? estimated : null;
      }
    }

    return {
      planLimit,
      monthConsumed,
      projected,
      daysElapsed,
      totalDays,
      daysRemainingInMonth,
      avgDailyRate: Number(avgDailyRate.toFixed(2)),
      utilizationPercent,
      projectionPercent,
      dailyPlanAllowance,
      daysUntilPlanExhaustion,
    };
  }, [usageAnalyticsMonthToDate, usageAnalyticsPlanLimitCredits]);

  const usageProjectionToneClass = useMemo(() => {
    const ratio = usageProjection.projectionPercent;
    if (ratio === null) {
      return "text-slate-200";
    }
    if (ratio < 60) {
      return "text-emerald-200";
    }
    if (ratio <= 90) {
      return "text-amber-200";
    }
    return "text-red-200";
  }, [usageProjection.projectionPercent]);

  const usageProjectionBadgeClass = useMemo(() => {
    const ratio = usageProjection.projectionPercent;
    if (ratio === null) {
      return "border-slate-700/80 bg-slate-900/75 text-slate-200";
    }
    if (ratio < 60) {
      return "border-emerald-300/45 bg-emerald-500/15 text-emerald-100";
    }
    if (ratio <= 90) {
      return "border-amber-300/40 bg-amber-500/15 text-amber-100";
    }
    return "border-red-300/45 bg-red-500/20 text-red-100";
  }, [usageProjection.projectionPercent]);

  const usageUtilizationBarClass = useMemo(() => {
    const percent = usageProjection.utilizationPercent;
    if (percent === null) {
      return "bg-slate-500";
    }
    if (percent < 60) {
      return "bg-emerald-400";
    }
    if (percent <= 90) {
      return "bg-amber-400";
    }
    return "bg-red-400";
  }, [usageProjection.utilizationPercent]);

  const usageInsights = useMemo(() => {
    const insights: string[] = [];
    const trend7 = usageAnalyticsKpis?.trend_7d_percent ?? 0;

    if (trend7 > 5) {
      insights.push(`Your usage increased by ${Math.abs(trend7).toFixed(2)}% compared to last week.`);
    } else if (trend7 < -5) {
      insights.push(`Your usage decreased by ${Math.abs(trend7).toFixed(2)}% compared to last week.`);
    } else {
      insights.push("Usage is stable compared to the previous week.");
    }

    if (!usageProjection.planLimit) {
      insights.push("No monthly plan limit detected. Projection is shown for monitoring only.");
    } else if (usageProjection.daysUntilPlanExhaustion === 0) {
      insights.push("You have already exceeded your monthly plan allowance.");
    } else if (
      typeof usageProjection.daysUntilPlanExhaustion === "number" &&
      usageProjection.daysUntilPlanExhaustion > 0
    ) {
      insights.push(
        `At this pace, you will exceed your plan in about ${usageProjection.daysUntilPlanExhaustion} day(s).`
      );
    } else {
      insights.push("At this pace, your monthly allowance should remain sufficient.");
    }

    const avgTokensPerRequest = usageAnalyticsKpis?.avg_tokens_per_request ?? 0;
    const avgCreditsPerRequest = usageAnalyticsKpis?.avg_credits_per_request ?? 0;
    insights.push(
      `Average request footprint: ${formatUsageDecimal(
        avgTokensPerRequest,
        0
      )} tokens and ${formatUsageDecimal(avgCreditsPerRequest, 3)} credits per request.`
    );

    return insights;
  }, [usageAnalyticsKpis, usageProjection.daysUntilPlanExhaustion, usageProjection.planLimit]);
  const customInstructionsSummary = useMemo(() => {
    const normalized = customInstructions.trim();
    if (!normalized) {
      return "No custom instructions configured yet.";
    }

    if (normalized.length <= 280) {
      return normalized;
    }

    return `${normalized.slice(0, 280)}...`;
  }, [customInstructions]);
  const accountDropdownMenuPosition = useMemo(() => {
    if (!isAccountDropdownOpen || !accountDropdownAnchorRect || typeof window === "undefined") {
      return null;
    }

    const MENU_WIDTH = 240;
    const MENU_HEIGHT = 170;
    const VIEWPORT_PADDING = 8;
    let left = accountDropdownAnchorRect.right - MENU_WIDTH;
    left = Math.max(VIEWPORT_PADDING, left);
    left = Math.min(left, window.innerWidth - MENU_WIDTH - VIEWPORT_PADDING);

    let top = accountDropdownAnchorRect.bottom + 8;
    if (top + MENU_HEIGHT > window.innerHeight - VIEWPORT_PADDING) {
      top = Math.max(VIEWPORT_PADDING, accountDropdownAnchorRect.top - MENU_HEIGHT - 8);
    }

    return { top, left };
  }, [accountDropdownAnchorRect, isAccountDropdownOpen]);
  const sidebarExpanded = !isSidebarCollapsed;
  const isMobileViewport =
    mobileViewportWidth > 0 && mobileViewportWidth < MOBILE_SIDEBAR_BREAKPOINT;
  const mobileSidebarWidth = useMemo(() => {
    if (!isMobileViewport) {
      return MOBILE_SIDEBAR_MAX_WIDTH_PX;
    }

    const maxUsableWidth = Math.max(
      180,
      mobileViewportWidth - MOBILE_SIDEBAR_MARGIN_PX * 2
    );
    return Math.min(MOBILE_SIDEBAR_MAX_WIDTH_PX, maxUsableWidth);
  }, [isMobileViewport, mobileViewportWidth]);
  const mobileSidebarOffset = useMemo(() => {
    if (!isMobileViewport) {
      return 0;
    }
    if (typeof mobileSidebarDragOffset === "number") {
      return Math.min(Math.max(mobileSidebarDragOffset, 0), mobileSidebarWidth);
    }
    return mobileSidebarOpen ? mobileSidebarWidth : 0;
  }, [isMobileViewport, mobileSidebarDragOffset, mobileSidebarOpen, mobileSidebarWidth]);
  const mobileSidebarProgress =
    isMobileViewport && mobileSidebarWidth > 0
      ? Math.min(Math.max(mobileSidebarOffset / mobileSidebarWidth, 0), 1)
      : 0;

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const syncViewportWidth = () => {
      setMobileViewportWidth(window.innerWidth);
    };

    syncViewportWidth();
    window.addEventListener("resize", syncViewportWidth);
    return () => {
      window.removeEventListener("resize", syncViewportWidth);
    };
  }, []);

  useEffect(() => {
    if (!isMobileSidebarDragging) {
      setMobileSidebarDragOffset(null);
    }
  }, [isMobileSidebarDragging, mobileSidebarOpen]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const shouldLockBodyScroll = mobileSidebarOpen || mobileSidebarProgress > 0.01;
    if (!shouldLockBodyScroll) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    const syncOverflow = () => {
      document.body.style.overflow = window.innerWidth < 1024 ? "hidden" : previousOverflow;
    };

    syncOverflow();
    window.addEventListener("resize", syncOverflow);

    return () => {
      window.removeEventListener("resize", syncOverflow);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileSidebarOpen, mobileSidebarProgress]);

  const resetMobileSwipeGesture = useCallback(() => {
    mobileSwipeGestureRef.current = null;
    setIsMobileSidebarDragging(false);
    setMobileSidebarDragOffset(null);
  }, []);

  const isTouchTargetInteractive = useCallback((target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) {
      return false;
    }

    return Boolean(
      target.closest(
        "button, a, input, textarea, select, [role='button'], [contenteditable='true'], [data-swipe-ignore='true']"
      )
    );
  }, []);

  const handleMainAreaTouchStart = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      if (!isMobileViewport) {
        return;
      }

      if (event.touches.length !== 1 || isTouchTargetInteractive(event.target)) {
        resetMobileSwipeGesture();
        return;
      }

      const touch = event.touches[0];
      if (!mobileSidebarOpen) {
        const canOpenFromZone =
          touch.clientX >= MOBILE_SWIPE_SAFE_EDGE_PX &&
          touch.clientX <= MOBILE_SWIPE_OPEN_ZONE_PX;
        if (!canOpenFromZone) {
          resetMobileSwipeGesture();
          return;
        }
      } else if (touch.clientX <= MOBILE_SWIPE_SAFE_EDGE_PX) {
        // Keep browser edge gesture priority when drawer is already open.
        resetMobileSwipeGesture();
        return;
      }

      mobileSwipeGestureRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startedAt: Date.now(),
        viewportWidth: mobileViewportWidth,
        mode: mobileSidebarOpen ? "close" : "open",
        intentLocked: false,
        horizontalIntent: false,
      };
      setMobileSidebarDragOffset(mobileSidebarOpen ? mobileSidebarWidth : 0);
      setIsMobileSidebarDragging(false);
    },
    [
      isMobileViewport,
      isTouchTargetInteractive,
      mobileSidebarOpen,
      mobileSidebarWidth,
      mobileViewportWidth,
      resetMobileSwipeGesture,
    ]
  );

  const handleMainAreaTouchMove = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      if (!isMobileViewport) {
        return;
      }

      const gesture = mobileSwipeGestureRef.current;
      if (!gesture || event.touches.length === 0) {
        return;
      }

      const touch = event.touches[0];
      const deltaX = touch.clientX - gesture.startX;
      const deltaY = touch.clientY - gesture.startY;
      const horizontalDistance = Math.abs(deltaX);
      const verticalDistance = Math.abs(deltaY);

      if (!gesture.intentLocked) {
        if (horizontalDistance < 8 && verticalDistance < 8) {
          return;
        }

        gesture.intentLocked = true;
        gesture.horizontalIntent = horizontalDistance > verticalDistance * 1.15;

        if (!gesture.horizontalIntent) {
          resetMobileSwipeGesture();
          return;
        }
      }

      if (!gesture.horizontalIntent) {
        return;
      }

      event.preventDefault();
      setIsMobileSidebarDragging(true);

      if (gesture.mode === "open") {
        const nextOffset = Math.min(Math.max(deltaX, 0), mobileSidebarWidth);
        setMobileSidebarDragOffset(nextOffset);
        return;
      }

      const nextOffset = Math.min(
        Math.max(mobileSidebarWidth + deltaX, 0),
        mobileSidebarWidth
      );
      setMobileSidebarDragOffset(nextOffset);
    },
    [isMobileViewport, mobileSidebarWidth, resetMobileSwipeGesture]
  );

  const handleMainAreaTouchEnd = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      if (!isMobileViewport) {
        resetMobileSwipeGesture();
        return;
      }

      const gesture = mobileSwipeGestureRef.current;
      if (!gesture || event.changedTouches.length === 0) {
        resetMobileSwipeGesture();
        return;
      }

      const touch = event.changedTouches[0];
      const deltaX = touch.clientX - gesture.startX;
      const deltaY = touch.clientY - gesture.startY;
      const gestureDurationMs = Date.now() - gesture.startedAt;
      const horizontalDistance = Math.abs(deltaX);
      const verticalDistance = Math.abs(deltaY);
      const isQuickEnough = gestureDurationMs <= MOBILE_SWIPE_MAX_DURATION_MS;

      if (!gesture.horizontalIntent || horizontalDistance <= verticalDistance) {
        resetMobileSwipeGesture();
        return;
      }

      const draggedOffset =
        gesture.mode === "open"
          ? Math.min(Math.max(deltaX, 0), mobileSidebarWidth)
          : Math.min(Math.max(mobileSidebarWidth + deltaX, 0), mobileSidebarWidth);

      if (gesture.mode === "open") {
        const shouldOpen =
          draggedOffset >= mobileSidebarWidth * 0.42 ||
          (isQuickEnough && deltaX >= MOBILE_SWIPE_OPEN_PX);

        if (shouldOpen) {
          setIsSidebarCollapsed(false);
        }
        setMobileSidebarOpen(shouldOpen);
        resetMobileSwipeGesture();
        return;
      }

      const shouldClose =
        draggedOffset <= mobileSidebarWidth * 0.58 ||
        (isQuickEnough && deltaX <= -MOBILE_SWIPE_CLOSE_PX);

      setMobileSidebarOpen(!shouldClose);

      resetMobileSwipeGesture();
    },
    [isMobileViewport, mobileSidebarWidth, resetMobileSwipeGesture]
  );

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
  const lastAssistantMessageId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === "assistant") {
        return messages[index].id;
      }
    }

    return null;
  }, [messages]);

  const loadMemoryItems = useCallback(
    async (accessTokenOverride?: string | null) => {
      setLoadingMemoryItems(true);

      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) {
          throw new Error(sessionError.message);
        }

        if (!session) {
          setMemoryProfileText("");
          setMemoryProfileUpdatedAt(null);
          return;
        }

        const accessToken = accessTokenOverride ?? session.access_token;
        if (!accessToken) {
          throw new Error("Missing access token.");
        }

        const response = await fetch("/api/memory/items", {
          method: "GET",
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        });

        const payload = (await response.json().catch(() => ({}))) as MemoryProfileResponse;

        if (!response.ok) {
          throw new Error(payload.error || "Failed to load memory profile.");
        }

        const parsed = parseMemoryProfilePayload(payload);
        setMemoryProfileText(parsed.text);
        setMemoryProfileUpdatedAt(parsed.updatedAt);
      } catch (loadMemoryError) {
        const messageText =
          loadMemoryError instanceof Error
            ? loadMemoryError.message
            : "Failed to load memory profile.";
        setError(messageText);
      } finally {
        setLoadingMemoryItems(false);
      }
    },
    []
  );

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
      setCancelAtPeriodEnd(false);
      setSubscriptionPriceCents(null);
      setSubscriptionCurrency(null);
      setSubscriptionPeriodStart(null);
      setSubscriptionRenewalDate(null);
      setUserEmail(null);
      setUserDisplayName(null);
      setDefaultLanguage("English");
      setGlobalMemoryEnabled(false);
      setCustomInstructionsEnabled(false);
      setCustomInstructions("");
      setSavedCustomInstructions("");
      setSavedCustomInstructionsEnabled(false);
      setIsCustomInstructionsEditing(false);
      setMemoryProfileText("");
      setMemoryProfileUpdatedAt(null);
      setBillingInvoices([]);
      setCreditLedgerEntries([]);
      setArchivedConversations([]);
      setOpenArchivedConversationId(null);
      setArchivedConversationMessagesById({});
      return;
    }

    setUserEmail(session.user.email ?? null);
    setUserDisplayName(
      typeof session.user.user_metadata?.full_name === "string"
        ? session.user.user_metadata.full_name
        : null
    );

    const [profileResult, subscriptionResult, creditPurchasesResult] = await Promise.all([
      supabase
        .from("profiles")
        .select(
          "credits, default_language, context_memory, custom_instructions, custom_instructions_enabled"
        )
        .eq("id", session.user.id)
        .maybeSingle(),
      supabase
        .from("user_subscriptions")
        .select(
          "plan_id, status, current_period_start, current_period_end, subscription_plans(display_name, monthly_credits, price_cents, currency)"
        )
        .eq("user_id", session.user.id)
        .in("status", ["trialing", "active", "past_due"])
        .order("current_period_end", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("user_credit_purchases")
        .select("credits_remaining")
        .eq("user_id", session.user.id)
        .gt("credits_remaining", 0)
        .gt("expires_at", new Date().toISOString()),
    ]);

    if (profileResult.error) {
      setError(profileResult.error.message);
    } else {
      const profile = (profileResult.data as ProfileRow | null) ?? null;
      const baseCredits = typeof profile?.credits === "number" ? profile.credits : 0;
      let purchasedCredits = 0;

      if (creditPurchasesResult.error) {
        setError((current) => current || creditPurchasesResult.error.message);
      } else {
        purchasedCredits = (
          (creditPurchasesResult.data as Array<{ credits_remaining: number | null }> | null) ??
          []
        ).reduce((sum, row) => {
          if (typeof row.credits_remaining !== "number" || row.credits_remaining <= 0) {
            return sum;
          }
          return sum + row.credits_remaining;
        }, 0);
      }

      setCredits(baseCredits + purchasedCredits);
      setDefaultLanguage(
        typeof profile?.default_language === "string" &&
          profile.default_language.trim().length > 0
          ? profile.default_language
          : "English"
      );
      setGlobalMemoryEnabled(
        typeof profile?.context_memory === "boolean" ? profile.context_memory : false
      );
      const nextCustomInstructionsEnabled =
        typeof profile?.custom_instructions_enabled === "boolean"
          ? profile.custom_instructions_enabled
          : false;
      const nextCustomInstructions =
        typeof profile?.custom_instructions === "string"
          ? profile.custom_instructions.slice(0, CUSTOM_INSTRUCTIONS_MAX_CHARS)
          : "";
      setCustomInstructionsEnabled(nextCustomInstructionsEnabled);
      setCustomInstructions(nextCustomInstructions);
      setSavedCustomInstructionsEnabled(nextCustomInstructionsEnabled);
      setSavedCustomInstructions(nextCustomInstructions);
    }

    if (subscriptionResult.error) {
      setError((current) => current || subscriptionResult.error.message);
    } else {
      const subscription = (subscriptionResult.data as SubscriptionRow | null) ?? null;

      if (!subscription) {
        setSubscriptionName(null);
        setSubscriptionStatus(null);
        setCancelAtPeriodEnd(false);
        setSubscriptionPriceCents(null);
        setSubscriptionCurrency(null);
        setSubscriptionPeriodStart(null);
        setSubscriptionRenewalDate(null);
      } else {
        const plan = extractSubscriptionPlan(subscription.subscription_plans);
        setSubscriptionName(plan?.display_name ?? subscription.plan_id ?? null);
        setSubscriptionStatus(subscription.status ?? null);
        setSubscriptionPriceCents(
          typeof plan?.price_cents === "number" ? plan.price_cents : null
        );
        setSubscriptionCurrency(
          typeof plan?.currency === "string" ? plan.currency : null
        );
        setSubscriptionPeriodStart(subscription.current_period_start ?? null);
        setSubscriptionRenewalDate(subscription.current_period_end ?? null);
      }
    }

    if (!session.access_token) {
      setCancelAtPeriodEnd(false);
      return;
    }

    await loadMemoryItems(session.access_token);

    try {
      const response = await fetch("/api/stripe/subscription", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json()) as StripeSubscriptionStateResponse;

      if (!response.ok) {
        throw new Error(payload.error || "Failed to load Stripe subscription state.");
      }

      if (!payload.subscription) {
        setCancelAtPeriodEnd(false);
        return;
      }

      setCancelAtPeriodEnd(Boolean(payload.subscription.cancel_at_period_end));

      if (typeof payload.subscription.status === "string") {
        setSubscriptionStatus(payload.subscription.status);
      }
      if (typeof payload.subscription.current_period_start === "string") {
        setSubscriptionPeriodStart(payload.subscription.current_period_start);
      }
      if (typeof payload.subscription.current_period_end === "string") {
        setSubscriptionRenewalDate(payload.subscription.current_period_end);
      }
    } catch (subscriptionStateError) {
      const messageText =
        subscriptionStateError instanceof Error
          ? subscriptionStateError.message
          : "Failed to load Stripe subscription state.";
      setError((current) => current || messageText);
    }
  }, [loadMemoryItems]);

  const loadBillingInvoices = useCallback(async (options?: { sync?: boolean }) => {
    setLoadingBillingInvoices(true);

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.access_token) {
        setBillingInvoices([]);
        return;
      }

      const query = options?.sync ? "?sync=1" : "";
      const response = await fetch(`/api/billing/invoices${query}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json().catch(() => ({}))) as BillingInvoicesResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load invoices.");
      }

      setBillingInvoices(Array.isArray(payload.invoices) ? payload.invoices : []);
    } catch (loadInvoicesError) {
      const messageText =
        loadInvoicesError instanceof Error
          ? loadInvoicesError.message
          : "Failed to load invoices.";
      setError(messageText);
      setBillingInvoices([]);
    } finally {
      setLoadingBillingInvoices(false);
    }
  }, []);

  const loadCreditLedger = useCallback(async () => {
    setLoadingCreditLedger(true);

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.access_token) {
        setCreditLedgerEntries([]);
        return;
      }

      const response = await fetch("/api/billing/credit-ledger?limit=50", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json().catch(() => ({}))) as CreditLedgerResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load credit ledger.");
      }

      setCreditLedgerEntries(Array.isArray(payload.entries) ? payload.entries : []);
    } catch (loadLedgerError) {
      const messageText =
        loadLedgerError instanceof Error
          ? loadLedgerError.message
          : "Failed to load credit ledger.";
      setError(messageText);
      setCreditLedgerEntries([]);
    } finally {
      setLoadingCreditLedger(false);
    }
  }, []);

  const handleDownloadInvoicePdf = useCallback(async (invoice: BillingInvoice) => {
    setDownloadingInvoiceId(invoice.id);
    setManageStatusMessage("");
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
        throw new Error("Unauthorized. Please sign in again.");
      }

      const response = await fetch(`/api/billing/invoices/${invoice.id}/pdf`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || "Failed to download invoice PDF.");
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const fileNameBase = (invoice.provider_invoice_id ?? invoice.id)
        .replace(/[^a-zA-Z0-9._-]/g, "-")
        .replace(/-+/g, "-");

      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `${fileNameBase}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (downloadError) {
      const messageText =
        downloadError instanceof Error
          ? downloadError.message
          : "Failed to download invoice PDF.";
      setManageStatusMessage(messageText);
      setError(messageText);
    } finally {
      setDownloadingInvoiceId(null);
    }
  }, []);

  const loadUsageAnalytics = useCallback(
    async (options?: {
      preset?: UsageAnalyticsPreset;
      customFrom?: string;
      customTo?: string;
    }) => {
      const preset = options?.preset ?? usageAnalyticsPreset;
      const customFrom = options?.customFrom ?? usageAnalyticsCustomFrom;
      const customTo = options?.customTo ?? usageAnalyticsCustomTo;

      if (preset === "custom") {
        if (!customFrom || !customTo) {
          setError("For custom analytics range, choose both start and end dates.");
          return;
        }

        if (customFrom > customTo) {
          setError("Custom analytics range is invalid: start date is after end date.");
          return;
        }
      }

      setLoadingUsageAnalytics(true);

      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) {
          throw new Error(sessionError.message);
        }

        if (!session?.access_token) {
          setUsageAnalyticsKpis(null);
          setUsageAnalyticsMonthToDate(null);
          setUsageAnalyticsPlanLimitCredits(null);
          setUsageAnalyticsSeries([]);
          return;
        }

        const params = new URLSearchParams();
        params.set("preset", preset);
        if (preset === "custom") {
          params.set("from", customFrom);
          params.set("to", customTo);
        }

        const response = await fetch(`/api/billing/usage-analytics?${params.toString()}`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        });

        const payload = (await response.json().catch(() => ({}))) as UsageAnalyticsResponse;
        if (!response.ok) {
          throw new Error(payload.error || "Failed to load usage analytics.");
        }

        setUsageAnalyticsKpis(
          payload.kpis && typeof payload.kpis === "object" ? payload.kpis : null
        );
        setUsageAnalyticsMonthToDate(
          payload.month_to_date && typeof payload.month_to_date === "object"
            ? payload.month_to_date
            : null
        );
        setUsageAnalyticsPlanLimitCredits(
          typeof payload.plan_limit_credits === "number" &&
            Number.isFinite(payload.plan_limit_credits)
            ? payload.plan_limit_credits
            : null
        );
        setUsageAnalyticsSeries(Array.isArray(payload.series) ? payload.series : []);
      } catch (loadAnalyticsError) {
        const messageText =
          loadAnalyticsError instanceof Error
            ? loadAnalyticsError.message
            : "Failed to load usage analytics.";
        setError(messageText);
        setUsageAnalyticsKpis(null);
        setUsageAnalyticsMonthToDate(null);
        setUsageAnalyticsPlanLimitCredits(null);
        setUsageAnalyticsSeries([]);
      } finally {
        setLoadingUsageAnalytics(false);
      }
    },
    [usageAnalyticsCustomFrom, usageAnalyticsCustomTo, usageAnalyticsPreset]
  );

  const loadAdminRole = useCallback(async () => {
    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError || !session?.access_token) {
        setIsSuperAdmin(false);
        return;
      }

      const response = await fetch("/api/admin/role", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json().catch(() => ({}))) as AdminRoleResponse;

      if (!response.ok) {
        setIsSuperAdmin(false);
        return;
      }

      setIsSuperAdmin(payload.is_super_admin === true || payload.role === "super_admin");
    } catch {
      setIsSuperAdmin(false);
    }
  }, []);

  const loadChatAccess = useCallback(async (): Promise<number | null> => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError) {
      setError((current) => current || sessionError.message);
      return null;
    }

    if (!session?.access_token) {
      setHasChatAccess(false);
      setIsUpgradeOverlayOpen(true);
      setChatAccessReason(null);
      return null;
    }

    try {
      const response = await fetch("/api/chat/access", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json()) as ChatAccessResponse;

      if (!response.ok) {
        throw new Error(payload.error || "Failed to load access state.");
      }

      const allowed = Boolean(payload.allowed);
      let resolvedCredits: number | null = null;
      const isSuperAdminFromPayload = payload.is_super_admin === true;
      if (isSuperAdminFromPayload) {
        setIsSuperAdmin(true);
      }
      setChatAccessReason(typeof payload.reason === "string" ? payload.reason : null);
      setHasChatAccess(allowed);
      setTrialMessagesUsed(
        typeof payload.trial_messages_used === "number"
          ? payload.trial_messages_used
          : null
      );
      setTrialMessagesRemaining(
        typeof payload.trial_messages_remaining === "number"
          ? payload.trial_messages_remaining
          : null
      );
      if (typeof payload.credits_remaining === "number") {
        resolvedCredits = payload.credits_remaining;
        setCredits(payload.credits_remaining);
      } else if (
        payload.reason === "trial" &&
        typeof payload.trial_messages_remaining === "number"
      ) {
        resolvedCredits = payload.trial_messages_remaining;
        setCredits(payload.trial_messages_remaining);
      }

      if (payload.active_plan && typeof payload.active_plan === "object") {
        const activePlanDisplayName =
          typeof payload.active_plan.display_name === "string" &&
          payload.active_plan.display_name.trim().length > 0
            ? payload.active_plan.display_name
            : typeof payload.active_plan.id === "string" &&
                payload.active_plan.id.trim().length > 0
              ? payload.active_plan.id
              : null;

        if (activePlanDisplayName) {
          setSubscriptionName(activePlanDisplayName);
        }
        if (typeof payload.active_plan.status === "string") {
          setSubscriptionStatus(payload.active_plan.status);
        }
        if (typeof payload.active_plan.current_period_start === "string") {
          setSubscriptionPeriodStart(payload.active_plan.current_period_start);
        }
        if (typeof payload.active_plan.current_period_end === "string") {
          setSubscriptionRenewalDate(payload.active_plan.current_period_end);
        }
        if (typeof payload.active_plan.price_cents === "number") {
          setSubscriptionPriceCents(payload.active_plan.price_cents);
        }
        if (typeof payload.active_plan.currency === "string") {
          setSubscriptionCurrency(payload.active_plan.currency);
        }
      }

      if (isSuperAdminFromPayload) {
        if (typeof payload.enforced_model === "string" && payload.enforced_model.trim().length > 0) {
          setSuperAdminSelectedModel(payload.enforced_model);
        }
      } else if (typeof payload.enforced_model === "string" && isChatModelId(payload.enforced_model)) {
        setSelectedModel(payload.enforced_model);
      } else if (Array.isArray(payload.allowed_models)) {
        const firstAllowed = payload.allowed_models.find((model): model is ChatModelId =>
          isChatModelId(model)
        );
        if (firstAllowed) {
          setSelectedModel(firstAllowed);
        }
      }

      setIsUpgradeOverlayOpen(!allowed);
      return resolvedCredits;
    } catch (accessError) {
      const messageText =
        accessError instanceof Error
          ? accessError.message
          : "Failed to load access state.";
      setChatAccessReason(null);
      setError((current) => current || messageText);
      return null;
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
      setIsNewChatDraft(false);
      return;
    }

    const { data, error: conversationsError } = await supabase
      .from("conversations")
      .select(
        "id, title, updated_at, conversation_type, is_pinned, pinned_at, project_id, is_archived, archived_at"
      )
      .eq("user_id", session.user.id)
      .eq("conversation_type", "chat")
      .eq("is_archived", false)
      .order("is_pinned", { ascending: false })
      .order("pinned_at", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false });

    if (conversationsError) {
      setError(conversationsError.message);
      return;
    }

    const normalizedConversations = sortConversations(
      (((data as Partial<Conversation>[] | null) ?? []).map(normalizeConversation) ?? [])
    );
    let filteredConversations = normalizedConversations;

    const emptyNewChatCandidates = normalizedConversations
      .filter(
        (conversation) =>
          conversation.title.trim().toLowerCase() === "new chat" && conversation.id.length > 0
      )
      .map((conversation) => conversation.id);

    if (emptyNewChatCandidates.length > 0) {
      const { data: messagesData, error: messagesLookupError } = await supabase
        .from("messages")
        .select("conversation_id")
        .eq("user_id", session.user.id)
        .in("conversation_id", emptyNewChatCandidates);

      if (!messagesLookupError) {
        const conversationIdsWithMessages = new Set(
          (((messagesData as Array<{ conversation_id?: string | null }> | null) ?? [])
            .map((row) => (typeof row.conversation_id === "string" ? row.conversation_id : ""))
            .filter((conversationId) => conversationId.length > 0))
        );

        const emptyPlaceholderIds = emptyNewChatCandidates.filter(
          (conversationId) => !conversationIdsWithMessages.has(conversationId)
        );

        if (emptyPlaceholderIds.length > 0) {
          filteredConversations = normalizedConversations.filter(
            (conversation) => !emptyPlaceholderIds.includes(conversation.id)
          );

          // Best-effort cleanup of legacy empty placeholders.
          void supabase
            .from("conversations")
            .delete()
            .eq("user_id", session.user.id)
            .in("id", emptyPlaceholderIds);
        }
      }
    }

    const nextConversations = filteredConversations;
    setConversations(nextConversations);

    setCurrentConversationId((previousId) => {
      if (isNewChatDraftRef.current) {
        return null;
      }
      if (previousId) {
        return previousId;
      }
      return nextConversations[0]?.id ?? null;
    });
  }, [setIsNewChatDraft]);

  const loadArchivedConversations = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError) {
      setError((current) => current || sessionError.message);
      return;
    }

    if (!session) {
      setArchivedConversations([]);
      setOpenArchivedConversationId(null);
      setArchivedConversationMessagesById({});
      return;
    }

    setLoadingArchivedConversations(true);

    try {
      const { data, error: archivedError } = await supabase
        .from("conversations")
        .select(
          "id, title, updated_at, conversation_type, is_pinned, pinned_at, project_id, is_archived, archived_at"
        )
        .eq("user_id", session.user.id)
        .eq("conversation_type", "chat")
        .eq("is_archived", true)
        .order("archived_at", { ascending: false, nullsFirst: false })
        .order("updated_at", { ascending: false });

      if (archivedError) {
        throw new Error(archivedError.message);
      }

      const nextArchivedConversations = ((data as Partial<Conversation>[] | null) ?? [])
        .map(normalizeConversation)
        .filter((item) => item.id.length > 0);

      setArchivedConversations(nextArchivedConversations);
      setOpenArchivedConversationId((previous) =>
        previous && nextArchivedConversations.some((item) => item.id === previous)
          ? previous
          : null
      );
      setArchivedConversationMessagesById((previous) => {
        const next: Record<string, ChatMessage[]> = {};
        for (const conversation of nextArchivedConversations) {
          if (previous[conversation.id]) {
            next[conversation.id] = previous[conversation.id];
          }
        }
        return next;
      });
    } catch (archivedLoadError) {
      const messageText =
        archivedLoadError instanceof Error
          ? archivedLoadError.message
          : "Failed to load archived conversations.";
      setError((current) => current || messageText);
    } finally {
      setLoadingArchivedConversations(false);
    }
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
        created_at:
          typeof message.created_at === "string" ? message.created_at : null,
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
    if (!isNewChatDraftRef.current && currentConversationId) {
      setIsNewChatDraft(false);
      return { id: currentConversationId, created: false };
    }

    const { data, error: createError } = await supabase
      .from("conversations")
      .insert({
        user_id: userId,
        title: "New chat",
        conversation_type: "chat",
      })
      .select(
        "id, title, updated_at, conversation_type, is_pinned, pinned_at, project_id, is_archived, archived_at"
      )
      .single();

    if (createError || !data?.id) {
      throw new Error(createError?.message || "Failed to create conversation.");
    }

    const newConversation = normalizeConversation(data as Partial<Conversation>);
    setConversations((previous) =>
      sortConversations([
        newConversation,
        ...previous.filter((item) => item.id !== newConversation.id),
      ])
    );
    skipInitialLoadConversationIdRef.current = newConversation.id;
    setIsNewChatDraft(false);
    setCurrentConversationId(newConversation.id);
    setMobileSidebarOpen(false);
    return { id: newConversation.id, created: true };
  }, [currentConversationId, setIsNewChatDraft]);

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

  const handleComposerPaste = useCallback(
    (event: ClipboardEvent<HTMLTextAreaElement>) => {
      const clipboardData = event.clipboardData;
      if (!clipboardData) {
        return;
      }

      const pastedImageFiles: File[] = [];

      for (const item of Array.from(clipboardData.items)) {
        if (item.kind !== "file" || !item.type.startsWith("image/")) {
          continue;
        }

        const file = item.getAsFile();
        if (file) {
          pastedImageFiles.push(file);
        }
      }

      if (pastedImageFiles.length === 0) {
        for (const file of Array.from(clipboardData.files)) {
          if (file.type.startsWith("image/")) {
            pastedImageFiles.push(file);
          }
        }
      }

      if (pastedImageFiles.length > 0) {
        addPendingImageFiles(pastedImageFiles);
      }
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

    const storedTheme = window.localStorage.getItem(CHAT_THEME_STORAGE_KEY);
    if (storedTheme === "dark" || storedTheme === "light") {
      setChatTheme(storedTheme);
    }
  }, []);

  const loadSuperAdminModelCatalog = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError || !session?.access_token) {
      setSuperAdminModelCatalog([]);
      setSuperAdminModelError("");
      return;
    }

    setLoadingSuperAdminModels(true);
    setSuperAdminModelError("");

    try {
      const response = await fetch("/api/admin/openai-models", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json().catch(() => ({}))) as {
        models?: string[];
        default_model?: string | null;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || "Failed to load OpenAI model catalog.");
      }

      const models = Array.isArray(payload.models)
        ? payload.models.filter((value): value is string =>
            typeof value === "string" && value.trim().length > 0
          )
        : [];
      setSuperAdminModelCatalog(models);

      const fallbackModel =
        typeof payload.default_model === "string" && payload.default_model.trim().length > 0
          ? payload.default_model
          : models.includes("gpt-4o")
            ? "gpt-4o"
            : models[0] ?? "gpt-4o";

      setSuperAdminSelectedModel((current) =>
        current && models.includes(current) ? current : fallbackModel
      );
    } catch (catalogError) {
      const messageText =
        catalogError instanceof Error
          ? catalogError.message
          : "Failed to load OpenAI model catalog.";
      setSuperAdminModelCatalog([]);
      setSuperAdminModelError(messageText);
    } finally {
      setLoadingSuperAdminModels(false);
    }
  }, []);

  useEffect(() => {
    if (!isSuperAdmin) {
      setSuperAdminModelCatalog([]);
      setSuperAdminModelError("");
      setLatestSuperAdminTelemetry(null);
      setSuperAdminTelemetryHistory([]);
      return;
    }

    setIsSuperAdminMonitorOpen(true);
    void loadSuperAdminModelCatalog();
  }, [isSuperAdmin, loadSuperAdminModelCatalog]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    window.localStorage.setItem(CHAT_THEME_STORAGE_KEY, chatTheme);
  }, [chatTheme]);

  useEffect(() => {
    const composer = composerRef.current;
    if (!composer) {
      return;
    }

    const MAX_HEIGHT = 180;
    composer.style.height = "0px";
    const nextHeight = Math.min(composer.scrollHeight, MAX_HEIGHT);
    composer.style.height = `${nextHeight}px`;
    composer.style.overflowY = composer.scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
  }, [input]);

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
        setIsSuperAdmin(false);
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
    if (typeof window === "undefined") {
      return;
    }

    const queryParams = new URLSearchParams(window.location.search);
    const checkoutSuccess = queryParams.get("checkout") === "success";
    const openSubscriptions = queryParams.get("open_subscriptions") === "1";
    const openSettingsAccount = queryParams.get("settings") === "account";
    const hasPendingCreditCheckout =
      window.sessionStorage.getItem("echo4_credit_checkout_pending") === "1";
    const creditsSuccess =
      queryParams.get("credits") === "success" && hasPendingCreditCheckout;

    if (!checkoutSuccess && !creditsSuccess && !openSubscriptions && !openSettingsAccount) {
      return;
    }

    if (creditsSuccess) {
      window.sessionStorage.removeItem("echo4_credit_checkout_pending");
    }

    setPendingQueryAction({
      checkoutSuccess,
      creditsSuccess,
      openSubscriptions,
      openSettingsAccount,
    });
  }, []);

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
    if (!editingMessageId) {
      return;
    }

    const editedMessageStillExists = messages.some(
      (message) => message.id === editingMessageId
    );

    if (!editedMessageStillExists) {
      setEditingMessageId(null);
      setEditingMessageValue("");
    }
  }, [editingMessageId, messages]);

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

      const clickedInsideAccountDropdown =
        (accountDropdownButtonRef.current?.contains(target) ?? false) ||
        (accountDropdownMenuRef.current?.contains(target) ?? false);

      if (clickedInsideAccountDropdown) {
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
        target.closest("[data-account-dropdown-menu]") ||
        target.closest("[data-account-dropdown-button]")
      ) {
        return;
      }

      setOpenActionsConversationId(null);
      actionsAnchorButtonRef.current = null;
      setActionsAnchorRect(null);
      setOpenProjectActionsProjectId(null);
      setProjectActionsAnchorRect(null);
      setIsAccountDropdownOpen(false);
      setAccountDropdownAnchorRect(null);
    };

    document.addEventListener("mousedown", handleOutsideMenuClick);
    return () => document.removeEventListener("mousedown", handleOutsideMenuClick);
  }, []);

  useEffect(() => {
    if (!openActionsConversationId) {
      return;
    }

    const updateAnchor = () => {
      const anchorButton = actionsAnchorButtonRef.current;

      if (!anchorButton || !anchorButton.isConnected) {
        actionsAnchorButtonRef.current = null;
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
    if (!isAccountDropdownOpen) {
      return;
    }

    const updateAnchor = () => {
      const anchorButton = accountDropdownButtonRef.current;
      if (!anchorButton) {
        setIsAccountDropdownOpen(false);
        setAccountDropdownAnchorRect(null);
        return;
      }

      setAccountDropdownAnchorRect(anchorButton.getBoundingClientRect());
    };

    updateAnchor();
    window.addEventListener("resize", updateAnchor);
    window.addEventListener("scroll", updateAnchor, true);

    return () => {
      window.removeEventListener("resize", updateAnchor);
      window.removeEventListener("scroll", updateAnchor, true);
    };
  }, [isAccountDropdownOpen]);

  useEffect(() => {
    if (
      !isAccountDropdownOpen &&
      !isSettingsModalOpen &&
      !isManageAccountModalOpen &&
      !isSubscriptionPlansModalOpen &&
      !isCheckoutSuccessModalOpen &&
      !isBuyCreditsModalOpen &&
      !isCreditsTopUpSuccessModalOpen
    ) {
      return;
    }

    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }

      if (isManageAccountModalOpen) {
        if (isManagePasswordModalOpen) {
          if (savingManagePassword) {
            return;
          }
          setIsManagePasswordModalOpen(false);
          setManageCurrentPassword("");
          setManageNewPassword("");
          setManageConfirmPassword("");
          return;
        }
        if (
          savingManageName ||
          savingManageEmail ||
          savingManagePassword ||
          cancelingSubscription ||
          resumingSubscription ||
          openingBillingPortal
        ) {
          return;
        }
        setIsManageAccountModalOpen(false);
        return;
      }

      if (isCheckoutSuccessModalOpen) {
        setIsCheckoutSuccessModalOpen(false);
        return;
      }

      if (isSubscriptionPlansModalOpen) {
        setIsSubscriptionPlansModalOpen(false);
        return;
      }

      if (isBuyCreditsModalOpen) {
        setIsBuyCreditsModalOpen(false);
        return;
      }

      if (isCreditsTopUpSuccessModalOpen) {
        setIsCreditsTopUpSuccessModalOpen(false);
        return;
      }

      if (isDeleteAllConversationsModalOpen) {
        if (deletingAllConversations) {
          return;
        }
        setIsDeleteAllConversationsModalOpen(false);
        return;
      }

      if (isDeleteAccountModalOpen) {
        if (deletingAccount) {
          return;
        }
        setIsDeleteAccountModalOpen(false);
        setDeleteAccountConfirmText("");
        return;
      }

      if (isSettingsModalOpen) {
        if (
          updatingLanguage ||
          savingMemoryPreferences ||
          clearingGlobalMemory ||
          clearingConversationMemory ||
          loadingBillingInvoices ||
          loadingCreditLedger ||
          loadingUsageAnalytics ||
          deletingAllConversations ||
          restoringArchivedConversationId !== null ||
          deletingArchivedConversationId !== null ||
          deletingAccount ||
          openingBillingPortal ||
          resumingSubscription
        ) {
          return;
        }
        setIsSettingsModalOpen(false);
        setIsManageAccountModalOpen(false);
        return;
      }

      setIsAccountDropdownOpen(false);
      setAccountDropdownAnchorRect(null);
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [
    cancelingSubscription,
    resumingSubscription,
    openingBillingPortal,
    isAccountDropdownOpen,
    isBuyCreditsModalOpen,
    isCreditsTopUpSuccessModalOpen,
    isDeleteAllConversationsModalOpen,
    isDeleteAccountModalOpen,
    isCheckoutSuccessModalOpen,
    isManageAccountModalOpen,
    isManagePasswordModalOpen,
    isSubscriptionPlansModalOpen,
    isSettingsModalOpen,
    deletingAccount,
    savingManageEmail,
    savingManageName,
    savingManagePassword,
    savingMemoryPreferences,
    clearingGlobalMemory,
    clearingConversationMemory,
    loadingBillingInvoices,
    loadingCreditLedger,
    loadingUsageAnalytics,
    deletingAllConversations,
    restoringArchivedConversationId,
    deletingArchivedConversationId,
    updatingLanguage,
  ]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    const loadInitialData = async () => {
      await Promise.all([loadConversations(), loadProjects()]);
      await Promise.all([loadProfile(), loadChatAccess(), loadAdminRole()]);
    };

    void loadInitialData();
  }, [
    isAuthenticated,
    loadAdminRole,
    loadChatAccess,
    loadConversations,
    loadProfile,
    loadProjects,
  ]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    if (isNewChatDraft) {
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
  }, [currentConversationId, isAuthenticated, isNewChatDraft, loadMessages]);

  useEffect(() => {
    setCopiedConversation(false);
  }, [currentConversationId]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    if (!currentConversationId) {
      return;
    }

    if (!conversations.some((item) => item.id === currentConversationId)) {
      return;
    }

    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(LAST_CHAT_CONVERSATION_STORAGE_KEY, currentConversationId);
      }
    } catch {
      // ignore storage write errors
    }
  }, [conversations, currentConversationId, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    if (isNewChatDraft) {
      if (currentConversationId !== null) {
        setCurrentConversationId(null);
      }
      return;
    }

    if (!currentConversationId) {
      let storedId: string | null = null;
      try {
        if (typeof window !== "undefined") {
          const rawStored = window.localStorage.getItem(LAST_CHAT_CONVERSATION_STORAGE_KEY);
          storedId = rawStored && rawStored.trim().length > 0 ? rawStored : null;
        }
      } catch {
        storedId = null;
      }

      if (storedId && conversations.some((item) => item.id === storedId)) {
        setCurrentConversationId(storedId);
      } else if (conversations[0]?.id) {
        setCurrentConversationId(conversations[0].id);
      }
      return;
    }

    const existsInChat = conversations.some((item) => item.id === currentConversationId);
    if (!existsInChat) {
      setCurrentConversationId(conversations[0]?.id ?? null);
    }
  }, [conversations, currentConversationId, isAuthenticated, isNewChatDraft]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    if (!pendingQueryAction) {
      return;
    }

    const applySearchParamAction = async () => {
      const {
        checkoutSuccess,
        creditsSuccess,
        openSubscriptions,
        openSettingsAccount,
      } = pendingQueryAction;

      setIsSettingsModalOpen(false);
      setIsManageAccountModalOpen(false);
      setIsSubscriptionPlansModalOpen(false);
      setIsBuyCreditsModalOpen(false);
      setIsAccountDropdownOpen(false);
      setAccountDropdownAnchorRect(null);

      if (checkoutSuccess) {
        try {
          await loadProfile();
          await loadChatAccess();
        } catch {
          // no-op
        }
      }

      if (checkoutSuccess) {
        setIsCheckoutSuccessModalOpen(true);
      }

      if (creditsSuccess) {
        const baselineCredits =
          typeof creditsRef.current === "number" ? creditsRef.current : 0;
        let creditsApplied = false;

        for (let attempt = 0; attempt < 8; attempt += 1) {
          let latestCredits: number | null = null;

          try {
            await loadProfile();
            latestCredits = await loadChatAccess();
          } catch {
            latestCredits = null;
          }

          if (
            typeof latestCredits === "number" &&
            latestCredits > baselineCredits
          ) {
            creditsApplied = true;
            break;
          }

          if (attempt < 7) {
            await new Promise((resolve) => window.setTimeout(resolve, 1200));
          }
        }

        setCreditsTopUpApplied(creditsApplied);
        setIsCreditsTopUpSuccessModalOpen(true);
      }

      if (openSubscriptions) {
        setIsSubscriptionPlansModalOpen(true);
      }

      if (openSettingsAccount) {
        await Promise.all([
          loadProfile(),
          loadChatAccess(),
          loadArchivedConversations(),
          loadBillingInvoices(),
          loadCreditLedger(),
          loadUsageAnalytics(),
        ]);
        setActiveSettingsTab("account");
        setIsSettingsModalOpen(true);
      }

      if (typeof window !== "undefined") {
        window.history.replaceState({}, "", "/chat");
      }
      setPendingQueryAction(null);
    };

    void applySearchParamAction();
  }, [
    isAuthenticated,
    loadChatAccess,
    loadArchivedConversations,
    loadBillingInvoices,
    loadCreditLedger,
    loadUsageAnalytics,
    loadProfile,
    pendingQueryAction,
  ]);

  useEffect(() => {
    if (!isCreditsTopUpSuccessModalOpen || !creditsTopUpApplied) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setIsCreditsTopUpSuccessModalOpen(false);
    }, 3200);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [creditsTopUpApplied, isCreditsTopUpSuccessModalOpen]);

  useEffect(() => {
    creditsRef.current = credits;
  }, [credits]);

  const handleSelectConversation = (conversationId: string) => {
    setIsNewChatDraft(false);
    setCurrentConversationId(conversationId);
    setMobileSidebarOpen(false);
    closeAccountDropdown();
    setEditingMessageId(null);
    setEditingMessageValue("");
    setRegeneratingMessageId(null);
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);
    setOpenProjectActionsProjectId(null);
    setProjectActionsAnchorRect(null);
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
    if (creatingConversation) {
      return;
    }

    setCreatingConversation(true);
    setError("");
    try {
      setIsNewChatDraft(true);
      setCurrentConversationId(null);
      setMessages([]);
      setEditingMessageId(null);
      setEditingMessageValue("");
      setRegeneratingMessageId(null);
      setMobileSidebarOpen(false);
      setOpenActionsConversationId(null);
      setActionsAnchorRect(null);
      setOpenProjectActionsProjectId(null);
      setProjectActionsAnchorRect(null);
      setRenamingConversationId(null);
    } finally {
      setCreatingConversation(false);
    }
  };

  const handleStartRenameConversation = (conversation: Conversation) => {
    setError("");
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);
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

  const loadArchivedConversationMessages = useCallback(async (conversationId: string) => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError) {
      setError(sessionError.message);
      return;
    }

    if (!session?.user) {
      setError("You must be logged in to view archived conversations.");
      return;
    }

    setLoadingArchivedConversationId(conversationId);

    try {
      const { data, error: messagesError } = await supabase
        .from("messages")
        .select("id, role, content, type, file_url, metadata, attachments, created_at")
        .eq("conversation_id", conversationId)
        .eq("user_id", session.user.id)
        .order("created_at", { ascending: true });

      if (messagesError) {
        throw new Error(messagesError.message);
      }

      const nextMessages: ChatMessage[] = (
        (data as Record<string, unknown>[] | null) ?? []
      ).map((message): ChatMessage => {
        const role: ChatMessage["role"] =
          message.role === "assistant" ? "assistant" : "user";
        const type: ChatMessage["type"] =
          message.type === "image" || message.type === "audio"
            ? message.type
            : "text";

        return {
          id: typeof message.id === "string" ? message.id : crypto.randomUUID(),
          role,
          content: typeof message.content === "string" ? message.content : "",
          type,
          file_url: typeof message.file_url === "string" ? message.file_url : null,
          created_at:
            typeof message.created_at === "string" ? message.created_at : null,
          metadata:
            typeof message.metadata === "object"
              ? (message.metadata as Record<string, unknown>)
              : null,
          attachments: parseMessageAttachments(message.attachments),
          status: "done",
        };
      });

      setArchivedConversationMessagesById((previous) => ({
        ...previous,
        [conversationId]: nextMessages,
      }));
    } catch (loadArchivedMessagesError) {
      const messageText =
        loadArchivedMessagesError instanceof Error
          ? loadArchivedMessagesError.message
          : "Failed to load archived conversation messages.";
      setError(messageText);
    } finally {
      setLoadingArchivedConversationId((previous) =>
        previous === conversationId ? null : previous
      );
    }
  }, []);

  const handleArchiveConversation = async (conversation: Conversation) => {
    if (archivingConversationId) {
      return;
    }

    const previousConversations = conversations;
    const previousMessages = messages;
    const previousCurrentConversationId = currentConversationId;

    const nextConversations = conversations.filter((item) => item.id !== conversation.id);
    const nextCurrentConversationId =
      currentConversationId === conversation.id ? (nextConversations[0]?.id ?? null) : currentConversationId;

    setArchivingConversationId(conversation.id);
    setError("");
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);
    setConversations(nextConversations);
    setCurrentConversationId(nextCurrentConversationId);

    if (currentConversationId === conversation.id) {
      setMessages([]);
      setEditingMessageId(null);
      setEditingMessageValue("");
      setRegeneratingMessageId(null);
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
        throw new Error("You must be logged in to archive a conversation.");
      }

      const nowIso = new Date().toISOString();
      const { error: archiveError } = await supabase
        .from("conversations")
        .update({
          is_archived: true,
          archived_at: nowIso,
          is_pinned: false,
          pinned_at: null,
          project_id: null,
        })
        .eq("id", conversation.id)
        .eq("user_id", session.user.id)
        .eq("is_archived", false);

      if (archiveError) {
        throw new Error(archiveError.message);
      }

      if (isSettingsModalOpen) {
        await loadArchivedConversations();
      }

      setSettingsStatusMessage("Conversation archived.");
    } catch (archiveConversationError) {
      setConversations(previousConversations);
      setMessages(previousMessages);
      setCurrentConversationId(previousCurrentConversationId);
      const messageText =
        archiveConversationError instanceof Error
          ? archiveConversationError.message
          : "Failed to archive conversation.";
      setError(messageText);
    } finally {
      setArchivingConversationId(null);
    }
  };

  const handleToggleArchivedConversationRead = async (conversationId: string) => {
    setOpenArchivedConversationId((previous) =>
      previous === conversationId ? null : conversationId
    );

    if (archivedConversationMessagesById[conversationId]) {
      return;
    }

    await loadArchivedConversationMessages(conversationId);
  };

  const handleUnarchiveConversation = async (conversation: Conversation) => {
    if (restoringArchivedConversationId || deletingArchivedConversationId) {
      return;
    }

    setRestoringArchivedConversationId(conversation.id);
    setError("");
    setSettingsStatusMessage("");

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to unarchive conversations.");
      }

      const { error: unarchiveError } = await supabase
        .from("conversations")
        .update({
          is_archived: false,
          archived_at: null,
        })
        .eq("id", conversation.id)
        .eq("user_id", session.user.id)
        .eq("is_archived", true);

      if (unarchiveError) {
        throw new Error(unarchiveError.message);
      }

      setArchivedConversations((previous) =>
        previous.filter((item) => item.id !== conversation.id)
      );
      setArchivedConversationMessagesById((previous) => {
        const next = { ...previous };
        delete next[conversation.id];
        return next;
      });
      setOpenArchivedConversationId((previous) =>
        previous === conversation.id ? null : previous
      );
      setSettingsStatusMessage("Conversation unarchived.");
      await loadConversations();
    } catch (unarchiveConversationError) {
      const messageText =
        unarchiveConversationError instanceof Error
          ? unarchiveConversationError.message
          : "Failed to unarchive conversation.";
      setError(messageText);
    } finally {
      setRestoringArchivedConversationId(null);
    }
  };

  const handleDeleteArchivedConversation = async (conversation: Conversation) => {
    if (deletingArchivedConversationId || restoringArchivedConversationId) {
      return;
    }

    setDeletingArchivedConversationId(conversation.id);
    setError("");
    setSettingsStatusMessage("");

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to delete archived conversations.");
      }

      const { error: deleteMessagesError } = await supabase
        .from("messages")
        .delete()
        .eq("conversation_id", conversation.id)
        .eq("user_id", session.user.id);

      if (deleteMessagesError) {
        throw new Error(deleteMessagesError.message);
      }

      const { error: deleteConversationError } = await supabase
        .from("conversations")
        .delete()
        .eq("id", conversation.id)
        .eq("user_id", session.user.id)
        .eq("is_archived", true);

      if (deleteConversationError) {
        throw new Error(deleteConversationError.message);
      }

      setArchivedConversations((previous) =>
        previous.filter((item) => item.id !== conversation.id)
      );
      setArchivedConversationMessagesById((previous) => {
        const next = { ...previous };
        delete next[conversation.id];
        return next;
      });
      setOpenArchivedConversationId((previous) =>
        previous === conversation.id ? null : previous
      );
      setSettingsStatusMessage("Archived conversation deleted.");
    } catch (deleteArchivedConversationError) {
      const messageText =
        deleteArchivedConversationError instanceof Error
          ? deleteArchivedConversationError.message
          : "Failed to delete archived conversation.";
      setError(messageText);
    } finally {
      setDeletingArchivedConversationId(null);
    }
  };

  const handleDeleteAllConversations = async () => {
    if (deletingAllConversations) {
      return;
    }

    setDeletingAllConversations(true);
    setError("");
    setSettingsStatusMessage("");

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to delete all discussions.");
      }

      const { data: conversationsData, error: conversationsError } = await supabase
        .from("conversations")
        .select("id")
        .eq("user_id", session.user.id);

      if (conversationsError) {
        throw new Error(conversationsError.message);
      }

      const conversationIds = (
        ((conversationsData as Array<{ id: string }> | null) ?? [])
          .map((row) => row.id)
          .filter((id) => typeof id === "string" && id.length > 0)
      );

      const BATCH_SIZE = 100;

      for (let index = 0; index < conversationIds.length; index += BATCH_SIZE) {
        const batch = conversationIds.slice(index, index + BATCH_SIZE);
        if (batch.length === 0) {
          continue;
        }

        const { error: deleteMessagesError } = await supabase
          .from("messages")
          .delete()
          .eq("user_id", session.user.id)
          .in("conversation_id", batch);

        if (deleteMessagesError) {
          throw new Error(deleteMessagesError.message);
        }
      }

      const { error: deleteConversationsError } = await supabase
        .from("conversations")
        .delete()
        .eq("user_id", session.user.id);

      if (deleteConversationsError) {
        throw new Error(deleteConversationsError.message);
      }

      setConversations([]);
      setMessages([]);
      setCurrentConversationId(null);
      setArchivedConversations([]);
      setArchivedConversationMessagesById({});
      setOpenArchivedConversationId(null);
      setIsDeleteAllConversationsModalOpen(false);
      setSettingsStatusMessage("All discussions were deleted.");
    } catch (deleteAllError) {
      const messageText =
        deleteAllError instanceof Error
          ? deleteAllError.message
          : "Failed to delete all discussions.";
      setError(messageText);
    } finally {
      setDeletingAllConversations(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deletingAccount) {
      return;
    }

    if (deleteAccountConfirmText.trim().toUpperCase() !== "DELETE") {
      setManageStatusMessage("Type DELETE to confirm permanent account deletion.");
      return;
    }

    setDeletingAccount(true);
    setError("");
    setManageStatusMessage("");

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

      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          confirmation_text: deleteAccountConfirmText,
        }),
      });

      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to delete account.");
      }

      await supabase.auth.signOut({ scope: "global" });
      setIsDeleteAccountModalOpen(false);
      setDeleteAccountConfirmText("");
      setIsManageAccountModalOpen(false);
      setIsSettingsModalOpen(false);
      closeAccountDropdown();
      router.replace("/login?account_deleted=1");
    } catch (deleteAccountError) {
      const messageText =
        deleteAccountError instanceof Error
          ? deleteAccountError.message
          : "Failed to delete account.";
      setManageStatusMessage(messageText);
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleDeleteConversation = async (
    targetConversation: Conversation,
    options?: { restoreModalOnError?: boolean }
  ) => {
    if (deletingConversation) {
      return;
    }

    const restoreModalOnError = options?.restoreModalOnError ?? true;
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
      if (restoreModalOnError) {
        setConversationToDelete(targetConversation);
      }

      const messageText =
        deleteConversationError instanceof Error
          ? deleteConversationError.message
          : "Failed to delete conversation.";
      setError(messageText);
    } finally {
      setDeletingConversation(false);
    }
  };

  const handleConfirmDeleteConversation = async () => {
    if (!conversationToDelete || deletingConversation) {
      return;
    }

    await handleDeleteConversation(conversationToDelete, {
      restoreModalOnError: true,
    });
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) {
      return;
    }

    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  };

  const getCopyContentForMessage = (message: ChatMessage) => {
    const messageText =
      typeof message.content === "string" ? message.content.trim() : "";
    if (messageText.length > 0 && !messageText.startsWith("[Image]")) {
      return messageText;
    }

    const attachmentUrls = (message.attachments ?? [])
      .filter((attachment) => attachment.type === "image")
      .map((attachment) => attachment.url);

    if (attachmentUrls.length > 0) {
      return attachmentUrls.join("\n");
    }

    return "";
  };

  const handleCopyConversation = async () => {
    if (!currentConversationId) {
      setError("Select a conversation first.");
      return;
    }

    if (typeof navigator === "undefined" || !navigator.clipboard) {
      setError("Clipboard is not available in this browser.");
      return;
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
        throw new Error("Unauthorized. Please log in again.");
      }

      const { data, error: messagesError } = await supabase
        .from("messages")
        .select("role, content, created_at, type, file_url, attachments")
        .eq("user_id", session.user.id)
        .eq("conversation_id", currentConversationId)
        .order("created_at", { ascending: true });

      if (messagesError) {
        throw new Error(messagesError.message);
      }

      const rows = ((data as Array<{
        role: string;
        content: string | null;
        created_at: string | null;
        type: string | null;
        file_url: string | null;
        attachments?: unknown;
      }> | null) ?? [])
        .filter((row) => row.role === "user" || row.role === "assistant")
        .sort(
          (left, right) =>
            parseTimestamp(left.created_at) - parseTimestamp(right.created_at)
        );

      if (rows.length === 0) {
        throw new Error("No messages to export in this conversation.");
      }

      const formattedMessages = rows
        .map((row) => {
          const roleLabel = row.role === "assistant" ? "Assistant" : "User";
          const formattedTimestamp = formatConversationExportTimestamp(
            row.created_at
          );

          let messageContent =
            typeof row.content === "string" ? row.content.trim() : "";

          if (!messageContent) {
            const attachmentUrls = parseMessageAttachments(row.attachments)
              .filter((attachment) => attachment.type === "image")
              .map((attachment) => attachment.url);

            if (attachmentUrls.length > 0) {
              messageContent = `[Image attachments]\n${attachmentUrls.join("\n")}`;
            } else if (typeof row.file_url === "string" && row.file_url.trim().length > 0) {
              messageContent = row.file_url.trim();
            } else if (row.type === "audio") {
              messageContent = "[Audio message]";
            } else {
              messageContent = "[No content]";
            }
          }

          return `[${formattedTimestamp}] ${roleLabel}:\n${messageContent}`;
        })
        .join("\n\n");

      const exportPayload = [
        `Conversation ID: ${currentConversationId}`,
        `Exported at: ${formatConversationExportTimestamp(new Date().toISOString())}`,
        "",
        formattedMessages,
      ].join("\n");

      await navigator.clipboard.writeText(exportPayload);
      setError("");
      setCopiedConversation(true);
      window.setTimeout(() => {
        setCopiedConversation(false);
      }, 1600);
    } catch (copyConversationError) {
      const messageText =
        copyConversationError instanceof Error
          ? copyConversationError.message
          : "Failed to copy conversation.";
      setError(messageText);
    }
  };

  const handleCopyMessage = async (message: ChatMessage) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      setError("Clipboard is not available in this browser.");
      return;
    }

    const copyText = getCopyContentForMessage(message);
    if (!copyText) {
      setError("Nothing to copy for this message.");
      return;
    }

    try {
      await navigator.clipboard.writeText(copyText);
      setCopiedMessageId(message.id);
      window.setTimeout(() => {
        setCopiedMessageId((current) => (current === message.id ? null : current));
      }, 1400);
    } catch {
      setError("Failed to copy message.");
    }
  };

  const handleStartEditMessage = (message: ChatMessage) => {
    if (message.role !== "user" || message.status === "loading") {
      return;
    }

    setError("");
    setEditingMessageId(message.id);
    setEditingMessageValue(
      typeof message.content === "string" ? message.content : ""
    );
  };

  const handleCancelEditMessage = () => {
    if (regeneratingMessageId) {
      return;
    }

    setEditingMessageId(null);
    setEditingMessageValue("");
  };

  const handleSaveAndRegenerateMessage = async (messageId: string) => {
    if (regeneratingMessageId) {
      return;
    }

    if (!currentConversationId) {
      setError("Select a conversation first.");
      return;
    }

    const nextContent = editingMessageValue.trim();
    if (!nextContent) {
      setError("Message content cannot be empty.");
      return;
    }

    if (nextContent.length > CHAT_MESSAGE_CHAR_LIMIT) {
      setError(`Message must be ${CHAT_MESSAGE_CHAR_LIMIT} characters or fewer.`);
      return;
    }

    if (!hasChatAccess) {
      setIsUpgradeOverlayOpen(true);
      setError(
        isSubscriptionCreditsExhausted
          ? "No credits remaining for this billing period."
          : "Upgrade to continue."
      );
      return;
    }

    const previousMessagesSnapshot = messages;
    const editedMessageIndex = previousMessagesSnapshot.findIndex(
      (message) => message.id === messageId
    );

    if (editedMessageIndex < 0) {
      setError("Message not found.");
      return;
    }

    const editedMessage = previousMessagesSnapshot[editedMessageIndex];
    if (editedMessage.role !== "user") {
      setError("Only user messages can be edited.");
      return;
    }

    const immediateNextMessage = previousMessagesSnapshot[editedMessageIndex + 1] ?? null;
    const assistantMessageToReplace =
      immediateNextMessage?.role === "assistant" ? immediateNextMessage : null;
    const optimisticAssistantMessageId =
      assistantMessageToReplace?.id ?? `temp-regen-assistant-${Date.now()}`;
    const optimisticAssistantCreatedAt =
      assistantMessageToReplace?.created_at ?? new Date().toISOString();

    setMessages(() => {
      const updatedMessages = [
        ...previousMessagesSnapshot.slice(0, editedMessageIndex),
        {
          ...editedMessage,
          content: nextContent,
          status: "done" as const,
        },
      ];

      if (assistantMessageToReplace) {
        updatedMessages.push({
          ...assistantMessageToReplace,
          content: "",
          type: "text",
          file_url: null,
          attachments: null,
          status: "loading",
        });
      } else {
        updatedMessages.push({
          id: optimisticAssistantMessageId,
          role: "assistant",
          content: "",
          type: "text",
          file_url: null,
          created_at: optimisticAssistantCreatedAt,
          metadata: null,
          attachments: null,
          status: "loading",
        });
      }

      return updatedMessages;
    });

    setRegeneratingMessageId(messageId);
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

      const response = await fetch("/api/chat/edit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          conversation_id: currentConversationId,
          message_id: messageId,
          content: nextContent,
          selected_model: effectiveSelectedModel,
        }),
      });

      if (!response.ok) {
        let errorText = "Failed to regenerate response.";

        try {
          const errorPayload = (await response.json()) as {
            error?: string;
            paywall?: boolean;
            reason?: string | null;
            active_plan?: {
              id?: string;
              display_name?: string | null;
              status?: string | null;
              current_period_end?: string | null;
            } | null;
          };
          if (typeof errorPayload.error === "string" && errorPayload.error.trim()) {
            errorText = errorPayload.error;
          }
          if (errorPayload.paywall) {
            setChatAccessReason(
              typeof errorPayload.reason === "string" ? errorPayload.reason : null
            );
            if (errorPayload.active_plan && typeof errorPayload.active_plan === "object") {
              const activePlanDisplayName =
                typeof errorPayload.active_plan.display_name === "string" &&
                errorPayload.active_plan.display_name.trim().length > 0
                  ? errorPayload.active_plan.display_name
                  : typeof errorPayload.active_plan.id === "string" &&
                      errorPayload.active_plan.id.trim().length > 0
                    ? errorPayload.active_plan.id
                    : null;

              if (activePlanDisplayName) {
                setSubscriptionName(activePlanDisplayName);
              }
              if (typeof errorPayload.active_plan.status === "string") {
                setSubscriptionStatus(errorPayload.active_plan.status);
              }
              if (typeof errorPayload.active_plan.current_period_end === "string") {
                setSubscriptionRenewalDate(errorPayload.active_plan.current_period_end);
              }
            }
            setIsUpgradeOverlayOpen(true);
          }
        } catch {
          // no-op
        }

        throw new Error(errorText);
      }

      if (!response.body) {
        throw new Error("Streaming is unavailable in this browser.");
      }

      setEditingMessageId(null);
      setEditingMessageValue("");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffered = "";
      let streamedAnyDelta = false;
      let streamCompleted = false;
      let streamAssistantMessageId = optimisticAssistantMessageId;
      let finalConversationId = currentConversationId;

      const applyStreamEvent = (event: ChatStreamEvent) => {
        if (
          typeof event.assistant_message_id === "string" &&
          event.assistant_message_id.trim().length > 0 &&
          event.assistant_message_id !== streamAssistantMessageId
        ) {
          const nextAssistantMessageId = event.assistant_message_id;
          setMessages((previous) =>
            previous.map((chatMessage) =>
              chatMessage.id === streamAssistantMessageId
                ? { ...chatMessage, id: nextAssistantMessageId }
                : chatMessage
            )
          );
          streamAssistantMessageId = nextAssistantMessageId;
        }

        if (event.type === "delta") {
          if (typeof event.text !== "string" || event.text.length === 0) {
            return;
          }

          streamedAnyDelta = true;
          setMessages((previous) =>
            previous.map((chatMessage) =>
              chatMessage.id === streamAssistantMessageId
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
              : "Failed to regenerate response."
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
          setTrialMessagesRemaining(event.credits_remaining);
        }

        if (typeof event.model === "string" && event.model.trim().length > 0) {
          if (isSuperAdmin) {
            setSuperAdminSelectedModel(event.model);
          } else if (isChatModelId(event.model)) {
            setSelectedModel(event.model);
          }
        }

        if (isSuperAdmin) {
          const telemetry = parseSuperAdminTelemetryFromEvent(event, effectiveSelectedModel);
          if (telemetry) {
            setLatestSuperAdminTelemetry(telemetry);
            setSuperAdminTelemetryHistory((current) => [telemetry, ...current].slice(0, 40));
          }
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
        throw new Error("The assistant returned an empty response.");
      }

      setMessages((previous) =>
        previous.map((chatMessage) =>
          chatMessage.id === streamAssistantMessageId
            ? {
                ...chatMessage,
                content: chatMessage.content ?? "",
                status: "done",
              }
            : chatMessage
        )
      );
      setCurrentConversationId(finalConversationId);

      await Promise.all([
        loadMessages(finalConversationId),
        loadConversations(),
        loadChatAccess(),
      ]);
    } catch (editError) {
      const messageText =
        editError instanceof Error ? editError.message : "Failed to regenerate response.";
      setError(messageText);
      void loadMessages(currentConversationId);
      void loadConversations();
      void loadChatAccess();
    } finally {
      setRegeneratingMessageId(null);
    }
  };

  const closeAccountDropdown = () => {
    setIsAccountDropdownOpen(false);
    setAccountDropdownAnchorRect(null);
  };

  const openSettingsLightbox = () => {
    setSettingsStatusMessage("");
    setManageStatusMessage("");
    setActiveSettingsTab("general");
    setIsCustomInstructionsEditing(false);
    setIsManageProfileEditing(false);
    setIsManagePasswordModalOpen(false);
    setManageCurrentPassword("");
    setManageNewPassword("");
    setManageConfirmPassword("");
    setManageName(accountDisplayName);
    setManageEmail(userEmail ?? "");
    closeAccountDropdown();
    setIsSettingsModalOpen(true);
    void (async () => {
      await Promise.all([
        loadProfile(),
        loadArchivedConversations(),
        loadChatAccess(),
        loadBillingInvoices(),
        loadCreditLedger(),
        loadUsageAnalytics(),
      ]);
    })();
  };

  const handleOpenArenaMode = () => {
    try {
      if (typeof window !== "undefined" && currentConversationId) {
        window.localStorage.setItem(LAST_CHAT_CONVERSATION_STORAGE_KEY, currentConversationId);
      }
    } catch {
      // ignore storage write errors
    }

    setMobileSidebarOpen(false);
    setOpenActionsConversationId(null);
    setActionsAnchorRect(null);
    setOpenProjectActionsProjectId(null);
    setProjectActionsAnchorRect(null);
    router.push("/ekoarena");
  };

  const closeSettingsLightbox = () => {
    if (
      updatingLanguage ||
      savingMemoryPreferences ||
      clearingGlobalMemory ||
      clearingConversationMemory ||
      loadingMemoryItems ||
      loadingBillingInvoices ||
      loadingCreditLedger ||
      loadingUsageAnalytics ||
      loadingAccountSessions ||
      openingBillingPortal ||
      resumingSubscription ||
      revokingAllSessions ||
      deletingAllConversations ||
      restoringArchivedConversationId !== null ||
      deletingArchivedConversationId !== null ||
      deletingAccount
    ) {
      return;
    }
    setIsSettingsModalOpen(false);
    setIsCustomInstructionsEditing(false);
    setIsManageAccountModalOpen(false);
    setIsManagePasswordModalOpen(false);
    setIsDeleteAllConversationsModalOpen(false);
    setIsDeleteAccountModalOpen(false);
    setDeleteAccountConfirmText("");
  };

  const loadAccountSessions = async () => {
    setLoadingAccountSessions(true);
    setManageStatusMessage("");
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
        throw new Error("Unauthorized. Please sign in again.");
      }

      const response = await fetch("/api/account/sessions", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json().catch(() => ({}))) as AccountSessionsResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load account sessions.");
      }

      setSessionsFeatureAvailable(payload.available !== false);
      setAccountSessions(Array.isArray(payload.sessions) ? payload.sessions : []);
    } catch (loadSessionsError) {
      const messageText =
        loadSessionsError instanceof Error
          ? loadSessionsError.message
          : "Failed to load account sessions.";
      setManageStatusMessage(messageText);
      setError(messageText);
      setSessionsFeatureAvailable(false);
      setAccountSessions([]);
    } finally {
      setLoadingAccountSessions(false);
    }
  };

  const openManageAccountLightbox = () => {
    setManageStatusMessage("");
    setIsManageProfileEditing(false);
    setIsManagePasswordModalOpen(false);
    setManageCurrentPassword("");
    setManageNewPassword("");
    setManageConfirmPassword("");
    setManageName(accountDisplayName);
    setManageEmail(userEmail ?? "");
    setDeleteAccountConfirmText("");
    setIsDeleteAccountModalOpen(false);
    setSessionsFeatureAvailable(true);
    setIsManageAccountModalOpen(true);
    void loadAccountSessions();
    void loadBillingInvoices();
  };

  const closeManageAccountLightbox = () => {
    if (
      savingManageName ||
      savingManageEmail ||
      savingManagePassword ||
      loadingAccountSessions ||
      revokingAllSessions ||
      cancelingSubscription ||
      resumingSubscription ||
      openingBillingPortal ||
      deletingAccount ||
      isDeleteAccountModalOpen ||
      isManagePasswordModalOpen
    ) {
      return;
    }
    setIsManageAccountModalOpen(false);
  };

  const openSubscriptionPlansLightbox = () => {
    closeAccountDropdown();
    setIsSettingsModalOpen(false);
    setIsManageAccountModalOpen(false);
    setIsBuyCreditsModalOpen(false);
    setIsSubscriptionPlansModalOpen(true);
  };

  const closeSubscriptionPlansLightbox = () => {
    setIsSubscriptionPlansModalOpen(false);
  };

  const goToPricingPage = () => {
    openSubscriptionPlansLightbox();
  };

  const openBuyCreditsLightbox = () => {
    closeAccountDropdown();
    setIsSettingsModalOpen(false);
    setIsManageAccountModalOpen(false);
    setIsSubscriptionPlansModalOpen(false);
    setIsBuyCreditsModalOpen(true);
  };

  const closeBuyCreditsLightbox = () => {
    setIsBuyCreditsModalOpen(false);
  };

  const handleLanguageChange = async (nextLanguage: string) => {
    setDefaultLanguage(nextLanguage);
    setSettingsStatusMessage("");
    setError("");
    setUpdatingLanguage(true);

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to update language.");
      }

      const { error: updateError } = await supabase
        .from("profiles")
        .update({ default_language: nextLanguage })
        .eq("id", session.user.id);

      if (updateError) {
        throw new Error(updateError.message);
      }

      setSettingsStatusMessage("Language updated.");
    } catch (updateLanguageError) {
      const messageText =
        updateLanguageError instanceof Error
          ? updateLanguageError.message
          : "Failed to update language.";
      setError(messageText);
    } finally {
      setUpdatingLanguage(false);
    }
  };

  const handleSaveMemoryPreferences = async () => {
    setSettingsStatusMessage("");
    setError("");
    setSavingMemoryPreferences(true);
    const normalizedCustomInstructions = customInstructions.trim();

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to update memory settings.");
      }

      const { error: profileUpdateError } = await supabase
        .from("profiles")
        .update({
          context_memory: globalMemoryEnabled,
          custom_instructions_enabled: customInstructionsEnabled,
          custom_instructions: normalizedCustomInstructions,
        })
        .eq("id", session.user.id);

      if (profileUpdateError) {
        throw new Error(profileUpdateError.message);
      }

      setSettingsStatusMessage(
        globalMemoryEnabled
          ? "AI behavior and memory settings saved."
          : "Settings saved. Global memory is disabled."
      );
      setCustomInstructions(normalizedCustomInstructions);
      setSavedCustomInstructions(normalizedCustomInstructions);
      setSavedCustomInstructionsEnabled(customInstructionsEnabled);
      setIsCustomInstructionsEditing(false);
      await loadProfile();
    } catch (memorySettingsError) {
      const messageText =
        memorySettingsError instanceof Error
          ? memorySettingsError.message
          : "Failed to save memory preferences.";
      setError(messageText);
    } finally {
      setSavingMemoryPreferences(false);
    }
  };

  const handleClearCustomInstructions = async () => {
    setSettingsStatusMessage("");
    setError("");
    setSavingMemoryPreferences(true);

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to clear custom instructions.");
      }

      const { error: profileUpdateError } = await supabase
        .from("profiles")
        .update({
          custom_instructions: "",
          custom_instructions_enabled: false,
        })
        .eq("id", session.user.id);

      if (profileUpdateError) {
        throw new Error(profileUpdateError.message);
      }

      setCustomInstructions("");
      setCustomInstructionsEnabled(false);
      setSavedCustomInstructions("");
      setSavedCustomInstructionsEnabled(false);
      setIsCustomInstructionsEditing(false);
      setSettingsStatusMessage("Custom instructions cleared.");
      await loadProfile();
    } catch (clearInstructionsError) {
      const messageText =
        clearInstructionsError instanceof Error
          ? clearInstructionsError.message
          : "Failed to clear custom instructions.";
      setError(messageText);
    } finally {
      setSavingMemoryPreferences(false);
    }
  };

  const handleCancelCustomInstructionsEdit = () => {
    if (savingMemoryPreferences || clearingGlobalMemory) {
      return;
    }

    setCustomInstructions(savedCustomInstructions);
    setCustomInstructionsEnabled(savedCustomInstructionsEnabled);
    setIsCustomInstructionsEditing(false);
  };

  const handleClearGlobalMemory = async () => {
    setSettingsStatusMessage("");
    setError("");
    setClearingGlobalMemory(true);

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to clear global memory.");
      }

      if (!session.access_token) {
        throw new Error("Missing access token.");
      }

      const response = await fetch("/api/memory/items", {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || "Failed to clear global memory.");
      }

      setMemoryProfileText("");
      setMemoryProfileUpdatedAt(null);
      setSettingsStatusMessage("Global memory cleared.");
    } catch (clearMemoryError) {
      const messageText =
        clearMemoryError instanceof Error
          ? clearMemoryError.message
          : "Failed to clear global memory.";
      setError(messageText);
    } finally {
      setClearingGlobalMemory(false);
    }
  };

  const handleClearConversationMemory = async () => {
    if (!currentConversationId) {
      setSettingsStatusMessage("Select a conversation first.");
      return;
    }

    setSettingsStatusMessage("");
    setError("");
    setClearingConversationMemory(true);

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw new Error(sessionError.message);
      }

      if (!session?.user) {
        throw new Error("You must be logged in to clear conversation memory.");
      }

      const { error: deleteError } = await supabase
        .from("conversation_summaries")
        .delete()
        .eq("user_id", session.user.id)
        .eq("conversation_id", currentConversationId);

      if (deleteError && !isMissingRelationError(deleteError)) {
        throw new Error(deleteError.message);
      }

      setSettingsStatusMessage("Conversation memory cleared for the current chat.");
    } catch (clearConversationMemoryError) {
      const messageText =
        clearConversationMemoryError instanceof Error
          ? clearConversationMemoryError.message
          : "Failed to clear conversation memory.";
      setError(messageText);
    } finally {
      setClearingConversationMemory(false);
    }
  };

  const handleStartProfileEdit = () => {
    setManageStatusMessage("");
    setManageName(accountDisplayName);
    setManageEmail(userEmail ?? "");
    setIsManageProfileEditing(true);
  };

  const handleCancelProfileEdit = () => {
    if (savingManageName || savingManageEmail) {
      return;
    }
    setManageName(accountDisplayName);
    setManageEmail(userEmail ?? "");
    setIsManageProfileEditing(false);
  };

  const handleSaveProfileInformation = async () => {
    const nextName = manageName.trim();
    const nextEmail = manageEmail.trim();
    const currentEmail = (userEmail ?? "").trim();
    const normalizedCurrentEmail = currentEmail.toLowerCase();
    const normalizedNextEmail = nextEmail.toLowerCase();

    if (!nextName) {
      setManageStatusMessage("Name is required.");
      return;
    }

    if (!nextEmail || !nextEmail.includes("@")) {
      setManageStatusMessage("Enter a valid email.");
      return;
    }

    setSavingManageName(true);
    setSavingManageEmail(true);
    setManageStatusMessage("");
    setError("");

    try {
      let hasProfileChanges = false;
      let hasEmailChange = false;

      if (nextName !== accountDisplayName) {
        const { error: updateNameError } = await supabase.auth.updateUser({
          data: { full_name: nextName },
        });

        if (updateNameError) {
          throw new Error(updateNameError.message);
        }

        setUserDisplayName(nextName);
        hasProfileChanges = true;
      }

      if (normalizedNextEmail !== normalizedCurrentEmail) {
        const { error: updateEmailError } = await supabase.auth.updateUser({
          email: nextEmail,
        });

        if (updateEmailError) {
          throw new Error(updateEmailError.message);
        }

        setUserEmail(nextEmail);
        hasProfileChanges = true;
        hasEmailChange = true;
      }

      if (!hasProfileChanges) {
        setManageStatusMessage("No changes to save.");
      } else if (hasEmailChange) {
        setManageStatusMessage("Profile updated. Confirm the email change in your inbox.");
      } else {
        setManageStatusMessage("Profile updated.");
      }

      setIsManageProfileEditing(false);
    } catch (updateProfileError) {
      const messageText =
        updateProfileError instanceof Error
          ? updateProfileError.message
          : "Failed to update profile information.";
      setError(messageText);
    } finally {
      setSavingManageName(false);
      setSavingManageEmail(false);
    }
  };

  const openChangePasswordLightbox = () => {
    setManageStatusMessage("");
    setManageCurrentPassword("");
    setManageNewPassword("");
    setManageConfirmPassword("");
    setIsManagePasswordModalOpen(true);
  };

  const closeChangePasswordLightbox = () => {
    if (savingManagePassword) {
      return;
    }
    setIsManagePasswordModalOpen(false);
    setManageCurrentPassword("");
    setManageNewPassword("");
    setManageConfirmPassword("");
  };

  const handleSavePassword = async () => {
    const currentPassword = manageCurrentPassword.trim();
    const nextPassword = manageNewPassword.trim();
    const confirmPassword = manageConfirmPassword.trim();

    if (!currentPassword) {
      setManageStatusMessage("Current password is required.");
      return;
    }

    if (nextPassword.length < 8) {
      setManageStatusMessage("New password must contain at least 8 characters.");
      return;
    }

    if (nextPassword !== confirmPassword) {
      setManageStatusMessage("New password and confirmation do not match.");
      return;
    }

    if (nextPassword === currentPassword) {
      setManageStatusMessage("New password must be different from current password.");
      return;
    }

    if (!userEmail) {
      setManageStatusMessage("Current email is missing. Refresh and try again.");
      return;
    }

    setSavingManagePassword(true);
    setManageStatusMessage("");
    setError("");

    try {
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: userEmail,
        password: currentPassword,
      });

      if (verifyError) {
        throw new Error("Current password is incorrect.");
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: nextPassword,
      });

      if (updateError) {
        throw new Error(updateError.message);
      }

      setIsManagePasswordModalOpen(false);
      setManageCurrentPassword("");
      setManageNewPassword("");
      setManageConfirmPassword("");
      setManageStatusMessage("Password updated.");
    } catch (updatePasswordError) {
      const messageText =
        updatePasswordError instanceof Error
          ? updatePasswordError.message
          : "Failed to update password.";
      setManageStatusMessage(messageText);
      setError(messageText);
    } finally {
      setSavingManagePassword(false);
    }
  };

  const handleRevokeAllSessions = async () => {
    if (revokingAllSessions) {
      return;
    }

    const confirmed = window.confirm(
      "This will sign you out from all devices, including this one. Continue?"
    );
    if (!confirmed) {
      return;
    }

    setRevokingAllSessions(true);
    setManageStatusMessage("");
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
        throw new Error("Unauthorized. Please sign in again.");
      }

      const response = await fetch("/api/account/sessions", {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json().catch(() => ({}))) as RevokeAccountSessionsResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to revoke account sessions.");
      }

      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        throw new Error(signOutError.message);
      }

      router.replace("/login?logged_out_all=1");
    } catch (revokeSessionsError) {
      const messageText =
        revokeSessionsError instanceof Error
          ? revokeSessionsError.message
          : "Failed to revoke account sessions.";
      setManageStatusMessage(messageText);
      setError(messageText);
    } finally {
      setRevokingAllSessions(false);
    }
  };

  const handleCancelStripeSubscription = async () => {
    if (cancelAtPeriodEnd) {
      setManageStatusMessage(
        `Cancellation already scheduled. Access remains active until ${
          formatMessageTimestamp(subscriptionRenewalDate) || "the current renewal date"
        }.`
      );
      return;
    }

    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError) {
      setError(sessionError.message);
      return;
    }

    if (!session?.access_token) {
      setError("Unauthorized. Please sign in again.");
      return;
    }

    setCancelingSubscription(true);
    setManageStatusMessage("");

    try {
      const response = await fetch("/api/stripe/subscription", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json()) as StripeSubscriptionStateResponse;

      if (!response.ok) {
        throw new Error(payload.error || "Failed to cancel subscription.");
      }

      const nextPeriodEnd =
        payload.subscription && typeof payload.subscription.current_period_end === "string"
          ? payload.subscription.current_period_end
          : subscriptionRenewalDate;

      if (typeof nextPeriodEnd === "string") {
        setSubscriptionRenewalDate(nextPeriodEnd);
      }

      if (payload.subscription && typeof payload.subscription.status === "string") {
        setSubscriptionStatus(payload.subscription.status);
      }

      setCancelAtPeriodEnd(Boolean(payload.subscription?.cancel_at_period_end));
      setManageStatusMessage(
        `Cancellation scheduled. You keep full access until ${
          formatMessageTimestamp(nextPeriodEnd) || "the end of the current billing period"
        }.`
      );
    } catch (cancelSubscriptionError) {
      const messageText =
        cancelSubscriptionError instanceof Error
          ? cancelSubscriptionError.message
          : "Failed to cancel subscription.";
      setError(messageText);
    } finally {
      setCancelingSubscription(false);
    }
  };

  const handleResumeStripeSubscription = async () => {
    if (!cancelAtPeriodEnd) {
      setManageStatusMessage("Subscription renewal is already active.");
      return;
    }

    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError) {
      setError(sessionError.message);
      return;
    }

    if (!session?.access_token) {
      setError("Unauthorized. Please sign in again.");
      return;
    }

    setResumingSubscription(true);
    setManageStatusMessage("");
    setSettingsStatusMessage("");

    try {
      const response = await fetch("/api/stripe/subscription", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json()) as StripeSubscriptionStateResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to resume subscription.");
      }

      const nextPeriodEnd =
        payload.subscription && typeof payload.subscription.current_period_end === "string"
          ? payload.subscription.current_period_end
          : subscriptionRenewalDate;

      if (typeof nextPeriodEnd === "string") {
        setSubscriptionRenewalDate(nextPeriodEnd);
      }

      if (payload.subscription && typeof payload.subscription.status === "string") {
        setSubscriptionStatus(payload.subscription.status);
      }

      setCancelAtPeriodEnd(Boolean(payload.subscription?.cancel_at_period_end));
      setManageStatusMessage("Subscription renewal resumed.");
      setSettingsStatusMessage("Subscription renewal resumed.");
    } catch (resumeSubscriptionError) {
      const messageText =
        resumeSubscriptionError instanceof Error
          ? resumeSubscriptionError.message
          : "Failed to resume subscription.";
      setError(messageText);
      setManageStatusMessage(messageText);
    } finally {
      setResumingSubscription(false);
    }
  };

  const handleOpenBillingPortal = async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError) {
      setError(sessionError.message);
      return;
    }

    if (!session?.access_token) {
      setError("Unauthorized. Please sign in again.");
      return;
    }

    setOpeningBillingPortal(true);
    setSettingsStatusMessage("");
    setManageStatusMessage("");

    try {
      const response = await fetch("/api/stripe/portal", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = (await response.json().catch(() => ({}))) as { url?: string; error?: string };

      if (!response.ok) {
        throw new Error(payload.error || "Failed to open billing portal.");
      }

      if (!payload.url || typeof payload.url !== "string") {
        throw new Error("Missing billing portal URL.");
      }

      window.location.href = payload.url;
    } catch (openPortalError) {
      const messageText =
        openPortalError instanceof Error
          ? openPortalError.message
          : "Failed to open billing portal.";
      setError(messageText);
      setManageStatusMessage(messageText);
      setSettingsStatusMessage(messageText);
    } finally {
      setOpeningBillingPortal(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) {
      return;
    }

    closeAccountDropdown();
    setIsSettingsModalOpen(false);
    setIsManageAccountModalOpen(false);
    setSigningOut(true);
    setError("");

    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        throw new Error(signOutError.message);
      }
      router.replace("/login");
    } catch (signOutRequestError) {
      const messageText =
        signOutRequestError instanceof Error
          ? signOutRequestError.message
          : "Failed to sign out.";
      setError(messageText);
    } finally {
      setSigningOut(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const message = input.trim();
    const pendingImagesToSend = [...pendingImageAttachments];
    if (!hasChatAccess) {
      setIsUpgradeOverlayOpen(true);
      setError(
        isSubscriptionCreditsExhausted
          ? "No credits remaining for this billing period."
          : "Upgrade to continue."
      );
      return;
    }

    if (
      (message.length === 0 && pendingImagesToSend.length === 0) ||
      loading ||
      voiceInputState !== "idle" ||
      regeneratingMessageId !== null
    ) {
      return;
    }

    const optimisticBaseId = Date.now();
    const optimisticUserMessageId = `temp-user-${optimisticBaseId}`;
    const optimisticAssistantMessageId = `temp-assistant-${optimisticBaseId}`;
    const optimisticTimestamp = new Date().toISOString();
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
        created_at: optimisticTimestamp,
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
        created_at: optimisticTimestamp,
        metadata: null,
        attachments: null,
        status: "loading",
      },
    ]);

    setInput("");
    setPendingImageAttachments([]);
    setLoading(true);
    setError("");

    let ensuredConversationForRequest: { id: string; created: boolean } | null = null;
    let requestUserId: string | null = null;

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

      requestUserId = session.user.id;
      ensuredConversationForRequest = await ensureConversationForOutgoingMessage(
        session.user.id
      );
      const ensuredConversationId = ensuredConversationForRequest.id;
      const uploadedAttachments = await uploadPendingImages(
        session.user.id,
        ensuredConversationId,
        pendingImagesToSend
      );

      const formData = new FormData();
      formData.append("message", message);
      formData.append("conversation_id", ensuredConversationId);
      formData.append("selected_model", effectiveSelectedModel);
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
          const errorPayload = (await response.json()) as ChatAccessResponse;
          if (typeof errorPayload.error === "string" && errorPayload.error.trim()) {
            errorText = errorPayload.error;
          }

          if (response.status === 402 || errorPayload.paywall) {
            setHasChatAccess(false);
            setIsUpgradeOverlayOpen(true);
            setChatAccessReason(
              typeof errorPayload.reason === "string" ? errorPayload.reason : null
            );
            setTrialMessagesUsed(
              typeof errorPayload.trial_messages_used === "number"
                ? errorPayload.trial_messages_used
                : null
            );
            setTrialMessagesRemaining(
              typeof errorPayload.trial_messages_remaining === "number"
                ? errorPayload.trial_messages_remaining
                : null
            );

            if (errorPayload.active_plan && typeof errorPayload.active_plan === "object") {
              const activePlanDisplayName =
                typeof errorPayload.active_plan.display_name === "string" &&
                errorPayload.active_plan.display_name.trim().length > 0
                  ? errorPayload.active_plan.display_name
                  : typeof errorPayload.active_plan.id === "string" &&
                      errorPayload.active_plan.id.trim().length > 0
                    ? errorPayload.active_plan.id
                    : null;

              if (activePlanDisplayName) {
                setSubscriptionName(activePlanDisplayName);
              }

              if (typeof errorPayload.active_plan.status === "string") {
                setSubscriptionStatus(errorPayload.active_plan.status);
              }

              if (typeof errorPayload.active_plan.current_period_end === "string") {
                setSubscriptionRenewalDate(errorPayload.active_plan.current_period_end);
              }
            }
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
          setTrialMessagesRemaining(event.credits_remaining);
        }

        if (typeof event.model === "string" && event.model.trim().length > 0) {
          if (isSuperAdmin) {
            setSuperAdminSelectedModel(event.model);
          } else if (isChatModelId(event.model)) {
            setSelectedModel(event.model);
          }
        }

        if (isSuperAdmin) {
          const telemetry = parseSuperAdminTelemetryFromEvent(event, effectiveSelectedModel);
          if (telemetry) {
            setLatestSuperAdminTelemetry(telemetry);
            setSuperAdminTelemetryHistory((current) => [telemetry, ...current].slice(0, 40));
          }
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
        throw new Error("The assistant returned an empty response.");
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

      if (
        ensuredConversationForRequest?.created &&
        requestUserId &&
        ensuredConversationForRequest.id.length > 0
      ) {
        try {
          const { count, error: emptyCheckError } = await supabase
            .from("messages")
            .select("id", { count: "exact", head: true })
            .eq("conversation_id", ensuredConversationForRequest.id)
            .eq("user_id", requestUserId);

          if (!emptyCheckError && (count ?? 0) === 0) {
            await supabase
              .from("conversations")
              .delete()
              .eq("id", ensuredConversationForRequest.id)
              .eq("user_id", requestUserId);

            setConversations((previous) =>
              previous.filter((conversation) => conversation.id !== ensuredConversationForRequest?.id)
            );
            setCurrentConversationId((previousId) =>
              previousId === ensuredConversationForRequest?.id ? null : previousId
            );
            setIsNewChatDraft(true);
          }
        } catch {
          // Best-effort cleanup only.
        }
      }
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
      ? "border border-emerald-400/40 bg-emerald-500/15 text-emerald-100 shadow-[0_0_0_1px_rgba(16,185,129,0.25),0_0_18px_rgba(16,185,129,0.2)]"
      : conversation.is_pinned
        ? "border border-amber-300/30 bg-amber-300/10 text-amber-100 hover:bg-amber-300/15"
        : "text-slate-200 hover:bg-slate-800/70";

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
                  className="w-full rounded-lg border border-emerald-300/35 bg-slate-900/90 px-2 py-1 text-sm text-slate-100 focus:border-emerald-300/55 focus:outline-none"
                />
              ) : (
                <div className="flex min-w-0 items-center gap-2">
                  <p className="truncate font-medium">{conversation.title}</p>
                  {conversation.is_pinned && <PinnedIndicator />}
                </div>
              )}
              <p
                className={`conversation-date mt-1 text-xs tabular-nums ${
                  isActive
                    ? "conversation-date-active text-emerald-100/70"
                    : "text-slate-400"
                }`}
              >
                {formatMessageTimestamp(conversation.updated_at) || "-"}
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
            const anchorButton = event.currentTarget;
            const anchorRect = anchorButton.getBoundingClientRect();
            setOpenProjectActionsProjectId(null);
            setProjectActionsAnchorRect(null);
            setOpenActionsConversationId((previous) => {
              const isClosing = previous === conversation.id;
              if (isClosing) {
                actionsAnchorButtonRef.current = null;
                setActionsAnchorRect(null);
                return null;
              }

              actionsAnchorButtonRef.current = anchorButton;
              setActionsAnchorRect(anchorRect);
              return conversation.id;
            });
          }}
          className={`absolute right-2 top-2 rounded-md px-1.5 py-1 text-sm font-semibold leading-none transition ${
            isActionsOpen
              ? "bg-slate-800 text-slate-100 opacity-100"
              : isActive
                ? "text-slate-100 opacity-100 hover:bg-slate-800/90"
              : "text-slate-300 opacity-0 group-hover/conversation:opacity-100 hover:bg-slate-800/70"
          }`}
          title="Conversation actions"
        >
          ...
        </button>

        <ConversationActionsMenu
          theme={chatTheme}
          open={isActionsOpen}
          anchorRect={isActionsOpen ? actionsAnchorRect : null}
          pinned={Boolean(conversation.is_pinned)}
          archiving={archivingConversationId === conversation.id}
          projectId={conversation.project_id}
          projects={projects}
          moving={movingConversationId === conversation.id || creatingProject}
          canMoveToProject={!conversation.is_pinned}
          onRename={() => handleStartRenameConversation(conversation)}
          onTogglePin={() => {
            void handleTogglePinConversation(conversation);
          }}
          onArchive={() => {
            void handleArchiveConversation(conversation);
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
    <main
      data-chat-theme={chatTheme}
      className="chat-theme-root relative min-h-[100dvh] overflow-hidden bg-[var(--chat-bg)] text-[var(--chat-fg)]"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_58%_32%,rgba(16,185,129,0.12),transparent_46%),radial-gradient(circle_at_16%_84%,rgba(34,211,238,0.08),transparent_38%)]" />
      {isGlobalDropOverlayVisible && (
        <div className="pointer-events-none fixed inset-0 z-[10030] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
          <div className="rounded-2xl border border-emerald-300/40 bg-slate-950/85 px-6 py-5 text-center shadow-[0_0_26px_rgba(16,185,129,0.24)]">
            <p className="text-base font-semibold text-emerald-100">
              Drop files to add to the conversation
            </p>
            <p className="mt-1 text-xs text-emerald-100/70">
              PNG, JPEG, WEBP up to 10MB, max 10 images
            </p>
          </div>
        </div>
      )}

      {isUpgradeOverlayOpen && !hasChatAccess && (
        <div className="fixed inset-0 z-[10057] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-3xl border border-emerald-300/35 bg-slate-950/92 p-5 shadow-[0_0_40px_rgba(16,185,129,0.22)] backdrop-blur-xl sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100/80">
              Access required
            </p>
            <h3 className="mt-2 text-xl font-semibold text-slate-100">
              {upgradeOverlayTitle}
            </h3>
            <p className="mt-3 text-sm text-slate-300">{upgradeOverlayDescription}</p>
            {isSubscriptionCreditsExhausted ? (
              <p className="mt-2 text-xs text-slate-400">
                Current plan: {resolvedSubscriptionName ?? "Active plan"}
                {subscriptionRenewalDate
                  ? ` | Renewal: ${formatMessageTimestamp(subscriptionRenewalDate)}`
                  : ""}
              </p>
            ) : (
              <p className="mt-2 text-xs text-slate-400">
                Trial used: {trialMessagesUsed ?? 0} messages
                {typeof trialMessagesRemaining === "number"
                  ? ` | Remaining: ${trialMessagesRemaining}`
                  : ""}
              </p>
            )}

            <div className="mt-5 grid grid-cols-2 gap-2">
              {isSubscriptionCreditsExhausted ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      openManageAccountLightbox();
                    }}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100"
                  >
                    Manage Plan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      openBuyCreditsLightbox();
                    }}
                    className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/20 px-3 py-2 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/30"
                  >
                    Buy Credits
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      goToPricingPage();
                    }}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100"
                  >
                    View Plans
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      goToPricingPage();
                    }}
                    className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/20 px-3 py-2 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/30"
                  >
                    Upgrade Now
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <section className="fixed inset-0 flex w-full overflow-x-hidden overflow-y-hidden bg-[var(--chat-bg-soft)] lg:relative lg:h-[100dvh] lg:min-h-[100dvh]">
        <div
          className={`fixed inset-0 z-20 bg-black/60 transition lg:hidden ${
            mobileSidebarProgress > 0.01 ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
          onClick={() => {
            setIsMobileSidebarDragging(false);
            setMobileSidebarDragOffset(null);
            setMobileSidebarOpen(false);
          }}
          style={{ opacity: mobileSidebarProgress * 0.68 }}
        />

        <aside
          className={`absolute left-0 top-0 z-30 flex h-full flex-col border-r border-emerald-500/20 bg-[var(--chat-sidebar-bg)] backdrop-blur-xl transition-all duration-300 lg:relative lg:z-0 ${
            mobileSidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
          } ${sidebarExpanded ? "w-[min(19rem,calc(100vw-0.5rem))] sm:w-[min(20rem,calc(100vw-0.75rem))] lg:w-80" : "w-14 lg:w-16"} ${
            sidebarExpanded ? "opacity-100" : "opacity-95"
          }`}
          style={
            isMobileViewport
              ? {
                  width: `${mobileSidebarWidth}px`,
                  transform: `translate3d(${mobileSidebarOffset - mobileSidebarWidth}px, 0, 0)`,
                  transition: isMobileSidebarDragging
                    ? "none"
                    : "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
                }
              : undefined
          }
        >
          <div className="border-b border-emerald-500/15 p-3">
            <div
              className={`flex ${
                sidebarExpanded
                  ? "items-center justify-between"
                  : "flex-col items-center gap-2"
              }`}
            >
              <div
                className={`group inline-flex items-center ${
                  sidebarExpanded ? "gap-2" : ""
                }`}
              >
                <span className="logo-mark inline-flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold text-emerald-100 transition group-hover:scale-[1.03] group-hover:shadow-[0_0_18px_rgba(16,185,129,0.3)]">
                  E4
                </span>
                {sidebarExpanded && (
                  <span className="brand-wordmark text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-100/85">
                    EkoAI
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSidebarDragging(false);
                    setMobileSidebarDragOffset(null);
                    setMobileSidebarOpen(false);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/70 bg-slate-900/65 text-slate-300 transition hover:border-emerald-300/35 hover:text-emerald-100 lg:hidden"
                  title="Close sidebar"
                  aria-label="Close sidebar"
                >
                  X
                </button>
                <button
                  type="button"
                  onClick={() => setIsSidebarCollapsed((value) => !value)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/70 bg-slate-900/65 text-slate-400 transition hover:border-emerald-300/35 hover:text-emerald-100"
                  title={sidebarExpanded ? "Collapse sidebar" : "Expand sidebar"}
                  aria-label={sidebarExpanded ? "Collapse sidebar" : "Expand sidebar"}
                >
                  <SidebarToggleIcon collapsed={!sidebarExpanded} />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setIsMobileSidebarDragging(false);
                setMobileSidebarDragOffset(null);
                setMobileSidebarOpen(false);
                void handleNewChat();
              }}
              disabled={creatingConversation || loading}
              className={`mt-3 inline-flex h-10 items-center rounded-xl border border-slate-700/80 bg-slate-900/80 text-slate-300 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-60 ${
                sidebarExpanded ? "w-full justify-start gap-2 px-3" : "w-10 justify-center"
              }`}
              title="New chat"
            >
              <ChatIcon />
              {sidebarExpanded && (
                <span className="text-sm font-medium">
                  {creatingConversation ? "Creating..." : "New chat"}
                </span>
              )}
            </button>

          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {sidebarExpanded && (
              <>
                {isMobileViewport ? (
                  <div className="space-y-3">
                    <div className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                      Conversation history
                    </div>
                    {pinnedConversations.length > 0 && (
                      <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                        Pinned
                      </div>
                    )}
                    {pinnedConversations.map((conversation) => renderConversationItem(conversation))}
                    {regularConversations.length > 0 && (
                      <div className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                        Recent
                      </div>
                    )}
                    {regularConversations.map((conversation) => renderConversationItem(conversation))}
                    {pinnedConversations.length === 0 && regularConversations.length === 0 && (
                      <p className="px-2 py-3 text-sm text-slate-500">No conversations yet.</p>
                    )}
                  </div>
                ) : (
                  <div>
                {projects.length === 0 &&
                  pinnedConversations.length === 0 &&
                  regularConversations.length === 0 && (
                <p className="px-2 py-3 text-sm text-slate-500">No conversations yet.</p>
              )}

                <div className="flex items-center justify-between px-2 pb-1 pt-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                    Projects
                  </span>
                  <button
                    type="button"
                    onClick={() => handleOpenCreateProjectModal(null)}
                    className="rounded-md border border-slate-700/80 px-1.5 py-0.5 text-xs text-slate-300 transition hover:border-emerald-300/40 hover:text-emerald-100"
                    title="New project"
                  >
                    +
                  </button>
                </div>

                {projects.length === 0 && (
                  <p className="px-2 pb-2 text-xs text-slate-500">No projects yet.</p>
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
                        ? "bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-300/40"
                        : "text-slate-200 hover:bg-slate-800/70"
                    }`}
                    title={project.name}
                  >
                    <FolderIndicator />
                    {sidebarExpanded && (
                      <>
                        <span className="min-w-0 flex-1 truncate pr-7 font-medium">
                          {project.name}
                        </span>
                        <span className="text-xs text-slate-400">
                          {projectConversations.length}
                        </span>
                        <span className="text-xs text-slate-400">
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
                          ? "bg-slate-800 text-slate-100 opacity-100"
                          : "text-slate-300 opacity-0 group-hover/project:opacity-100 hover:bg-slate-800/70"
                      }`}
                      title="Project actions"
                    >
                      ...
                    </button>
                  )}

                  <ProjectActionsMenu
                    theme={chatTheme}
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
                <div className="px-2 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                  Games
                </div>
                <button
                  type="button"
                  onClick={handleOpenArenaMode}
                  className="mx-1 flex w-[calc(100%-0.5rem)] items-center justify-between rounded-xl border border-slate-700/80 bg-slate-900/75 px-3 py-2 text-left text-sm text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                >
                  <span className="truncate">EkoArena 🎮</span>
                  <span className="rounded-full border border-emerald-300/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-100">
                    New
                  </span>
                </button>

                {pinnedConversations.length > 0 && (
                  <div className="px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                    Pinned chats
                  </div>
                )}

                {pinnedConversations.map((conversation) => renderConversationItem(conversation))}

                {regularConversations.length > 0 && (
                  <div className="px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                    Chats
                  </div>
                )}

                {regularConversations.map((conversation) => renderConversationItem(conversation))}
                  </div>
                )}

              </>
            )}
          </div>

          <div className="border-t border-emerald-500/15 p-3">
            {sidebarExpanded && (
              <div className="subscription-summary-card mb-3 hidden rounded-xl border border-emerald-300/30 bg-slate-900/75 px-3 py-2.5 lg:block">
                <p className="subscription-label text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-100/80">
                  Subscription
                </p>
                <p className="subscription-plan-name mt-1 text-sm font-semibold text-slate-100">
                  {resolvedSubscriptionName ?? "No active plan"}
                </p>
                {hasActiveSubscription ? (
                  <p className="subscription-meta mt-1 text-xs text-slate-300">
                    {cancelAtPeriodEnd
                      ? `Canceled. Access remains active until ${
                          formatMessageTimestamp(subscriptionRenewalDate) || "period end"
                        }.`
                      : `Status: ${subscriptionStatus ?? "-"}${
                          formatMessageTimestamp(subscriptionRenewalDate)
                            ? ` | Renewal: ${formatMessageTimestamp(subscriptionRenewalDate)}`
                            : ""
                        }`}
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={goToPricingPage}
                    className="mt-2 inline-flex items-center justify-center rounded-lg border border-emerald-300/45 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25"
                  >
                    Choose plan
                  </button>
                )}
              </div>
            )}

            {sidebarExpanded && isSuperAdmin ? (
              <button
                type="button"
                onClick={() => {
                  router.push("/admin-access");
                }}
                className="mb-3 hidden w-full items-center justify-center rounded-xl border border-sky-300/40 bg-sky-500/15 px-3 py-2 text-sm font-medium text-sky-100 transition hover:bg-sky-500/25 lg:inline-flex"
              >
                Admin Access
              </button>
            ) : null}

            {sidebarExpanded ? (
              <div className="mb-3 grid grid-cols-1 gap-2 lg:hidden">
                <button
                  type="button"
                  onClick={openSettingsLightbox}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100"
                >
                  Settings
                </button>
                {isSuperAdmin ? (
                  <button
                    type="button"
                    onClick={() => {
                      router.push("/admin-access");
                    }}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-sky-300/40 bg-sky-500/15 px-3 py-2 text-sm font-medium text-sky-100 transition hover:bg-sky-500/25"
                  >
                    Admin Access
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={openBuyCreditsLightbox}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25"
                >
                  ⚡ Buy AI Credits
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleSignOut();
                  }}
                  disabled={signingOut}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-red-300/40 bg-red-500/10 px-3 py-2 text-sm font-medium text-red-200 transition hover:bg-red-500/15 disabled:opacity-60"
                >
                  {signingOut ? "Signing out..." : "Sign out"}
                </button>
              </div>
            ) : null}

            {sidebarExpanded ? (
              <button
                ref={accountDropdownButtonRef}
                type="button"
                data-account-dropdown-button
                onClick={(event) => {
                  const anchorRect = event.currentTarget.getBoundingClientRect();
                  setIsAccountDropdownOpen((previous) => {
                    const isOpening = !previous;
                    setAccountDropdownAnchorRect(isOpening ? anchorRect : null);
                    if (!isOpening) {
                      return false;
                    }
                    setOpenActionsConversationId(null);
                    setActionsAnchorRect(null);
                    setOpenProjectActionsProjectId(null);
                    setProjectActionsAnchorRect(null);
                    return true;
                  });
                }}
                className="flex w-full min-w-0 items-center gap-2 rounded-xl border border-emerald-300/35 bg-slate-900/80 px-2.5 py-2 text-left text-emerald-100 shadow-[0_0_16px_rgba(16,185,129,0.14)] transition hover:border-emerald-200/55"
                title="Account menu"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-xs font-semibold">
                  {profileBubbleLabel}
                </span>
                <span className="min-w-0 truncate text-sm font-medium">
                  {userEmail ?? accountDisplayName}
                </span>
              </button>
            ) : (
              <button
                ref={accountDropdownButtonRef}
                type="button"
                data-account-dropdown-button
                onClick={(event) => {
                  const anchorRect = event.currentTarget.getBoundingClientRect();
                  setIsAccountDropdownOpen((previous) => {
                    const isOpening = !previous;
                    setAccountDropdownAnchorRect(isOpening ? anchorRect : null);
                    if (!isOpening) {
                      return false;
                    }
                    setOpenActionsConversationId(null);
                    setActionsAnchorRect(null);
                    setOpenProjectActionsProjectId(null);
                    setProjectActionsAnchorRect(null);
                    return true;
                  });
                }}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-emerald-300/35 bg-emerald-500/10 text-xs font-semibold text-emerald-100 transition hover:border-emerald-300/60 hover:bg-emerald-500/20"
                title="Account menu"
              >
                {profileBubbleLabel}
              </button>
            )}
          </div>

        </aside>

        <div
          className="relative flex min-w-0 flex-1 flex-col bg-[var(--chat-bg-soft)] lg:transform-none"
          onTouchStart={handleMainAreaTouchStart}
          onTouchMove={handleMainAreaTouchMove}
          onTouchEnd={handleMainAreaTouchEnd}
          onTouchCancel={resetMobileSwipeGesture}
          style={
            isMobileViewport
              ? {
                  transform: `translate3d(${mobileSidebarOffset}px, 0, 0)`,
                  transition: isMobileSidebarDragging
                    ? "none"
                    : "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
                  willChange: "transform",
                  touchAction: "pan-y",
                }
              : undefined
          }
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,rgba(16,185,129,0.12)_0%,rgba(16,185,129,0.04)_40%,transparent_76%)] opacity-60" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_84%,rgba(20,184,166,0.1),transparent_42%)]" />

          <button
            type="button"
            onClick={() => setChatTheme((current) => (current === "dark" ? "light" : "dark"))}
            className="fixed right-3 top-3 z-[10062] inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 text-slate-200 shadow-[0_0_18px_rgba(16,185,129,0.16)] transition hover:border-emerald-300/40 hover:text-emerald-100 sm:right-4 sm:top-4 lg:bottom-[calc(env(safe-area-inset-bottom)+5.25rem)] lg:right-8 lg:top-auto"
            title={chatTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            aria-label={chatTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          >
            <MoonIcon />
          </button>

          {isSuperAdmin ? (
            <>
              {isSuperAdminMonitorOpen ? (
                <>
                  <div className="fixed right-4 top-20 z-[10061] hidden w-[320px] rounded-2xl border border-emerald-300/30 bg-slate-950/92 p-3 shadow-[0_0_30px_rgba(16,185,129,0.18)] backdrop-blur-xl lg:block">
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-100/85">
                        Super Admin Runtime
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsSuperAdminMonitorOpen(false)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/80 text-xs text-slate-200 transition hover:text-emerald-100"
                        title="Hide runtime panel"
                      >
                        X
                      </button>
                    </div>
                    <div className="space-y-2 text-xs text-slate-300">
                      <p className="truncate text-slate-400">
                        Model: {latestSuperAdminTelemetry?.model ?? effectiveSelectedModel}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                          <p className="text-[10px] uppercase tracking-[0.12em] text-slate-500">Req tokens</p>
                          <p className="mt-1 text-sm font-semibold text-slate-100">
                            {latestSuperAdminTelemetry?.requestTokens ?? 0}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                          <p className="text-[10px] uppercase tracking-[0.12em] text-slate-500">Res tokens</p>
                          <p className="mt-1 text-sm font-semibold text-slate-100">
                            {latestSuperAdminTelemetry?.responseTokens ?? 0}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                          <p className="text-[10px] uppercase tracking-[0.12em] text-slate-500">Total tokens</p>
                          <p className="mt-1 text-sm font-semibold text-slate-100">
                            {latestSuperAdminTelemetry?.totalTokens ?? 0}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                          <p className="text-[10px] uppercase tracking-[0.12em] text-slate-500">Total cost</p>
                          <p className="mt-1 text-sm font-semibold text-emerald-100">
                            ${latestSuperAdminTelemetry?.totalCostUsd.toFixed(6) ?? "0.000000"}
                          </p>
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                        <p className="text-[10px] uppercase tracking-[0.12em] text-slate-500">
                          Projection ({latestSuperAdminTelemetry?.projectedMessages ?? 30} messages)
                        </p>
                        <p className="mt-1 text-sm font-semibold text-emerald-100">
                          ${latestSuperAdminTelemetry?.projectedTotalCostUsd.toFixed(6) ?? "0.000000"}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          Tokens: {latestSuperAdminTelemetry?.projectedTotalTokens ?? 0}
                        </p>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Avg/message cost: ${averageTelemetryCostUsd.toFixed(6)}
                      </p>
                    </div>
                  </div>

                  <div className="fixed inset-x-2 bottom-[calc(env(safe-area-inset-bottom)+6.2rem)] z-[10061] rounded-2xl border border-emerald-300/30 bg-slate-950/95 p-3 shadow-[0_0_24px_rgba(16,185,129,0.2)] backdrop-blur-xl lg:hidden">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-100/85">
                        Runtime tokens and cost
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsSuperAdminMonitorOpen(false)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-700/80 bg-slate-900/80 text-[10px] text-slate-200"
                        title="Hide runtime panel"
                      >
                        X
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300">
                      <p>Req: {latestSuperAdminTelemetry?.requestTokens ?? 0}</p>
                      <p>Res: {latestSuperAdminTelemetry?.responseTokens ?? 0}</p>
                      <p>Total: {latestSuperAdminTelemetry?.totalTokens ?? 0}</p>
                      <p>${latestSuperAdminTelemetry?.totalCostUsd.toFixed(6) ?? "0.000000"}</p>
                    </div>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsSuperAdminMonitorOpen(true)}
                  className="fixed right-3 top-16 z-[10061] inline-flex h-10 items-center justify-center rounded-xl border border-emerald-300/40 bg-slate-950/88 px-3 text-xs font-semibold text-emerald-100 shadow-[0_0_20px_rgba(16,185,129,0.18)] transition hover:border-emerald-200/65"
                  title="Open runtime panel"
                >
                  Runtime
                </button>
              )}
            </>
          ) : null}

          {isAccountDropdownOpen &&
            accountDropdownMenuPosition &&
            typeof window !== "undefined" &&
            createPortal(
              <div
                ref={accountDropdownMenuRef}
                data-account-dropdown-menu
                className="fixed z-[10070] w-60 rounded-2xl border border-emerald-300/35 bg-slate-950/95 p-2 shadow-[0_0_28px_rgba(16,185,129,0.2)] backdrop-blur-xl animate-[profilePanelIn_180ms_cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  top: accountDropdownMenuPosition.top,
                  left: accountDropdownMenuPosition.left,
                }}
              >
                <div className="px-2 py-2">
                  <p className="truncate text-sm font-semibold text-slate-100">
                    {accountDisplayName}
                  </p>
                </div>
                <div className="mx-1 my-1 h-px bg-slate-800/90" />
                <button
                  type="button"
                  onClick={openSettingsLightbox}
                  className="flex w-full items-center rounded-xl px-3 py-2 text-left text-sm text-slate-200 transition hover:bg-slate-800/80 hover:text-emerald-100"
                >
                  Settings
                </button>
                {isSuperAdmin ? (
                  <button
                    type="button"
                    onClick={() => {
                      closeAccountDropdown();
                      router.push("/admin-access");
                    }}
                    className="mt-1 flex w-full items-center rounded-xl px-3 py-2 text-left text-sm text-sky-100 transition hover:bg-sky-500/15"
                  >
                    Admin Access
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={openBuyCreditsLightbox}
                  className="mt-1 flex w-full items-center rounded-xl px-3 py-2 text-left text-sm text-emerald-100 transition hover:bg-emerald-500/15"
                >
                  ⚡ Buy AI Credits
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleSignOut();
                  }}
                  disabled={signingOut}
                  className="mt-1 flex w-full items-center rounded-xl px-3 py-2 text-left text-sm text-red-200 transition hover:bg-red-500/15 disabled:opacity-60"
                >
                  {signingOut ? "Signing out..." : "Sign out"}
                </button>
              </div>,
              document.body
            )}

          <div className="relative z-10 flex-1 overflow-y-auto overscroll-contain px-2 pb-[calc(env(safe-area-inset-bottom)+10.5rem)] pt-6 sm:px-4 sm:pb-[calc(env(safe-area-inset-bottom)+11rem)] sm:pt-10 md:px-8 md:pb-56 md:pt-14">
            {messages.length === 0 && (
              <div className="pointer-events-none absolute inset-x-0 top-[18%] flex justify-center px-4">
                <div className="text-center">
                  <div className="logo-mark mx-auto mb-6 inline-flex h-16 w-16 items-center justify-center rounded-2xl text-xl font-bold text-emerald-100 shadow-[0_0_34px_rgba(16,185,129,0.28)]">
                    E4
                  </div>
                  <p className="text-sm text-slate-300 sm:text-base">
                    Ask Anything. Build Fast. Stay in Flow.
                  </p>
                </div>
              </div>
            )}

            <div className="mx-auto w-full max-w-[980px] space-y-0">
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
                const messageTimestamp =
                  formatMessageTimestamp(message.created_at) || "Now";
                const copyMessageValue = getCopyContentForMessage(message);
                const isMessageCopyable = copyMessageValue.length > 0;
                const isEditingMessage = editingMessageId === message.id;
                const isRegeneratingThisMessage = regeneratingMessageId === message.id;
                const canEditUserMessage =
                  message.role === "user" && message.status !== "loading";
                const isLastAssistantMessage =
                  message.role === "assistant" && message.id === lastAssistantMessageId;

                return (
                  <div
                    key={message.id}
                    className={`flex ${message.role === "user" ? "justify-end" : "justify-start"} ${
                      index === 0 ? "" : isGroupedWithPrevious ? "mt-2.5" : "mt-6"
                    }`}
                    style={{ animation: "chatMessageIn 200ms ease-out" }}
                  >
                    <div
                      className={`max-w-[94%] rounded-[1.35rem] transition-[box-shadow,filter,transform] duration-200 hover:brightness-[1.02] sm:max-w-[86%] lg:max-w-[74%] ${
                        message.role === "user"
                          ? "border border-emerald-300/35 bg-emerald-500/14 text-emerald-50 shadow-[0_10px_28px_rgba(16,185,129,0.22)] hover:shadow-[0_0_24px_rgba(16,185,129,0.24)]"
                          : "border border-slate-700/80 bg-slate-900/70 text-slate-100 shadow-[0_10px_24px_rgba(0,0,0,0.42)] hover:shadow-[0_0_24px_rgba(20,184,166,0.14)]"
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
                                className="overflow-hidden rounded-xl border border-emerald-300/30 bg-black/20"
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
                        {isEditingMessage ? (
                          <div className="space-y-2">
                            <textarea
                              value={editingMessageValue}
                              onChange={(event) => setEditingMessageValue(event.target.value)}
                              rows={4}
                              maxLength={CHAT_MESSAGE_CHAR_LIMIT}
                              className="w-full resize-y rounded-xl border border-emerald-300/35 bg-slate-900/80 px-3 py-2 text-sm leading-6 text-emerald-50 focus:border-emerald-200/60 focus:outline-none"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={handleCancelEditMessage}
                                disabled={Boolean(regeneratingMessageId)}
                                className="rounded-lg border border-emerald-200/30 px-2.5 py-1 text-xs font-medium text-emerald-100 transition hover:border-emerald-200/55 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  void handleSaveAndRegenerateMessage(message.id);
                                }}
                                disabled={Boolean(regeneratingMessageId)}
                                className="rounded-lg border border-emerald-200/45 bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {isRegeneratingThisMessage
                                  ? "Regenerating..."
                                  : "Save & Regenerate"}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {hasVisibleText && (
                              <p
                                className={`max-w-[68ch] whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                                  message.role === "assistant"
                                    ? "text-[15px] leading-[1.78] text-slate-100"
                                    : "text-[14px] leading-[1.7] text-emerald-50"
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
                          </>
                        )}
                        <div
                          className={`flex items-center justify-between gap-3 text-[11px] ${
                            message.role === "user" ? "text-emerald-100/75" : "text-slate-400"
                          }`}
                        >
                          <span className="truncate">{messageTimestamp}</span>
                          <div className="flex items-center gap-2">
                            {isLastAssistantMessage && (
                              <button
                                type="button"
                                onClick={() => {
                                  void handleCopyConversation();
                                }}
                                className={`inline-flex h-6 w-6 items-center justify-center rounded-md border transition ${
                                  copiedConversation
                                    ? "border-emerald-300/50 text-emerald-200"
                                    : "border-slate-600/70 text-slate-300 hover:border-slate-500 hover:text-slate-100"
                                }`}
                                title={
                                  copiedConversation
                                    ? "Conversation copied"
                                    : "Copy full conversation"
                                }
                                aria-label="Copy full conversation"
                              >
                                <CopyConversationIcon />
                              </button>
                            )}
                            {canEditUserMessage && !isEditingMessage && (
                              <button
                                type="button"
                                onClick={() => handleStartEditMessage(message)}
                                disabled={Boolean(regeneratingMessageId)}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-emerald-200/35 text-emerald-100 transition hover:border-emerald-200/55 disabled:cursor-not-allowed disabled:opacity-60"
                                title="Edit message"
                                aria-label="Edit message"
                              >
                                <PencilIcon />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                void handleCopyMessage(message);
                              }}
                              disabled={!isMessageCopyable}
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                                isMessageCopyable
                                  ? message.role === "user"
                                    ? "border-emerald-200/35 text-emerald-100 hover:border-emerald-200/55"
                                    : "border-slate-600/70 text-slate-300 hover:border-slate-500"
                                  : "cursor-not-allowed border-slate-700/70 text-slate-500"
                              }`}
                              title={isMessageCopyable ? "Copy message" : "Nothing to copy"}
                            >
                              {copiedMessageId === message.id ? "Copied" : "Copy"}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div ref={bottomRef} />
            </div>
          </div>

          <div
            className="absolute inset-x-0 bottom-0 z-20 px-2 pb-[calc(env(safe-area-inset-bottom)+0.85rem)] pt-3 sm:px-4 sm:pb-[calc(env(safe-area-inset-bottom)+1rem)] sm:pt-4 md:px-8 md:pb-8 md:pt-10"
            style={
              isMobileViewport
                ? {
                    paddingBottom: "max(calc(env(safe-area-inset-bottom) + 0.95rem), 1rem)",
                  }
                : undefined
            }
          >
            <div className="mx-auto w-full max-w-[980px]">
              {error && (
                <p className="mb-3 rounded-xl border border-red-400/35 bg-red-500/10 px-3 py-2 text-sm text-red-200">
                  {error}
                </p>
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
                <div className="mb-3 overflow-x-auto rounded-2xl border border-emerald-300/25 bg-slate-950/75 p-2 backdrop-blur-xl">
                  <div className="flex min-w-max items-center gap-2">
                    {pendingImageAttachments.map((attachment) => (
                      <div
                        key={attachment.id}
                        className="group relative overflow-hidden rounded-xl border border-emerald-300/30 bg-slate-900/70"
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
                          className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-[11px] font-semibold text-white transition hover:bg-black"
                          title="Remove image"
                          aria-label="Remove image"
                        >
                          X
                        </button>
                        <div className="absolute bottom-0 left-0 right-0 truncate bg-black/55 px-1.5 py-1 text-[10px] text-white">
                          {formatFileSize(attachment.file.size)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {isSuperAdmin && superAdminModelError ? (
                <p className="mb-3 rounded-xl border border-amber-300/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                  {superAdminModelError}
                </p>
              ) : null}

              <div className="flex items-end gap-2 sm:gap-3">
                <form
                  onSubmit={handleSubmit}
                  className={`group relative flex-1 overflow-hidden rounded-[1.65rem] border border-emerald-300/30 bg-slate-950/80 p-2.5 shadow-[0_0_26px_rgba(16,185,129,0.13)] backdrop-blur-xl transition focus-within:border-emerald-300/60 focus-within:shadow-[0_0_32px_rgba(16,185,129,0.2)] ${
                    messages.length === 0
                      ? "animate-[idleComposerPulse_4.8s_ease-in-out_infinite]"
                      : ""
                  }`}
                >
                  <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_8%_50%,rgba(20,184,166,0.14),transparent_46%)] opacity-60 transition-opacity duration-300 group-focus-within:animate-[composerGlow_2.8s_ease-in-out_infinite]" />
                  {voiceInputState === "recording" || voiceInputState === "processing" ? (
                    <div className="relative z-10 flex w-full items-center gap-3 rounded-2xl border border-emerald-300/30 bg-slate-900/80 px-4 py-3">
                      <div className="inline-flex items-center gap-2 text-sm font-medium text-red-300">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-red-300" />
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
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/80 text-sm font-semibold text-slate-300 transition hover:text-slate-100"
                            title="Cancel recording"
                            aria-label="Cancel recording"
                          >
                            X
                          </button>
                          <button
                            type="button"
                            onClick={handleStopVoiceRecording}
                            className="inline-flex h-10 items-center justify-center rounded-xl border border-red-300/50 bg-red-500/15 px-4 text-xs font-semibold text-red-200 transition hover:bg-red-500/25"
                            title="Stop and transcribe"
                            aria-label="Stop and transcribe"
                          >
                            Stop
                          </button>
                        </>
                      ) : (
                        <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-600 border-t-emerald-300" />
                      )}
                    </div>
                  ) : (
                    <div className="relative z-10 flex flex-col gap-2 md:flex-row md:items-end">
                      <div className="flex w-full min-w-0 items-end gap-2">
                        <button
                          type="button"
                          onClick={handleOpenImagePicker}
                          disabled={
                            loading ||
                            creatingConversation ||
                            !hasChatAccess ||
                            regeneratingMessageId !== null
                          }
                          aria-label="Upload image"
                          title="Upload image (or paste screenshot)"
                          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 text-base text-slate-300 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          +
                        </button>

                        <textarea
                          ref={composerRef}
                          rows={1}
                          disabled={!hasChatAccess || regeneratingMessageId !== null}
                          value={input}
                          onChange={(event) => setInput(event.target.value)}
                          onPaste={handleComposerPaste}
                          onKeyDown={handleComposerKeyDown}
                          placeholder="Message Echo..."
                          className="max-h-[180px] min-h-[44px] min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-[15px] leading-6 text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                        />
                      </div>

                      <div className="flex w-full min-w-0 items-center gap-2 md:w-auto md:shrink-0">
                        {isSuperAdmin ? (
                          <div className="min-w-0 flex-1 md:min-w-[220px] md:flex-none">
                            <label
                              htmlFor="super-admin-model-select"
                              className="sr-only"
                            >
                              OpenAI model
                            </label>
                            <select
                              id="super-admin-model-select"
                              value={effectiveSelectedModel}
                              onChange={(event) => {
                                setSuperAdminSelectedModel(event.target.value);
                              }}
                              disabled={loading || creatingConversation || loadingSuperAdminModels}
                              className="h-10 w-full rounded-xl border border-emerald-300/40 bg-slate-900/90 px-3 text-xs font-semibold text-emerald-100 outline-none transition focus:border-emerald-200/70 disabled:cursor-not-allowed disabled:opacity-60"
                              title="Super Admin model selection"
                            >
                              {superAdminModelCatalog.length === 0 ? (
                                <option value="gpt-4o">gpt-4o</option>
                              ) : (
                                superAdminModelCatalog.map((model) => (
                                  <option key={model} value={model}>
                                    {model}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>
                        ) : (
                          <div
                            aria-hidden="true"
                            className="inline-flex h-10 min-h-10 min-w-0 flex-1 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 px-2 text-xs font-semibold text-emerald-100 md:min-w-[116px] md:flex-none"
                          >
                            Auto mode
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            void handleStartVoiceRecording();
                          }}
                          disabled={
                            loading ||
                            creatingConversation ||
                            !hasChatAccess ||
                            regeneratingMessageId !== null
                          }
                          aria-label="Start voice recording"
                          title="Start voice recording"
                          className="inline-flex h-10 min-h-10 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 text-slate-300 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <MicIcon />
                        </button>
                        <button
                          type="submit"
                          disabled={
                            loading ||
                            creatingConversation ||
                            !hasChatAccess ||
                            regeneratingMessageId !== null ||
                            (input.trim().length === 0 &&
                              pendingImageAttachments.length === 0) ||
                            voiceInputState !== "idle"
                          }
                          className="inline-flex h-11 min-h-[44px] min-w-[84px] items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/20 px-4 text-sm font-semibold text-emerald-100 shadow-[0_0_16px_rgba(16,185,129,0.24)] transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {loading ? "..." : "Send"}
                        </button>
                      </div>
                    </div>
                  )}
                </form>

              </div>
            </div>
          </div>
        </div>

      </section>

      <button
        type="button"
        onClick={() => {
          setIsMobileSidebarDragging(false);
          setMobileSidebarDragOffset(null);
          setIsSidebarCollapsed(false);
          setMobileSidebarOpen(true);
        }}
        className={`fixed left-3 top-3 z-[10064] inline-flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-400/35 bg-slate-950/85 text-emerald-100 transition hover:border-emerald-300/60 sm:left-4 sm:top-4 lg:hidden ${
          mobileSidebarProgress > 0.01 ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
        title="Open sidebar"
        aria-label="Open sidebar"
      >
        <SidebarToggleIcon collapsed />
      </button>

      {isSubscriptionPlansModalOpen && (
        <div
          className="fixed inset-0 z-[10072] bg-black/70 backdrop-blur-[3px]"
          onClick={closeSubscriptionPlansLightbox}
        >
          <div className="flex min-h-full items-center justify-center p-4">
            <div
              className="w-full max-w-6xl max-h-[90vh] overflow-y-auto rounded-3xl border border-emerald-300/30 bg-slate-950/94 p-4 shadow-[0_0_56px_rgba(16,185,129,0.2)] backdrop-blur-xl animate-[profilePanelIn_220ms_cubic-bezier(0.22,1,0.36,1)] sm:p-6"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100/80">
                    Subscription Plans
                  </p>
                  <h3 className="mt-1 text-xl font-semibold text-slate-100">
                    Choose your plan and continue to Stripe
                  </h3>
                  <p className="mt-2 text-sm text-slate-300">
                    Pick the best plan for your workflow. You can manage or cancel renewal anytime.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeSubscriptionPlansLightbox}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/80 text-xs text-slate-300 transition hover:text-slate-100"
                  title="Close"
                >
                  X
                </button>
              </div>

              <PricingSection
                mode="modal"
                focus="plans"
                onCheckoutRedirect={closeSubscriptionPlansLightbox}
                showHeader={false}
              />
            </div>
          </div>
        </div>
      )}

      {isCheckoutSuccessModalOpen && (
        <div
          className="fixed inset-0 z-[10071] bg-black/65 backdrop-blur-[2px]"
          onClick={() => setIsCheckoutSuccessModalOpen(false)}
        >
          <div className="flex min-h-full items-center justify-center p-4">
            <div
              className="w-full max-w-xl rounded-3xl border border-emerald-300/35 bg-slate-950/94 p-5 shadow-[0_0_44px_rgba(16,185,129,0.2)] backdrop-blur-xl animate-[profilePanelIn_220ms_cubic-bezier(0.22,1,0.36,1)] sm:p-6"
              onClick={(event) => event.stopPropagation()}
            >
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100/80">
                Payment confirmed
              </p>
              <h3 className="mt-2 text-xl font-semibold text-slate-100">
                Subscription activated
              </h3>
              <p className="mt-2 text-sm text-slate-300">
                Your Stripe subscription is now active.
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {userEmail
                  ? `A recap email was sent to ${userEmail}.`
                  : "A recap email was sent for this subscription."}
              </p>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Plan</p>
                  <p className="mt-1 text-sm font-medium text-slate-100">
                    {resolvedSubscriptionName ?? "-"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                    Amount paid
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-100">
                    {formatPlanPrice(subscriptionPriceCents, subscriptionCurrency)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                    Start date
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-100">
                    {formatMessageTimestamp(subscriptionPeriodStart) || "-"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                    Next renewal
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-100">
                    {formatMessageTimestamp(subscriptionRenewalDate) || "-"}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsCheckoutSuccessModalOpen(false)}
                  className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/20 px-4 py-2 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/30"
                >
                  Continue
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isBuyCreditsModalOpen && (
        <div
          className="fixed inset-0 z-[10073] bg-black/70 backdrop-blur-[3px]"
          onClick={closeBuyCreditsLightbox}
        >
          <div className="flex min-h-full items-center justify-center p-4">
            <div
              className="w-full max-w-6xl max-h-[90vh] overflow-y-auto rounded-3xl border border-emerald-300/30 bg-slate-950/94 p-4 shadow-[0_0_56px_rgba(16,185,129,0.2)] backdrop-blur-xl animate-[profilePanelIn_220ms_cubic-bezier(0.22,1,0.36,1)] sm:p-6"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100/80">
                    ⚡ Buy AI Credits
                  </p>
                  <h3 className="mt-1 text-xl font-semibold text-slate-100">
                    Pick a credit pack and continue to Stripe
                  </h3>
                  <p className="mt-2 text-sm text-slate-300">
                    Credits increase usage only. Subscription privileges stay unchanged.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeBuyCreditsLightbox}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/80 text-xs text-slate-300 transition hover:text-slate-100"
                  title="Close"
                >
                  X
                </button>
              </div>

              <CreditPacksChooser onCheckoutRedirect={closeBuyCreditsLightbox} />
            </div>
          </div>
        </div>
      )}

      {isCreditsTopUpSuccessModalOpen && (
        <div
          className="fixed inset-0 z-[10074] bg-black/60 backdrop-blur-[2px]"
          onClick={() => setIsCreditsTopUpSuccessModalOpen(false)}
        >
          <div className="flex min-h-full items-center justify-center p-4">
            <div
              className="w-full max-w-md rounded-3xl border border-emerald-300/35 bg-slate-950/94 p-5 text-center shadow-[0_0_44px_rgba(16,185,129,0.2)] backdrop-blur-xl animate-[profilePanelIn_220ms_cubic-bezier(0.22,1,0.36,1)] sm:p-6"
              onClick={(event) => event.stopPropagation()}
            >
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100/80">
                {creditsTopUpApplied ? "Credits Recharged" : "Credits Update Pending"}
              </p>
              <h3 className="mt-2 text-xl font-semibold text-slate-100">
                {creditsTopUpApplied
                  ? "Your credit top-up is successful"
                  : "Payment confirmed, waiting for credit sync"}
              </h3>
              <p className="mt-2 text-sm text-slate-300">
                {creditsTopUpApplied ? (
                  <>
                    Available credits:{" "}
                    <span className="font-semibold text-emerald-100">{credits ?? 0}</span>
                  </>
                ) : (
                  "Your payment succeeded, but credits are not visible yet. The Stripe webhook may still be processing."
                )}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {creditsTopUpApplied
                  ? "This message closes automatically."
                  : "If this persists after 60 seconds, verify the webhook listener and webhook secret."}
              </p>
              {!creditsTopUpApplied && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setIsCreditsTopUpSuccessModalOpen(false)}
                    className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/20 px-4 py-2 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/30"
                  >
                    Close
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {isSettingsModalOpen && (
        <div
          className="fixed inset-0 z-[10072] overflow-y-auto bg-black/60 backdrop-blur-[2px]"
          onClick={closeSettingsLightbox}
        >
          <div className="flex min-h-full items-start justify-center p-4 py-6">
            <div
              className="w-full max-w-4xl rounded-3xl border border-emerald-300/30 bg-slate-950/92 p-4 shadow-[0_0_48px_rgba(16,185,129,0.22)] backdrop-blur-xl animate-[profilePanelIn_220ms_cubic-bezier(0.22,1,0.36,1)] sm:p-6"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold text-slate-100">Settings</p>
                  <p className="mt-1 text-sm text-slate-400">{accountDisplayName}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={openManageAccountLightbox}
                    className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-semibold uppercase tracking-[0.08em] text-emerald-100 transition hover:bg-emerald-500/25 sm:px-4"
                  >
                    Manage Account
                  </button>
                  <button
                    type="button"
                    onClick={closeSettingsLightbox}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/80 text-xs text-slate-300 transition hover:text-slate-100"
                    title="Close settings"
                  >
                    X
                  </button>
                </div>
              </div>

              <div className="mt-5 rounded-2xl border border-slate-800/90 bg-slate-900/70 p-1">
                <div className="grid grid-cols-2 gap-1 sm:grid-cols-5">
                  {SETTINGS_TAB_OPTIONS.map((tab) => {
                    const isActive = activeSettingsTab === tab.id;

                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setActiveSettingsTab(tab.id);
                          if (tab.id !== "ai_behavior") {
                            setIsCustomInstructionsEditing(false);
                          }
                          if (tab.id === "account") {
                            void loadUsageAnalytics();
                          }
                        }}
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold uppercase tracking-[0.08em] transition ${
                          isActive
                            ? "border-emerald-300/45 bg-emerald-500/20 text-emerald-100"
                            : "border-transparent bg-slate-900/50 text-slate-400 hover:border-slate-700/80 hover:text-slate-200"
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-slate-800/90 bg-slate-900/78 p-4 sm:p-5">
                <div
                  key={activeSettingsTab}
                  className="max-h-[62vh] overflow-y-auto pr-1 animate-[profilePanelIn_180ms_cubic-bezier(0.22,1,0.36,1)]"
                >
                  {activeSettingsTab === "general" && (
                    <div className="space-y-4">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-100/80">
                          General
                        </p>
                        <p className="mt-2 text-sm text-slate-400">
                          Quick overview of your workspace settings.
                        </p>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                            Remaining credits
                          </p>
                          <p className="mt-1 text-base font-semibold text-slate-100">
                            {credits ?? 0}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                            Subscription
                          </p>
                          <p className="mt-1 text-base font-semibold text-slate-100">
                            {resolvedSubscriptionName ?? "-"}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                            Language
                          </p>
                          <p className="mt-1 text-base font-semibold text-slate-100">
                            {defaultLanguage}
                          </p>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setActiveSettingsTab("ai_behavior")}
                          className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-4 py-3 text-left transition hover:border-emerald-300/40 hover:bg-slate-900"
                        >
                          <p className="text-sm font-medium text-slate-100">AI Behavior</p>
                          <p className="mt-1 text-xs text-slate-400">
                            Language and custom instruction preferences.
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSettingsTab("memory")}
                          className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-4 py-3 text-left transition hover:border-emerald-300/40 hover:bg-slate-900"
                        >
                          <p className="text-sm font-medium text-slate-100">Memory</p>
                          <p className="mt-1 text-xs text-slate-400">
                            Long-term memory and profile context management.
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSettingsTab("conversations")}
                          className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-4 py-3 text-left transition hover:border-emerald-300/40 hover:bg-slate-900"
                        >
                          <p className="text-sm font-medium text-slate-100">Conversations</p>
                          <p className="mt-1 text-xs text-slate-400">
                            Archive, restore, or remove conversation history.
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSettingsTab("account")}
                          className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-4 py-3 text-left transition hover:border-emerald-300/40 hover:bg-slate-900"
                        >
                          <p className="text-sm font-medium text-slate-100">Account</p>
                          <p className="mt-1 text-xs text-slate-400">
                            Billing visibility and direct access to account actions.
                          </p>
                        </button>
                      </div>
                    </div>
                  )}
                  {activeSettingsTab === "ai_behavior" && (
                    <div className="space-y-4">
                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <label
                          htmlFor="account-language"
                          className="text-[11px] uppercase tracking-[0.12em] text-slate-500"
                        >
                          Language
                        </label>
                        <p className="mt-1 text-xs text-slate-400">
                          Response language used by default in this workspace.
                        </p>
                        <select
                          id="account-language"
                          value={defaultLanguage}
                          onChange={(event) => {
                            void handleLanguageChange(event.target.value);
                          }}
                          disabled={updatingLanguage}
                          className="input-base mt-2 w-full rounded-lg px-2 py-2 text-sm disabled:opacity-60"
                        >
                          {LANGUAGE_OPTIONS.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </section>

                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                              Custom instructions
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              Influence response style with persistent personal guidance.
                            </p>
                          </div>
                          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                            <input
                              type="checkbox"
                              checked={customInstructionsEnabled}
                              onChange={(event) =>
                                setCustomInstructionsEnabled(event.target.checked)
                              }
                              className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-400"
                            />
                            Enabled
                          </label>
                        </div>

                        {!isCustomInstructionsEditing ? (
                          <div className="mt-3 rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="whitespace-pre-wrap text-sm text-slate-300">
                              {customInstructionsSummary}
                            </p>
                          </div>
                        ) : (
                          <div className="mt-3">
                            <textarea
                              value={customInstructions}
                              onChange={(event) =>
                                setCustomInstructions(
                                  event.target.value.slice(0, CUSTOM_INSTRUCTIONS_MAX_CHARS)
                                )
                              }
                              maxLength={CUSTOM_INSTRUCTIONS_MAX_CHARS}
                              rows={5}
                              placeholder="Example: Always answer in English. Keep responses concise."
                              className="input-base w-full resize-y rounded-xl px-3 py-2 text-sm"
                            />
                            <p className="mt-1 text-right text-[11px] text-slate-500">
                              {customInstructions.length}/{CUSTOM_INSTRUCTIONS_MAX_CHARS}
                            </p>
                          </div>
                        )}

                        <div className="mt-3 flex flex-wrap gap-2">
                          {isCustomInstructionsEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  void handleSaveMemoryPreferences();
                                }}
                                disabled={savingMemoryPreferences || clearingGlobalMemory}
                                className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                              >
                                {savingMemoryPreferences ? "Saving..." : "Save changes"}
                              </button>
                              <button
                                type="button"
                                onClick={handleCancelCustomInstructionsEdit}
                                disabled={savingMemoryPreferences || clearingGlobalMemory}
                                className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 px-3 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                              >
                                Cancel
                              </button>
                              {customInstructions.trim().length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void handleClearCustomInstructions();
                                  }}
                                  disabled={savingMemoryPreferences || clearingGlobalMemory}
                                  className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 px-3 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                                >
                                  Clear instructions
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => setIsCustomInstructionsEditing(true)}
                                className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 px-3 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100"
                              >
                                Edit instructions
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  void handleSaveMemoryPreferences();
                                }}
                                disabled={savingMemoryPreferences || clearingGlobalMemory}
                                className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                              >
                                {savingMemoryPreferences ? "Saving..." : "Save AI behavior"}
                              </button>
                            </>
                          )}
                        </div>
                      </section>
                    </div>
                  )}
                  {activeSettingsTab === "memory" && (
                    <div className="space-y-4">
                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                              Global memory
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              Stable long-term user information used to improve future answers.
                            </p>
                          </div>
                          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                            <input
                              type="checkbox"
                              checked={globalMemoryEnabled}
                              onChange={(event) => setGlobalMemoryEnabled(event.target.checked)}
                              className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-400"
                            />
                            Enabled
                          </label>
                        </div>
                        <div className="mt-3">
                          <button
                            type="button"
                            onClick={() => {
                              void handleSaveMemoryPreferences();
                            }}
                            disabled={
                              savingMemoryPreferences ||
                              clearingGlobalMemory ||
                              loadingMemoryItems
                            }
                            className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                          >
                            {savingMemoryPreferences ? "Saving..." : "Save memory settings"}
                          </button>
                        </div>
                      </section>

                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                          User profile memory
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          Compact long-term profile memory. Emotional or political noise is
                          filtered out automatically.
                        </p>
                        <div className="mt-3 h-52 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                          {loadingMemoryItems ? (
                            <p className="text-xs text-slate-400">Loading...</p>
                          ) : memoryProfileText.trim().length === 0 ? (
                            <p className="text-xs text-slate-500">
                              No profile memory saved yet.
                            </p>
                          ) : (
                            <pre className="whitespace-pre-wrap font-sans text-sm leading-6 text-slate-200">
                              {memoryProfileText}
                            </pre>
                          )}
                        </div>
                        <p className="mt-2 text-[11px] text-slate-500">
                          Last update: {formatMessageTimestamp(memoryProfileUpdatedAt) || "-"}
                        </p>
                      </section>

                      <details className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <summary className="cursor-pointer list-none text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                          Memory maintenance
                        </summary>
                        <p className="mt-2 text-xs text-slate-500">
                          Destructive actions are grouped here to keep the main interface clean.
                        </p>
                        <div className="mt-3 space-y-3">
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-xs text-slate-300">
                              Remove only memory for the currently selected conversation.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                void handleClearConversationMemory();
                              }}
                              disabled={
                                !currentConversationId ||
                                clearingConversationMemory ||
                                savingMemoryPreferences
                              }
                              className="mt-3 inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 px-3 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                            >
                              {clearingConversationMemory
                                ? "Clearing..."
                                : "Clear current conversation memory"}
                            </button>
                          </div>
                          <div className="rounded-lg border border-red-300/30 bg-red-500/10 p-3">
                            <p className="text-xs text-red-100/90">
                              Remove all stored global profile memories for your account.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                void handleClearGlobalMemory();
                              }}
                              disabled={
                                clearingGlobalMemory ||
                                savingMemoryPreferences ||
                                loadingMemoryItems
                              }
                              className="mt-3 inline-flex items-center justify-center rounded-xl border border-red-300/45 bg-red-500/20 px-3 py-2 text-sm font-medium text-red-100 transition hover:bg-red-500/30 disabled:opacity-60"
                            >
                              {clearingGlobalMemory ? "Clearing..." : "Clear all global memories"}
                            </button>
                          </div>
                        </div>
                      </details>
                    </div>
                  )}
                  {activeSettingsTab === "conversations" && (
                    <div className="space-y-4">
                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                              Delete all discussions
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              Permanently remove all active and archived conversations.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setIsDeleteAllConversationsModalOpen(true);
                            }}
                            disabled={deletingAllConversations}
                            className="inline-flex items-center justify-center rounded-xl border border-red-300/45 bg-red-500/20 px-3 py-2 text-xs font-semibold text-red-100 transition hover:bg-red-500/30 disabled:opacity-60"
                          >
                            Delete all discussions
                          </button>
                        </div>
                      </section>

                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                          Archived conversations
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          Read, unarchive, or delete archived conversations.
                        </p>
                        <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
                          {loadingArchivedConversations ? (
                            <p className="text-xs text-slate-400">
                              Loading archived conversations...
                            </p>
                          ) : archivedConversations.length === 0 ? (
                            <p className="text-xs text-slate-500">No archived conversations.</p>
                          ) : (
                            archivedConversations.map((conversation) => {
                              const isOpen = openArchivedConversationId === conversation.id;
                              const archivedMessages =
                                archivedConversationMessagesById[conversation.id] ?? [];
                              const isLoadingMessages =
                                loadingArchivedConversationId === conversation.id;
                              const restoring =
                                restoringArchivedConversationId === conversation.id;
                              const deleting =
                                deletingArchivedConversationId === conversation.id;

                              return (
                                <div
                                  key={conversation.id}
                                  className="rounded-lg border border-slate-800 bg-slate-900/65 p-3"
                                >
                                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0">
                                      <p className="truncate text-sm font-medium text-slate-100">
                                        {conversation.title}
                                      </p>
                                      <p className="mt-1 text-[11px] text-slate-500">
                                        Archived:{" "}
                                        {formatMessageTimestamp(conversation.archived_at) || "-"}
                                      </p>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void handleToggleArchivedConversationRead(
                                            conversation.id
                                          );
                                        }}
                                        className="inline-flex items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/85 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100"
                                      >
                                        {isOpen ? "Hide" : "Read"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void handleUnarchiveConversation(conversation);
                                        }}
                                        disabled={restoring || deleting}
                                        className="inline-flex items-center justify-center rounded-lg border border-emerald-300/45 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                                      >
                                        {restoring ? "Restoring..." : "Unarchive"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void handleDeleteArchivedConversation(conversation);
                                        }}
                                        disabled={deleting || restoring}
                                        className="inline-flex items-center justify-center rounded-lg border border-red-300/45 bg-red-500/20 px-2.5 py-1.5 text-xs font-medium text-red-100 transition hover:bg-red-500/30 disabled:opacity-60"
                                      >
                                        {deleting ? "Deleting..." : "Delete"}
                                      </button>
                                    </div>
                                  </div>

                                  {isOpen && (
                                    <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                                      {isLoadingMessages ? (
                                        <p className="text-xs text-slate-400">
                                          Loading messages...
                                        </p>
                                      ) : archivedMessages.length === 0 ? (
                                        <p className="text-xs text-slate-500">
                                          No messages found.
                                        </p>
                                      ) : (
                                        <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                                          {archivedMessages.map((message) => (
                                            <div
                                              key={message.id}
                                              className="rounded-md border border-slate-800 bg-slate-900/80 p-2"
                                            >
                                              <p className="text-[11px] uppercase tracking-[0.08em] text-slate-500">
                                                {message.role} |{" "}
                                                {formatMessageTimestamp(message.created_at) || "-"}
                                              </p>
                                              <p className="mt-1 whitespace-pre-wrap text-xs text-slate-200">
                                                {message.content &&
                                                message.content.trim().length > 0
                                                  ? message.content
                                                  : "[Empty]"}
                                              </p>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      </section>
                    </div>
                  )}
                  {activeSettingsTab === "account" && (
                    <div className="space-y-4">
                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                          Account status
                        </p>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Remaining credits
                            </p>
                            <p className="mt-1 text-base font-semibold text-slate-100">
                              {credits ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Subscription
                            </p>
                            <p className="mt-1 text-base font-semibold text-slate-100">
                              {resolvedSubscriptionName ?? "-"}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                              Status: {subscriptionStatus ?? "-"}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 sm:col-span-2">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Next renewal
                            </p>
                            <p className="mt-1 text-sm font-medium text-slate-100">
                              {formatMessageTimestamp(subscriptionRenewalDate) || "-"}
                            </p>
                          </div>
                        </div>
                      </section>

                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                          Billing controls
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          Manage payment method, subscription renewal, and billing details.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              void handleOpenBillingPortal();
                            }}
                            disabled={openingBillingPortal}
                            className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                          >
                            {openingBillingPortal ? "Opening..." : "Manage payment method"}
                          </button>
                          {hasActiveSubscription && cancelAtPeriodEnd && (
                            <button
                              type="button"
                              onClick={() => {
                                void handleResumeStripeSubscription();
                              }}
                              disabled={resumingSubscription || cancelingSubscription}
                              className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                            >
                              {resumingSubscription ? "Resuming..." : "Resume renewal"}
                            </button>
                          )}
                          {hasActiveSubscription && !cancelAtPeriodEnd && (
                            <button
                              type="button"
                              onClick={() => {
                                void handleCancelStripeSubscription();
                              }}
                              disabled={cancelingSubscription || resumingSubscription}
                              className="inline-flex items-center justify-center rounded-xl border border-red-300/35 bg-red-500/10 px-4 py-2 text-sm font-medium text-red-100 transition hover:bg-red-500/20 disabled:opacity-60"
                            >
                              {cancelingSubscription ? "Processing..." : "Cancel renewal"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={openManageAccountLightbox}
                            className="inline-flex items-center justify-center rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25"
                          >
                            Manage Account
                          </button>
                          {!hasActiveSubscription && (
                            <button
                              type="button"
                              onClick={goToPricingPage}
                              className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100"
                            >
                              View Plans
                            </button>
                          )}
                        </div>
                      </section>

                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                              Usage analytics
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              Decision-oriented usage view with monthly projection and allowance risk.
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setUsageAnalyticsChartMode("line")}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                                usageAnalyticsChartMode === "line"
                                  ? "border-emerald-300/45 bg-emerald-500/15 text-emerald-100"
                                  : "border-slate-700/80 bg-slate-900/85 text-slate-200 hover:border-emerald-300/40 hover:text-emerald-100"
                              }`}
                            >
                              Curve
                            </button>
                            <button
                              type="button"
                              onClick={() => setUsageAnalyticsChartMode("bar")}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                                usageAnalyticsChartMode === "bar"
                                  ? "border-emerald-300/45 bg-emerald-500/15 text-emerald-100"
                                  : "border-slate-700/80 bg-slate-900/85 text-slate-200 hover:border-emerald-300/40 hover:text-emerald-100"
                              }`}
                            >
                              Bars
                            </button>
                            <button
                              type="button"
                              onClick={() => setUsageAnalyticsViewMode("credits")}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                                usageAnalyticsViewMode === "credits"
                                  ? "border-emerald-300/45 bg-emerald-500/15 text-emerald-100"
                                  : "border-slate-700/80 bg-slate-900/85 text-slate-200 hover:border-emerald-300/40 hover:text-emerald-100"
                              }`}
                            >
                              Credits view
                            </button>
                            <button
                              type="button"
                              onClick={() => setUsageAnalyticsViewMode("mixed")}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                                usageAnalyticsViewMode === "mixed"
                                  ? "border-emerald-300/45 bg-emerald-500/15 text-emerald-100"
                                  : "border-slate-700/80 bg-slate-900/85 text-slate-200 hover:border-emerald-300/40 hover:text-emerald-100"
                              }`}
                            >
                              Mixed view
                            </button>
                          </div>
                        </div>

                        <div className="mt-3 grid gap-2 md:grid-cols-[auto_auto_auto_auto_auto]">
                          <select
                            value={usageAnalyticsPreset}
                            onChange={(event) =>
                              setUsageAnalyticsPreset(event.target.value as UsageAnalyticsPreset)
                            }
                            className="input-base rounded-xl px-3 py-2 text-sm"
                          >
                            <option value="7d">Last 7 days</option>
                            <option value="30d">Last 30 days</option>
                            <option value="90d">Last 90 days</option>
                            <option value="365d">Last 365 days</option>
                            <option value="custom">Custom range</option>
                          </select>

                          <input
                            type="date"
                            value={usageAnalyticsCustomFrom}
                            onChange={(event) => setUsageAnalyticsCustomFrom(event.target.value)}
                            disabled={usageAnalyticsPreset !== "custom"}
                            className="input-base rounded-xl px-3 py-2 text-sm disabled:opacity-60"
                          />

                          <input
                            type="date"
                            value={usageAnalyticsCustomTo}
                            onChange={(event) => setUsageAnalyticsCustomTo(event.target.value)}
                            disabled={usageAnalyticsPreset !== "custom"}
                            className="input-base rounded-xl px-3 py-2 text-sm disabled:opacity-60"
                          />

                          <button
                            type="button"
                            onClick={() => {
                              void loadUsageAnalytics();
                            }}
                            disabled={loadingUsageAnalytics}
                            className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                          >
                            {loadingUsageAnalytics ? "Loading..." : "Apply"}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              void loadUsageAnalytics();
                            }}
                            disabled={loadingUsageAnalytics}
                            className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                          >
                            Refresh
                          </button>
                        </div>

                        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Credits consumed (range)
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-100">
                              {formatUsageInteger(usageAnalyticsKpis?.credits_consumed_total)}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Avg daily credits
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-100">
                              {formatUsageInteger(usageAnalyticsKpis?.average_daily_credits)}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Credits 7d
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-100">
                              {formatUsageInteger(usageAnalyticsKpis?.credits_consumed_7d)}
                            </p>
                            <p
                              className={`mt-1 text-[11px] font-medium ${getUsageTrendClass(
                                usageAnalyticsKpis?.trend_7d_percent
                              )}`}
                            >
                              Trend: {formatUsageTrend(usageAnalyticsKpis?.trend_7d_percent)}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Credits 30d
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-100">
                              {formatUsageInteger(usageAnalyticsKpis?.credits_consumed_30d)}
                            </p>
                            <p
                              className={`mt-1 text-[11px] font-medium ${getUsageTrendClass(
                                usageAnalyticsKpis?.trend_30d_percent
                              )}`}
                            >
                              Trend: {formatUsageTrend(usageAnalyticsKpis?.trend_30d_percent)}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              AI requests
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-100">
                              {formatUsageInteger(usageAnalyticsKpis?.requests_total)}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Tokens
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-100">
                              {formatUsageInteger(usageAnalyticsKpis?.tokens_total)}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Avg tokens / request
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-100">
                              {formatUsageDecimal(usageAnalyticsKpis?.avg_tokens_per_request, 0)}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Avg credits / request
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-100">
                              {formatUsageDecimal(usageAnalyticsKpis?.avg_credits_per_request, 3)}
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 grid gap-2 lg:grid-cols-3">
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 lg:col-span-2">
                            <div className="flex items-center justify-between gap-3">
                              <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                                Monthly projection
                              </p>
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${usageProjectionBadgeClass}`}
                              >
                                {usageProjection.projectionPercent === null
                                  ? "No plan limit"
                                  : `${formatUsageDecimal(usageProjection.projectionPercent)}% projected`}
                              </span>
                            </div>
                            <p className={`mt-2 text-sm font-semibold ${usageProjectionToneClass}`}>
                              Projected usage this month: {formatUsageInteger(usageProjection.projected)} credits
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              Month-to-date: {formatUsageInteger(usageProjection.monthConsumed)} credits in{" "}
                              {usageProjection.daysElapsed} day(s).
                              {usageProjection.planLimit
                                ? ` Daily allowance target: ${formatUsageDecimal(
                                    usageProjection.dailyPlanAllowance,
                                    2
                                  )} credits/day.`
                                : " Add an active monthly plan to enable allowance projection."}
                            </p>
                            {usageProjection.planLimit &&
                              usageProjection.projected > usageProjection.planLimit && (
                                <p className="mt-2 inline-flex rounded-lg border border-red-300/45 bg-red-500/20 px-2.5 py-1 text-xs font-medium text-red-100">
                                  Warning: projected usage exceeds monthly plan limit.
                                </p>
                              )}
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                              Plan utilization
                            </p>
                            <p className="mt-2 text-sm font-semibold text-slate-100">
                              {usageProjection.utilizationPercent === null
                                ? "No active monthly allowance"
                                : `You have used ${formatUsageDecimal(
                                    usageProjection.utilizationPercent,
                                    1
                                  )}% of your monthly allowance`}
                            </p>
                            <div className="mt-3 h-2 rounded-full bg-slate-800">
                              <div
                                className={`h-full rounded-full transition-all ${usageUtilizationBarClass}`}
                                style={{
                                  width: `${
                                    usageProjection.utilizationPercent === null
                                      ? 0
                                      : Math.max(0, Math.min(100, usageProjection.utilizationPercent))
                                  }%`,
                                }}
                              />
                            </div>
                            {usageProjection.planLimit && (
                              <p className="mt-2 text-[11px] text-slate-400">
                                Plan limit: {formatUsageInteger(usageProjection.planLimit)} credits/month
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="mt-3 rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                          <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">
                            Insights
                          </p>
                          <div className="mt-2 space-y-1.5">
                            {usageInsights.map((insight, index) => (
                              <p key={`${insight}-${index}`} className="text-xs text-slate-300">
                                {insight}
                              </p>
                            ))}
                          </div>
                        </div>

                        <div className="mt-3 h-72 rounded-lg border border-slate-800 bg-slate-900/65 p-2">
                          {loadingUsageAnalytics ? (
                            <p className="px-2 py-2 text-xs text-slate-400">Loading analytics...</p>
                          ) : usageAnalyticsSeries.length === 0 ? (
                            <p className="px-2 py-2 text-xs text-slate-500">
                              No usage data for the selected range.
                            </p>
                          ) : (
                            <ResponsiveContainer width="100%" height="100%">
                              {usageAnalyticsChartMode === "line" ? (
                                <LineChart data={usageAnalyticsSeries}>
                                  <CartesianGrid
                                    stroke="rgba(148,163,184,0.15)"
                                    vertical={false}
                                  />
                                  <XAxis
                                    dataKey="date"
                                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                                    tickFormatter={formatUsageChartDay}
                                  />
                                  <YAxis
                                    yAxisId="credits"
                                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                                  />
                                  {usageAnalyticsViewMode === "mixed" && (
                                    <YAxis
                                      yAxisId="requests"
                                      orientation="right"
                                      tick={{ fill: "#94a3b8", fontSize: 11 }}
                                    />
                                  )}
                                  <Tooltip
                                    content={({ active, payload, label }) => {
                                      if (!active || !payload || payload.length === 0) {
                                        return null;
                                      }

                                      const firstPayload = payload[0];
                                      const row =
                                        firstPayload && firstPayload.payload
                                          ? (firstPayload.payload as UsageAnalyticsPoint)
                                          : null;

                                      if (!row) {
                                        return null;
                                      }

                                      return (
                                        <div className="rounded-lg border border-emerald-300/35 bg-slate-950/95 px-3 py-2 text-xs text-slate-100 shadow-lg">
                                          <p className="font-medium text-emerald-100">
                                            {typeof label === "string" ? formatUsageChartDay(label) : ""}
                                          </p>
                                          <p className="mt-1">
                                            Credits: {formatUsageInteger(row.credits_consumed)}
                                          </p>
                                          <p>Requests: {formatUsageInteger(row.requests)}</p>
                                          <p>Tokens: {formatUsageInteger(row.tokens)}</p>
                                        </div>
                                      );
                                    }}
                                  />
                                  {typeof usageProjection.dailyPlanAllowance === "number" && (
                                    <ReferenceLine
                                      yAxisId="credits"
                                      y={usageProjection.dailyPlanAllowance}
                                      stroke="#f59e0b"
                                      strokeDasharray="4 4"
                                      ifOverflow="extendDomain"
                                      label={{
                                        value: "Daily plan allowance",
                                        fill: "#fbbf24",
                                        fontSize: 10,
                                        position: "insideTopRight",
                                      }}
                                    />
                                  )}
                                  <Line
                                    yAxisId="credits"
                                    type="monotone"
                                    dataKey="credits_consumed"
                                    stroke="#34d399"
                                    strokeWidth={2}
                                    dot={false}
                                    name="Credits consumed"
                                  />
                                  {usageAnalyticsViewMode === "mixed" && (
                                    <Line
                                      yAxisId="requests"
                                      type="monotone"
                                      dataKey="requests"
                                      stroke="#60a5fa"
                                      strokeWidth={2}
                                      dot={false}
                                      name="Requests"
                                    />
                                  )}
                                </LineChart>
                              ) : (
                                <BarChart data={usageAnalyticsSeries}>
                                  <CartesianGrid
                                    stroke="rgba(148,163,184,0.15)"
                                    vertical={false}
                                  />
                                  <XAxis
                                    dataKey="date"
                                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                                    tickFormatter={formatUsageChartDay}
                                  />
                                  <YAxis
                                    yAxisId="credits"
                                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                                  />
                                  {usageAnalyticsViewMode === "mixed" && (
                                    <YAxis
                                      yAxisId="requests"
                                      orientation="right"
                                      tick={{ fill: "#94a3b8", fontSize: 11 }}
                                    />
                                  )}
                                  <Tooltip
                                    content={({ active, payload, label }) => {
                                      if (!active || !payload || payload.length === 0) {
                                        return null;
                                      }

                                      const firstPayload = payload[0];
                                      const row =
                                        firstPayload && firstPayload.payload
                                          ? (firstPayload.payload as UsageAnalyticsPoint)
                                          : null;

                                      if (!row) {
                                        return null;
                                      }

                                      return (
                                        <div className="rounded-lg border border-emerald-300/35 bg-slate-950/95 px-3 py-2 text-xs text-slate-100 shadow-lg">
                                          <p className="font-medium text-emerald-100">
                                            {typeof label === "string" ? formatUsageChartDay(label) : ""}
                                          </p>
                                          <p className="mt-1">
                                            Credits: {formatUsageInteger(row.credits_consumed)}
                                          </p>
                                          <p>Requests: {formatUsageInteger(row.requests)}</p>
                                          <p>Tokens: {formatUsageInteger(row.tokens)}</p>
                                        </div>
                                      );
                                    }}
                                  />
                                  {typeof usageProjection.dailyPlanAllowance === "number" && (
                                    <ReferenceLine
                                      yAxisId="credits"
                                      y={usageProjection.dailyPlanAllowance}
                                      stroke="#f59e0b"
                                      strokeDasharray="4 4"
                                      ifOverflow="extendDomain"
                                      label={{
                                        value: "Daily plan allowance",
                                        fill: "#fbbf24",
                                        fontSize: 10,
                                        position: "insideTopRight",
                                      }}
                                    />
                                  )}
                                  <Bar
                                    yAxisId="credits"
                                    dataKey="credits_consumed"
                                    fill="#10b981"
                                    radius={[4, 4, 0, 0]}
                                    name="Credits consumed"
                                  />
                                  {usageAnalyticsViewMode === "mixed" && (
                                    <Bar
                                      yAxisId="requests"
                                      dataKey="requests"
                                      fill="#3b82f6"
                                      radius={[4, 4, 0, 0]}
                                      name="Requests"
                                    />
                                  )}
                                </BarChart>
                              )}
                            </ResponsiveContainer>
                          )}
                        </div>
                      </section>

                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                              Invoice history
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              View your invoices and download PDF receipts.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              void loadBillingInvoices({ sync: true });
                            }}
                            disabled={loadingBillingInvoices}
                            className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                          >
                            {loadingBillingInvoices ? "Refreshing..." : "Refresh"}
                          </button>
                        </div>

                        <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
                          {loadingBillingInvoices ? (
                            <p className="text-xs text-slate-400">Loading invoices...</p>
                          ) : billingInvoices.length === 0 ? (
                            <p className="text-xs text-slate-500">No invoices available yet.</p>
                          ) : (
                            billingInvoices.map((invoice) => {
                              const billedAmount =
                                typeof invoice.amount_paid_cents === "number" &&
                                invoice.amount_paid_cents > 0
                                  ? invoice.amount_paid_cents
                                  : invoice.amount_due_cents;

                              return (
                                <div
                                  key={invoice.id}
                                  className="rounded-lg border border-slate-800 bg-slate-900/70 p-3"
                                >
                                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                    <div>
                                      <p className="text-sm font-medium text-slate-100">
                                        {invoice.provider_invoice_id ?? "Invoice"}
                                      </p>
                                      <p className="mt-1 text-xs text-slate-400">
                                        {formatPlanPrice(billedAmount, invoice.currency)}
                                        {" | "}
                                        {invoice.status ?? "unknown"}
                                      </p>
                                      <p className="mt-1 text-[11px] text-slate-500">
                                        {formatMessageTimestamp(
                                          invoice.period_end ?? invoice.created_at
                                        ) || "-"}
                                      </p>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                      {invoice.hosted_invoice_url && (
                                        <a
                                          href={invoice.hosted_invoice_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/85 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100"
                                        >
                                          Open invoice
                                        </a>
                                      )}
                                      {(invoice.invoice_pdf_url ||
                                        invoice.provider_invoice_id) && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            void handleDownloadInvoicePdf(invoice);
                                          }}
                                          disabled={downloadingInvoiceId === invoice.id}
                                          className="inline-flex items-center justify-center rounded-lg border border-emerald-300/45 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                                        >
                                          {downloadingInvoiceId === invoice.id
                                            ? "Downloading..."
                                            : "Download PDF"}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </section>

                      <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                              Credit ledger
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              Immutable history of every credit add/debit with source and Stripe event.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              void loadCreditLedger();
                            }}
                            disabled={loadingCreditLedger}
                            className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/85 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                          >
                            {loadingCreditLedger ? "Refreshing..." : "Refresh"}
                          </button>
                        </div>

                        <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
                          {loadingCreditLedger ? (
                            <p className="text-xs text-slate-400">Loading credit ledger...</p>
                          ) : creditLedgerEntries.length === 0 ? (
                            <p className="text-xs text-slate-500">No ledger entries yet.</p>
                          ) : (
                            creditLedgerEntries.map((entry) => {
                              const delta = typeof entry.credits_delta === "number"
                                ? entry.credits_delta
                                : 0;
                              const deltaLabel = `${delta > 0 ? "+" : ""}${delta}`;
                              const deltaClass =
                                delta > 0
                                  ? "text-emerald-200"
                                  : delta < 0
                                    ? "text-red-200"
                                    : "text-slate-200";

                              return (
                                <div
                                  key={typeof entry.id === "number" ? entry.id : `${entry.created_at ?? "row"}`}
                                  className="rounded-lg border border-slate-800 bg-slate-900/70 p-3"
                                >
                                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                    <div>
                                      <p className="text-sm font-medium text-slate-100">
                                        {entry.reason ?? entry.operation ?? "credit_event"}
                                      </p>
                                      <p className="mt-1 text-xs text-slate-400">
                                        Source: {entry.source ?? "-"}
                                      </p>
                                      <p className="mt-1 text-[11px] text-slate-500">
                                        {formatMessageTimestamp(entry.created_at) || "-"}
                                      </p>
                                    </div>
                                    <div className="text-left sm:text-right">
                                      <p className={`text-sm font-semibold ${deltaClass}`}>
                                        {deltaLabel} credits
                                      </p>
                                      <p className="mt-1 text-xs text-slate-400">
                                        {typeof entry.balance_before === "number"
                                          ? entry.balance_before
                                          : "-"}{" "}
                                        {" -> "}
                                        {typeof entry.balance_after === "number"
                                          ? entry.balance_after
                                          : "-"}
                                      </p>
                                      {entry.stripe_event_id && (
                                        <p className="mt-1 text-[11px] text-slate-500">
                                          Stripe event: {entry.stripe_event_id}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </section>
                    </div>
                  )}
                </div>
              </div>

              {settingsStatusMessage && (
                <p className="mt-4 rounded-xl border border-emerald-300/35 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100 transition-all duration-200">
                  {settingsStatusMessage}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {isManageAccountModalOpen && (
        <div
          className="fixed inset-0 z-[10080] bg-black/70 backdrop-blur-[3px]"
          onClick={closeManageAccountLightbox}
        >
          <div className="flex min-h-full items-center justify-center p-4">
            <div
              className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl border border-emerald-300/30 bg-slate-950/94 p-4 shadow-[0_0_56px_rgba(16,185,129,0.2)] backdrop-blur-xl animate-[profilePanelIn_220ms_cubic-bezier(0.22,1,0.36,1)] sm:p-6"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xl font-semibold text-slate-100">Manage Account</p>
                  <p className="mt-1 text-sm text-slate-400">
                    Update your profile, credentials, and subscription.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeManageAccountLightbox}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/80 text-xs text-slate-300 transition hover:text-slate-100"
                  title="Close"
                >
                  X
                </button>
              </div>

              <div className="mt-5 space-y-4">
                <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-100">Profile Information</p>
                      <p className="mt-1 text-xs text-slate-400">
                        Basic account identity details.
                      </p>
                    </div>
                    {!isManageProfileEditing && (
                      <button
                        type="button"
                        onClick={handleStartProfileEdit}
                        className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25"
                      >
                        Edit
                      </button>
                    )}
                  </div>

                  {!isManageProfileEditing ? (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-slate-800 bg-slate-950/65 p-3">
                        <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">Name</p>
                        <p className="mt-1 text-sm font-medium text-slate-100">{accountDisplayName}</p>
                      </div>
                      <div className="rounded-xl border border-slate-800 bg-slate-950/65 p-3">
                        <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">Email</p>
                        <p className="mt-1 text-sm font-medium text-slate-100">{userEmail ?? "-"}</p>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-1">
                        <label className="text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                          Name
                        </label>
                        <input
                          value={manageName}
                          onChange={(event) => setManageName(event.target.value)}
                          placeholder="Your name"
                          className="input-base mt-1 w-full rounded-xl px-3 py-2 text-sm"
                        />
                      </div>
                      <div className="sm:col-span-1">
                        <label className="text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                          Email
                        </label>
                        <input
                          value={manageEmail}
                          onChange={(event) => setManageEmail(event.target.value)}
                          placeholder="name@example.com"
                          className="input-base mt-1 w-full rounded-xl px-3 py-2 text-sm"
                        />
                      </div>
                      <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
                        <button
                          type="button"
                          onClick={handleCancelProfileEdit}
                          disabled={savingManageName || savingManageEmail}
                          className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void handleSaveProfileInformation();
                          }}
                          disabled={savingManageName || savingManageEmail}
                          className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                        >
                          {savingManageName || savingManageEmail ? "Saving..." : "Save"}
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-100">Password</p>
                      <p className="mt-1 text-xs text-slate-400">
                        Keep your account secure with a strong password.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openChangePasswordLightbox}
                      className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25"
                    >
                      Change password
                    </button>
                  </div>
                </section>

                <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-100">Sessions & devices</p>
                      <p className="mt-1 text-xs text-slate-400">
                        Review your active devices and revoke all sessions instantly.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void loadAccountSessions();
                        }}
                        disabled={loadingAccountSessions || revokingAllSessions}
                        className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                      >
                        {loadingAccountSessions ? "Refreshing..." : "Refresh sessions"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void handleRevokeAllSessions();
                        }}
                        disabled={revokingAllSessions || loadingAccountSessions}
                        className="rounded-xl border border-red-300/35 bg-red-500/10 px-4 py-2 text-sm font-medium text-red-100 transition hover:bg-red-500/20 disabled:opacity-60"
                      >
                        {revokingAllSessions ? "Logging out..." : "Log out all sessions"}
                      </button>
                    </div>
                  </div>

                  {!sessionsFeatureAvailable ? (
                    <p className="mt-3 text-xs text-amber-200/85">
                      Session listing is temporarily unavailable on this environment.
                    </p>
                  ) : (
                    <div className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
                      {loadingAccountSessions ? (
                        <p className="text-xs text-slate-400">Loading sessions...</p>
                      ) : accountSessions.length === 0 ? (
                        <p className="text-xs text-slate-500">No active sessions found.</p>
                      ) : (
                        accountSessions.map((sessionEntry) => (
                          <div
                            key={sessionEntry.id}
                            className="rounded-xl border border-slate-800 bg-slate-950/65 p-3"
                          >
                            <p className="text-sm font-medium text-slate-100">
                              {sessionEntry.device_label}
                              {sessionEntry.is_current ? " | Current session" : ""}
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              {sessionEntry.is_active ? "Active" : "Expired"}
                              {" | "}IP: {sessionEntry.ip ?? "-"}
                              {sessionEntry.factor_id ? " | MFA enabled" : ""}
                            </p>
                            <p className="mt-1 text-[11px] text-slate-500">
                              Last seen:{" "}
                              {formatMessageTimestamp(sessionEntry.last_seen_at) || "-"}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </section>

                <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 sm:p-5">
                  <p className="text-sm font-medium text-slate-100">Subscription</p>
                  <p className="mt-1 text-xs text-slate-400">
                    {hasActiveSubscription
                      ? cancelAtPeriodEnd
                        ? `Cancellation already scheduled. Access remains active until ${
                            formatMessageTimestamp(subscriptionRenewalDate) || "the period end"
                          }.`
                        : `When canceled, your access remains active until ${
                            formatMessageTimestamp(subscriptionRenewalDate) ||
                            "the end of the current period"
                          }.`
                      : "No active paid subscription on this account."}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {hasActiveSubscription ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            void handleOpenBillingPortal();
                          }}
                          disabled={openingBillingPortal}
                          className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                        >
                          {openingBillingPortal ? "Opening..." : "Manage payment method"}
                        </button>
                        {cancelAtPeriodEnd ? (
                          <button
                            type="button"
                            onClick={() => {
                              void handleResumeStripeSubscription();
                            }}
                            disabled={resumingSubscription || cancelingSubscription}
                            className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                          >
                            {resumingSubscription ? "Resuming..." : "Resume renewal"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              void handleCancelStripeSubscription();
                            }}
                            disabled={cancelingSubscription || resumingSubscription}
                            className="rounded-xl border border-red-300/35 bg-red-500/10 px-4 py-2 text-sm font-medium text-red-100 transition hover:bg-red-500/20 disabled:opacity-60"
                          >
                            {cancelingSubscription ? "Processing..." : "Cancel subscription"}
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={goToPricingPage}
                          className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25"
                        >
                          View plans
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void handleOpenBillingPortal();
                          }}
                          disabled={openingBillingPortal}
                          className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                        >
                          {openingBillingPortal ? "Opening..." : "Manage payment method"}
                        </button>
                      </>
                    )}
                  </div>
                </section>

                <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-100">Invoice history</p>
                      <p className="mt-1 text-xs text-slate-400">
                        Download PDF receipts and open hosted invoices.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void loadBillingInvoices({ sync: true });
                      }}
                      disabled={loadingBillingInvoices}
                      className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                    >
                      {loadingBillingInvoices ? "Refreshing..." : "Refresh invoices"}
                    </button>
                  </div>

                  <div className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
                    {loadingBillingInvoices ? (
                      <p className="text-xs text-slate-400">Loading invoices...</p>
                    ) : billingInvoices.length === 0 ? (
                      <p className="text-xs text-slate-500">No invoices available yet.</p>
                    ) : (
                      billingInvoices.map((invoice) => {
                        const billedAmount =
                          typeof invoice.amount_paid_cents === "number" &&
                          invoice.amount_paid_cents > 0
                            ? invoice.amount_paid_cents
                            : invoice.amount_due_cents;

                        return (
                          <div
                            key={invoice.id}
                            className="rounded-xl border border-slate-800 bg-slate-950/65 p-3"
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div>
                                <p className="text-sm font-medium text-slate-100">
                                  {invoice.provider_invoice_id ?? "Invoice"}
                                </p>
                                <p className="mt-1 text-xs text-slate-400">
                                  {formatPlanPrice(billedAmount, invoice.currency)}
                                  {" | "}
                                  {invoice.status ?? "unknown"}
                                </p>
                                <p className="mt-1 text-[11px] text-slate-500">
                                  {formatMessageTimestamp(invoice.period_end ?? invoice.created_at) ||
                                    "-"}
                                </p>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {invoice.hosted_invoice_url && (
                                  <a
                                    href={invoice.hosted_invoice_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/85 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100"
                                  >
                                    Open invoice
                                  </a>
                                )}
                                {(invoice.invoice_pdf_url || invoice.provider_invoice_id) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void handleDownloadInvoicePdf(invoice);
                                    }}
                                    disabled={downloadingInvoiceId === invoice.id}
                                    className="inline-flex items-center justify-center rounded-lg border border-emerald-300/45 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                                  >
                                    {downloadingInvoiceId === invoice.id
                                      ? "Downloading..."
                                      : "Download PDF"}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>

                <section className="mx-auto w-full max-w-2xl rounded-2xl border border-red-400/35 bg-red-500/10 p-4 sm:p-5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-red-100/80">
                    Danger Zone
                  </p>
                  <p className="mt-2 text-sm font-medium text-red-100">Delete account</p>
                  <p className="mt-1 text-xs text-red-100/85">
                    This is irreversible. All your data will be permanently deleted and remaining
                    credits will be lost. Paid plans stop renewing, with no refund for the current
                    billing period.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteAccountConfirmText("");
                      setIsDeleteAccountModalOpen(true);
                    }}
                    disabled={deletingAccount}
                    className="mt-3 rounded-xl border border-red-300/45 bg-red-500/25 px-4 py-2 text-sm font-semibold text-red-50 transition hover:bg-red-500/35 disabled:opacity-60"
                  >
                    Delete account
                  </button>
                </section>

                {manageStatusMessage && (
                  <p className="rounded-xl border border-emerald-300/35 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100">
                    {manageStatusMessage}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {isManageAccountModalOpen && isManagePasswordModalOpen && (
        <div
          className="fixed inset-0 z-[10081] bg-black/70 backdrop-blur-[3px]"
          onClick={closeChangePasswordLightbox}
        >
          <div className="flex min-h-full items-center justify-center p-4">
            <div
              className="w-full max-w-md rounded-3xl border border-emerald-300/30 bg-slate-950/95 p-5 shadow-[0_0_46px_rgba(16,185,129,0.22)] backdrop-blur-xl sm:p-6"
              onClick={(event) => event.stopPropagation()}
            >
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100/80">
                Security
              </p>
              <h3 className="mt-2 text-lg font-semibold text-slate-100">Change password</h3>
              <p className="mt-1 text-sm text-slate-400">
                Confirm your current password before setting a new one.
              </p>

              <div className="mt-4 space-y-3">
                <div>
                  <label className="text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                    Current password
                  </label>
                  <input
                    type="password"
                    value={manageCurrentPassword}
                    onChange={(event) => setManageCurrentPassword(event.target.value)}
                    placeholder="Current password"
                    className="input-base mt-1 w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                    New password
                  </label>
                  <input
                    type="password"
                    value={manageNewPassword}
                    onChange={(event) => setManageNewPassword(event.target.value)}
                    placeholder="New password (min 8 chars)"
                    className="input-base mt-1 w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                    Confirm new password
                  </label>
                  <input
                    type="password"
                    value={manageConfirmPassword}
                    onChange={(event) => setManageConfirmPassword(event.target.value)}
                    placeholder="Repeat new password"
                    className="input-base mt-1 w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {manageStatusMessage && (
                <p className="mt-4 rounded-xl border border-emerald-300/35 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100">
                  {manageStatusMessage}
                </p>
              )}

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closeChangePasswordLightbox}
                  disabled={savingManagePassword}
                  className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleSavePassword();
                  }}
                  disabled={savingManagePassword}
                  className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
                >
                  {savingManagePassword ? "Updating..." : "Update password"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isDeleteAllConversationsModalOpen && (
        <div
          className="fixed inset-0 z-[10081] bg-black/70 backdrop-blur-[3px]"
          onClick={() => {
            if (!deletingAllConversations) {
              setIsDeleteAllConversationsModalOpen(false);
            }
          }}
        >
          <div className="flex min-h-full items-center justify-center p-4">
            <div
              className="w-full max-w-md rounded-3xl border border-red-300/40 bg-slate-950/95 p-5 shadow-[0_0_44px_rgba(239,68,68,0.22)] backdrop-blur-xl"
              onClick={(event) => event.stopPropagation()}
            >
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-red-100/85">
                Confirm action
              </p>
              <h3 className="mt-2 text-lg font-semibold text-red-100">
                Delete all discussions?
              </h3>
              <p className="mt-2 text-sm text-slate-300">
                This permanently removes all active and archived conversations.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsDeleteAllConversationsModalOpen(false)}
                  disabled={deletingAllConversations}
                  className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleDeleteAllConversations();
                  }}
                  disabled={deletingAllConversations}
                  className="rounded-xl border border-red-300/45 bg-red-500/25 px-4 py-2 text-sm font-semibold text-red-50 transition hover:bg-red-500/35 disabled:opacity-60"
                >
                  {deletingAllConversations ? "Deleting..." : "Delete all"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isDeleteAccountModalOpen && (
        <div
          className="fixed inset-0 z-[10082] bg-black/75 backdrop-blur-[4px]"
          onClick={() => {
            if (!deletingAccount) {
              setIsDeleteAccountModalOpen(false);
              setDeleteAccountConfirmText("");
            }
          }}
        >
          <div className="flex min-h-full items-center justify-center p-4">
            <div
              className="w-full max-w-lg rounded-3xl border border-red-300/45 bg-slate-950/96 p-5 shadow-[0_0_52px_rgba(239,68,68,0.24)] backdrop-blur-xl sm:p-6"
              onClick={(event) => event.stopPropagation()}
            >
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-red-100/90">
                Final warning
              </p>
              <h3 className="mt-2 text-xl font-semibold text-red-100">
                Delete your account permanently?
              </h3>
              <p className="mt-2 text-sm text-slate-300">
                This action is irreversible. All your data will be deleted, including chats,
                memories, usage history, and remaining credits.
              </p>
              <p className="mt-2 text-sm text-slate-300">
                If you have an active paid subscription, it will be canceled to prevent future
                renewals. The current paid period is not refunded.
              </p>
              <input
                value={deleteAccountConfirmText}
                onChange={(event) => setDeleteAccountConfirmText(event.target.value)}
                placeholder='Type "DELETE" to confirm'
                className="input-base mt-4 w-full rounded-xl px-3 py-2 text-sm"
              />
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsDeleteAccountModalOpen(false);
                    setDeleteAccountConfirmText("");
                  }}
                  disabled={deletingAccount}
                  className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-emerald-300/40 hover:text-emerald-100 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleDeleteAccount();
                  }}
                  disabled={deletingAccount}
                  className="rounded-xl border border-red-300/45 bg-red-500/30 px-4 py-2 text-sm font-semibold text-red-50 transition hover:bg-red-500/40 disabled:opacity-60"
                >
                  {deletingAccount ? "Deleting..." : "Delete account"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <style jsx global>{`
        .chat-theme-root[data-chat-theme="dark"] {
          --chat-bg: #04070f;
          --chat-bg-soft: #050912;
          --chat-sidebar-bg: rgba(6, 11, 22, 0.95);
          --chat-fg: #e2e8f0;
        }

        .chat-theme-root[data-chat-theme="light"] {
          --chat-bg: #eef4fb;
          --chat-bg-soft: #e4edf8;
          --chat-sidebar-bg: rgba(255, 255, 255, 0.97);
          --chat-fg: #0f172a;
          --chat-fg-muted: #334155;
          --chat-fg-subtle: #1e293b;
          --chat-accent-fg: #115e59;
          --chat-accent-strong: #064e3b;
        }

        .chat-theme-root[data-chat-theme="light"] .text-slate-100,
        .chat-theme-root[data-chat-theme="light"] .text-slate-200,
        .chat-theme-root[data-chat-theme="light"] .text-slate-300 {
          color: #0f172a !important;
        }

        .chat-theme-root[data-chat-theme="light"] .text-slate-400,
        .chat-theme-root[data-chat-theme="light"] .text-slate-500,
        .chat-theme-root[data-chat-theme="light"] .text-slate-600,
        .chat-theme-root[data-chat-theme="light"] .text-slate-700,
        .chat-theme-root[data-chat-theme="light"] [class*="text-slate-400/"],
        .chat-theme-root[data-chat-theme="light"] [class*="text-slate-500/"],
        .chat-theme-root[data-chat-theme="light"] [class*="text-slate-600/"],
        .chat-theme-root[data-chat-theme="light"] [class*="text-slate-700/"] {
          color: #334155 !important;
        }

        .chat-theme-root[data-chat-theme="light"] .text-emerald-50,
        .chat-theme-root[data-chat-theme="light"] .text-emerald-100,
        .chat-theme-root[data-chat-theme="light"] .text-emerald-200,
        .chat-theme-root[data-chat-theme="light"] .text-emerald-300,
        .chat-theme-root[data-chat-theme="light"] [class*="text-emerald-50/"],
        .chat-theme-root[data-chat-theme="light"] [class*="text-emerald-100/"],
        .chat-theme-root[data-chat-theme="light"] [class*="text-emerald-200/"],
        .chat-theme-root[data-chat-theme="light"] [class*="text-emerald-300/"] {
          color: #064e3b !important;
        }

        .chat-theme-root[data-chat-theme="light"] .text-sky-100,
        .chat-theme-root[data-chat-theme="light"] .text-sky-200,
        .chat-theme-root[data-chat-theme="light"] [class*="text-sky-100/"],
        .chat-theme-root[data-chat-theme="light"] [class*="text-sky-200/"] {
          color: #1d4ed8 !important;
        }

        .chat-theme-root[data-chat-theme="light"] .text-red-50,
        .chat-theme-root[data-chat-theme="light"] .text-red-100,
        .chat-theme-root[data-chat-theme="light"] .text-red-200,
        .chat-theme-root[data-chat-theme="light"] .text-red-300,
        .chat-theme-root[data-chat-theme="light"] [class*="text-red-100/"],
        .chat-theme-root[data-chat-theme="light"] [class*="text-red-200/"],
        .chat-theme-root[data-chat-theme="light"] [class*="text-red-300/"] {
          color: #991b1b !important;
        }

        .chat-theme-root[data-chat-theme="light"] .text-amber-100,
        .chat-theme-root[data-chat-theme="light"] .text-amber-200,
        .chat-theme-root[data-chat-theme="light"] [class*="text-amber-100/"],
        .chat-theme-root[data-chat-theme="light"] [class*="text-amber-200/"] {
          color: #92400e !important;
        }

        .chat-theme-root[data-chat-theme="light"] .brand-wordmark {
          color: var(--chat-accent-fg) !important;
        }

        .chat-theme-root[data-chat-theme="light"] .conversation-date {
          color: var(--chat-fg-muted) !important;
        }

        .chat-theme-root[data-chat-theme="light"] .conversation-date-active {
          color: var(--chat-accent-fg) !important;
        }

        .chat-theme-root[data-chat-theme="light"] .subscription-summary-card {
          background-color: rgba(255, 255, 255, 0.95) !important;
          border-color: rgba(15, 23, 42, 0.16) !important;
        }

        .chat-theme-root[data-chat-theme="light"] .subscription-label {
          color: var(--chat-accent-fg) !important;
        }

        .chat-theme-root[data-chat-theme="light"] .subscription-plan-name {
          color: #0f172a !important;
        }

        .chat-theme-root[data-chat-theme="light"] .subscription-meta {
          color: var(--chat-fg-subtle) !important;
        }

        .chat-theme-root[data-chat-theme="light"] [class*="bg-slate-950"],
        .chat-theme-root[data-chat-theme="light"] [class*="bg-slate-900"],
        .chat-theme-root[data-chat-theme="light"] [class*="bg-slate-800"] {
          background-color: rgba(255, 255, 255, 0.94) !important;
        }

        .chat-theme-root[data-chat-theme="light"] [class*="border-slate-7"],
        .chat-theme-root[data-chat-theme="light"] [class*="border-slate-8"] {
          border-color: rgba(15, 23, 42, 0.2) !important;
        }

        .chat-theme-root[data-chat-theme="light"] [class*="bg-emerald-500/14"] {
          background-color: rgba(16, 185, 129, 0.22) !important;
        }

        .chat-theme-root[data-chat-theme="light"] [class*="border-emerald-300/35"] {
          border-color: rgba(5, 150, 105, 0.4) !important;
        }

        .chat-theme-root[data-chat-theme="light"] [class*="shadow-["] {
          box-shadow: 0 10px 26px rgba(15, 23, 42, 0.09) !important;
        }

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

        @keyframes composerGlow {
          0%,
          100% {
            opacity: 0.45;
            transform: scale(1);
          }
          50% {
            opacity: 0.75;
            transform: scale(1.01);
          }
        }

        @keyframes idleComposerPulse {
          0%,
          100% {
            box-shadow: 0 0 22px rgba(16, 185, 129, 0.12);
            border-color: rgba(110, 231, 183, 0.28);
          }
          50% {
            box-shadow: 0 0 34px rgba(20, 184, 166, 0.22);
            border-color: rgba(110, 231, 183, 0.45);
          }
        }

        @keyframes profilePanelIn {
          from {
            opacity: 0;
            transform: translateY(8px) scale(0.98);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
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









