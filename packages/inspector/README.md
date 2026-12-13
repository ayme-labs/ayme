# @ayme-dev/inspector

The Inspector of [ayme](https://github.com/ayme-labs/ayme): the panel that shows a page's Page Objects, its Structural Page State and its tools, and runs those tools by hand. It is a private part of ayme and is not published.

It has two builds:

- `./external`, the window a Session opens beside its browser. The `ayme` command ([`@ayme-dev/cli`](../cli)) carries this build and serves it; the [Inspector guide](../../docs/guide/guides/inspector.md) shows it in use.
- `.`, whose `mountInspectorWithPort` mounts the panel in a page over the Inspector port of a Node Host that page hosts. The [hosted playground](../../apps/playground/README.md) mounts it this way.

[AGENTS.md](AGENTS.md) says how the source is laid out and tested.

## License

[MIT](LICENSE). The bundled third-party notices are in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
