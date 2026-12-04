import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * The open ticket panel lives in ?ticket=SHOP-0012 so it can be linked to.
 * ?jegy= (links from before the English release) is still read.
 */
export function useTicketParam() {
  const [params, setParams] = useSearchParams();
  const open = useCallback(
    (key: string | null) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete("jegy");
        if (key) next.set("ticket", key);
        else next.delete("ticket");
        return next;
      }),
    [setParams]
  );
  return { ticketKey: params.get("ticket") ?? params.get("jegy"), openTicket: open };
}
