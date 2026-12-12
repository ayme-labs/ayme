/**
 * The definition of the fixture's ListPage (`ayme/pom/ListPage.ts`) as What
 * the model sees shows it: no `ayme` command prints a Page Object Model's
 * definition, so the tests name it.
 */
export const LIST_PAGE_DEFINITION = `ListPage
  newItemInput
  addItemButton
  clearButton
  items[]
  newItemFields[] // The new item's fields: its text and whether it is urgent.
  entries: ListItem[]

  addItem(text: string)

  countItems()

  // Remove every item from the list.
  clear()`;
