declare module "react-dom/server" {
  import type { ReactElement } from "react";
  export function renderToStaticMarkup(el: ReactElement): string;
}
