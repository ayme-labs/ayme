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
   [evidence](evidence.md) when the user asks for it. When the input gathers pull requests that
   already carry a review, start from theirs, as [A review of reviewed changes](#a-review-of-reviewed-changes)
   describes.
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

## A review of reviewed changes

A pull request that gathers others, such as a release from one branch into another, builds its
review from the reviews they already carry, instead of finding and capturing every change again.

1. For each gathered pull request, find its review and the commit that review describes.
2. Start the change ledger from their ledgers. Take each change with its rows, its certainty and its
   captures, give it an ID in this ledger, and name the pull request it came from. Join changes of
   several pull requests that have one subject into one change, with a row for each condition.
3. In the changed lines, match each row to the gathered reviews by commit, not by line number,
   since a later commit moves the numbers: a row whose lines `git blame` puts in commits of a
   gathered pull request, up to the commit its review describes, takes that review's outcome, with
   the pull request it came from. Every other row is `unread`, and you read it as
   [Changes](changes.md) describes: these are the lines that changed after a review, or that no
   review covers. A change those lines touch is checked again; the rest keep what their review
   found.
4. Collect [evidence](evidence.md) only for the changes checked again, reusing the captures of the
   others.
