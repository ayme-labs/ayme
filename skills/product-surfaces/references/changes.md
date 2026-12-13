# Changes

Find what changed between a before and an after state of a product, and record it in the
[change ledger](#the-change-ledger). [Review](review.md) runs this first, and writes its
[report](report.md) from the ledger. Keep the ledger: it is the review's raw record. A reader can look
up in it what the report leaves out, and build reports of their own from it.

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
another: a response, the page it leads to, an e-mail it sends, an event it records. What an action
only stores is not an effect of it: it shows up as a condition of the actions and content that use
it.

**Condition**:
A circumstance that decides what an action does or what a surface shows: who the consumer is, what
the product holds, what they enter, whether a step fails, which environment runs it.

**Content**:
What a surface shows a consumer, whatever they just did: text, layout, the body of a message, the
lines of a file or a document.

**Change**:
A subject, content or an action, that differs between the before and the after state. It holds every
condition under which the subject was checked, with what it did before and does after: under some,
that is the same as before. An action names its triggers and its effects, each with the surface where
a consumer meets it. Content names the surface that shows it. Many files can make one change, and
one file can make several.

**Certainty**:
How a change is known, from strongest to weakest: tested, when a test asserts it; shown running,
when [evidence](evidence.md) captured it; stated in the code, when a line of the code says it;
inferred, when you reasoned it and no line or test states it.

**Behind the curtain**:
The changed lines that make no change: what they change exists in the code, but nothing a consumer
does reaches it and no surface shows it.

## The change ledger

The ledger has two parts: the changed lines, and the changes they make. Each entry is open or done,
so the ledger shows at any point what is left to do.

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
| only digital goods         | Address, Payment | as before                       | stated in the code            |

### C2 Place order (action)

Triggers: Storefront: Place order button

| Condition          | Before                       | After                                         | Certainty              |
| ------------------ | ---------------------------- | --------------------------------------------- | ---------------------- |
| no date picked     | Storefront: places the order | Storefront: unavailable                       | tested: `needs a date` |
| a date picked      | Storefront: thank-you page   | Storefront: thank-you page shows the date     | stated in the code     |
|                    | E-mail: confirmation         | E-mail: confirmation says "Arrives on {date}" | inferred               |
| only digital goods | Storefront: places the order | as before                                     | stated in the code     |

Followed, no change: Analytics: `track('order_placed')` fires once per order, as before.
```

### Changed lines

Every changed line of every changed file sits in exactly one row, removed lines included and
unchanged lines left out. Number lines in the after state, and removed lines in the before state,
marked `before`. A file not yet read has one row with Lines `–` and the outcome `unread`. Every
other row has one outcome:

- `makes` and the changes the lines make, whether they are what the consumer sees or the logic that
  produces it
- `proves` and the changes a test in the lines asserts
- `behind the curtain` and why the lines make no change

### Changes

Give each change an ID and a heading that names its subject, and for content the surface that shows
it.

- **Triggers**: every trigger of an action, each with its surface. When changed lines sit in code
  that several places use, find every trigger that reaches them, on every surface. A trigger that
  exists in one state only says which.
- **Conditions**: a row for each condition under which the subject was checked, with what it did
  before and does after, or `as before` when that is the same. What it does when a step fails is a
  condition of its own. A subject that exists in one state only has `–` on the other side.
- **Effects**: in Before and After, each effect with the surface where a consumer meets it. Follow
  every effect of the action, also when the code that causes it did not change, such as an
  unchanged call whose trigger did. An effect you have not followed yet says `not followed yet`.
- **Certainty**: for each row, strongest first. For a tested one, name the test. For one shown
  running, name the captures.
- **Followed, no change**: for an action, go through every surface on [the list](list.md) and ask
  what the action does there, before and after. A surface where it differs gets its trigger or
  effect in the rows above. Every other surface goes on this line, with what you followed there.

### When asked: show them running

When the user asks for evidence, show the changes running as [Evidence](evidence.md) describes. It
adds what it shows to the certainty of each row.

The change ledger is done when no file is `unread`, every change is made by some row, no effect is
`not followed yet`, every action names every surface on the list, in its rows or on its Followed, no
change line, and every row taken for evidence says `shown running` or `not shown running`.
