import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import UdoBackground from "../../src/components/UdoBackground.jsx";
import { ThemeProvider } from "../../src/context/ThemeProvider.jsx";
import App from "./App.jsx";
import SetupNeeded from "./pages/SetupNeeded.jsx";
import { AdminAuthProvider } from "./context/AdminAuthContext.jsx";
import { MISSING_ENV } from "./services/firebase.js";
import "../../src/index.css";
import "../../src/styles/login.css";
import "../../src/styles/profile.css"; // its settings rows
import "./styles/admin.css";

// Firebase never initialised, so nothing below it can mount — including the
// auth provider, which would call onAuthStateChanged on a null instance.
const tree =
  MISSING_ENV.length > 0 ? (
    <SetupNeeded missing={MISSING_ENV} />
  ) : (
    <AdminAuthProvider>
      <App />
    </AdminAuthProvider>
  );

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ThemeProvider>
      <UdoBackground />
      <div className="app-layer">{tree}</div>
    </ThemeProvider>
  </StrictMode>,
);
