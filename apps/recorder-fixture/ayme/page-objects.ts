import type { AymeOptions } from "@ayme-dev/ayme";

import { ArrivalPage } from "./pom/ArrivalPage";
import { BasketPage } from "./pom/BasketPage";
import { CartPage } from "./pom/CartPage";
import { CatalogPage } from "./pom/CatalogPage";
import { CheckoutPage } from "./pom/CheckoutPage";
import { DepartingPage } from "./pom/DepartingPage";
import { GesturesPage } from "./pom/GesturesPage";
import { HelpPage } from "./pom/HelpPage";
import { InboxPage } from "./pom/InboxPage";
import { InputsPage } from "./pom/InputsPage";
import { LargePage } from "./pom/LargePage";
import { LatePage } from "./pom/LatePage";
import { LeavingPage } from "./pom/LeavingPage";
import { LegacyPage } from "./pom/LegacyPage";
import { ListPage } from "./pom/ListPage";
import { LoginPage } from "./pom/LoginPage";
import { NestedPage } from "./pom/NestedPage";
import { OutsideClickPage } from "./pom/OutsideClickPage";
import { PressActsPage } from "./pom/PressActsPage";
import { PressOpensPage } from "./pom/PressOpensPage";
import { SettlingPage } from "./pom/SettlingPage";
import { ShopPage } from "./pom/ShopPage";
import { TickingPage } from "./pom/TickingPage";
import { WishlistPage } from "./pom/WishlistPage";

export default [
  ArrivalPage,
  BasketPage,
  CartPage,
  CatalogPage,
  CheckoutPage,
  DepartingPage,
  GesturesPage,
  HelpPage,
  InboxPage,
  InputsPage,
  LargePage,
  LatePage,
  LeavingPage,
  LegacyPage,
  ListPage,
  LoginPage,
  NestedPage,
  OutsideClickPage,
  PressActsPage,
  PressOpensPage,
  SettlingPage,
  ShopPage,
  TickingPage,
  WishlistPage,
] satisfies AymeOptions["pageObjects"];
