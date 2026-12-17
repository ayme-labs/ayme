# Design system

What the package exports and how a surface uses it is in its
[README](README.md). ayde and ayme-private consume it from a git subtree of this
repository at `vendor/ayme`, and never edit it there: a change lands here
first, so every consumer takes it from one source.

The ayme name and logos are not covered by the code license. See
[TRADEMARKS.md](TRADEMARKS.md). The shadcn components and `cn()` derive from
shadcn/ui; their upstream MIT notice is in
[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

Add components with the shadcn CLI from this package's directory;
`components.json` points its aliases here.

## Dark mode

Dark mode is a class. The `.dark` values apply to an element with that class and
everything inside it, and so does Tailwind's `dark:` variant. A page sets it on
`<html>` (for example with next-themes). An embedded panel sets it on its own root
element, from the Site's or the OS's preference.

## Fonts

The UI font is not chosen yet, so the tokens leave Tailwind's system font stack
in place. Landing pages use their own fonts under their own token names, and do
not load them from this package.
