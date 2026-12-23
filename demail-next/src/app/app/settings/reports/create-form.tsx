"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { createReportLink, type CreateReportState } from "./actions";

type Campaign = { id: string; name: string };

export function CreateReportForm({ campaigns }: { campaigns: Campaign[] }) {
  const [state, action, pending] = useActionState<CreateReportState, FormData>(createReportLink, null);
  return (
    <form action={action} className="flex flex-col gap-3 text-sm">
      <div className="flex flex-col gap-1">
        <label htmlFor="rpt-label" className="text-xs text-slate-500">
          Display name (optional)
        </label>
        <Input id="rpt-label" name="label" placeholder="Q4 report" maxLength={80} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="rpt-campaign" className="text-xs text-slate-500">
          Scope (all campaigns or one)
        </label>
        <Select id="rpt-campaign" name="campaign_id">
          <option value="">All campaigns</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="rpt-schedule" className="text-xs text-slate-500">
          Scheduled email (optional, off by default)
        </label>
        <Select id="rpt-schedule" name="schedule">
          <option value="">Off</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="rpt-to" className="text-xs text-slate-500">
          Send scheduled report to (required if schedule is set)
        </label>
        <Input id="rpt-to" name="schedule_to" type="email" placeholder="client@example.com" maxLength={254} />
      </div>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state?.url && (
        <p className="rounded bg-slate-50 px-3 py-2 font-mono text-xs break-all text-slate-700">
          {state.url}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Creating..." : "Create report link"}
      </Button>
    </form>
  );
}
