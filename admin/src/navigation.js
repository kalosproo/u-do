import {
  FiActivity,
  FiAlertTriangle,
  FiBarChart2,
  FiCreditCard,
  FiFileText,
  FiGrid,
  FiList,
  FiRepeat,
  FiSettings,
  FiTag,
  FiTrendingUp,
  FiUsers,
  FiZap,
} from "react-icons/fi";

/** The console's map. A group is people, money, or the system; the nav leaves a gap between them. */
export const SECTIONS = [
  { path: "/", label: "Overview", Icon: FiGrid, group: 0 },
  { path: "/users", label: "Users", Icon: FiUsers, group: 0 },
  { path: "/activity", label: "Activity", Icon: FiActivity, group: 0 },
  { path: "/revenue", label: "Revenue", Icon: FiTrendingUp, group: 1 },
  { path: "/payments", label: "Payments", Icon: FiCreditCard, group: 1 },
  { path: "/subscriptions", label: "Subscriptions", Icon: FiRepeat, group: 1 },
  { path: "/plans", label: "Plans", Icon: FiTag, group: 1 },
  { path: "/usage", label: "Usage", Icon: FiBarChart2, group: 2 },
  { path: "/reports", label: "Reports", Icon: FiFileText, group: 2 },
  { path: "/errors", label: "Errors", Icon: FiAlertTriangle, group: 2 },
  { path: "/webhooks", label: "Webhooks", Icon: FiZap, group: 2 },
  { path: "/audit", label: "Audit", Icon: FiList, group: 2 },
  { path: "/settings", label: "Settings", Icon: FiSettings, group: 2 },
];

/** The phone bar's slots. The fifth is More, which stands for the rest. */
export const BAR = ["/", "/users", "/payments", "/errors"];
