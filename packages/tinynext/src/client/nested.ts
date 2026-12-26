import { Component, h, options } from "preact";
import type { ComponentType, VNode } from "preact";
import { COMMANDS, FIELDS, IDS, VISIBLE } from "virtual:tinynext/flags";

import { Ids } from "./ids.js";
import { components, inTurn, isLoaded, load, replay, starts, typed, useNested } from "./loader.js";
import { end, NEAR, needsNow, placeOf, watch } from "./wake.js";
import type { Place } from "./wake.js";

/** A client component in another's JSX that has a start of its own. Only pages with one have this file. */
export interface Nested {
  id: string;
  index: number;
  /** What has to be fetched before it starts. */
  ids: string[];
  /** Whether what it's in didn't render it yet on the server, so it has no HTML to wait in. */
  unseen: boolean;
  ready?: boolean;
}

type Props = Record<string, unknown> & { $: Nested };

/** Preact leaves the HTML of what throws a promise as it is while hydrating, until it renders again. */
const WAITING = { then() {} };

class Held extends Component<Props> {
  placed?: boolean;
  override render({ $, ...props }: Props) {
    if ($.unseen && !$.ready) {
      $.ready = isLoaded($.ids);
      if (!$.ready) return void load($.ids).then(() => this.forceUpdate(), reportError);
    }
    if (!$.ready) throw WAITING;
    const of = components[$.id]!;
    return IDS
      ? h(Ids as ComponentType<any>, { ...props, $: { index: $.index, of } })
      : h(of, props);
  }
}

/** Whether it's in something that isn't shown, such as a tab that isn't open. */
function isHidden({ first }: Place) {
  for (let at = first.parentElement; at; at = at.parentElement)
    if (getComputedStyle(at).display === "none") return true;
  return false;
}

/** A part of the other's tree, with its context, that starts when its file says. */
class Later extends Component<Props> {
  /** What Preact calls on a Suspense: what waits is in it. */
  __c(_: unknown, { __c: held, __e: marker }: { __c: Held; __e?: Comment }) {
    if (held.placed) return;
    held.placed = true;
    const { $ } = this.props;
    const show = (done?: () => void) => {
      $.ready = true;
      held.forceUpdate(done);
    };
    // Rendered anew, so there's no HTML.
    if (!marker) return void load($.ids).then(() => show(), reportError);
    const place = placeOf(marker, end(marker)!);
    place.isHidden = () => isHidden(place);
    const stops: (() => void)[] = [];
    const go = () => {
      if (place.started || !marker.isConnected) return;
      place.started = true;
      for (const stop of stops) stop();
      const again = FIELDS && typed(place);
      show(() => {
        if (again) again();
        replay(place);
      });
    };
    let begun: Promise<void> | undefined;
    // One that can't be fetched gives a click it held back to what it's in.
    const fail = (error: unknown) => {
      place.started = true;
      for (const stop of stops) stop();
      replay(place);
      throw error;
    };
    const begin = () => (begun ??= load($.ids).then(go, fail).catch(reportError));
    place.near = () => void load($.ids).catch(reportError);
    // Started in the same event when it's fetched already.
    place.use = () => (isLoaded($.ids) ? go() : void begin());
    const start = starts[$.id];
    if (COMMANDS && needsNow(place)) void begin();
    else if (VISIBLE && start === "visible")
      stops.push(
        watch(place, place.near, () => {}, NEAR),
        watch(place, place.use, () => void inTurn(begin)),
      );
    else void inTurn(start === "use" ? place.near : begin);
  }
  override render(props: Props) {
    return h(Held, props);
  }
}

// Preact's name for what it calls with an error, which compat has a Suspense for.
const hooks = options as { __e?: (error: unknown, vnode: any, ...rest: unknown[]) => void };
const before = hooks.__e!;
hooks.__e = (error, vnode, ...rest) =>
  error === WAITING ? vnode.__.__c.__c(error, vnode) : before(error, vnode, ...rest);

useNested((props, $, starting) => {
  // After those on the page, which are placed in the same task.
  if ($.unseen && starting && starts[$.id] !== "visible")
    void Promise.resolve().then(() => inTurn(() => load($.ids)));
  return h(Later, { ...props, $ }) as VNode;
});
