// INVARIANT: Unistyles must be configured before any component module loads.
import "./src/theme";
import "./src/notifications/background";

import { registerRootComponent } from "expo";

import App from "./src/App";

registerRootComponent(App);
