import { beforeEach, expect, it } from "vitest";
import type { PomComponentManifest, PomManifest } from "../../shared";
import {
  buildRegistration,
  registerCompiledPom,
  type RegisterCompiledPom,
} from "./compiledPoms";
import { unreachedReturns } from "./unreachedReturns";

/** Each test's classes are a build of their own, so no test reads another's. */
let register: RegisterCompiledPom;
beforeEach(() => {
  register = buildRegistration();
});

/** A class's compiled manifest: the class each child holds, by member, and
 * the classes each action returns, by method. */
const compiled = (
  className: string,
  {
    children = {},
    returns = {},
  }: {
    children?: Record<string, string>;
    returns?: Record<string, string[]>;
  } = {}
): PomComponentManifest => ({
  className,
  file: `shop/${className}.ts`,
  members: Object.entries(children).map(([memberName, componentClassName]) => ({
    memberName,
    kind: "component",
    access: "getter",
    componentClassName,
    collection: false,
  })),
  tools: Object.entries(returns).map(([methodName, returnPoms]) => ({
    methodName,
    toolName: `${className}.${methodName}`,
    parameters: [],
    ...(returnPoms.length ? { returnPoms } : {}),
  })),
});

const page = (
  manifest: PomComponentManifest,
  components: PomComponentManifest[] = []
): PomManifest => ({ ...manifest, components });

it("finds each action whose class is reached and that returns a class nothing reaches", () => {
  class ShopPage {}
  // The compiler lists a returned class among the components too.
  register(
    ShopPage,
    page(
      compiled("ShopPage", {
        children: { basket: "Basket" },
        returns: { search: [], openHelp: ["HelpDialog", "ShopPage"] },
      }),
      [
        compiled("Basket", { returns: { pay: ["Checkout"] } }),
        compiled("HelpDialog", { returns: { contact: ["ContactForm"] } }),
        compiled("Checkout"),
        compiled("ContactForm"),
      ]
    )
  );

  expect(unreachedReturns([ShopPage])).toEqual([
    { action: "ShopPage.openHelp", className: "HelpDialog" },
    { action: "Basket.pay", className: "Checkout" },
  ]);
});

it("takes a returned class that is listed, or that a listed class reaches as a child at any depth", () => {
  class ShopPage {}
  class CheckoutPage {}
  const drawer = compiled("Drawer", { children: { form: "Form" } });
  register(
    ShopPage,
    page(
      compiled("ShopPage", {
        returns: { pay: ["CheckoutPage"], edit: ["Form"] },
      }),
      [compiled("CheckoutPage"), compiled("Form")]
    )
  );
  register(
    CheckoutPage,
    page(compiled("CheckoutPage", { children: { drawer: "Drawer" } }), [
      drawer,
      compiled("Form"),
    ])
  );

  expect(unreachedReturns([ShopPage, CheckoutPage])).toEqual([]);
  expect(unreachedReturns([ShopPage])).toEqual([
    { action: "ShopPage.pay", className: "CheckoutPage" },
    { action: "ShopPage.edit", className: "Form" },
  ]);
});

it("takes a returned base class that a reached class extends, listed or a child", () => {
  class AppPage {}
  class PlainMiddle extends AppPage {}
  class ShopPage extends PlainMiddle {}
  class AppDialog {}
  class HelpDialog extends AppDialog {}
  const help = compiled("HelpDialog");
  register(AppPage, page(compiled("AppPage")));
  register(AppDialog, page(compiled("AppDialog")));
  register(HelpDialog, page(help));
  register(
    ShopPage,
    page(
      compiled("ShopPage", {
        children: { help: "HelpDialog" },
        returns: { back: ["AppPage"], open: ["AppDialog"] },
      }),
      [help, compiled("AppPage"), compiled("AppDialog")]
    )
  );

  expect(unreachedReturns([ShopPage])).toEqual([]);
});

it("takes a returned base class that a child from an installed package extends", () => {
  class KitDialog {}
  class DatePicker extends KitDialog {}
  class ShopPage {}
  const picker = compiled("DatePicker");
  // An installed package's classes register outside any build.
  registerCompiledPom(KitDialog, page(compiled("KitDialog")));
  registerCompiledPom(DatePicker, page(picker));
  register(
    ShopPage,
    page(
      compiled("ShopPage", {
        children: { picker: "DatePicker" },
        returns: { open: ["KitDialog"] },
      }),
      [picker, compiled("KitDialog")]
    )
  );

  expect(unreachedReturns([ShopPage])).toEqual([]);
});

it("leaves out the actions of an installed package's class, listed or a child", () => {
  class KitPage {}
  class KitMenu {}
  class MenuPage {}
  const menu = compiled("KitMenu", { returns: { open: ["KitSubmenu"] } });
  const submenu = compiled("KitSubmenu");
  registerCompiledPom(KitMenu, page(menu, [submenu]));
  registerCompiledPom(
    KitPage,
    page(compiled("KitPage", { returns: { help: ["KitHelp"] } }), [
      compiled("KitHelp"),
    ])
  );
  register(
    MenuPage,
    page(
      compiled("MenuPage", {
        children: { menu: "KitMenu" },
        returns: { search: ["SearchPage"] },
      }),
      [menu, submenu, compiled("SearchPage")]
    )
  );

  expect(unreachedReturns([KitPage, MenuPage])).toEqual([
    { action: "MenuPage.search", className: "SearchPage" },
  ]);
});

it("leaves a listed class that was not compiled to its registration", () => {
  expect(unreachedReturns([class Plain {}])).toEqual([]);
});
