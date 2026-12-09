# Onboarding

1. Inspect the project's package manager, Playwright setup, and existing POMs.
2. Set up the project's `ayme` folder as
   [The `ayme` folder](https://github.com/ayme-labs/ayme/blob/main/docs/guide/guides/ayme-folder.md)
   says.
3. Expose one of the project's existing actions on an existing POM, as
   [Page Object Models](ayme-page-objects.md) describes.
4. Set the project up for the `ayme` command as
   [Browser setup](browser-setup.md) says, start a Session beside your
   browser automation as
   [Browser automation tools](browser-automation-tools.md) says, then invoke
   the exposed action with `ayme call`.

Finish by reporting the packages and wiring changed, the action invoked, and
its observed effect. If browser or client access is unavailable, distinguish
successful build checks from the invocation still outstanding.
