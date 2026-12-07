import { useId, type ComponentPropsWithoutRef, type ReactNode } from "react";

export function Button({
  type = "button",
  className,
  ...props
}: ComponentPropsWithoutRef<"button">) {
  return (
    <button
      type={type}
      className={className ? `arr-button ${className}` : "arr-button"}
      {...props}
    />
  );
}

export type Tone = "ok" | "warn" | "";

export function StatusBadge({
  children,
  tone = "",
}: {
  children: string;
  tone?: Tone;
}) {
  return (
    <span className="arr-status" data-tone={tone}>
      {children}
    </span>
  );
}

export type PanelProps = {
  title: string;
  note: string;
  children: ReactNode;
  action?: ReactNode;
};

export function Panel({ title, note, children, action }: PanelProps) {
  const titleId = useId();
  return (
    <section className="arr-panel" aria-labelledby={titleId}>
      <div className="arr-panel-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          <p>{note}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
