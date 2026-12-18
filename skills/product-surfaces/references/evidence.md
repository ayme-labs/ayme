# Evidence

Evidence shows a change the way its consumer meets it, captured from the running product in the
before and the after state. Captures are for what runs. For docs and file formats, the before and
after view, the lines the consumer reads, is the evidence.

1. Take the changes the user names, or every change in the [change ledger](changes.md#the-change-ledger)
   when they name none. Reuse the evidence the pull request already has, labelled with where it came
   from, and capture only what it is missing.
2. Run the product in each state, set up so the change shows. How to start the product belongs to
   the opening part of `ayme/CONVENTIONS.md`. When it is missing there and the repository says it
   elsewhere, add a line that points to that place. When the repository says it nowhere, ask the
   user, write their answer there, and tell them you did. When the product as it stands cannot show
   the change, add throwaway files that set the scene, untracked and removed afterwards, and say in
   the evidence what they were.
3. For each change, capture what its consumer sees in both states, following the same steps in each.
   Capture it in the form that shows its difference best, such as a screenshot when one moment
   shows it, or a recording when it lies in what happens over time.
   Before each capture, outline what differs, so a reader sees it without comparing the two: in the
   before state what is gone, in the after state what is new or changed. Outline it on the screen
   itself, such as with a CSS outline on the element, in one color that stands out there. Say in the
   report's [first line](report.md#shape) what the outline marks, naming its color.
   When the project has ayme, drive a UI through its Page Object Tools, as the `ayme` skill
   describes, and make the same tool calls in the before and the after state.
4. In the change ledger's Certainty column, add `shown running` and the captures to each row you
   showed running, once you have checked that the capture shows the row's After. For a row you cannot
   show running, add `not shown running` and why.
5. Leave the environment as you found it.
6. When the review is already shown, write the report again from the ledger and edit the review where
   it is shown, as [Review](review.md) describes.

Evidence is done when every change taken in step 1 has captures from both states, its before and
after lines for docs and file formats, or says why it was not shown running.
