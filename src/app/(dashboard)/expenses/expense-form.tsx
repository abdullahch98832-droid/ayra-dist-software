"use client";

import { useEffect, useState, useTransition } from "react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { Paperclip, Plus, Trash2 } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { uploadReceiptAction } from "@/features/expenses/actions";
import type { ExpenseCategory } from "@/features/expenses/queries";
import { EXPENSE_METHODS, expenseSchema, type ExpenseValues } from "@/features/expenses/schema";
import { useI18n } from "@/i18n/context";
import type { ActionResult } from "@/lib/action-result";
import { DocumentForm } from "@/components/documents/document-form";
import { Field, NativeSelect, useMessage } from "@/components/forms/field";
import { FormSection } from "@/components/forms/form-section";
import { MoneyInput } from "@/components/forms/money-input";
import { ContributorsField, SingleAccount, SplitOption, type ContributorsForm } from "@/components/forms/contributors-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Ltr } from "@/components/shared/bidi";
import { Checkbox } from "@/components/ui/checkbox";
import { formatPaisa, toDbAmount } from "@/lib/utils/money";
import { itemAmount, itemsTotal } from "@/features/expenses/items";

interface Choice { id: string; label: string }

export function ExpenseForm({ save, openAfter, maxDate, defaults, accounts, categories, vehicles, jobs, poster, confirm = true, cancelPath }: {
  save: (values: ExpenseValues) => Promise<ActionResult<string>>;
  /** Where to go after saving; by default the voucher, or the page the form was opened from. */
  openAfter?: string;
  maxDate?: string;
  defaults: ExpenseValues;
  accounts: Choice[];
  categories: ExpenseCategory[];
  vehicles: Choice[];
  jobs: Choice[];
  poster: boolean;
  /** Asks before saving: a new voucher may be approved at once. */
  confirm?: boolean;
  cancelPath: string;
}) {
  const { t, locale } = useI18n();
  const x = t.expenses;
  const latest = maxDate ?? defaults.date;
  const schema = expenseSchema.superRefine((v, ctx) => {
    if (v.date > latest) ctx.addIssue({ code: "custom", message: "futureDate", path: ["date"] });
  });
  // Someone who may not see posted expenses has no page to open afterwards.
  const openPath = (id: string) => openAfter ?? (cancelPath === "/expenses" ? `/expenses/${id}` : cancelPath);
  return (
    <DocumentForm<ExpenseValues> defaults={defaults} resolver={zodResolver(schema)} save={save} openPath={openPath} cancelPath={cancelPath} submitLabel={t.common.save} savedMessage={x.saved} confirm={confirm ? { title: x.recordTitle, description: poster ? x.willPost : x.willWait } : undefined}>
      {(form) => {
        const { errors } = form.formState;
        return (
          <FormSection title={x.expense} description={confirm ? (poster ? x.willPost : x.willWait) : undefined} className="lg:grid-cols-3">
            <Field id="categoryId" label={x.category} required error={errors.categoryId?.message}>
              <NativeSelect id="categoryId" {...form.register("categoryId")}><option value="">{t.documents.choose}</option>{categories.map((c) => <option key={c.id} value={c.id}>{locale === "ur" && c.nameUr ? c.nameUr : c.nameEn}</option>)}</NativeSelect>
            </Field>
            <Field id="title" label={x.expenseName} optional hint={x.expenseNameHint} error={errors.title?.message}><Input id="title" maxLength={120} {...form.register("title")} /></Field>
            <AmountField />
            <Field id="date" label={x.date} required error={errors.date?.message}><Input id="date" type="date" dir="ltr" max={latest} {...form.register("date")} /></Field>
            <SingleAccount form={form as unknown as ContributorsForm}>
              <Field id="accountId" label={x.paidFrom} required error={errors.accountId?.message}>
                <NativeSelect id="accountId" {...form.register("accountId")}><option value="">{t.documents.choose}</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}<SplitOption accounts={accounts} /></NativeSelect>
              </Field>
            </SingleAccount>
            <Field id="method" label={x.method} required error={errors.method?.message}>
              <NativeSelect id="method" {...form.register("method")}>{EXPENSE_METHODS.map((m) => <option key={m} value={m}>{t.purchasing.methods[m]}</option>)}</NativeSelect>
            </Field>
            <Field id="reference" label={x.reference} optional error={errors.reference?.message}><Input id="reference" dir="ltr" {...form.register("reference")} /></Field>
            <Field id="payee" label={x.payee} required error={errors.payee?.message}><Input id="payee" {...form.register("payee")} /></Field>
            {vehicles.length > 0 && (
              <Field id="vehicleId" label={x.vehicle} optional error={errors.vehicleId?.message}>
                <NativeSelect id="vehicleId" {...form.register("vehicleId")}><option value="">{x.noVehicle}</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</NativeSelect>
              </Field>
            )}
            {jobs.length > 0 && (
              <Field id="jobId" label={x.job} optional error={errors.jobId?.message}>
                <NativeSelect id="jobId" {...form.register("jobId")}><option value="">{x.noJob}</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</NativeSelect>
              </Field>
            )}
            <VehicleReading categories={categories} />
            <Receipt />
            <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-3">{x.salariesNote}</p>
            <Field id="description" label={x.description} required className="sm:col-span-2 lg:col-span-3" error={errors.description?.message}><Textarea id="description" rows={2} {...form.register("description")} /></Field>
            <ItemsField />
          <ContributorsField form={form as unknown as ContributorsForm} accounts={accounts} className="sm:col-span-2 lg:col-span-3" />
          </FormSection>
        );
      }}
    </DocumentForm>
  );
}

