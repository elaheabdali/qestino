import type { OrderStatus } from "@/lib/orders";

const STYLES: Record<OrderStatus, string> = {
  active: "bg-teal text-teal-foreground",
  completed: "bg-teal text-teal-foreground",
  payment_pending: "bg-accent text-accent-foreground",
  payment_failed: "bg-accent text-accent-foreground",
  cancelled: "bg-surface-muted text-muted",
  refunded: "bg-surface-muted text-muted",
};

export function OrderStatusChip({ status, label }: { status: OrderStatus; label: string }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${STYLES[status]}`}>{label}</span>
  );
}
