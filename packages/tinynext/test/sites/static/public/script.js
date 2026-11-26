document.body.setAttribute(
  "data-count",
  String(1 + Number(document.body.getAttribute("data-count") ?? 0)),
);
