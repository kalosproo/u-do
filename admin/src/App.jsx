import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import AdminShell from "./components/AdminShell.jsx";
import Loading from "./components/Loading.jsx";
import RequireAdmin from "./components/RequireAdmin.jsx";

const SignIn = lazy(() => import("./pages/SignIn.jsx"));
const Overview = lazy(() => import("./pages/Overview.jsx"));
const Users = lazy(() => import("./pages/Users.jsx"));
const Activity = lazy(() => import("./pages/Activity.jsx"));
const Subscriptions = lazy(() => import("./pages/Subscriptions.jsx"));
const Payments = lazy(() => import("./pages/Payments.jsx"));
const Revenue = lazy(() => import("./pages/Revenue.jsx"));
const Usage = lazy(() => import("./pages/Usage.jsx"));
const Errors = lazy(() => import("./pages/Errors.jsx"));
const Webhooks = lazy(() => import("./pages/Webhooks.jsx"));
const Plans = lazy(() => import("./pages/Plans.jsx"));
const Audit = lazy(() => import("./pages/Audit.jsx"));
const Reports = lazy(() => import("./pages/Reports.jsx"));
const Settings = lazy(() => import("./pages/Settings.jsx"));

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Loading>Loading…</Loading>}>
        <Routes>
          <Route path="/sign-in" element={<SignIn />} />

          <Route
            element={
              <RequireAdmin>
                <AdminShell />
              </RequireAdmin>
            }
          >
            <Route index element={<Overview />} />
            <Route path="/users" element={<Users />} />
            <Route path="/activity" element={<Activity />} />
            <Route path="/subscriptions" element={<Subscriptions />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/revenue" element={<Revenue />} />
            <Route path="/usage" element={<Usage />} />
            <Route path="/errors" element={<Errors />} />
            <Route path="/webhooks" element={<Webhooks />} />
            <Route path="/plans" element={<Plans />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<Settings />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
