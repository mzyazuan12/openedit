import { createRoot } from "react-dom/client";
import { App } from "./App.jsx";
import "./styles/app.css";
import { useEditor } from "./store.js";
import { hub } from "./hub.js";
import * as ops from "../engine/ops.js";

// Handle for automated end-to-end checks and the devtools console.
window.__openedit = { useEditor, hub, ops };

createRoot(document.getElementById("root")).render(<App />);
