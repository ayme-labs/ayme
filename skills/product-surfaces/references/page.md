# Page

Draw a done review as one HTML page that a host can show beside the change: a card for each change,
grouped by change group or by surface, that a reader can filter, the captures inside it, and the
change ledger behind each card.

[page.mjs](../assets/page.mjs) draws it from two files:

- the review's markdown, as shown, with the change ledger in its `Change ledger` block, or the
  ledger alone
- `page.json`, which you write: what the page shows that the ledger does not hold

Keep both, and the captures, in a folder outside the repository, such as the system's temporary
folder, since a [review](review.md) changes nothing in the repository.

## Steps

1. Save the review's markdown to a file.
2. Put each capture the report shows in the folder, as a file: the page carries its images inside.
   Give the files as you took them, images and recordings alike: the script makes each image small
   with `cwebp` or `ffmpeg`, and turns each recording into an animated image with `ffmpeg` and
   `img2webp`, since the page never plays video: GitHub's artifact frame blocks it with
   `media-src 'none'`. When a capture is only at an address on the host, download it.
3. Write `page.json` from the report and the ledger. Its shape is `PageData` at the top of
   [page.mjs](../assets/page.mjs). Take each part from here:
   - `title`: the change's title, such as the pull request's.
   - `about`: the report's first line, on what was reviewed and how.
   - `lines`: the report's file links, with `{path}`, `{from}` and `{to}` in place of the parts that
     vary.
   - `surfaces`: each surface the report's opening line names, with its consumers and what it is, from
     [the list](list.md).
   - `bugs`: each possible bug of the report, with the ID the ledger's line for it starts with, and
     its status when the report gives one, such as `Fixed after this review`.
   - `groups`: each change group of the report, in its order: its heading, the line on who will
     notice, its **When** and its **Differs when**.
   - `changes`, in each group: each change of the ledger the group shows, in the order the report
     first shows it. Give it a title in the consumer's words, the sentences the report says about
     it, or one sentence from its ledger rows when the report says none, its surfaces, the one whose
     heading it sits under first, and its part of the report's views: the lines of a `diff` block,
     or a before and an after block as one diff, and the captures with their alt text. Give a
     recording the address where the review shows it as its `link`, so a reader can play it. When
     the report or the ledger says why it was not shown running, give that line too.
4. Run `node <this skill>/assets/page.mjs <review.md> <page.json> <review.html>`. When it lists
   problems, fix `page.json` and run it again, until it writes the page. When it says a recording
   shows as its last frame, tell the user why, as it says.
5. When you can open a browser, look at the page in a light and a dark color scheme, since a host
   can show either, and compare each card with the report.

The page is done when it shows every change group of the report, and each card shows what the report
says about its change.

## Example

`page.json` for the report in [Report](report.md#example), written from the ledger in
[Changes](changes.md#the-change-ledger), with captures of the checkout:

```json
{
  "title": "Let shoppers pick a delivery date",
  "about": "Branch `delivery-date` at `4c1e2a9`, against `main` at `9b07f31`. Both states ran on a local server, with one physical and one digital product. A red outline marks what is gone in a before capture, and what is new or changed in an after capture.",
  "lines": {
    "after": "https://git.example.com/shop/blob/4c1e2a9/{path}#L{from}-L{to}",
    "before": "https://git.example.com/shop/blob/9b07f31/{path}#L{from}-L{to}"
  },
  "surfaces": [
    {
      "name": "Storefront",
      "consumers": "Shopper",
      "what": "The shop's web pages, from the catalog to the thank-you page"
    },
    {
      "name": "E-mail",
      "consumers": "Shopper",
      "what": "The messages the shop sends to a shopper"
    }
  ],
  "bugs": [
    {
      "change": "C2",
      "text": "With a date picked, the confirmation e-mail can show a different day than the thank-you page near midnight, since it uses the shop's time zone _(inferred)_."
    }
  ],
  "groups": [
    {
      "name": "Placing an order",
      "who": "Shoppers who check out will notice. Shoppers who only browse meet the storefront but will not notice.",
      "when": "the shopper fills in the checkout and places the order.",
      "differs": "no date is picked: Place order is disabled _(tested)_. Only digital goods in the cart: no date is asked, and the order is placed as before.",
      "changes": [
        {
          "id": "C1",
          "title": "The checkout asks for a delivery date",
          "surfaces": ["Storefront"],
          "notice": "The shopper now picks a delivery date before placing the order.",
          "diff": [
            " Checkout",
            "   Shipping address",
            "+  Delivery date",
            "   Payment",
            "   [Place order]"
          ],
          "captures": [
            {
              "before": {
                "file": "checkout-before.webp",
                "alt": "The checkout with Shipping address and Payment"
              },
              "after": {
                "file": "checkout-after.webp",
                "alt": "The checkout with a Delivery date between them"
              }
            }
          ]
        },
        {
          "id": "C2",
          "title": "The order says when it arrives",
          "surfaces": ["Storefront", "E-mail"],
          "notice": "The thank-you page and the confirmation e-mail now say when the order arrives.",
          "diff": [
            " Thank you",
            "+  Arrives on {date}",
            "",
            " Subject: Your order is confirmed",
            "+Arrives on {date}"
          ],
          "notShown": "Not shown running: the local server sends no e-mail."
        }
      ]
    }
  ]
}
```
