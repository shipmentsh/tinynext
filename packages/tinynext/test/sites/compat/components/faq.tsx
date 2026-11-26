"use client";

import { Accordion } from "@base-ui/react/accordion";
import { Dialog } from "@base-ui/react/dialog";

export function Faq() {
  return (
    <>
      <Accordion.Root>
        <Accordion.Item value="a">
          <Accordion.Header>
            <Accordion.Trigger id="question">Question</Accordion.Trigger>
          </Accordion.Header>
          <Accordion.Panel>Answer</Accordion.Panel>
        </Accordion.Item>
      </Accordion.Root>
      <Dialog.Root>
        <Dialog.Trigger id="open">Open</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Backdrop />
          <Dialog.Popup id="popup">
            <Dialog.Title>Title</Dialog.Title>
            <Dialog.Close id="close">Close</Dialog.Close>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
