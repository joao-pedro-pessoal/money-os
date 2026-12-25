import PhoneIcon from "@/components/PhoneIcon";
import EditForm from "@/components/EditForm";
import { textForRequest } from "@/actions/pageLanguage";
import ResponsiveTable from "@/components/ResponsiveTable";
import { getBucket, listBucketsWithTotals, submitBucketEdit, deleteBucket, submitExactAllocation } from "@/actions/buckets";
import { listAccountsWithState } from "@/actions/accounts";
import { Money } from "@/components/PrivacyContext";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { notFound } from "next/navigation";
import Section from "@/components/Section";

export default async function BucketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const uiText = await textForRequest();
  const { id } = await params;
  const bucket = await getBucket(id);
  if (!bucket) notFound();

  const [allBuckets, accounts] = await Promise.all([listBucketsWithTotals(), listAccountsWithState()]);
  const withTotals = allBuckets.find((b) => b.id === id)!;

  return (
    <div className="space-y-8 ph-route">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-semibold ph-route-title"><span className="phone-only ph-icon-box"><PhoneIcon name="target" /></span><span translate="no">{bucket.name}</span></h1>
        <form action={deleteBucket} className="ph-header-action">
          <input type="hidden" name="id" value={bucket.id} />
          <ConfirmSubmitButton
            label={uiText("Delete bucket")}
            confirmMessage={`Delete "${bucket.name}"? Its allocations are removed too — that money becomes Free Cash again.`}
          />
        </form>
      </div>

      {withTotals.unconverted.length > 0 && <p role="status" className="card p-3 text-xs text-[var(--amber)]">{uiText("Goal totals are incomplete because an exchange rate is missing. Refresh rates in Settings.")}</p>}
      <div className="card p-4 ph-metric-main">
        <div className="text-xs text-[var(--muted)] mb-1">{uiText("Total allocated")}</div>
        <div className="text-xl font-semibold">
          <Money value={withTotals.total} currency={withTotals.baseCurrency} />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Section title="Edit bucket" defaultOpen>
          <EditForm action={submitBucketEdit} submitLabel="Save">
            <input type="hidden" name="id" value={bucket.id} />
            <input aria-label={uiText("Name")} name="name" defaultValue={bucket.name} className="input" required />
            <textarea aria-label={uiText("Description")} name="description" defaultValue={bucket.description ?? ""} className="input" rows={2} />
            <input aria-label={uiText("Target amount")} name="targetAmount" type="number" step="0.01" defaultValue={bucket.targetAmount ?? ""} placeholder={uiText("Target amount")} className="input" />
            <input
              aria-label={uiText("Rank — lower is more important")}
              name="priority"
              type="number"
              min="0"
              defaultValue={bucket.priority}
              placeholder={uiText("Rank — lower is more important")}
              className="input"
            />
            <input aria-label={uiText("Colour")} name="color" type="color" defaultValue={bucket.color ?? "#6366f1"} className="input h-10" />
          </EditForm>
        </Section>

        <Section title="Allocations by account" defaultOpen essential>
          <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table mb-4">
            <thead>
              <tr>
                <th>{uiText("Account")}</th>
                <th>{uiText("Amount")}</th>
              </tr>
            </thead>
            <tbody>
              {withTotals.allocations.map((a) => (
                <tr key={a.id}>
                  <td><span translate="no">{a.accountName}</span></td>
                  <td>
                    <Money value={a.amount} currency={a.currency} />
                  </td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable></div>
          <EditForm action={submitExactAllocation} submitLabel="Set exact total">
            <input type="hidden" name="bucketId" value={bucket.id} />
            <select aria-label={uiText("Account")} name="accountId" className="input" required>
              {accounts.map((a) => (
                <option translate="no" key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            </select>
            <input aria-label={uiText("Amount (0 removes it)")} name="amount" type="number" step="0.01" placeholder={uiText("Amount (0 removes it)")} className="input" required />
          </EditForm>
        </Section>
      </div>
    </div>
  );
}
