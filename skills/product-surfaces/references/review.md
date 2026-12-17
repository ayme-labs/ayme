# Review

Review what changed between two states of a product, from the outside: which surfaces it changes,
and what the consumers on each surface will notice. The input is a before and an after state of the
product, such as a commit range, a branch against its base or a pull request. When the user gives
none, ask for one. The review changes nothing in the repository but `ayme/CONVENTIONS.md`.

## Steps

1. Read [the list](list.md) at `ayme/product-surfaces/surfaces.ts`, in the after state. Without a
   list, say so, find the surfaces from the changed files alone by the definitions in the skill, and
   offer to write the list afterwards.
2. Find the changes: write the change ledger as [Changes](changes.md) describes, with
   [evidence](evidence.md) when the user asks for it.
3. Write the report from the ledger as [Report](report.md) describes.
4. Compare the changes with the list. Name every consumer or surface the changes add, remove or
   reshape and the list does not yet reflect, and every source of the list the changed files move or
   delete. Propose the edit to the list as [Keep the list current](list.md#keep-the-list-current)
   describes.
5. Show the review where it is read: the report, with the change ledger attached in a collapsible
   block titled `Change ledger`. For a pull request, post it as one comment titled
   `## Product surface review` that carries the hidden line `<!-- product-surface-review -->`, by
   which a tool or an agent finds it. Attach images and recordings to that comment, so they sit in
   the host's storage and outside the repository. When the pull request changes, find that comment
   by the line and edit it, starting from its posted text so attached files keep their addresses, and
   attach only new or changed files. How to post, attach and edit on this host belongs under
   `Product surfaces` in `ayme/CONVENTIONS.md`: when it is missing there, ask the user, write their
   answer there, and tell them you did. For any other input, show it in the conversation.
6. Draw the review as a page, as [Page](page.md) describes, and show the page where the
   `Product surfaces` section of `ayme/CONVENTIONS.md` says. When it says nothing about the page,
   ask the user, write their answer there, and tell them you did. For any other input, give the
   page's path. Each time you edit the review, draw the page again and show it again.

The review is done when the change ledger and the report are done, step 4 found nothing or proposed
its edits, and the review and its page are shown where they are read. When the user asks for
evidence after that, follow [Evidence](evidence.md).
