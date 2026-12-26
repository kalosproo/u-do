import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";

import { db } from "../services/firebase";

/** Sale needs a price, the Razorpay plan behind it, and the seller's details for people to see. */
export const isOnSale = (pro) => pro?.priceMinor > 0 && Boolean(pro.razorpayPlanId && pro.seller);

/** planLimits/pro: the price and who sells it. Undefined while loading, {} if there is none. */
export function useProPlan() {
  const [pro, setPro] = useState(undefined);

  useEffect(() => {
    let live = true;
    getDoc(doc(db, "planLimits", "pro"))
      .then((snapshot) => live && setPro(snapshot.data() || {}))
      .catch(() => live && setPro({}));
    return () => {
      live = false;
    };
  }, []);

  return pro;
}
