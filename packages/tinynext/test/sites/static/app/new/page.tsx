import { ViewTransition } from "react";

import { Caught, Stays, Tab, Values } from "../../components/next";
import { Tabs } from "../../components/tabs";

export default function Page() {
  return (
    <main>
      <ViewTransition name="title" share="morph">
        <h1>New</h1>
      </ViewTransition>
      <Tabs>
        <Tab name="one" />
      </Tabs>
      <Values
        day={new Date(0)}
        map={new Map([["a", 1]])}
        set={new Set(["b"])}
        later={Promise.resolve("later")}
      />
      <Stays />
      <Caught />
    </main>
  );
}
