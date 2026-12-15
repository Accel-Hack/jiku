import type { ComponentProps, ReactNode } from "react";
import { Icon, type IconName } from "./icon";
import { JikuLoader, type JikuLoaderProps } from "./loader";

export { Icon, type IconName, JikuLoader, type JikuLoaderProps };

type ActionProps = { icon?: IconName };

export function Button({
  icon,
  children,
  type = "button",
  ...props
}: ComponentProps<"button"> & ActionProps) {
  const hasChildren =
    children !== null && children !== undefined && children !== false;
  return (
    <button
      type={type}
      data-ui-button=""
      title={!hasChildren ? props["aria-label"] : undefined}
      data-with-icon={icon && hasChildren ? "" : undefined}
      data-icon-only={icon && !hasChildren ? "" : undefined}
      {...props}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function Link({
  icon,
  children,
  ...props
}: ComponentProps<"a"> & ActionProps) {
  const hasChildren =
    children !== null && children !== undefined && children !== false;
  return (
    <a
      data-with-icon={icon && hasChildren ? "" : undefined}
      data-icon-only={icon && !hasChildren ? "" : undefined}
      {...props}
    >
      {icon && <Icon name={icon} />}
      {children}
    </a>
  );
}

export function Input(props: ComponentProps<"input">) {
  return <input data-ui-input="" {...props} />;
}

export function TextArea(props: ComponentProps<"textarea">) {
  return <textarea data-ui-input="" {...props} />;
}

export function Disclosure({
  summary,
  children,
  ...props
}: ComponentProps<"details"> & { summary: ReactNode }) {
  return (
    <details {...props}>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
