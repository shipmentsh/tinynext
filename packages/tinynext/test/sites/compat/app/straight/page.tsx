import { Accordion } from "@base-ui/react/accordion";
import { Button } from "@base-ui/react/button";
import { Collapsible } from "@base-ui/react/collapsible";
import { useRender } from "@base-ui/react/use-render";

function Badge() {
  return useRender({ defaultTagName: "span", props: { id: "badge", children: "badge" } });
}

export default function Page() {
  return (
    <main>
      <Accordion.Root>
        <Accordion.Item value="a">
          <Accordion.Header>
            <Accordion.Trigger id="question">Question</Accordion.Trigger>
          </Accordion.Header>
          <Accordion.Panel>Answer</Accordion.Panel>
        </Accordion.Item>
      </Accordion.Root>
      <Collapsible.Root>
        <Collapsible.Trigger render={<Button id="more" />}>More</Collapsible.Trigger>
        <Collapsible.Panel>Rest</Collapsible.Panel>
      </Collapsible.Root>
      <Badge />
    </main>
  );
}
