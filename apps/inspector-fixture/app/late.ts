import { startListApp } from "./listApp";

// The list app with the Inspector mounted after the runtime started, so its
// Page Object was built before the panel existed.
startListApp({ mount: "after" });
