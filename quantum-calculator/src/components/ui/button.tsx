import * as React from "react";

export type ButtonVariant = "default" | "outline" | "ghost" | "danger";
export type ButtonSize = "default" | "sm" | "icon";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({ variant = "default", size = "default", className, type = "button", ...props }: ButtonProps) {
  const classes = ["nx-btn", `nx-btn-${variant}`, `nx-btn-${size}`, className].filter(Boolean).join(" ");
  return <button type={type} className={classes} {...props} />;
}
