import { useEffect } from "react";
import { useAuth } from "../hooks/useAuth";
import { watchUsage } from "../services/usageSync";

export default function UsageSync() {
  const { user } = useAuth();
  useEffect(() => {
    if (user) return watchUsage(user);
  }, [user]);
  return null;
}
