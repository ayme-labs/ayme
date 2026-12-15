# Changes

Find what changed between a before and an after state of a product, and record it in the
[change ledger](#the-change-ledger).

## Words

**Action**:
Something that can be done on a surface: its trigger, and the effects that follow, under the
conditions that decide which. Clicking a button, calling an endpoint and running a command are
actions. An action no consumer takes, such as a scheduled job, still has a trigger and effects.

**Trigger**:
What starts an action: something a consumer does, such as a click, a request or a command, or
something that happens without them, such as a set time or a message from another system.

**Effect**:
What an action does or sends that a consumer notices, right away or later, on its own surface or
another: a response, the page it leads to, an e-mail it sends, an event it records.

**Condition**:
A circumstance that decides what an action does or what a surface shows: who the consumer is, what
the product holds, what they enter, whether a step fails, which environment runs it.

**Content**:
What a surface shows a consumer, whatever they just did: text, layout, the body of a message, the
lines of a file or a document.

**Change**:
A subject, content or an action, that differs between the before and the after state. It holds every
condition under which the subject differs, with what it did before and does after, and what was
checked and found the same. An action names its triggers and its effects, each with the surface where
a consumer meets it. Content names the surface that shows it. Many files can make one change, and
one file can make several.

**Certainty**:
How a change is known, from strongest to weakest: tested, when a test asserts it; shown running,
when [evidence](evidence.md) captured it; stated in the code, when a line of the code says it;
inferred, when you reasoned it and no line or test states it.

**Behind the curtain**:
The changed lines that affect no surface: what they change exists in the code, but nothing a
consumer does reaches it and no surface shows it.

## The change ledger

The ledger has three parts: the changed lines, the changes they make, and the possible bugs among
them. Each entry is open or done, so the ledger shows at any point what is left to do.

```markdown
## Changed lines

| File                      | Lines        | Outcome                                      |
| ------------------------- | ------------ | -------------------------------------------- |
| web/checkout/Checkout.vue | 12-40, 55-58 | makes C1, C2                                 |
| web/checkout/ThankYou.vue | 8-12         | makes C2                                     |
| mail/confirmation.html    | 20-22        | makes C2                                     |
| lib/dates.ts              | 3-9          | makes C2                                     |
| tests/checkout.test.ts    | 8-31         | proves C1, C2                                |
| lib/money.ts              | before 40-52 | behind the curtain: removes an unused helper |
| api/orders/serializer.ts  | –            | unread                                       |

## Changes

### C1 Checkout form (content, Storefront)

| Condition                  | Before           | After                           | Certainty                     |
| -------------------------- | ---------------- | ------------------------------- | ----------------------------- |
| physical goods in the cart | Address, Payment | Address, Delivery date, Payment | tested: `shows a date picker` |

No change: with only digital goods in the cart, the form is as before (stated in the code).

### C2 Place order (action)

Triggers: Storefront: Place order button

| Condition      | Before                       | After                                         | Certainty              |
| -------------- | ---------------------------- | --------------------------------------------- | ---------------------- |
| no date picked | Storefront: places the order | Storefront: unavailable                       | tested: `needs a date` |
| a date picked  | Storefront: thank-you page   | Storefront: thank-you page shows the date     | stated in the code     |
|                | E-mail: confirmation         | E-mail: confirmation says "Arrives on {date}" | inferred               |

No change: with only digital goods in the cart, the order is placed as before (stated in the code).
Analytics: `track('order_placed')` fires once per order, as before (stated in the code).

## Possible bugs

- C2, a date picked: the confirmation e-mail formats the date in the shop's time zone and the
  thank-you page in the shopper's, so near midnight they show different days (inferred).
```

### Changed lines

Every changed line of every changed file sits in exactly one row, removed lines included and
unchanged lines left out. Number lines in the after state, and removed lines in the before state,
marked `before`. A file not yet read has one row with Lines `–` and the outcome `unread`. Every
other row has one outcome:

- `makes` and the changes the lines make, whether they are what the consumer sees or the logic that
  produces it
- `proves` and the changes a test in the lines asserts
- `behind the curtain` and why the lines affect no surface

### Changes

Give each change an ID and a heading that names its subject, and for content the surface that shows
it.

- **Triggers**: every trigger of an action, each with its surface. When changed lines sit in code
  that several places use, find every trigger that reaches them, on every surface. A trigger that
  exists in one state only says which.
- **Conditions**: a row for each condition under which the subject differs, with what it did before
  and does after. What it does when a step fails is a condition of its own. A subject that exists in
  one state only has `–` on the other side. A value one change saves is a condition of what reads it,
  not an effect: when another change reads it, give the reader a row for each value the first can
  leave. A toggle that turns an e-mail off, for example, is a condition row on the action that sends
  the e-mail.
- **Effects**: in Before and After, each effect with the surface where a consumer meets it. Find
  them in the code: go through every function the trigger runs, changed or not, in both states, and
  take every call that sends something out of the product, such as a response, a page, an e-mail, an
  analytics event, a log line, an error report or a metric. Each is an effect on the surface the
  list gives it, or, when the list has none for it, on a surface you name by the definitions in the
  skill. An effect you have not followed yet says `not followed yet`.
- **Certainty**: for each row, strongest first. For a tested one, name the test. For one shown
  running, name the captures.
- **No change**: one line under the change for what was checked and found the same, each with its
  certainty: the conditions under which the subject stays as before, and the effects that do the
  same before and after, each with its surface.

### Possible bugs

List every difference that looks unintended: it goes against what the change sets out to do, as its
description, commits or tests say, or it leaves a consumer worse off with no sign that it was meant,
such as an error, an empty or broken view, a lost action, or two surfaces that disagree. One line
each: the change and the condition, what happens, and its certainty, with the captures when it was
shown running. Leave the part out when there are none.

The change ledger is done when no file is `unread`, every other row of the changed lines has an
outcome, every change is made by some row, no effect is `not followed yet`, and every call on an
action's path that sends something out of the product is an effect in its rows or on its No change
line.
