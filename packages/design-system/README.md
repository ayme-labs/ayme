# @ayme-dev/design-system

An internal building block of [ayme](https://github.com/ayme-labs/ayme): the palette, tokens, logos and React components ayme's own surfaces share. It is under active development and is not intended for direct use. It is a private, source-only package: consumers compile it, and nothing is published to npm.

To add ayme to an application, see [`@ayme-dev/ayme`](https://github.com/ayme-labs/ayme/tree/main/packages/ayme). The rules for changing this package are in its [AGENTS.md](https://github.com/ayme-labs/ayme/blob/main/packages/design-system/AGENTS.md).

## Contents

| Export                 | What it is                                                                                                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `globals.css`          | The stylesheet for a page that owns its document: Tailwind, `theme.css`, and base styles for `*` and `body`                                                           |
| `theme.css`            | The design system without Tailwind's import or base styles, for a shadow root or another Tailwind entry                                                               |
| `palette.css`          | The palette as variables outside the theme, so it has no classes: 10 families, 50 to 950, in OKLCH                                                                    |
| `tokens.css`           | shadcn's semantic tokens (`--background`, `--primary`, …) plus `--success`, `--warning`, motion and radius, light and dark                                            |
| `panel.css`            | What a tool panel changes in the tokens: stronger borders and secondary text; the Inspector and the Recorder import it                                                |
| `components/*`         | shadcn's `badge`, `button`, `card`, `marker`, `popover`, `resizable`, `select`, `separator`, `tooltip`; ours: `ayme-mark`, `segmented-control`, `theme-switch`, `tip` |
| `lib/utils`            | `cn()`                                                                                                                                                                |
| `lib/portal-container` | `PortalContainerProvider`: where popovers and other portalled content mount                                                                                           |
| `logo`                 | The ayme mark as path data, for drawing it inline                                                                                                                     |
| `logo/*`               | The mark, the small mark, the wordmark, favicons and app icons                                                                                                        |
| `shadow-tailwind`      | A Vite plugin that compiles a Tailwind entry for a shadow root and serves it as a string module                                                                       |

## Use

A page that owns its document (Next.js needs `transpilePackages: ["@ayme-dev/design-system"]`):

```css
@import "@ayme-dev/design-system/globals.css";
```

A panel in a shadow root keeps its own Tailwind import and scans its own sources:

```css
@import "tailwindcss" source(none);
@import "@ayme-dev/design-system/theme.css";
@source "./panel";
```

```ts
import { shadowTailwind } from "@ayme-dev/design-system/shadow-tailwind";

shadowTailwind({ entry: "/abs/path/panel.css", moduleId: "virtual:panel-css" });
```

Inside a shadow root, `@property` is ignored and `rem` follows the host page's
font size. The plugin makes Tailwind's `--tw-*` initial values apply anyway and
converts `rem` to `px`.

A popover or tooltip portals into `document.body` by default, outside the shadow
root and its styles. The panel provides its own root element instead,
the one that carries `.dark`, and each content component takes a `container`:

```tsx
import { PortalContainerProvider } from "@ayme-dev/design-system/lib/portal-container";

<PortalContainerProvider value={panelRoot}>{panel}</PortalContainerProvider>;
```

Components:

```tsx
import { Button } from "@ayme-dev/design-system/components/button";
```

## License

[MIT](../../LICENSE). The ayme name and logos are not covered by the code license; see [TRADEMARKS.md](https://github.com/ayme-labs/ayme/blob/main/packages/design-system/TRADEMARKS.md). The components derive from shadcn/ui; their upstream notice is in [THIRD_PARTY_NOTICES.txt](https://github.com/ayme-labs/ayme/blob/main/packages/design-system/THIRD_PARTY_NOTICES.txt).
