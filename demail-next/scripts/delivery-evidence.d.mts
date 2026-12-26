export function deliveryQuery(values: unknown): string;
export function assessDelivery(row: unknown): {
  stop_on_reply: boolean;
  enrolled: number;
  email_steps: number;
  sends: number;
  unresolved: number;
  repeated_steps: number;
  complaints: number;
  outcomes: Partial<Record<"reply" | "unsubscribe" | "bounce", boolean>> | null;
  issues: string[];
  database_checks_passed: boolean;
};
