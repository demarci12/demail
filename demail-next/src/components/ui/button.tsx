import type { ButtonHTMLAttributes } from "react";
import { SubmitButton } from "./submit-button";
type Variant = "primary" | "secondary" | "danger" | "ghost";
const styles: Record<Variant, string> = {
  primary: "bg-accent text-on-accent shadow-xs hover:bg-accent-hover",
  secondary: "border border-slate-200 bg-white text-slate-700 shadow-xs hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900",
  danger: "bg-danger text-on-accent shadow-xs hover:bg-danger-hover",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
};
export const buttonClass = (variant: Variant = "primary", className = "") =>
  `inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:pointer-events-none disabled:opacity-50 ${styles[variant]} ${className}`;
export function Button({ variant = "primary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  if (props.type === "submit") return <SubmitButton className={buttonClass(variant, className)} {...props} />;
  return <button className={buttonClass(variant, className)} {...props} />;
}
