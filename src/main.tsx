import "./zodConfig"; // before any module builds a schema
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

import "./index.css";
import "./devlog";
import { checkForUpdate } from "./update";
import { isTauri } from "@tauri-apps/api/core";

const Showcase = import.meta.env.DEV ? React.lazy(() => import("./dev/Showcase")) : null;

// Launch checks are silent: installation is an explicit Settings action.
if (isTauri() && import.meta.env.PROD) void checkForUpdate().catch(console.warn);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {Showcase && /showcase|reel/.test(location.search) ? <React.Suspense><Showcase /></React.Suspense> : <App />}
  </React.StrictMode>,
);
