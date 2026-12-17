# Onboarding

1. Inspect the project's package manager, Playwright setup, and existing POMs.
2. Set the project up as [Project setup](project-setup.md) says.
3. Expose one of the project's existing actions on an existing POM, as
   [Page Object Models](ayme-page-objects.md) describes.
4. Check the setup end to end as [Browser setup](browser-setup.md) says,
   invoking the exposed action with `ayme call`.

Finish by reporting the packages and wiring changed, the action invoked, and
its observed effect. If browser or client access is unavailable, distinguish
successful build checks from the invocation still outstanding.
