import { useId, type ComponentProps } from "react";

export type JikuLoaderProps = Omit<ComponentProps<"span">, "children"> & {
  /**
   * `"full"` renders the Axis & Brackets mark cycling through Jiku's three
   * pillars (prose, decision table, state transition).
   * `"inline"` renders the compact bracket-and-core indicator for buttons,
   * badges, and tight toolbars.
   */
  variant?: "full" | "inline";
  /** Icon size in pixels (defaults to 80 for `"full"`, 16 for `"inline"`). */
  size?: number;
  /** Optional visible status message rendered below (`full`) or beside (`inline`) the mark. */
  label?: string;
  /**
   * Optional 3-item phase strip synced to the prose / decision-table /
   * state-transition cycle in `"full"` mode.
   */
  phases?: readonly [string, string, string];
  /** Accessible status label used when `label` is omitted. */
  ariaLabel?: string;
};

export function JikuLoader({
  variant = "full",
  size,
  label,
  phases,
  ariaLabel = "Loading",
  className,
  ...props
}: JikuLoaderProps) {
  const rawId = useId();
  const gradId = `jiku-loader-spine-${rawId.replace(/[^A-Za-z0-9_-]/g, "")}`;
  const iconSize = size ?? (variant === "full" ? 80 : 16);
  const isHidden =
    props["aria-hidden"] === true || props["aria-hidden"] === "true";

  const rootClassName = className ? `jiku-loader ${className}` : "jiku-loader";

  return (
    <span
      {...props}
      className={rootClassName}
      data-ui-loader={variant}
      role={isHidden ? undefined : (props.role ?? "status")}
      aria-live={isHidden ? undefined : (props["aria-live"] ?? "polite")}
      aria-label={
        isHidden
          ? undefined
          : (props["aria-label"] ?? (label ? undefined : ariaLabel))
      }
    >
      {variant === "inline" ? (
        <svg
          className="jiku-loader-svg"
          viewBox="0 0 142 142"
          width={iconSize}
          height={iconSize}
          aria-hidden="true"
          focusable="false"
        >
          <g className="jiku-loader-brk-l">
            <path
              d="M46 32 H26 V110 H46"
              fill="none"
              stroke="var(--loader-accent)"
              strokeWidth="11"
              strokeLinecap="square"
            />
          </g>
          <g className="jiku-loader-brk-r">
            <path
              d="M96 32 H116 V110 H96"
              fill="none"
              stroke="var(--loader-accent)"
              strokeWidth="11"
              strokeLinecap="square"
            />
          </g>
          <rect
            className="jiku-loader-mini-core"
            x="62"
            y="62"
            width="18"
            height="18"
            rx="4"
            fill="var(--loader-accent)"
          />
        </svg>
      ) : (
        <svg
          className="jiku-loader-svg"
          viewBox="0 0 142 142"
          width={iconSize}
          height={iconSize}
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop
                offset="0%"
                stopColor="var(--loader-accent)"
                stopOpacity="0"
              />
              <stop
                offset="50%"
                stopColor="var(--loader-accent)"
                stopOpacity="0.95"
              />
              <stop
                offset="100%"
                stopColor="var(--loader-accent)"
                stopOpacity="0"
              />
            </linearGradient>
          </defs>

          <line
            className="jiku-loader-spine"
            x1="71"
            y1="18"
            x2="71"
            y2="124"
            stroke={`url(#${gradId})`}
            strokeWidth="2"
          />

          <path
            className="jiku-loader-brk-l-ghost"
            d="M36 42 H24 V100 H36"
            fill="none"
            stroke="var(--loader-accent)"
            strokeWidth="1.8"
            strokeLinecap="square"
          />
          <path
            className="jiku-loader-brk-r-ghost"
            d="M106 42 H118 V100 H106"
            fill="none"
            stroke="var(--loader-accent)"
            strokeWidth="1.8"
            strokeLinecap="square"
          />

          <g className="jiku-loader-brk-l">
            <rect
              x="26.75"
              y="27"
              width="6.5"
              height="6"
              rx="1"
              fill="var(--loader-accent)"
            />
            <path
              d="M41 42 H29 V100 H41"
              fill="none"
              stroke="var(--loader-accent)"
              strokeWidth="4.5"
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
          </g>
          <g className="jiku-loader-brk-r">
            <rect
              x="108.75"
              y="27"
              width="6.5"
              height="6"
              rx="1"
              fill="var(--loader-accent)"
            />
            <path
              d="M101 42 H113 V100 H101"
              fill="none"
              stroke="var(--loader-accent)"
              strokeWidth="4.5"
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
          </g>

          {/* Beat 1: Prose */}
          <g className="jiku-loader-s1">
            <rect
              className="jiku-loader-l1"
              x="48"
              y="56"
              width="24"
              height="5"
              rx="2.5"
              fill="var(--loader-accent)"
            />
            <rect
              className="jiku-loader-l2"
              x="48"
              y="68.5"
              width="46"
              height="4"
              rx="2"
              fill="var(--loader-muted)"
            />
            <rect
              className="jiku-loader-l3"
              x="48"
              y="80"
              width="34"
              height="4"
              rx="2"
              fill="var(--loader-muted)"
            />
          </g>

          {/* Beat 2: Decision Table */}
          <g className="jiku-loader-s2">
            <rect
              x="48"
              y="56"
              width="13"
              height="12.5"
              rx="2.5"
              fill="var(--loader-track)"
            />
            <rect
              x="64.5"
              y="56"
              width="13"
              height="12.5"
              rx="2.5"
              fill="var(--loader-track)"
            />
            <rect
              x="81"
              y="56"
              width="13"
              height="12.5"
              rx="2.5"
              fill="var(--loader-track)"
            />
            <rect
              x="48"
              y="72.5"
              width="13"
              height="13.5"
              rx="2.5"
              fill="var(--loader-track)"
              opacity="0.65"
            />
            <rect
              x="64.5"
              y="72.5"
              width="13"
              height="13.5"
              rx="2.5"
              fill="var(--loader-track)"
              opacity="0.65"
            />
            <rect
              className="jiku-loader-s2-hit"
              x="81"
              y="72.5"
              width="13"
              height="13.5"
              rx="2.5"
              fill="var(--loader-accent)"
            />
          </g>

          {/* Beat 3: State Transition */}
          <g className="jiku-loader-s3">
            <circle
              cx="51"
              cy="71"
              r="6"
              fill="var(--loader-surface)"
              stroke="var(--loader-muted)"
              strokeWidth="2.5"
            />
            <line
              className="jiku-loader-s3-shaft"
              x1="60"
              y1="71"
              x2="82"
              y2="71"
              stroke="var(--loader-accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              className="jiku-loader-s3-tip"
              d="M77.5 66 L83 71 L77.5 76"
              fill="none"
              stroke="var(--loader-accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle
              className="jiku-loader-s3-ring"
              cx="91"
              cy="71"
              r="6.5"
              fill="none"
              stroke="var(--loader-accent)"
              strokeWidth="1.8"
            />
            <circle
              className="jiku-loader-s3-node"
              cx="91"
              cy="71"
              r="6.5"
              fill="var(--loader-accent)"
            />
          </g>
        </svg>
      )}

      {variant === "full" && phases && (
        <span className="jiku-loader-phases" aria-hidden="true">
          <span className="jiku-loader-phase jiku-loader-phase-1">
            {phases[0]}
          </span>
          <span className="jiku-loader-phase-sep">·</span>
          <span className="jiku-loader-phase jiku-loader-phase-2">
            {phases[1]}
          </span>
          <span className="jiku-loader-phase-sep">·</span>
          <span className="jiku-loader-phase jiku-loader-phase-3">
            {phases[2]}
          </span>
        </span>
      )}

      {label && <span className="jiku-loader-label">{label}</span>}
    </span>
  );
}
