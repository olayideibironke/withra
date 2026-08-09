"use client";

/**
 * Web UI primitives.
 *
 * The counterpart to mobile/src/design — same semantics (variants, tones, states)
 * expressed as Tailwind classes. Shared by the messenger and the auth screens so
 * neither reinvents a button.
 */

import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";

import { Icon, type IconName } from "./Brand";
import { avatarInitial, avatarTint } from "@/lib/format";

/* -------------------------------------------------------------------------- */
/* Button                                                                     */
/* -------------------------------------------------------------------------- */

type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-violet-500 text-white hover:bg-violet-600",
  secondary:
    "border border-ink-150 bg-surface text-ink-800 hover:bg-ink-50",
  ghost: "text-ink-600 hover:bg-ink-50 hover:text-ink-900",
  destructive: "bg-danger-500 text-white hover:bg-danger-600",
};

export function Button({
  label,
  variant = "primary",
  busy = false,
  icon,
  fullWidth = false,
  className = "",
  disabled,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  label: string;
  variant?: ButtonVariant;
  busy?: boolean;
  icon?: IconName;
  fullWidth?: boolean;
}) {
  const inert = disabled || busy;

  return (
    <button
      {...rest}
      type={rest.type ?? "button"}
      disabled={inert}
      aria-busy={busy}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-field px-4 text-callout font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
        buttonVariants[variant]
      } ${fullWidth ? "w-full" : ""} ${className}`}
    >
      {busy ? <Spinner /> : icon ? <Icon name={icon} size={17} /> : null}
      {label}
    </button>
  );
}

/** Icon-only button. Always labelled, because the glyph says nothing aloud. */
export function IconButton({
  name,
  label,
  size = 20,
  tinted = false,
  className = "",
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  name: IconName;
  label: string;
  size?: number;
  tinted?: boolean;
}) {
  return (
    <button
      {...rest}
      type={rest.type ?? "button"}
      aria-label={label}
      title={label}
      className={`grid size-10 shrink-0 place-items-center rounded-field transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        tinted
          ? "bg-violet-500 text-white hover:bg-violet-600"
          : "text-ink-500 hover:bg-ink-50 hover:text-ink-900"
      } ${className}`}
    >
      <Icon name={name} size={size} />
    </button>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={`inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent opacity-60 ${className}`}
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Fields                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Text input with label, hint and error.
 *
 * The error is linked with aria-describedby and rendered as text alongside an
 * icon, never as colour alone.
 */
export const TextField = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & {
    label: string;
    hint?: string;
    error?: string | null;
    prefix?: string;
    trailing?: ReactNode;
  }
>(function TextField(
  { label, hint, error, prefix, trailing, className = "", id, ...rest },
  ref
) {
  // useId is stable across server and client renders, which a module-level
  // counter is not — that mismatch is a hydration error waiting to happen.
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const messageId = `${fieldId}-message`;

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <label
        htmlFor={fieldId}
        className="text-footnote font-medium text-ink-500"
      >
        {label}
      </label>

      <div
        className={`flex min-h-12 items-center gap-2 rounded-field border bg-surface px-3.5 transition-colors focus-within:border-violet-400 focus-within:ring-3 focus-within:ring-violet-100 ${
          error ? "border-danger-500" : "border-ink-150"
        }`}
      >
        {prefix ? (
          <span className="text-[0.9375rem] text-ink-400">{prefix}</span>
        ) : null}

        <input
          {...rest}
          ref={ref}
          id={fieldId}
          aria-invalid={Boolean(error)}
          aria-describedby={error || hint ? messageId : undefined}
          className="min-w-0 flex-1 bg-transparent py-3 text-[0.9375rem] text-ink-900 outline-none placeholder:text-ink-300"
        />

        {trailing}
      </div>

      {error ? (
        <p
          id={messageId}
          className="flex items-start gap-1.5 text-caption text-danger-600"
        >
          <Icon name="warning" size={14} className="mt-px" />
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-caption text-ink-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/* Avatar                                                                     */
/* -------------------------------------------------------------------------- */

const avatarSizes = { xs: 28, sm: 34, md: 42, lg: 48, xl: 96 } as const;

/**
 * Profile photo with an initials fallback.
 *
 * The fallback tint is derived from a stable hash of the user id, so a given
 * person is always the same colour in both clients — which is what makes the
 * conversation list scannable before photos load.
 *
 * A plain <img> rather than next/image: these are runtime Supabase Storage URLs
 * on a client-rendered surface, so the optimiser adds a proxy hop and a remote
 * pattern config without providing anything here.
 */
export function Avatar({
  size = "md",
  uri,
  displayName,
  username,
  seed,
  className = "",
}: {
  size?: keyof typeof avatarSizes;
  uri?: string | null;
  displayName?: string | null;
  username?: string | null;
  seed?: string | null;
  className?: string;
}) {
  const dimension = avatarSizes[size];
  const tint = avatarTint(seed || username || displayName || "withra");

  return (
    <span
      style={{
        width: dimension,
        height: dimension,
        backgroundColor: tint.bg,
        color: tint.fg,
        fontSize: Math.round(dimension * 0.38),
      }}
      className={`grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold ${className}`}
    >
      {uri ? (
        // eslint-disable-next-line @next/next/no-img-element -- runtime Storage URL on a client surface; see note above.
        <img
          src={uri}
          alt=""
          width={dimension}
          height={dimension}
          className="size-full object-cover"
          loading="lazy"
        />
      ) : (
        avatarInitial(displayName ?? null, username ?? null)
      )}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Feedback                                                                   */
/* -------------------------------------------------------------------------- */

type BannerTone = "info" | "success" | "error" | "warning";

const bannerTones: Record<BannerTone, { box: string; icon: IconName }> = {
  info: { box: "border-violet-100 bg-violet-50 text-ink-600", icon: "message" },
  success: {
    box: "border-success-100 bg-success-50 text-ink-600",
    icon: "check",
  },
  error: { box: "border-danger-100 bg-danger-50 text-ink-600", icon: "warning" },
  warning: {
    box: "border-warning-100 bg-warning-50 text-ink-600",
    icon: "warning",
  },
};

export function Banner({
  tone,
  message,
  action,
}: {
  tone: BannerTone;
  message: string;
  action?: { label: string; onClick: () => void };
}) {
  const token = bannerTones[tone];

  return (
    <div
      role="alert"
      aria-live={tone === "error" ? "assertive" : "polite"}
      className={`flex gap-3 rounded-field border p-3 text-footnote leading-relaxed ${token.box}`}
    >
      <Icon name={token.icon} size={16} className="mt-0.5" />

      <div className="flex flex-1 flex-col items-start gap-2">
        <p>{message}</p>

        {action ? (
          <button
            type="button"
            onClick={action.onClick}
            className="rounded-md font-semibold text-violet-600 underline-offset-2 hover:underline"
          >
            {action.label}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: IconName;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span className="grid size-13 place-items-center rounded-card bg-violet-50 p-3 text-violet-500">
        <Icon name={icon} size={24} />
      </span>

      <h2 className="text-[1.0625rem] text-ink-900">{title}</h2>

      <p className="max-w-xs text-footnote leading-relaxed text-ink-500">
        {description}
      </p>

      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center"
    >
      <span className="grid place-items-center rounded-card bg-danger-50 p-3 text-danger-600">
        <Icon name="warning" size={24} />
      </span>

      <h2 className="text-[1.0625rem] text-ink-900">{title}</h2>

      <p className="max-w-sm text-footnote leading-relaxed text-ink-500">
        {message}
      </p>

      {onRetry ? (
        <Button
          label="Try again"
          variant="secondary"
          onClick={onRetry}
          className="mt-2"
        />
      ) : null}
    </div>
  );
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-ink-400">
      <Spinner className="size-5" />
      <p className="text-footnote">{label}</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Dialog                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Modal dialog built on <dialog>, which gives focus trapping, Escape handling
 * and the top layer for free — all of which a hand-rolled div would have to
 * reimplement, usually incompletely.
 *
 * `blocking` suppresses dismissal, so a half-finished irreversible action
 * (account deletion in flight) cannot be closed by Escape or a backdrop click.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  blocking = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  blocking?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;

    if (!dialog) {
      return;
    }

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;

    if (!dialog) {
      return;
    }

    const handleCancel = (event: Event) => {
      // Escape triggers `cancel`. Blocking dialogs refuse it.
      if (blocking) {
        event.preventDefault();
        return;
      }

      event.preventDefault();
      onClose();
    };

    dialog.addEventListener("cancel", handleCancel);

    return () => dialog.removeEventListener("cancel", handleCancel);
  }, [blocking, onClose]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onClick={(event) => {
        // A click landing on the dialog element itself is the backdrop; clicks on
        // content bubble from a child and are ignored.
        if (!blocking && event.target === ref.current) {
          onClose();
        }
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-card bg-surface p-0 backdrop:bg-ink-900/45 backdrop:backdrop-blur-sm"
    >
      <div className="flex flex-col gap-4 p-6">
        <div className="flex flex-col gap-2">
          <h2 id="dialog-title" className="text-[1.0625rem] text-ink-900">
            {title}
          </h2>

          {description ? (
            <p className="text-footnote leading-relaxed text-ink-500">
              {description}
            </p>
          ) : null}
        </div>

        {children}
      </div>
    </dialog>
  );
}
