import "react";

declare module "react" {
  // Tailwind's classes, in social cards.
  interface HTMLAttributes<T> {
    tw?: string | undefined;
  }
  // What opens a dialog or popover without JavaScript.
  interface ButtonHTMLAttributes<T> {
    command?: string | undefined;
    commandfor?: string | undefined;
  }
}
