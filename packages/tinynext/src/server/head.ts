interface Props extends Record<string, unknown> {
  rel?: unknown;
  href?: unknown;
  src?: unknown;
  async?: unknown;
  precedence?: unknown;
}

/** Whether React would move it to the head. */
export function isHead(type: string, props: Props) {
  if ("itemProp" in props) return false;
  const { rel, href, src, async, precedence } = props;
  if (type === "link") return rel !== "stylesheet" || !!precedence;
  if (type === "style") return !!(href && precedence);
  if (type === "script") return !!(async && src);
  return type === "title" || type === "meta";
}

/** The same props, marked to be moved. */
export function forHead({ href, precedence, ...rest }: Props, isStyle: boolean) {
  return {
    ...rest,
    [isStyle ? "data-href" : "href"]: href,
    "data-precedence": precedence,
    $head: true,
  };
}

const MARKED = /(<(\w+)(?:"[^"]*"|[^">])*) \$head(\/>|>.*?<\/\2>)/gs;
const PRECEDENCE = / data-precedence="([^"]*)"/;

/** Takes the marked tags out of a page: the same one once, styles by their precedence. */
export function takeHead(html: string, tags: Set<string>) {
  const styles = new Map<string, string[]>();
  let title = "";
  const rest = html.replace(MARKED, (_, start: string, name: string, end: string) => {
    const tag = start + end;
    const precedence = PRECEDENCE.exec(start)?.[1];
    if (name === "title") title = tag;
    else if (precedence === undefined) tags.add(tag);
    else styles.set(precedence, [...(styles.get(precedence) ?? []), tag]);
    return "";
  });
  for (const tag of [...styles.values()].flat()) tags.add(tag);
  return { rest, title };
}
