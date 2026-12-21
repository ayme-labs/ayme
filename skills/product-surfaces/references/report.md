# Report

Write the developer report from a done [change ledger](changes.md#the-change-ledger): for the people
who review the change, what each consumer will notice, and the lines that make and prove it.

## Words

**Change group**:
The changes a consumer meets while pursuing one goal, on every surface where they meet them. The
report shows each change group once.

## Shape

Write the report in the shape of the [example](#example): a line that names the surfaces with a
change, the possible bugs, then each change group with the consumers who will notice it, its
[before and after](#before-and-after) on each of its surfaces, and its files as the ledger records
them. What the example cannot show:

- Before the line that names the surfaces, write one line on what was reviewed: the after and the
  before state, and how both states ran when [evidence](evidence.md) ran them.
- When the ledger has no change, the report is one line that says so, followed by the lines behind
  the curtain.
- Show the ledger's possible bugs right under the opening line, those shown running first, each with
  a link to its change group. Leave them out when there are none.
- Link each file's ranges on the repository's host, pinned to the commit: the after state, or the
  before state for removed lines. Without a host, write `path:line`.
- Close with the lines behind the curtain, in the same collapsible form as the files. Leave it out
  when there are none.

The report is done when every change sits in exactly one change group, and every change group says
in one line who meets it but will not notice.

## Before and after

Show each change group as its consumer meets it, on each of its surfaces, in the smallest view that
makes the difference clear. Draw the view from the consumer's side of the surface, in the surface's
own terms:

- a UI: the screen or component as a tree, with the labels and states the consumer sees
- an API or a tool: the request and the response
- a CLI: the command and its output
- a message: its subject and body
- a file format or docs: the lines the consumer reads

Use one `diff` block when the surrounding shape stays and a part of it changes. Use a before block
and an after block when most of it is new. One or two sentences beside the view say what the
consumer will notice.

Show each surface of a change once, in whichever of its view and its captures shows the difference
most plainly. Show both only when one is hard to read alone, such as a full-page screenshot or a
full JSON payload. A change not shown running keeps its view, with one line saying why.

Around the views, each change group says:

- **When**: the triggers by which the consumer meets the change group.
- **Differs when**: what it does under each other condition the ledger records for its changes, and
  where it stays as before.
- **Also on**: a link to each other change group its effects reach.

Mark a statement _(tested)_ or _(inferred)_ when the code does not state it. Evidence shows what ran.

## Example

The report written from the ledger in [Changes](changes.md#the-change-ledger), once that ledger is
done:

````markdown
Surfaces with a change: Storefront, E-mail

### Possible bugs

- [Placing an order](#placing-an-order), a date picked: the confirmation e-mail can show a different
  day than the thank-you page near midnight, since it uses the shop's time zone _(inferred)_.

### Placing an order

Shoppers who check out will notice. Shoppers who only browse meet the storefront but will not notice.

**When**: the shopper fills in the checkout and places the order.

#### Storefront

```diff
 Checkout
   Shipping address
+  Delivery date            # pick a day within the next two weeks (tested)
   Payment
   [Place order]

 Thank you
+  Arrives on {date}
```

The shopper now picks a delivery date before placing the order, and the thank-you page repeats it.

#### E-mail

```diff
 Subject: Your order is confirmed

 Thank you for your order.
+Arrives on {date}          (inferred)
```

The confirmation e-mail now says when the order arrives.

**Differs when**: no date is picked: Place order is disabled _(tested)_. Only digital goods in the
cart: no date is asked, and the order is placed as before.

<details>
<summary>Files (5)</summary>

Made by

- web/checkout/Checkout.vue: [12-40](link), [55-58](link)
- web/checkout/ThankYou.vue: [8-12](link)
- mail/confirmation.html: [20-22](link)
- lib/dates.ts: [3-9](link)

Proved by

- tests/checkout.test.ts: [8-31](link)

</details>
````
