import * as React from "react";

export interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: number | null;
}

export function Progress({ value, className, ...props }: ProgressProps) {
  const indeterminate = value == null || Number.isNaN(value);
  const clamped = Math.max(0, Math.min(100, value ?? 0));
  const classes = ["nx-progress", className].filter(Boolean).join(" ");
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
      className={classes}
      {...props}
    >
      <div
        className={indeterminate ? "nx-progress-bar is-indeterminate" : "nx-progress-bar"}
        style={indeterminate ? undefined : { width: `${clamped}%` }}
      />
    </div>
  );
}
