"use client";

import { Dialog as Base } from "@base-ui/react/dialog";
import { useEffect } from "react";
import type { ComponentProps, ReactNode } from "react";

export function Dialog({ name, children }: { name: string; children: ReactNode }) {
  useEffect(() => {
    const { dataset } = document.documentElement;
    dataset.dialogs = `${dataset.dialogs ?? ""} ${name}`;
  }, [name]);
  return <Base.Root>{children}</Base.Root>;
}

export const DialogTrigger = (props: ComponentProps<typeof Base.Trigger>) => (
  <Base.Trigger {...props} />
);

export const DialogClose = (props: ComponentProps<typeof Base.Close>) => <Base.Close {...props} />;

export function DialogContent({ children, ...props }: ComponentProps<typeof Base.Popup>) {
  return (
    <Base.Portal>
      <Base.Popup {...props}>{children}</Base.Popup>
    </Base.Portal>
  );
}

export const Button = (props: ComponentProps<"button">) => <button {...props} />;
