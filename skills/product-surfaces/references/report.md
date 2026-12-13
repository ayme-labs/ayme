# Report

Write the developer report from a done [change ledger](changes.md#the-change-ledger): for the people
who review the change, what each consumer will notice, and the lines that make and prove it. It uses
the [words](changes.md#words) that Changes defines, and one of its own.

## Words

**Change group**:
The changes a consumer meets while pursuing one goal, on every surface where they meet them. The
report shows each change group once.

## Steps

1. When the ledger has no change, say so in one line: that line is the report.
2. Open with one line that names the surfaces with a change.
3. Sort the changes into change groups. For each change group, name the consumers who will notice
   it, say in one line who meets it but will not notice, and show it
   [before and after](#before-and-after) on each of its surfaces.
4. Under each change group, list in a collapsible block the lines that make its changes, under
   `Made by`, and the tests that prove them, under `Proved by`, as the ledger records them. One line
   per file, with links on that line to its ranges. Link on the repository's host, pinned to the
   commit: the after state, or the before state for removed lines. Without a host, write
   `path:line`.
5. Close with the lines behind the curtain, in the same collapsible form, grouped as fits the files.
   Leave it out when it is empty.

The report is done when every change sits in exactly one change group. The [example](#example) shows
one change group in full.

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

When the ledger names captures for a change, show them in place of its view. Keep the view beside
them when the captures alone are hard to comprehend, such as a full-page screenshot or a full JSON
payload. When the ledger says why a change was not shown running, say so in one line beside the view.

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
