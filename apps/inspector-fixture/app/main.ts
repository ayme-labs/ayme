/** The list app: Add item adds the new item's text to the list, and Clear
 * empties it. */
const input = document.querySelector("input")!;
const list = document.querySelector("ul")!;
const [addButton, clearButton] = document.querySelectorAll("button");
clearButton!.addEventListener("click", () => list.replaceChildren());
addButton!.addEventListener("click", () => {
  const item = document.createElement("li");
  item.textContent = input.value;
  list.append(item);
  input.value = "";
});