/** Odometer of the vehicle, and litres when it is fuel. */
function VehicleReading({ categories }: { categories: ExpenseCategory[] }) {
  const { t } = useI18n();
  const { control, register, formState: { errors } } = useFormContext<ExpenseValues>();
  const [vehicleId, categoryId] = useWatch({ control, name: ["vehicleId", "categoryId"] });
  if (!vehicleId) return null;
  const fuel = categories.find((c) => c.id === categoryId)?.vehicleKind === "fuel";
  return (
    <>
      {fuel && <Field id="litres" label={t.expenses.litres} optional error={errors.litres?.message}><Input id="litres" dir="ltr" inputMode="decimal" {...register("litres")} /></Field>}
      <Field id="odometer" label={t.expenses.odometer} optional error={errors.odometer?.message}><Input id="odometer" dir="ltr" inputMode="numeric" {...register("odometer")} /></Field>
    </>
  );
}

/** The receipt is stored as soon as it is chosen; without one a reason is needed. */
function Receipt() {
  const { t } = useI18n();
  const x = t.expenses;
  const message = useMessage();
  const { control, register, setValue, formState: { errors } } = useFormContext<ExpenseValues>();
  const path = useWatch({ control, name: "receiptPath" });
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const choose = (file: File | undefined) => {
    if (!file) return;
    startTransition(async () => {
      const body = new FormData();
      body.set("file", file);
      const result = await uploadReceiptAction(body);
      if (!result.ok || !result.data) return setError(result.ok ? "unexpected" : result.fieldErrors?.file?.[0] ?? result.code);
      setError(undefined);
      setName(file.name);
      setValue("receiptPath", result.data, { shouldDirty: true, shouldValidate: true });
    });
  };
  return (
    <>
      <div className="grid content-start gap-2">
        <span className="text-sm font-medium">{x.receipt}</span>
        {path ? (
          <p className="flex min-h-10 flex-wrap items-center gap-2 text-sm"><Paperclip className="size-4 text-muted-foreground" aria-hidden /><bdi className="min-w-0 break-all">{name || x.receipt}</bdi>
            <Button type="button" variant="ghost" size="sm" onClick={() => setValue("receiptPath", "", { shouldDirty: true })}>{t.common.delete}</Button>
          </p>
        ) : (
          <input
            type="file" accept="image/jpeg,image/png,image/webp,application/pdf" aria-label={x.receipt} disabled={pending} onChange={(e) => choose(e.target.files?.[0])}
            className="w-full min-w-0 rounded-lg border border-input bg-card text-sm shadow-xs file:me-3 file:h-10 file:border-0 file:bg-accent file:px-3 file:text-accent-foreground"
          />
        )}
        {error ? <p role="alert" className="text-sm text-destructive">{message(error)}</p> : <p className="text-xs text-muted-foreground">{pending ? x.uploading : x.receiptHint}</p>}
      </div>
      {!path && <Field id="noReceiptReason" label={x.noReceiptReason} hint={x.noReceiptHint} error={errors.noReceiptReason?.message}><Input id="noReceiptReason" {...register("noReceiptReason")} /></Field>}
    </>
  );
}


