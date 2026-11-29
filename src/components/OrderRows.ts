import type { OrderStatus } from "@/lib/orders";
import type { RefundBreakdown } from "@/lib/settlements";

/**
 * Serializable order row shared by the server pages and the client
 * DataTables (merchant + admin). Built on the server from the store;
 * only plain data crosses the RSC boundary.
 */
export interface OrderRowData {
  id: string;
  createdAt: string; // ISO
  customerPhone: string;
  merchantId: string;
  merchantName: string;
  productName: string;
  totalPrice: number;
  downPayment: number;
  financedTotal: number;
  status: OrderStatus;
  /** State of this order's merchant-share ledger entry. */
  merchantShare: number;
  merchantShareState: "pending" | "settled" | "refunded" | "none";
  /** Present for active orders: the refund preview shown in the confirm modal. */
  refund?: RefundBreakdown;
}