/** The amount: typed in, or the total of the items when the voucher lists them. */
function AmountField() {
  const { t } = useI18n();
  const { control, register, formState: { errors } } = useFormContext<ExpenseValues>();
  const fromItems = (useWatch({ control, name: "items" }) ?? []).length > 0;
  return (
    <Field id="amount" label={t.expenses.amount} required hint={fromItems ? t.expenses.amountFromItems : undefined} error={errors.amount?.message}>
      <MoneyInput id="amount" readOnly={fromItems} className={fromItems ? "bg-muted" : undefined} {...register("amount")} />
    </Field>
  );
}

/** Several things bought on one voucher: name, quantity and price each; their total is the amount. */
function ItemsField() {
  const { t, locale } = useI18n();
  const x = t.expenses;
  const message = useMessage();
  const { control, register, setValue, formState: { errors, isSubmitted } } = useFormContext<ExpenseValues>();
  const list = useFieldArray({ control, name: "items" });
  const rows = useWatch({ control, name: "items" }) ?? [];
  const open = rows.length > 0;
  const total = open ? itemsTotal(rows) : null;
  useEffect(() => {
    if (total !== null) setValue("amount", toDbAmount(total), { shouldValidate: isSubmitted, shouldDirty: true });
  }, [total, setValue, isSubmitted]);
  const blank = { name: "", quantity: "1", price: "" };
  return (
    <div className="sm:col-span-2 lg:col-span-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <Checkbox checked={open} onCheckedChange={(v) => list.replace(v === true ? [blank] : [])} />
        {x.items}
      </label>
      {open && (
        <fieldset className="mt-2 grid gap-2 rounded-xl border p-4">
          <legend className="sr-only">{x.items}</legend>
          <p className="text-xs text-muted-foreground">{x.itemsHint}</p>
          <div className="hidden grid-cols-[minmax(0,1fr)_6rem_9rem_8rem_auto] gap-2 text-xs text-muted-foreground sm:grid">
            <span>{x.itemName}</span><span>{x.itemQuantity}</span><span>{x.itemPrice}</span><span className="text-end">{x.itemTotal}</span><span className="w-8" />
          </div>
          {list.fields.map((f, i) => {
            const line = itemAmount(rows[i] ?? {});
            const err = errors.items?.[i];
            const problem = err?.name?.message ?? err?.quantity?.message ?? err?.price?.message;
            return (
              <div key={f.id} className="grid gap-1">
                <div className="grid grid-cols-[minmax(0,1fr)_5rem_8rem_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_9rem_8rem_auto]">
                  <Input aria-label={x.itemName} placeholder={x.itemName} aria-invalid={err?.name ? true : undefined} {...register(`items.${i}.name`)} />
                  <Input aria-label={x.itemQuantity} dir="ltr" inputMode="decimal" className="tabular-nums" aria-invalid={err?.quantity ? true : undefined} {...register(`items.${i}.quantity`)} />
                  <MoneyInput aria-label={x.itemPrice} aria-invalid={err?.price ? true : undefined} {...register(`items.${i}.price`)} />
                  <Ltr className="hidden text-end text-sm tabular-nums sm:block">{line === null ? "—" : formatPaisa(line, locale)}</Ltr>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={x.removeItem} onClick={() => list.remove(i)}><Trash2 /></Button>
                </div>
                {problem && <p role="alert" className="text-xs text-destructive">{message(problem)}</p>}
              </div>
            );
          })}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => list.append(blank)}><Plus aria-hidden />{x.addItem}</Button>
            <p className="text-sm"><span className="text-muted-foreground">{x.itemsTotal}: </span><Ltr className="font-semibold tabular-nums">{total === null ? "—" : formatPaisa(total, locale)}</Ltr></p>
          </div>
        </fieldset>
      )}
    </div>
  );
}
