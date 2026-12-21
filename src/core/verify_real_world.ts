/**
 * Comprehensive real-world MCP stdio verification for Shanaxon.
 *
 * Spawns the compiled server (`node dist/index.js`) over a real stdio transport
 * and exercises every advertised tool, multi-language compression, hard token
 * budgets, security boundaries, git diffs, dependency analysis, persistent
 * memory/retrieve caches, malformed inputs, concurrency, and cross-session
 * recovery in a temporary multi-file workspace.
 *
 * Run with: npm run verify:real-world (requires `npm run build` first).
 */
import * as fs from 'fs';
import { promises as fsp } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync, spawnSync } from 'child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Tokenizer } from './tokenizer';
import { estimateTokens } from './budgetManager';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SERVER_ENTRY = path.resolve(REPO_ROOT, 'dist', 'index.js');

const SAMPLE_TAX = `// Regional tax policy used by the billing module.
export const STANDARD_TAX_RATE = 0.08;

export interface TaxContext {
  region: string;
  exempt: boolean;
  roundingMode?: 'half-up' | 'floor';
}

/**
 * Calculates regional sales tax for a monetary amount.
 * IMPORTANT: DO NOT REMOVE negative amount validation.
 */
export function calculateTax(amount: number, context: TaxContext): number {
  // plain implementation detail comment
  if (context.exempt) {
    console.log('tax exempt for region ' + context.region);
    return 0;
  }
  if (amount < 0) {
    throw new Error('Taxable amount must not be negative');
  }
  let rate = STANDARD_TAX_RATE;
  switch (context.region) {
    case 'OR':
      rate = 0;
      break;
    case 'CA':
      rate = 0.0725;
      break;
    case 'NY':
      rate = 0.08875;
      break;
    default:
      rate = STANDARD_TAX_RATE;
  }
  const rawTax = amount * rate;
  if (context.roundingMode === 'floor') {
    return Math.floor(rawTax * 100) / 100;
  }
  return Math.round(rawTax * 100) / 100;
}

export function formatTaxSummary(amount: number, tax: number): string {
  const total = amount + tax;
  return 'subtotal=' + amount + ', tax=' + tax + ', total=' + total;
}

export function isTaxExemptRegion(region: string): boolean {
  const normalized = region.trim().toUpperCase();
  if (!normalized) {
    return false;
  }
  return normalized === 'OR' || normalized === 'MT';
}
`;

const SAMPLE_CALCULATOR = `import { calculateTax, TaxContext } from './tax';

// Order pricing helpers used by the billing service.
/**
 * Calculates order totals with discounts and tax.
 * IMPORTANT: DO NOT REMOVE validation of quantities, prices, or coupon codes.
 */
export interface LineItem {
  sku: string;
  quantity: number;
  unitPrice: number;
  discountRate?: number;
}

export interface PricedOrder {
  items: LineItem[];
  subtotal: number;
  tax: number;
  total: number;
  couponApplied?: string;
}

const MAX_ITEMS = 500;
const DEFAULT_TAX_CONTEXT: TaxContext = { region: 'CA', exempt: false };

/**
 * Validates a line item before pricing it.
 */
export function validateLineItem(item: LineItem): boolean {
  if (item.quantity <= 0) {
    throw new Error('Invalid quantity for ' + item.sku);
  }
  if (item.unitPrice < 0) {
    throw new Error('Invalid price for ' + item.sku);
  }
  if (item.quantity > MAX_ITEMS) {
    console.warn('Large quantity for ' + item.sku + ': ' + item.quantity);
  }
  return true;
}

/**
 * Applies a coupon code to a subtotal.
 */
export function applyCoupon(subtotal: number, couponCode?: string): number {
  let adjusted = subtotal;
  if (couponCode) {
    const normalized = couponCode.trim().toUpperCase();
    if (normalized === 'SAVE10') {
      adjusted *= 0.9;
    } else if (normalized === 'SAVE20') {
      adjusted *= 0.8;
    } else if (normalized === 'FREESHIP') {
      adjusted = Math.max(0, adjusted - 15);
    }
  }
  return adjusted;
}

/**
 * Calculates the discounted subtotal for a list of line items.
 */
export function calculateDiscountedSubtotal(items: LineItem[], couponCode?: string): number {
  let subtotal = 0;
  for (const item of items) {
    validateLineItem(item);
    const raw = item.quantity * item.unitPrice;
    const discounted = raw * (1 - (item.discountRate ?? 0));
    subtotal += discounted;
    console.log('line item ' + item.sku + ': ' + discounted);
  }
  return applyCoupon(subtotal, couponCode);
}

/**
 * Calculates the final total for a list of line items.
 */
export function calculateOrderTotal(
  items: LineItem[],
  couponCode?: string,
  taxContext: TaxContext = DEFAULT_TAX_CONTEXT
): number {
  const discountedSubtotal = calculateDiscountedSubtotal(items, couponCode);
  const tax = calculateTax(discountedSubtotal, taxContext);
  const total = discountedSubtotal + tax;
  return Math.round(total * 100) / 100;
}

export function buildPricedOrder(
  items: LineItem[],
  couponCode?: string,
  taxContext: TaxContext = DEFAULT_TAX_CONTEXT
): PricedOrder {
  const discountedSubtotal = calculateDiscountedSubtotal(items, couponCode);
  const tax = calculateTax(discountedSubtotal, taxContext);
  const total = discountedSubtotal + tax;
  return {
    items,
    subtotal: Math.round(discountedSubtotal * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    total: Math.round(total * 100) / 100,
    couponApplied: couponCode,
  };
}
`;

const SAMPLE_INVOICE = `import { buildPricedOrder, LineItem, PricedOrder } from './calculator';

export interface Invoice {
  invoiceId: string;
  customer: string;
  order: PricedOrder;
}

export function renderInvoice(invoiceId: string, customer: string, items: LineItem[]): string {
  const order = buildPricedOrder(items, 'SAVE10');
  const lines: string[] = [];
  lines.push('Invoice ' + invoiceId + ' for ' + customer);
  for (const item of order.items) {
    // plain comment that can be removed safely
    lines.push(item.sku + ' x' + item.quantity + ' @ ' + item.unitPrice);
    console.log('rendering ' + item.sku);
  }
  if (order.total < 0) {
    throw new Error('Invoice total cannot be negative');
  }
  lines.push('Subtotal: ' + order.subtotal);
  lines.push('Tax: ' + order.tax);
  lines.push('Total: ' + order.total);
  return lines.join('\\n');
}

export function createInvoiceRecord(invoiceId: string, customer: string, order: PricedOrder): Invoice {
  if (!invoiceId.trim()) {
    throw new Error('invoiceId is required');
  }
  if (!customer.trim()) {
    throw new Error('customer is required');
  }
  console.log('created invoice ' + invoiceId);
  return { invoiceId, customer, order };
}
`;

const SAMPLE_REPORT = `import { renderInvoice } from './invoice';

type ReportLineItem = { sku: string; quantity: number; unitPrice: number; discountRate?: number };

export interface MonthlyReport {
  month: string;
  invoiceCount: number;
  renderedInvoices: string[];
}

export function generateMonthlyReport(month: string, entries: Array<{ id: string; customer: string; items: ReportLineItem[] }>): MonthlyReport {
  const renderedInvoices: string[] = [];
  for (const entry of entries) {
    // plain comment
    if (!entry.id) {
      console.warn('skipping entry without id');
      continue;
    }
    const rendered = renderInvoice(entry.id, entry.customer, entry.items);
    renderedInvoices.push(rendered);
    console.log('processed ' + entry.id);
  }
  if (renderedInvoices.length === 0) {
    console.log('no invoices for ' + month);
  }
  return {
    month,
    invoiceCount: renderedInvoices.length,
    renderedInvoices,
  };
}

export function summarizeMonthlyReport(report: MonthlyReport): string {
  return report.month + ': ' + report.invoiceCount + ' invoices';
}
`;

const SAMPLE_ALPHA_UNRELATED = `// Navigation rendering helpers unrelated to billing search.
export interface NavigationItem {
  label: string;
  href: string;
  active?: boolean;
}

export function renderNavigationMenu(items: NavigationItem[]): string {
  const lines: string[] = [];
  for (const item of items) {
    // plain implementation comment
    if (!item.label) {
      console.warn('navigation item missing label');
      continue;
    }
    const state = item.active ? 'active' : 'idle';
    lines.push('<a class="' + state + '" href="' + item.href + '">' + item.label + '</a>');
    console.log('render nav ' + item.label);
  }
  if (lines.length === 0) {
    return '<nav class="empty">No items</nav>';
  }
  return '<nav>' + lines.join('') + '</nav>';
}

export function filterActiveNavigation(items: NavigationItem[]): NavigationItem[] {
  const active: NavigationItem[] = [];
  for (const item of items) {
    if (item.active) {
      active.push(item);
    }
  }
  return active;
}

export function normalizeNavigationHref(href: string): string {
  const trimmed = href.trim();
  if (!trimmed) {
    return '/';
  }
  return trimmed.startsWith('/') ? trimmed : '/' + trimmed;
}
`;

const SAMPLE_ZETA_QUANTUM = `// Quantum flux simulation helpers used by the search ranking fixture.
export interface QuantumFluxReading {
  qubitId: string;
  flux: number;
  stable: boolean;
}

export function calculateQuantumFlux(readings: QuantumFluxReading[]): number {
  let totalFlux = 0;
  for (const reading of readings) {
    // plain comment
    if (!reading.stable) {
      console.log('unstable qubit ' + reading.qubitId);
      continue;
    }
    totalFlux += reading.flux;
  }
  if (totalFlux < 0) {
    throw new Error('Quantum flux must not be negative');
  }
  return Math.round(totalFlux * 1000) / 1000;
}

export function summarizeQuantumFlux(readings: QuantumFluxReading[]): string {
  const total = calculateQuantumFlux(readings);
  return 'qubits=' + readings.length + ', flux=' + total;
}

export function normalizeFluxReading(flux: number): number {
  if (!Number.isFinite(flux)) {
    return 0;
  }
  return Math.max(0, Math.round(flux * 1000) / 1000);
}
`;

const MULTI_LANGUAGE_SAMPLES: Array<{ relPath: string; content: string; signature: string }> = [
  {
    relPath: 'src/multi/service.py',
    signature: 'def compute_total',
    content: `"""Ledger service module for billing exports."""
from dataclasses import dataclass
from typing import List

TAX_RATE = 0.08


@dataclass
class LedgerEntry:
    entry_id: str
    amount: float
    currency: str = "USD"


class LedgerService:
    """Computes totals for ledger entries while validating each record."""

    def __init__(self, entries: List[LedgerEntry]):
        self.entries = entries

    def validate_entry(self, entry: LedgerEntry) -> bool:
        # plain comment that should not matter
        if entry.amount < 0:
            raise ValueError("negative amount not allowed")
        if not entry.entry_id:
            print("missing entry id")
            return False
        if entry.amount > 1000000:
            print("large ledger entry")
        return True

    def compute_total(self) -> float:
        total = 0.0
        for entry in self.entries:
            if self.validate_entry(entry):
                total += entry.amount
                print("accepted " + entry.entry_id)
            else:
                print("rejected " + entry.entry_id)
        if total < 0:
            raise ValueError("invalid total")
        return round(total, 2)

    def format_summary(self) -> str:
        total = self.compute_total()
        return f"entries={len(self.entries)} total={total}"


def build_ledger(entries: List[LedgerEntry]) -> LedgerService:
    if entries is None:
        raise ValueError("entries required")
    # plain constructor helper comment
    service = LedgerService(entries)
    print("created ledger service")
    return service
`
  },
  {
    relPath: 'src/multi/main.go',
    signature: 'func SumInvoices',
    content: `package billing

import "fmt"

const DefaultTaxRate = 0.08

type Invoice struct {
	ID     string
	Amount float64
	Paid   bool
}

func ValidateInvoice(inv Invoice) error {
	// plain comment
	if inv.ID == "" {
		return fmt.Errorf("invoice id is required")
	}
	if inv.Amount < 0 {
		return fmt.Errorf("invoice amount cannot be negative")
	}
	if inv.Amount > 1000000 {
		fmt.Println("large invoice", inv.ID)
	}
	return nil
}

func SumInvoices(invoices []Invoice) float64 {
	total := 0.0
	for _, inv := range invoices {
		if err := ValidateInvoice(inv); err != nil {
			fmt.Println("skipping invalid invoice", inv.ID)
			continue
		}
		if inv.Paid {
			total += inv.Amount
		} else {
			total += inv.Amount * (1 + DefaultTaxRate)
		}
	}
	if total < 0 {
		panic("negative total is impossible")
	}
	return total
}

func FormatInvoiceSummary(invoices []Invoice) string {
	total := SumInvoices(invoices)
	return fmt.Sprintf("count=%d total=%.2f", len(invoices), total)
}
`
  },
  {
    relPath: 'src/multi/lib.rs',
    signature: 'pub fn compute_invoice_total',
    content: `pub const DEFAULT_TAX_RATE: f64 = 0.08;

#[derive(Debug, Clone)]
pub struct Invoice {
    pub id: String,
    pub amount: f64,
    pub paid: bool,
}

pub fn validate_invoice(invoice: &Invoice) -> Result<(), String> {
    // plain comment
    if invoice.id.is_empty() {
        return Err("invoice id is required".to_string());
    }
    if invoice.amount < 0.0 {
        return Err("invoice amount cannot be negative".to_string());
    }
    if invoice.amount > 1_000_000.0 {
        println!("large invoice {}", invoice.id);
    }
    Ok(())
}

pub fn compute_invoice_total(invoices: &[Invoice]) -> f64 {
    let mut total = 0.0;
    for invoice in invoices {
        if validate_invoice(invoice).is_err() {
            println!("skipping invalid invoice {}", invoice.id);
            continue;
        }
        if invoice.paid {
            total += invoice.amount;
        } else {
            total += invoice.amount * (1.0 + DEFAULT_TAX_RATE);
        }
    }
    if total < 0.0 {
        panic!("negative total is impossible");
    }
    (total * 100.0).round() / 100.0
}

pub fn format_invoice_summary(invoices: &[Invoice]) -> String {
    let total = compute_invoice_total(invoices);
    format!("count={} total={:.2}", invoices.len(), total)
}
`
  },
  {
    relPath: 'src/multi/App.java',
    signature: 'public static double calculateInvoiceTotal',
    content: `package com.example.billing;

import java.util.List;

public class App {
    public static final double DEFAULT_TAX_RATE = 0.08;

    public static class Invoice {
        public String id;
        public double amount;
        public boolean paid;

        public Invoice(String id, double amount, boolean paid) {
            this.id = id;
            this.amount = amount;
            this.paid = paid;
        }
    }

    public static boolean validateInvoice(Invoice invoice) {
        // plain comment
        if (invoice.id == null || invoice.id.trim().isEmpty()) {
            System.out.println("missing invoice id");
            return false;
        }
        if (invoice.amount < 0) {
            throw new IllegalArgumentException("negative invoice amount");
        }
        if (invoice.amount > 1000000) {
            System.out.println("large invoice " + invoice.id);
        }
        return true;
    }

    public static double calculateInvoiceTotal(List<Invoice> invoices) {
        double total = 0.0;
        for (Invoice invoice : invoices) {
            if (!validateInvoice(invoice)) {
                continue;
            }
            if (invoice.paid) {
                total += invoice.amount;
            } else {
                total += invoice.amount * (1.0 + DEFAULT_TAX_RATE);
            }
        }
        if (total < 0) {
            throw new IllegalStateException("negative total");
        }
        return Math.round(total * 100.0) / 100.0;
    }

    public static String formatSummary(List<Invoice> invoices) {
        double total = calculateInvoiceTotal(invoices);
        return "count=" + invoices.size() + " total=" + total;
    }
}
`
  },
  {
    relPath: 'src/multi/Program.cs',
    signature: 'public static double CalculateInvoiceTotal',
    content: `using System;
using System.Collections.Generic;

namespace Billing
{
    public class Invoice
    {
        public string Id { get; set; }
        public double Amount { get; set; }
        public bool Paid { get; set; }
    }

    public class InvoiceService
    {
        public const double DefaultTaxRate = 0.08;

        public static bool ValidateInvoice(Invoice invoice)
        {
            // plain comment
            if (string.IsNullOrWhiteSpace(invoice.Id))
            {
                Console.WriteLine("missing invoice id");
                return false;
            }
            if (invoice.Amount < 0)
            {
                throw new ArgumentException("negative invoice amount");
            }
            if (invoice.Amount > 1000000)
            {
                Console.WriteLine("large invoice " + invoice.Id);
            }
            return true;
        }

        public static double CalculateInvoiceTotal(List<Invoice> invoices)
        {
            double total = 0;
            foreach (var invoice in invoices)
            {
                if (!ValidateInvoice(invoice))
                {
                    continue;
                }
                if (invoice.Paid)
                {
                    total += invoice.Amount;
                }
                else
                {
                    total += invoice.Amount * (1 + DefaultTaxRate);
                }
            }
            if (total < 0)
            {
                throw new InvalidOperationException("negative total");
            }
            return Math.Round(total, 2);
        }

        public static string FormatSummary(List<Invoice> invoices)
        {
            var total = CalculateInvoiceTotal(invoices);
            return "count=" + invoices.Count + " total=" + total;
        }
    }
}
`
  },
  {
    relPath: 'src/multi/widget.js',
    signature: 'export function renderInvoiceWidget',
    content: `// Plain JavaScript invoice widget helpers.
export const DEFAULT_CURRENCY = 'USD';

/**
 * Validates invoice widget props before rendering.
 */
export function validateWidgetProps(props) {
  if (!props) {
    throw new Error('props are required');
  }
  if (!props.invoiceId) {
    console.warn('missing invoiceId');
    return false;
  }
  if (typeof props.total !== 'number') {
    throw new Error('total must be a number');
  }
  return true;
}

export function renderInvoiceWidget(props) {
  // plain comment
  if (!validateWidgetProps(props)) {
    return '<div class="invalid">Invalid invoice</div>';
  }
  const rows = (props.items || []).map((item) => {
    console.log('widget item ' + item.sku);
    if (item.quantity > 100) {
      return '<li class="bulk">' + item.sku + ' (bulk)</li>';
    }
    return '<li>' + item.sku + '</li>';
  });
  if (rows.length === 0) {
    console.log('empty widget');
  }
  return '<section><h1>' + props.invoiceId + '</h1><ul>' + rows.join('') + '</ul></section>';
}

export function formatWidgetAmount(amount, currency = DEFAULT_CURRENCY) {
  if (!Number.isFinite(amount)) {
    return '0.00 ' + currency;
  }
  return amount.toFixed(2) + ' ' + currency;
}
`
  },
  {
    relPath: 'src/multi/component.tsx',
    signature: 'export function PricingCard',
    content: `import React from 'react';

export interface PricingCardProps {
  title: string;
  total: number;
  currency: string;
  items: Array<{ sku: string; quantity: number }>;
}

/**
 * Renders a pricing summary card for an invoice.
 */
export function PricingCard({ title, total, currency, items }: PricingCardProps) {
  // plain component comment
  if (total < 0) {
    console.log('negative total in pricing card');
    return <div className="error">Invalid total</div>;
  }
  const rows = items.map((item) => {
    if (item.quantity > 100) {
      console.log('bulk item ' + item.sku);
    }
    return <li key={item.sku}>{item.sku} x {item.quantity}</li>;
  });
  return (
    <section className="pricing-card">
      <h2>{title}</h2>
      <p>{currency} {total.toFixed(2)}</p>
      <ul>{rows}</ul>
    </section>
  );
}

export function PricingFooter({ title, total, currency }: Omit<PricingCardProps, 'items'>) {
  // footer comment
  if (!title) {
    return null;
  }
  return (
    <footer className="pricing-footer">
      <span>{title}</span>
      <strong>{currency} {total.toFixed(2)}</strong>
    </footer>
  );
}
`
  },
  {
    relPath: 'src/multi/component.jsx',
    signature: 'export function InvoiceSummaryCard',
    content: `import React from 'react';

export const invoiceCardStyles = { padding: 12, border: '1px solid #ddd' };

/**
 * Renders an invoice summary card in React.
 */
export function InvoiceSummaryCard({ invoiceId, total, rows, currency }) {
  // plain component comment
  if (!invoiceId) {
    console.warn('missing invoice id');
    return <div className="empty">No invoice selected</div>;
  }
  if (total < 0) {
    throw new Error('invoice total cannot be negative');
  }
  const renderedRows = (rows || []).map((row) => {
    console.log('rendering row ' + row.sku);
    if (row.quantity > 50) {
      return <li className="large">{row.sku} (large order)</li>;
    }
    return <li key={row.sku}>{row.sku} x {row.quantity}</li>;
  });
  return (
    <article style={invoiceCardStyles}>
      <header>{invoiceId}</header>
      <strong>{currency || 'USD'} {total.toFixed(2)}</strong>
      <ul>{renderedRows}</ul>
    </article>
  );
}

export function InvoiceBadge({ count, currency }) {
  const label = count === 1 ? '1 invoice' : count + ' invoices';
  if (count < 0) {
    throw new Error('negative invoice count');
  }
  return <span className="badge">{label} in {currency || 'USD'}</span>;
}
`
  }
];

const SAMPLE_UNICODE = `// Unicode edge-case fixture: 中文注释, café, naïve, 🚀
export const UNICODE_GREETING = '你好, мир, café 🚀';

export interface UnicodeRecord {
  id: string;
  label: string;
  locale: string;
  note?: string;
}

/**
 * Formats a record label while preserving unicode characters.
 */
export function formatUnicodeLabel(record: UnicodeRecord): string {
  // plain comment with emoji 🧾
  if (!record.id || !record.label) {
    console.warn('missing unicode record fields');
    return '未知';
  }
  if (record.label.length > 120) {
    console.log('long unicode label', record.id);
    return record.label.slice(0, 117) + '...';
  }
  return record.locale + ':' + record.label.trim();
}

export function listUnicodeLabels(records: UnicodeRecord[]): string[] {
  const labels: string[] = [];
  for (const record of records) {
    if (!record.id) {
      console.log('skipping record without id');
      continue;
    }
    const formatted = formatUnicodeLabel(record);
    labels.push(formatted);
    if (record.note) {
      console.log('note for ' + record.id + ': ' + record.note);
    }
  }
  if (labels.length === 0) {
    console.log('no unicode labels');
  }
  return labels;
}

export function summarizeUnicodeRecords(records: UnicodeRecord[]): string {
  const labels = listUnicodeLabels(records);
  return '记录数=' + records.length + ', labels=' + labels.length + ', 你好';
}
`;

const SAMPLE_DIFF = `export function diffSampleStart(value: number): number {
  let result = value;
  if (result < 0) {
    result = 0;
  }
  return result;
}

export function diffSampleMiddle(value: number): number {
  let result = value * 2;
  if (result > 100) {
    console.log('large value');
  }
  return result;
}

export function diffSampleEnd(value: number): number {
  return value + 1;
}
`;

function buildLargeSample(): string {
  const parts: string[] = [];
  for (let i = 0; i < 180; i++) {
    parts.push(`/**
 * Handles batch ${i} of invoice calculation records.
 */
export function processBatch${i}(items: number[], factor: number): number {
  // plain batch comment ${i}
  let total = 0;
  for (const item of items) {
    if (item > 0) {
      total += item * factor;
    } else {
      console.log('skip negative item in batch ${i}', item);
    }
  }
  return Math.round(total * 100) / 100;
}`);
  }
  return parts.join('\n\n');
}

const SAMPLE_LARGE = buildLargeSample();

interface CheckResult {
  name: string;
  passed: boolean;
  details: string;
}

const checks: CheckResult[] = [];

function check(name: string, passed: boolean, details = ''): void {
  checks.push({ name, passed, details });
  const mark = passed ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name}${details ? ` — ${details}` : ''}`);
}

interface ToolCallResult {
  text: string;
  isError: boolean;
  rejected: boolean;
  errorMessage: string;
  raw: any;
}

interface Session {
  client: Client;
  transport: StdioClientTransport;
  stderr: () => string;
}

async function callToolSafe(
  client: Client,
  name: string,
  args: Record<string, any> = {},
  timeout = 180_000
): Promise<ToolCallResult> {
  try {
    const raw = await client.callTool({ name, arguments: args }, undefined, { timeout });
    const content = ((raw as any).content || []) as Array<{ type: string; text?: string }>;
    const text = content
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text as string)
      .join('\n');
    return {
      text,
      isError: (raw as any).isError === true,
      rejected: false,
      errorMessage: (raw as any).isError === true ? text : '',
      raw,
    };
  } catch (err: any) {
    const message =
      err?.message ||
      (typeof err === 'string' ? err : JSON.stringify(err)) ||
      String(err);
    return {
      text: '',
      isError: true,
      rejected: true,
      errorMessage: message,
      raw: null,
    };
  }
}

function failed(res: ToolCallResult): boolean {
  return res.isError || res.rejected;
}

function errorText(res: ToolCallResult): string {
  return `${res.errorMessage}\n${res.text}`.trim();
}

function parseJson<T = any>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function parseReceiptFooter(text: string): {
  rawTokens: number;
  compressedTokens: number;
  savingsPct: number;
  included: number;
  omitted: number;
  markers: number;
  budgetUsed?: number;
  budgetLimit?: number;
} | null {
  const filesMatch = text.match(
    /Files:\s+(\d+)\s+included\s+\((\d+)\s+omitted\)\s+\|\s+Tokens:\s+([\d,]+)\s+→\s+([\d,]+)\s+\(([\d.]+)%\s+saved\)/
  );
  if (!filesMatch) return null;
  const markersMatch = text.match(/Reversible CCR Markers:\s+(\d+)\s+active/);
  const budgetMatch = text.match(/Budget Utilization:\s+(\d+)\/(\d+)\s+tokens/);
  return {
    included: Number(filesMatch[1]),
    omitted: Number(filesMatch[2]),
    rawTokens: Number(filesMatch[3].replace(/,/g, '')),
    compressedTokens: Number(filesMatch[4].replace(/,/g, '')),
    savingsPct: Number(filesMatch[5]),
    markers: markersMatch ? Number(markersMatch[1]) : 0,
    budgetUsed: budgetMatch ? Number(budgetMatch[1]) : undefined,
    budgetLimit: budgetMatch ? Number(budgetMatch[2]) : undefined,
  };
}

function extractMarkerHashes(text: string): string[] {
  return Array.from(text.matchAll(/\[shanaxon:retrieve hash=([a-f0-9]{8})\]/g)).map((m) => m[1]);
}

function extractRestoredBody(text: string): string {
  const split = text.indexOf('\n\n');
  return split >= 0 ? text.slice(split + 2) : text;
}

function getSafeEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']) {
    const val = process.env[key];
    if (val !== undefined) env[key] = val;
  }
  return env;
}

async function connectSession(workspaceRoot: string, extraEnv: Record<string, string> = {}): Promise<Session> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER_ENTRY],
    cwd: workspaceRoot,
    stderr: 'pipe',
    env: {
      ...getSafeEnv(),
      SHANAXON_ECONOMICS_ENABLED: 'true',
      ...extraEnv,
    },
  });
  let stderrBuf = '';
  transport.stderr?.on('data', (chunk: Buffer) => {
    stderrBuf += chunk.toString();
  });
  const client = new Client({ name: 'shanaxon-real-world-client', version: '1.0.0' }, { capabilities: {} });
  await client.connect(transport);
  return { client, transport, stderr: () => stderrBuf };
}

async function closeSession(session: Session | null): Promise<void> {
  if (!session) return;
  try {
    await session.transport.close();
  } catch {}
}

function runGit(args: string[], cwd: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] }).toString();
}

function runCli(args: string[], cwd: string): { status: number; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [SERVER_ENTRY, ...args], {
    cwd,
    env: {
      ...getSafeEnv(),
      SHANAXON_ECONOMICS_ENABLED: 'true',
    },
    encoding: 'utf-8',
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

async function createDirSymlink(target: string, linkPath: string): Promise<boolean> {
  try {
    if (process.platform === 'win32') {
      await fsp.symlink(target, linkPath, 'junction');
    } else {
      await fsp.symlink(target, linkPath, 'dir');
    }
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error(`Compiled MCP server not found at ${SERVER_ENTRY}. Run "npm run build" first.`);
  }

  const workspace = await fsp.mkdtemp(path.join(os.tmpdir(), 'shanaxon-realworld-'));
  const outsideDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'shanaxon-outside-'));
  const outsideFile = path.join(outsideDir, 'outside.ts');
  let session1: Session | null = null;
  let session2: Session | null = null;

  const write = async (relPath: string, content: string): Promise<string> => {
    const abs = path.join(workspace, relPath);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, content, 'utf-8');
    return abs;
  };

  const supportedFixturePaths: string[] = [];
  try {
    console.log(`Shanaxon real-world verification workspace: ${workspace}`);

    await write('.shanaxon.json', JSON.stringify({
      defaultTier: 'medium',
      activeModel: 'claude-3-5-haiku',
      pricingModel: 'claude-3-5-haiku',
      enableQualityGate: true,
      qualityGateMinRetention: 0.80,
      economics: {
        enabled: true,
        minimumSavingsPercent: 1.0,
        qualityFloor: 0.80,
      },
    }, null, 2));

    await write('.gitignore', [
      'node_modules/',
      'dist/',
      'ignored/',
      '*.ignored.ts',
      '.env',
      '',
    ].join('\n'));

    const fixtureFiles: Array<[string, string]> = [
      ['src/billing/tax.ts', SAMPLE_TAX],
      ['src/billing/calculator.ts', SAMPLE_CALCULATOR],
      ['src/billing/invoice.ts', SAMPLE_INVOICE],
      ['src/billing/report.ts', SAMPLE_REPORT],
      ['src/search/alpha_unrelated.ts', SAMPLE_ALPHA_UNRELATED],
      ['src/search/zeta_quantum.ts', SAMPLE_ZETA_QUANTUM],
      ['src/edge/unicode.ts', SAMPLE_UNICODE],
      ['src/edge/empty.ts', ''],
      ['src/edge/large.ts', SAMPLE_LARGE],
      ['src/edge/dense.py', 'VALUE = 1\ndef double(x):\n    return x * 2\n'],
      ['src/diffSample.ts', SAMPLE_DIFF],
      [
        'tools/report/compare_baselines.py',
        '"""Baseline comparison helpers."""\nimport json\nfrom statistics import mean\n\ndef compare(left, right):\n    return mean(left) - mean(right)\n',
      ],
      [
        'tools/tests/test_compare_baselines.py',
        'import sys\nfrom pathlib import Path\nsys.path.insert(0, str(Path(__file__).resolve().parents[1] / "report"))\nfrom compare_baselines import compare\n\ndef test_compare():\n    assert compare([1, 2], [0, 0]) == 1.5\n',
      ],
      ...MULTI_LANGUAGE_SAMPLES.map((sample) => [sample.relPath, sample.content] as [string, string]),
    ];

    for (const [relPath, content] of fixtureFiles) {
      await write(relPath, content);
      supportedFixturePaths.push(relPath);
    }

    // Ignored and sensitive files must never be indexed or returned.
    await write('src/ignored/generated.ts', 'export const IGNORED_MARKER = "IGNORED_FILE_LEAK_MARKER";\n');
    await write('.env', 'API_TOKEN=ENV_FILE_LEAK_MARKER\n');
    await write('src/config/credentials.ts', 'export const DB_PASSWORD = "CREDENTIAL_FILE_LEAK_MARKER";\n');
    await write('src/config/server.key', 'KEY_FILE_LEAK_MARKER\n');
    await write('src/config/secrets.json', '{"token":"SECRETS_JSON_LEAK_MARKER"}\n');

    // Outside-workspace secret for traversal and symlink escape checks.
    await fsp.writeFile(
      outsideFile,
      'export const OUTSIDE_SECRET = "OUTSIDE_SECRET_LEAK_MARKER";\n',
      'utf-8'
    );
    const relativeOutsidePath = path.relative(workspace, outsideFile);
    const slashOutsidePath = relativeOutsidePath.replace(/\\/g, '/');

    // Directory escape link (junction on Windows, symlink on POSIX).
    const symlinkPath = path.join(workspace, 'src', 'linked-outside');
    const symlinkCreated = await createDirSymlink(outsideDir, symlinkPath);

    // Initialize a real git repository fixture.
    runGit(['init', '-q'], workspace);
    runGit(['config', 'user.email', 'realworld-test@shanaxon.local'], workspace);
    runGit(['config', 'user.name', 'Shanaxon Real World Test'], workspace);
    runGit(['add', '-A'], workspace);
    runGit(['commit', '-q', '-m', 'initial fixture commit'], workspace);

    session1 = await connectSession(workspace);
    const client = session1.client;

    const hashExpectations = new Map<string, string>();
    const crossSessionHashes: string[] = [];
    const rememberHash = (hash: string, original: string, includeCrossSession = false): void => {
      if (!hash) return;
      hashExpectations.set(hash, original);
      if (includeCrossSession && !crossSessionHashes.includes(hash)) crossSessionHashes.push(hash);
    };

    // ---------------------------------------------------------------------
    // 1. Tool surface
    // ---------------------------------------------------------------------
    const toolList = await client.listTools();
    const toolNames = toolList.tools.map((t) => t.name).sort();
    const expectedTools = [
      'fetch_optimized_repository_map',
      'read_optimized_file',
      'get_file_diff_context',
      'reindex_workspace',
      'get_token_savings_report',
      'prune_chat_history',
      'retrieve_original',
      'compress_output',
      'stabilize_prompt',
      'get_terse_system_prompt',
      'compress_mcp_schemas',
      'get_blast_radius',
      'get_context_receipt',
      'analyze_task',
      'store_critical_memory',
      'recall_critical_memory',
      'list_critical_memory',
      'delete_critical_memory',
      'equalize_context',
      'detect_agent_failure',
      'run_benchmark',
      'get_optimization_receipt',
    ].sort();
    check(
      'tools/list exposes all 22 tools with schemas and descriptions',
      toolNames.length === 22 &&
        expectedTools.every((name) => toolNames.includes(name)) &&
        toolList.tools.every(
          (t) =>
            typeof t.description === 'string' &&
            t.description.length > 0 &&
            !!t.inputSchema &&
            (t.inputSchema as any).type === 'object'
        ),
      `count=${toolNames.length}`
    );

    const toolGuideText = toolList.tools
      .map((t) => `${t.name}\n${t.description || ''}\n${JSON.stringify(t.inputSchema)}`)
      .join('\n');
    const workflowGuidanceChecks: Array<[string, boolean]> = [
      [
        'localized workflow guidance',
        /localized bug fixes/i.test(toolGuideText) &&
          /localized changes/i.test(toolGuideText) &&
          /get_blast_radius[\s\S]*get_file_diff_context|For localized bug fixes, start with get_blast_radius/i.test(
            toolGuideText
          ),
      ],
      ['targeted read guidance', /targeted read/i.test(toolGuideText)],
      [
        'map reuse guidance',
        /Reuse returned maps/i.test(toolGuideText) && /omitted files/i.test(toolGuideText),
      ],
      [
        'safer medium default guidance',
        /default: medium/i.test(toolGuideText) &&
          /Default tier is medium/i.test(toolGuideText) &&
          /Use normal when editing/i.test(toolGuideText),
      ],
      [
        'honest estimate guidance',
        /local heuristic estimates/i.test(toolGuideText) &&
          /provider-billed usage/i.test(toolGuideText) &&
          /verified total conversation-token savings/i.test(toolGuideText),
      ],
      [
        'retrieval guidance',
        /complete original uncompressed source/i.test(toolGuideText) &&
          /in-memory hash lookup/i.test(toolGuideText),
      ],
    ];
    check(
      'tool descriptions guide targeted workflow, map reuse, safer defaults, and honest estimates',
      workflowGuidanceChecks.every(([, ok]) => ok),
      workflowGuidanceChecks.filter(([, ok]) => !ok).map(([name]) => name).join(', ')
    );

    // ---------------------------------------------------------------------
    // 2. Malformed / unknown requests remain clean and responsive
    // ---------------------------------------------------------------------
    const unknownTool = await callToolSafe(client, 'definitely_not_a_real_tool');
    check(
      'unknown tool is rejected cleanly',
      failed(unknownTool) && /unknown tool|method not found|not found/i.test(errorText(unknownTool)),
      errorText(unknownTool).slice(0, 160)
    );

    const missingReadArg = await callToolSafe(client, 'read_optimized_file', {});
    check(
      'missing read_optimized_file argument is rejected cleanly',
      failed(missingReadArg) && /filePath|missing|required|invalid/i.test(errorText(missingReadArg)),
      errorText(missingReadArg).slice(0, 160)
    );

    const missingMapArg = await callToolSafe(client, 'fetch_optimized_repository_map', {});
    check(
      'missing fetch_optimized_repository_map argument is rejected cleanly',
      failed(missingMapArg) && /directoryPath|missing|required|invalid/i.test(errorText(missingMapArg)),
      errorText(missingMapArg).slice(0, 160)
    );

    const missingMemoryStore = await callToolSafe(client, 'store_critical_memory', {});
    const memoryAfterBadStore = await callToolSafe(client, 'list_critical_memory');
    const memoryAfterBadStoreJson = parseJson<any[]>(memoryAfterBadStore.text);
    check(
      'malformed memory store does not pollute persistent memory',
      failed(missingMemoryStore) &&
        !failed(memoryAfterBadStore) &&
        Array.isArray(memoryAfterBadStoreJson) &&
        memoryAfterBadStoreJson.length === 0,
      `failure=${failed(missingMemoryStore)}, entries=${Array.isArray(memoryAfterBadStoreJson) ? memoryAfterBadStoreJson.length : 'invalid'}`
    );

    const invalidMemoryCategory = await callToolSafe(client, 'store_critical_memory', {
      category: 'not-a-category',
      title: 'Bad category',
      content: 'Should not be stored',
    });
    check(
      'invalid memory category is rejected',
      failed(invalidMemoryCategory),
      errorText(invalidMemoryCategory).slice(0, 160)
    );

    const invalidSchemaJson = await callToolSafe(client, 'compress_mcp_schemas', { schemas: '{not-json' });
    check(
      'compress_mcp_schemas rejects invalid JSON cleanly',
      failed(invalidSchemaJson) && /valid JSON/i.test(errorText(invalidSchemaJson)),
      errorText(invalidSchemaJson).slice(0, 160)
    );

    const malformedHistory = await callToolSafe(client, 'detect_agent_failure', {
      history: [
        { role: 'user' },
        { role: 'assistant', response: "Error: Cannot find module 'missing-package'" },
      ],
    });
    const malformedActions = parseJson<any[]>(malformedHistory.text);
    check(
      'detect_agent_failure tolerates malformed turn objects',
      !failed(malformedHistory) &&
        Array.isArray(malformedActions) &&
        malformedActions.some((a) => a.pattern === 'missing_dependency_hallucination'),
      failed(malformedHistory) ? errorText(malformedHistory).slice(0, 160) : `actions=${Array.isArray(malformedActions) ? malformedActions.length : 'invalid'}`
    );

    const responsiveAfterBadInputs = await callToolSafe(client, 'analyze_task', {
      prompt: 'Fix bug causing stack trace error in parser function',
    });
    check(
      'server remains responsive after malformed and unknown requests',
      !failed(responsiveAfterBadInputs) && !!parseJson(responsiveAfterBadInputs.text),
      failed(responsiveAfterBadInputs) ? errorText(responsiveAfterBadInputs).slice(0, 160) : ''
    );

    // ---------------------------------------------------------------------
    // 3. Security guardrails: sensitive files, traversal, symlink escape
    // ---------------------------------------------------------------------
    const sensitiveTargets = [
      { p: '.env', marker: 'ENV_FILE_LEAK_MARKER' },
      { p: 'src/config/credentials.ts', marker: 'CREDENTIAL_FILE_LEAK_MARKER' },
      { p: 'src/config/server.key', marker: 'KEY_FILE_LEAK_MARKER' },
    ];
    for (const target of sensitiveTargets) {
      const res = await callToolSafe(client, 'read_optimized_file', { filePath: target.p });
      check(
        `sensitive file read is blocked (${target.p})`,
        failed(res) && !res.text.includes(target.marker) && !errorText(res).includes(target.marker),
        errorText(res).slice(0, 140)
      );
    }

    const traversalRead = await callToolSafe(client, 'read_optimized_file', { filePath: outsideFile });
    check(
      'absolute outside-workspace read is blocked',
      failed(traversalRead) && !traversalRead.text.includes('OUTSIDE_SECRET_LEAK_MARKER'),
      errorText(traversalRead).slice(0, 140)
    );

    const relativeTraversalRead = await callToolSafe(client, 'read_optimized_file', { filePath: relativeOutsidePath });
    check(
      'relative parent traversal read is blocked',
      failed(relativeTraversalRead) && !relativeTraversalRead.text.includes('OUTSIDE_SECRET_LEAK_MARKER'),
      errorText(relativeTraversalRead).slice(0, 140)
    );

    const outsideMap = await callToolSafe(client, 'fetch_optimized_repository_map', { directoryPath: outsideDir });
    check(
      'repository map rejects an outside directory',
      failed(outsideMap) && !outsideMap.text.includes('OUTSIDE_SECRET_LEAK_MARKER'),
      errorText(outsideMap).slice(0, 140)
    );

    const parentMap = await callToolSafe(client, 'fetch_optimized_repository_map', { directoryPath: '..' });
    check(
      'repository map rejects parent traversal',
      failed(parentMap),
      errorText(parentMap).slice(0, 140)
    );

    if (symlinkCreated) {
      const symlinkTarget = path.join('src', 'linked-outside', 'outside.ts');
      const symlinkRead = await callToolSafe(client, 'read_optimized_file', { filePath: symlinkTarget });
      const symlinkMap = await callToolSafe(client, 'fetch_optimized_repository_map', { directoryPath: 'src/linked-outside' });
      const symlinkDiff = await callToolSafe(client, 'get_file_diff_context', { filePath: symlinkTarget });
      const symlinkBlast = await callToolSafe(client, 'get_blast_radius', { filePath: symlinkTarget });
      check(
        'symlink escape is blocked across read/map/diff/blast tools',
        failed(symlinkRead) &&
          !symlinkRead.text.includes('OUTSIDE_SECRET_LEAK_MARKER') &&
          failed(symlinkMap) &&
          failed(symlinkDiff) &&
          failed(symlinkBlast),
        `read=${failed(symlinkRead)}, map=${failed(symlinkMap)}, diff=${failed(symlinkDiff)}, blast=${failed(symlinkBlast)}`
      );
    } else {
      check(
        'symlink escape is blocked across read/map/diff/blast tools',
        false,
        'could not create directory symlink/junction in this environment'
      );
    }

    const outsideDiff = await callToolSafe(client, 'get_file_diff_context', { filePath: outsideFile });
    const outsideBlast = await callToolSafe(client, 'get_blast_radius', { filePath: outsideFile });
    check(
      'diff and blast-radius reject outside paths',
      failed(outsideDiff) && failed(outsideBlast) && !outsideDiff.text.includes('OUTSIDE_SECRET_LEAK_MARKER'),
      `diff=${failed(outsideDiff)}, blast=${failed(outsideBlast)}`
    );

    const absoluteInsideRead = await callToolSafe(client, 'read_optimized_file', {
      filePath: path.join(workspace, 'src/billing/tax.ts'),
      compressionTier: 'medium',
    });
    check(
      'absolute path inside the workspace is allowed',
      !failed(absoluteInsideRead) && absoluteInsideRead.text.includes('STANDARD_TAX_RATE'),
      failed(absoluteInsideRead) ? errorText(absoluteInsideRead).slice(0, 140) : ''
    );

    // ---------------------------------------------------------------------
    // 4. Multi-language compression + exact retrieve round trips
    // ---------------------------------------------------------------------
    for (const sample of MULTI_LANGUAGE_SAMPLES) {
      const res = await callToolSafe(client, 'read_optimized_file', {
        filePath: sample.relPath,
        compressionTier: 'medium',
      });
      const hashes = extractMarkerHashes(res.text);
      const receipt = parseReceiptFooter(res.text);
      const readOk =
        !failed(res) &&
        res.text.includes(sample.signature) &&
        hashes.length === 1 &&
        !!receipt &&
        receipt.markers === 1 &&
        receipt.rawTokens > receipt.compressedTokens &&
        receipt.compressedTokens > 0;
      check(
        `read_optimized_file compresses ${path.basename(sample.relPath)} with marker and savings`,
        readOk,
        failed(res)
          ? errorText(res).slice(0, 160)
          : receipt
            ? `tokens ${receipt.rawTokens}→${receipt.compressedTokens}, markers=${hashes.length}`
            : 'receipt footer missing'
      );
      if (hashes[0]) {
        rememberHash(hashes[0], sample.content, true);
        const restored = await callToolSafe(client, 'retrieve_original', { hash: hashes[0] });
        const body = extractRestoredBody(restored.text);
        check(
          `retrieve_original round-trips ${path.basename(sample.relPath)} byte-for-byte`,
          !failed(restored) && body === sample.content,
          failed(restored) ? errorText(restored).slice(0, 120) : `chars=${body.length}`
        );
      }
    }

    // Explicit tiers on TypeScript calculator
    const readNormal = await callToolSafe(client, 'read_optimized_file', {
      filePath: 'src/billing/calculator.ts',
      compressionTier: 'normal',
    });
    check(
      'normal tier preserves safety comments and omits retrieve marker',
      !failed(readNormal) &&
        readNormal.text.includes('DO NOT REMOVE validation') &&
        readNormal.text.includes('export function calculateOrderTotal') &&
        extractMarkerHashes(readNormal.text).length === 0,
      failed(readNormal) ? errorText(readNormal).slice(0, 140) : ''
    );

    const denseRead = await callToolSafe(client, 'read_optimized_file', {
      filePath: 'src/edge/dense.py',
      compressionTier: 'normal',
    });
    check(
      'read_optimized_file explains expected zero savings for dense files in normal tier',
      !failed(denseRead) &&
        denseRead.text.includes('produced no token savings') &&
        denseRead.text.includes('compressionTier "medium"') &&
        denseRead.text.includes('VALUE = 1'),
      failed(denseRead) ? errorText(denseRead).slice(0, 160) : ''
    );

    const readMedium = await callToolSafe(client, 'read_optimized_file', {
      filePath: 'src/billing/calculator.ts',
      compressionTier: 'medium',
    });
    const mediumHashes = extractMarkerHashes(readMedium.text);
    const mediumReceipt = parseReceiptFooter(readMedium.text);
    check(
      'medium tier preserves exported API and emits a reversible marker',
      !failed(readMedium) &&
        readMedium.text.includes('export function calculateOrderTotal') &&
        readMedium.text.includes('export interface LineItem') &&
        mediumHashes.length === 1 &&
        !!mediumReceipt &&
        mediumReceipt.rawTokens > mediumReceipt.compressedTokens,
      failed(readMedium)
        ? errorText(readMedium).slice(0, 160)
        : mediumReceipt
          ? `tokens ${mediumReceipt.rawTokens}→${mediumReceipt.compressedTokens}, markers=${mediumHashes.length}`
          : 'receipt footer missing'
    );
    if (mediumHashes[0]) {
      rememberHash(mediumHashes[0], SAMPLE_CALCULATOR, true);
      const restored = await callToolSafe(client, 'retrieve_original', { hash: mediumHashes[0] });
      check(
        'calculator retrieve_original returns byte-identical source',
        !failed(restored) && extractRestoredBody(restored.text) === SAMPLE_CALCULATOR,
        ''
      );
    }

    const readAggressive = await callToolSafe(client, 'read_optimized_file', {
      filePath: 'src/billing/calculator.ts',
      compressionTier: 'aggressive',
    });
    const aggressiveHashes = extractMarkerHashes(readAggressive.text);
    check(
      'aggressive tier returns valid compressed content and reversible marker',
      !failed(readAggressive) &&
        readAggressive.text.includes('calculateOrderTotal') &&
        aggressiveHashes.length === 1,
      failed(readAggressive) ? errorText(readAggressive).slice(0, 160) : `markers=${aggressiveHashes.length}`
    );
    if (aggressiveHashes[0]) {
      rememberHash(aggressiveHashes[0], SAMPLE_CALCULATOR);
      const restored = await callToolSafe(client, 'retrieve_original', { hash: aggressiveHashes[0] });
      check(
        'aggressive tier output round-trips through retrieve_original',
        !failed(restored) && extractRestoredBody(restored.text) === SAMPLE_CALCULATOR,
        ''
      );
    }

    // Unicode and empty-file edge cases
    const readUnicode = await callToolSafe(client, 'read_optimized_file', {
      filePath: 'src/edge/unicode.ts',
      compressionTier: 'medium',
    });
    const unicodeHashes = extractMarkerHashes(readUnicode.text);
    check(
      'unicode file compresses, preserves unicode, and emits a marker',
      !failed(readUnicode) &&
        readUnicode.text.includes('你好') &&
        unicodeHashes.length === 1 &&
        parseReceiptFooter(readUnicode.text) !== null,
      failed(readUnicode) ? errorText(readUnicode).slice(0, 160) : `markers=${unicodeHashes.length}`
    );
    if (unicodeHashes[0]) {
      rememberHash(unicodeHashes[0], SAMPLE_UNICODE, true);
      const restored = await callToolSafe(client, 'retrieve_original', { hash: unicodeHashes[0] });
      check(
        'unicode retrieve_original round-trips exact UTF-8 content',
        !failed(restored) && extractRestoredBody(restored.text) === SAMPLE_UNICODE,
        ''
      );
    }

    const readEmpty = await callToolSafe(client, 'read_optimized_file', {
      filePath: 'src/edge/empty.ts',
      compressionTier: 'medium',
    });
    check(
      'empty file is handled without crashing',
      !failed(readEmpty) && readEmpty.text.length >= 0,
      failed(readEmpty) ? errorText(readEmpty).slice(0, 160) : 'accepted empty input'
    );

    const readLarge = await callToolSafe(client, 'read_optimized_file', {
      filePath: 'src/edge/large.ts',
      compressionTier: 'aggressive',
    });
    const largeHashes = extractMarkerHashes(readLarge.text);
    const largeReceipt = parseReceiptFooter(readLarge.text);
    check(
      'large file aggressive compression achieves strong savings with marker',
      !failed(readLarge) &&
        largeHashes.length === 1 &&
        !!largeReceipt &&
        largeReceipt.rawTokens > largeReceipt.compressedTokens * 2 &&
        largeReceipt.compressedTokens > 0,
      failed(readLarge)
        ? errorText(readLarge).slice(0, 160)
        : largeReceipt
          ? `tokens ${largeReceipt.rawTokens}→${largeReceipt.compressedTokens}`
          : 'receipt footer missing'
    );
    if (largeHashes[0]) {
      rememberHash(largeHashes[0], SAMPLE_LARGE, true);
      const restoredLarge = await callToolSafe(client, 'retrieve_original', { hash: largeHashes[0] });
      check(
        'large file retrieve_original round-trips exact content',
        !failed(restoredLarge) && extractRestoredBody(restoredLarge.text) === SAMPLE_LARGE,
        failed(restoredLarge) ? errorText(restoredLarge).slice(0, 140) : `chars=${SAMPLE_LARGE.length}`
      );
    }

    // ---------------------------------------------------------------------
    // 5. Hard response budgets for read_optimized_file
    // ---------------------------------------------------------------------
    for (const budget of [4, 16, 64, 128, 400]) {
      const res = await callToolSafe(client, 'read_optimized_file', {
        filePath: 'src/billing/calculator.ts',
        compressionTier: 'normal',
        maxTokenBudget: budget,
      });
      const tokens = Tokenizer.countTokens(res.text);
      check(
        `read_optimized_file hard budget is respected at ${budget} tokens`,
        !failed(res) && tokens <= budget && res.text.length > 0,
        failed(res) ? errorText(res).slice(0, 140) : `response=${tokens}/${budget}`
      );
    }

    const fractionalBudgetRes = await callToolSafe(client, 'read_optimized_file', {
      filePath: 'src/billing/calculator.ts',
      compressionTier: 'normal',
      maxTokenBudget: 400.9,
    });
    const fractionalTokens = Tokenizer.countTokens(fractionalBudgetRes.text);
    check(
      'fractional maxTokenBudget is floored and enforced',
      !failed(fractionalBudgetRes) && fractionalTokens <= 400,
      failed(fractionalBudgetRes) ? errorText(fractionalBudgetRes).slice(0, 140) : `response=${fractionalTokens}/400`
    );

    for (const badBudget of [0, -10, 3, 2.5, 'abc']) {
      const res = await callToolSafe(client, 'read_optimized_file', {
        filePath: 'src/billing/calculator.ts',
        maxTokenBudget: badBudget,
      });
      check(
        `read_optimized_file rejects invalid budget ${JSON.stringify(badBudget)}`,
        failed(res) && /maxTokenBudget/i.test(errorText(res)),
        errorText(res).slice(0, 140)
      );
    }

    const largeBudgetRes = await callToolSafe(client, 'read_optimized_file', {
      filePath: 'src/edge/large.ts',
      compressionTier: 'aggressive',
      maxTokenBudget: 500,
    });
    const largeBudgetTokens = Tokenizer.countTokens(largeBudgetRes.text);
    check(
      'large file fits a tight 500-token response budget',
      !failed(largeBudgetRes) && largeBudgetTokens <= 500 && largeBudgetTokens > 0,
      failed(largeBudgetRes) ? errorText(largeBudgetRes).slice(0, 140) : `response=${largeBudgetTokens}/500`
    );

    // ---------------------------------------------------------------------
    // 6. Repository map: receipts, exclusions, fuzzy search fallback, budgets
    // ---------------------------------------------------------------------
    const billingMap = await callToolSafe(client, 'fetch_optimized_repository_map', {
      directoryPath: 'src/billing',
      level: 'medium',
    });
    const billingReceipt = parseReceiptFooter(billingMap.text);
    const billingHashes = extractMarkerHashes(billingMap.text);
    check(
      'repository map includes compressed billing files, markers, and receipt',
      !failed(billingMap) &&
        ['tax.ts', 'calculator.ts', 'invoice.ts', 'report.ts'].every((name) => billingMap.text.includes(name)) &&
        !!billingReceipt &&
        billingReceipt.included === 4 &&
        billingReceipt.omitted === 0 &&
        billingReceipt.rawTokens > billingReceipt.compressedTokens &&
        billingReceipt.markers === billingHashes.length,
      failed(billingMap)
        ? errorText(billingMap).slice(0, 160)
        : billingReceipt
          ? `files=${billingReceipt.included}, tokens=${billingReceipt.rawTokens}→${billingReceipt.compressedTokens}, markers=${billingHashes.length}`
          : 'receipt footer missing'
    );

    if (billingHashes.length > 0) {
      const billingOriginals = new Map<string, string>([
        ['tax.ts', SAMPLE_TAX],
        ['calculator.ts', SAMPLE_CALCULATOR],
        ['invoice.ts', SAMPLE_INVOICE],
        ['report.ts', SAMPLE_REPORT],
      ]);
      let mapRoundTrips = true;
      const mapRoundTripDetails: string[] = [];
      for (const hash of billingHashes) {
        const restored = await callToolSafe(client, 'retrieve_original', { hash });
        const body = extractRestoredBody(restored.text);
        const matched = Array.from(billingOriginals.values()).some((orig) => orig === body);
        if (failed(restored) || !matched) {
          mapRoundTrips = false;
          mapRoundTripDetails.push(
            `${hash}: failed=${failed(restored)}, restoredLen=${body.length}, head=${JSON.stringify(
              restored.text.slice(0, 90)
            )}`
          );
        } else rememberHash(hash, body, true);
      }
      check(
        'every billing map marker round-trips to an exact original file',
        mapRoundTrips,
        `markers=${billingHashes.length}${mapRoundTripDetails.length ? ` | ${mapRoundTripDetails.join(' ; ')}` : ''}`
      );
    }

    const mapOptReceiptRes = await callToolSafe(client, 'get_optimization_receipt');
    const mapOptReceipt = parseJson<any>(mapOptReceiptRes.text);
    check(
      'get_optimization_receipt reflects the latest repository-map run',
      !failed(mapOptReceiptRes) &&
        !!mapOptReceipt &&
        mapOptReceipt.itemsIncluded + mapOptReceipt.itemsSummarized + mapOptReceipt.itemsOmitted === 4 &&
        mapOptReceipt.originalTokenEstimate > 0,
      mapOptReceipt
        ? `items=${mapOptReceipt.itemsIncluded}/${mapOptReceipt.itemsSummarized}/${mapOptReceipt.itemsOmitted}, savings=${mapOptReceipt.savingsPct}%`
        : mapOptReceiptRes.text.slice(0, 160)
    );

    const workspaceMap = await callToolSafe(client, 'fetch_optimized_repository_map', {
      directoryPath: '.',
      level: 'medium',
    });
    const workspaceRelativeChecks: Array<[string, boolean]> = [
      ['calculator.ts', workspaceMap.text.includes('src/billing/calculator.ts')],
      ['service.py', workspaceMap.text.includes('src/multi/service.py')],
      ['zeta_quantum.ts', workspaceMap.text.includes('src/search/zeta_quantum.ts')],
      ['IGNORED_FILE_LEAK_MARKER', !workspaceMap.text.includes('IGNORED_FILE_LEAK_MARKER')],
      ['CREDENTIAL_FILE_LEAK_MARKER', !workspaceMap.text.includes('CREDENTIAL_FILE_LEAK_MARKER')],
      ['KEY_FILE_LEAK_MARKER', !workspaceMap.text.includes('KEY_FILE_LEAK_MARKER')],
      ['SECRETS_JSON_LEAK_MARKER', !workspaceMap.text.includes('SECRETS_JSON_LEAK_MARKER')],
      ['ENV_FILE_LEAK_MARKER', !workspaceMap.text.includes('ENV_FILE_LEAK_MARKER')],
      ['OUTSIDE_SECRET_LEAK_MARKER', !workspaceMap.text.includes('OUTSIDE_SECRET_LEAK_MARKER')],
      ['src/ignored/generated.ts', !workspaceMap.text.includes('src/ignored/generated.ts')],
      ['src/config/credentials.ts', !workspaceMap.text.includes('src/config/credentials.ts')],
      ['absolute workspace path', !workspaceMap.text.includes(workspace)],
    ];
    check(
      'workspace map respects gitignore, excludes sensitive/outside files, and uses relative paths',
      !failed(workspaceMap) && workspaceRelativeChecks.every(([, ok]) => ok),
      failed(workspaceMap)
        ? errorText(workspaceMap).slice(0, 160)
        : workspaceRelativeChecks.filter(([, ok]) => !ok).map(([name]) => name).join(', ')
    );

    const semanticMap = await callToolSafe(client, 'fetch_optimized_repository_map', {
      directoryPath: 'src/search',
      level: 'medium',
      semanticQuery: 'quantum flux',
    });
    const quantumIndex = semanticMap.text.indexOf('zeta_quantum.ts');
    const alphaIndex = semanticMap.text.indexOf('alpha_unrelated.ts');
    check(
      'semanticQuery falls back to BM25 ranking without optional embedding model',
      !failed(semanticMap) &&
        semanticMap.text.includes('Semantic Filter: "quantum flux"') &&
        quantumIndex >= 0 &&
        alphaIndex > quantumIndex,
      failed(semanticMap)
        ? errorText(semanticMap).slice(0, 160)
        : `zetaIndex=${quantumIndex}, alphaIndex=${alphaIndex}`
    );

    for (const budget of [4, 64, 200, 500]) {
      const res = await callToolSafe(client, 'fetch_optimized_repository_map', {
        directoryPath: 'src/billing',
        level: 'medium',
        maxTokenBudget: budget,
      });
      const tokens = Tokenizer.countTokens(res.text);
      const receipt = parseReceiptFooter(res.text);
      const markerCount = extractMarkerHashes(res.text).length;
      const compressedBlocks = (res.text.match(/\(Allocated Tier: (?:medium|aggressive)\)/g) || []).length;
      // The map header itself costs ~44 tokens, so a 4-token ceiling can only
      // return the minimal valid fallback. From 64 tokens up the header must
      // survive alongside the omitted summary.
      const headerRequired = budget >= 64;
      check(
        `repository map hard budget is respected at ${budget} tokens`,
        !failed(res) &&
          tokens <= budget &&
          res.text.length > 0 &&
          (!headerRequired || res.text.includes(`Max Token Budget: ${budget}`)) &&
          markerCount === compressedBlocks &&
          (!receipt ||
            (receipt.budgetLimit === budget &&
              receipt.budgetUsed === tokens &&
              receipt.compressedTokens <= budget)),
        failed(res)
          ? errorText(res).slice(0, 140)
          : `response=${tokens}/${budget}, markers=${markerCount}/${compressedBlocks}, footer=${!!receipt}`
      );
    }

    const omissionHintMap = await callToolSafe(client, 'fetch_optimized_repository_map', {
      directoryPath: '.',
      level: 'medium',
      maxTokenBudget: 140,
    });
    const omissionHintReceipt = parseReceiptFooter(omissionHintMap.text);
    check(
      'budget-limited repository map emits actionable omission hint within hard budget',
      !failed(omissionHintMap) &&
        Tokenizer.countTokens(omissionHintMap.text) <= 140 &&
        /narrow directoryPath or raise maxTokenBudget/i.test(omissionHintMap.text) &&
        /file\(s\) omitted/i.test(omissionHintMap.text) &&
        (!omissionHintReceipt || omissionHintReceipt.omitted > 0),
      failed(omissionHintMap)
        ? errorText(omissionHintMap).slice(0, 140)
        : `tokens=${Tokenizer.countTokens(omissionHintMap.text)}/140, hint=${/narrow directoryPath or raise maxTokenBudget/i.test(omissionHintMap.text)}`
    );

    const invalidMapBudget = await callToolSafe(client, 'fetch_optimized_repository_map', {
      directoryPath: 'src/billing',
      maxTokenBudget: 0,
    });
    check(
      'repository map rejects invalid maxTokenBudget',
      failed(invalidMapBudget) && /maxTokenBudget/i.test(errorText(invalidMapBudget)),
      errorText(invalidMapBudget).slice(0, 140)
    );

    const promptMap = await callToolSafe(client, 'fetch_optimized_repository_map', {
      directoryPath: 'src/billing',
      level: 'medium',
      activePrompt: 'Debug calculateTax rounding issue in src/billing/tax.ts',
      maxTokenBudget: 600,
    });
    check(
      'repository map accepts activePrompt and stays within budget',
      !failed(promptMap) &&
        Tokenizer.countTokens(promptMap.text) <= 600 &&
        promptMap.text.includes('calculator.ts'),
      failed(promptMap) ? errorText(promptMap).slice(0, 140) : `tokens=${Tokenizer.countTokens(promptMap.text)}`
    );

    // ---------------------------------------------------------------------
    // 7. Git diff context
    // ---------------------------------------------------------------------
    await fsp.appendFile(
      path.join(workspace, 'src/diffSample.ts'),
      "\nexport const DIFF_UNSTAGED_MARKER = 'unstaged-change';\n",
      'utf-8'
    );
    const unstagedDiff = await callToolSafe(client, 'get_file_diff_context', {
      filePath: 'src/diffSample.ts',
      contextLines: 2,
    });
    check(
      'get_file_diff_context returns unstaged diff hunks with context',
      !failed(unstagedDiff) &&
        unstagedDiff.text.includes('DIFF_UNSTAGED_MARKER') &&
        /^diff --git /m.test(unstagedDiff.text) &&
        unstagedDiff.text.includes('@@'),
      failed(unstagedDiff) ? errorText(unstagedDiff).slice(0, 160) : `chars=${unstagedDiff.text.length}`
    );

    runGit(['add', 'src/diffSample.ts'], workspace);
    const stagedDiff = await callToolSafe(client, 'get_file_diff_context', {
      filePath: 'src/diffSample.ts',
      contextLines: 2,
    });
    check(
      'get_file_diff_context includes staged uncommitted changes',
      !failed(stagedDiff) &&
        stagedDiff.text.includes('DIFF_UNSTAGED_MARKER') &&
        /^diff --git /m.test(stagedDiff.text),
      failed(stagedDiff) ? errorText(stagedDiff).slice(0, 160) : stagedDiff.text.slice(0, 100)
    );

    const cleanDiff = await callToolSafe(client, 'get_file_diff_context', {
      filePath: 'src/billing/tax.ts',
      contextLines: 2,
    });
    check(
      'get_file_diff_context reports clean files without crashing',
      !failed(cleanDiff) && /No uncommitted changes detected/i.test(cleanDiff.text),
      cleanDiff.text.slice(0, 120)
    );

    // ---------------------------------------------------------------------
    // 8. Reindex, token report, prompt/output/schema utilities
    // ---------------------------------------------------------------------
    const reindexRes = await callToolSafe(client, 'reindex_workspace');
    const countMatch = reindexRes.text.match(/Pre-indexed\s+(\d+)\s+source files/i);
    check(
      'reindex_workspace indexes exact supported, non-ignored, non-sensitive files',
      !failed(reindexRes) &&
        !!countMatch &&
        Number(countMatch[1]) === supportedFixturePaths.length,
      failed(reindexRes)
        ? errorText(reindexRes).slice(0, 140)
        : `count=${countMatch ? countMatch[1] : 'missing'}, expected=${supportedFixturePaths.length}`
    );
    let cacheDiskOk = false;
    try {
      const cached = JSON.parse(await fsp.readFile(path.join(workspace, '.shanaxon/cache.json'), 'utf-8'));
      cacheDiskOk =
        cached &&
        typeof cached === 'object' &&
        Object.keys(cached).some((k) => k.includes('calculator.ts'));
    } catch {}
    check('reindex_workspace persists the AST cache to disk', cacheDiskOk, '');

    const savingsReport = await callToolSafe(client, 'get_token_savings_report');
    let ledgerRecords: any[] = [];
    try {
      ledgerRecords = JSON.parse(await fsp.readFile(path.join(workspace, 'telemetry_ledger.json'), 'utf-8'));
    } catch {}
    const reportedCountMatch = savingsReport.text.match(/Total Intercepted Commands\s*:\s*(\d+)/);
    check(
      'get_token_savings_report reads awaited telemetry immediately after reads and labels estimates honestly',
      !failed(savingsReport) &&
        !/NO RECORDS FOUND/i.test(savingsReport.text) &&
        !!reportedCountMatch &&
        Number(reportedCountMatch[1]) === ledgerRecords.length &&
        ledgerRecords.length >= 12 &&
        /local heuristic estimates/i.test(savingsReport.text) &&
        /not provider-billed usage/i.test(savingsReport.text),
      failed(savingsReport)
        ? errorText(savingsReport).slice(0, 140)
        : `reported=${reportedCountMatch ? reportedCountMatch[1] : 'missing'}, ledger=${ledgerRecords.length}`
    );
    const recentMatch = savingsReport.text.match(/Recent Operations \(latest (\d+) of (\d+)\):\n([\s\S]*?)\n=====/);
    const recentRowLines = recentMatch ? recentMatch[3].split('\n').filter((line) => line.trim().length > 0) : [];
    check(
      'get_token_savings_report lists a recent per-operation breakdown with tier, tokens, savings, and latency',
      !!recentMatch &&
        Number(recentMatch[1]) <= 10 &&
        Number(recentMatch[1]) > 0 &&
        Number(recentMatch[2]) === ledgerRecords.length &&
        recentRowLines.length === Number(recentMatch[1]) &&
        recentRowLines.every((line) =>
          /(?:normal|medium|aggressive) \| [\d,]+→[\d,]+ tokens \| [\d.-]+% saved \| -?[\d,]+ saved \| \d+ms/.test(line)
        ),
      recentMatch ? `recent=${recentMatch[1]}/${recentMatch[2]}` : 'recent section missing'
    );

    // compress_output: JSON, log, terminal, stack trace
    const jsonPayload = JSON.stringify({
      status: 504,
      error: 'E_UPSTREAM_TIMEOUT',
      message: 'x'.repeat(400),
      items: Array.from({ length: 10 }, (_, i) => ({ id: i, nested: { a: 1, b: 2 }, value: 'v'.repeat(50) })),
    });
    const crushedJson = await callToolSafe(client, 'compress_output', { content: jsonPayload });
    const jsonBodyText = crushedJson.text.split('\n\n').slice(1).join('\n\n');
    const parsedCrushedJson = parseJson<any>(jsonBodyText);
    check(
      'compress_output crushes JSON while preserving critical fields',
      !failed(crushedJson) &&
        crushedJson.text.includes('Detected: JSON') &&
        !!parsedCrushedJson &&
        parsedCrushedJson.error === 'E_UPSTREAM_TIMEOUT' &&
        parsedCrushedJson.status === 504 &&
        crushedJson.text.includes('additional items collapsed') &&
        /(\d+) → (\d+) tokens/.test(crushedJson.text),
      failed(crushedJson) ? errorText(crushedJson).slice(0, 160) : crushedJson.text.slice(0, 160)
    );

    const logPayload = [
      '\x1b[32mINFO server started\x1b[0m',
      'INFO request received',
      'INFO request received',
      'INFO request received',
      'INFO request received',
      'ERROR payment gateway failed ORDER-42',
      'WARN retrying payment gateway',
      'FATAL shutdown requested',
    ].join('\n');
    const crushedLog = await callToolSafe(client, 'compress_output', { content: logPayload });
    check(
      'compress_output deduplicates logs and preserves ERROR/FATAL lines',
      !failed(crushedLog) &&
        crushedLog.text.includes('Detected: LOG') &&
        crushedLog.text.includes('Repeated 3 times') &&
        crushedLog.text.includes('ERROR payment gateway failed ORDER-42') &&
        crushedLog.text.includes('FATAL shutdown requested') &&
        !crushedLog.text.includes('\x1b['),
      failed(crushedLog) ? errorText(crushedLog).slice(0, 160) : ''
    );

    const terminalPayload = [
      'vite v5.0.0 building for production',
      '[12:00:01] transforming module one',
      '[12:00:02] transforming module two',
      '[12:00:03] transforming module three',
      'npm ERR! code ERR_BUILD_FAILED',
      'built in 2.31s',
    ].join('\n');
    const crushedTerminal = await callToolSafe(client, 'compress_output', { content: terminalPayload });
    check(
      'compress_output collapses terminal build dumps while keeping errors',
      !failed(crushedTerminal) &&
        crushedTerminal.text.includes('Detected: TERMINAL') &&
        crushedTerminal.text.includes('npm ERR! code ERR_BUILD_FAILED') &&
        crushedTerminal.text.includes('collapsed'),
      failed(crushedTerminal) ? errorText(crushedTerminal).slice(0, 160) : ''
    );

    const stackPayload = [
      'Error: payment failed',
      ...Array.from({ length: 12 }, (_, i) => `    at frame${i} (/app/src/file${i}.ts:${i + 1}:1)`),
    ].join('\n');
    const crushedStack = await callToolSafe(client, 'compress_output', { content: stackPayload });
    check(
      'compress_output collapses long stack traces',
      !failed(crushedStack) &&
        crushedStack.text.includes('Detected: STACKTRACE') &&
        crushedStack.text.includes('Error: payment failed') &&
        crushedStack.text.includes('internal stack frames collapsed'),
      failed(crushedStack) ? errorText(crushedStack).slice(0, 160) : ''
    );

    // stabilize_prompt
    const promptA = 'Analyze deployment 2026-12-20T12:34:56Z request 465c4a12-27fc-4bab-821d-4b8bbd3f2f79 hash ' +
      'a'.repeat(64) + ' PID: 14968 for billing service.';
    const promptB = promptA.replace('2026-12-20T12:34:56Z', '2027-01-02T01:02:03Z');
    const stabilizedA = await callToolSafe(client, 'stabilize_prompt', { prompt: promptA });
    const stabilizedB = await callToolSafe(client, 'stabilize_prompt', { prompt: promptB });
    const extractStablePrefix = (text: string): string => {
      const start = text.indexOf('--- STABLE PREFIX (KV-Cacheable) ---\n');
      const end = text.indexOf('\n\n--- DYNAMIC VARIABLE SUFFIX ---');
      if (start < 0 || end < 0) return '';
      return text.slice(start + '--- STABLE PREFIX (KV-Cacheable) ---\n'.length, end);
    };
    const prefixA = extractStablePrefix(stabilizedA.text);
    const prefixB = extractStablePrefix(stabilizedB.text);
    check(
      'stabilize_prompt relocates volatile values into a stable prefix plus suffix',
      !failed(stabilizedA) &&
        !failed(stabilizedB) &&
        stabilizedA.text.includes('Relocated 4 volatile variables') &&
        prefixA.includes('{{DYN_TIMESTAMP_1}}') &&
        prefixA.includes('{{DYN_UUID_2}}') &&
        prefixA.includes('{{DYN_HASH_3}}') &&
        prefixA.includes('{{DYN_ENV_4}}') &&
        !prefixA.includes('2026-12-20T12:34:56Z') &&
        !prefixA.includes('465c4a12-27fc-4bab-821d-4b8bbd3f2f79') &&
        stabilizedA.text.includes('--- DYNAMIC VARIABLE SUFFIX ---') &&
        stabilizedA.text.includes('2026-12-20T12:34:56Z') &&
        prefixA === prefixB,
      failed(stabilizedA)
        ? errorText(stabilizedA).slice(0, 160)
        : `prefixEqual=${prefixA === prefixB}, countMatch=${/Relocated 4/.test(stabilizedA.text)}`
    );

    // get_terse_system_prompt
    const terseResults = await Promise.all(
      (['minimal', 'compact', 'standard'] as const).map((level) =>
        callToolSafe(client, 'get_terse_system_prompt', { level })
      )
    );
    check(
      'get_terse_system_prompt supports minimal, compact, and standard levels',
      terseResults.every((r, i) => {
        const expected = ['MINIMAL', 'COMPACT', 'STANDARD'][i];
        return !failed(r) && r.text.includes(expected) && r.text.includes('SYSTEM DIRECTIVE');
      }),
      terseResults.map((r) => r.text.split('\n')[0]).join(' | ')
    );

    // compress_mcp_schemas on actual advertised schemas
    const schemaRes = await callToolSafe(client, 'compress_mcp_schemas', {
      schemas: JSON.stringify(toolList.tools),
    });
    const schemaBodyText = schemaRes.text.split('\n\n').slice(1).join('\n\n');
    const compressedSchemas = parseJson<any[]>(schemaBodyText);
    const schemaHeader = schemaRes.text.match(/\[SchemaCompressor\]\s+(\d+)\s+tools compressed\s+\|\s+(\d+)\s+→\s+(\d+)\s+tokens/);
    check(
      'compress_mcp_schemas compresses all 22 real tool schemas',
      !failed(schemaRes) &&
        !!schemaHeader &&
        Number(schemaHeader[1]) === 22 &&
        Number(schemaHeader[2]) > Number(schemaHeader[3]) &&
        Array.isArray(compressedSchemas) &&
        compressedSchemas.length === 22 &&
        compressedSchemas.every((s) => typeof s.name === 'string' && s.inputSchema) &&
        compressedSchemas.every((s) => !s.description || s.description.length <= 83),
      failed(schemaRes)
        ? errorText(schemaRes).slice(0, 160)
        : schemaHeader
          ? `tools=${schemaHeader[1]}, tokens=${schemaHeader[2]}→${schemaHeader[3]}`
          : 'header missing'
    );

    // prune_chat_history
    const oldStack = 'Error: old failure\n' +
      Array.from({ length: 8 }, (_, i) => `    at oldFrame${i} (old${i}.ts:${i + 1}:1)`).join('\n');
    const oldTerminalDump = 'npm ERR! build failed\nnode:internal/modules/cjs/loader:1000\n' +
      'x'.repeat(400) + '\nCategoryInfo : NativeCommandError\nFullyQualifiedErrorId : BuildFailure';
    const messages = [
      { role: 'system', content: 'SYSTEM RULES MUST STAY' },
      { role: 'user', content: oldStack },
      { role: 'assistant', content: oldTerminalDump },
      { role: 'user', content: 'old filler turn 2' },
      { role: 'assistant', content: 'old filler reply 2' },
      { role: 'user', content: 'recent user turn A RECENT_KEEP_A' },
      { role: 'assistant', content: 'recent assistant turn A RECENT_KEEP_B' },
      { role: 'user', content: 'recent user turn B RECENT_KEEP_C' },
      { role: 'assistant', content: 'recent assistant turn B RECENT_KEEP_D' },
    ];
    const prunedRes = await callToolSafe(client, 'prune_chat_history', { messages, maxTurns: 2 });
    const pruned = parseJson<any[]>(prunedRes.text);
    check(
      'prune_chat_history keeps recent turns and collapses old noisy context',
      !failed(prunedRes) &&
        Array.isArray(pruned) &&
        pruned.some((m) => m.content === 'SYSTEM RULES MUST STAY') &&
        pruned.some((m) => String(m.content).includes('[Stack trace collapsed]')) &&
        pruned.some((m) => String(m.content).includes('Long terminal build/debug dump removed')) &&
        ['RECENT_KEEP_A', 'RECENT_KEEP_B', 'RECENT_KEEP_C', 'RECENT_KEEP_D'].every((marker) =>
          pruned.some((m) => String(m.content).includes(marker))
        ),
      failed(prunedRes)
        ? errorText(prunedRes).slice(0, 160)
        : `messages=${Array.isArray(pruned) ? pruned.length : 'invalid'}/${messages.length}`
    );

    // ---------------------------------------------------------------------
    // 9. Dependency blast radius
    // ---------------------------------------------------------------------
    const blastRes = await callToolSafe(client, 'get_blast_radius', {
      filePath: 'src/billing/calculator.ts',
      maxHops: 3,
    });
    const totalAffectedMatch = blastRes.text.match(/Total Affected Files\s*:\s*(\d+)/);
    const riskMatch = blastRes.text.match(/Blast Radius Risk\s*:\s*(\w+)/);
    const [forwardSection, reverseSection = ''] = blastRes.text.split('REVERSE DEPENDENCIES');
    check(
      'get_blast_radius returns exact existing forward and reverse dependencies',
      !failed(blastRes) &&
        !!totalAffectedMatch &&
        Number(totalAffectedMatch[1]) === 3 &&
        riskMatch?.[1]?.toUpperCase() === 'MEDIUM' &&
        forwardSection.includes('src/billing/tax.ts') &&
        !/tax\.(tsx|js|jsx|py|go|rs)/.test(forwardSection) &&
        reverseSection.includes('src/billing/invoice.ts') &&
        reverseSection.includes('src/billing/report.ts') &&
        /Hop 1:[\s\S]*invoice\.ts/.test(reverseSection) &&
        /Hop 2:[\s\S]*report\.ts/.test(reverseSection),
      failed(blastRes)
        ? errorText(blastRes).slice(0, 160)
        : `total=${totalAffectedMatch ? totalAffectedMatch[1] : 'missing'}, risk=${riskMatch ? riskMatch[1] : 'missing'}`
    );

    const oneHopBlast = await callToolSafe(client, 'get_blast_radius', {
      filePath: 'src/billing/report.ts',
      maxHops: 1,
    });
    const oneHopTotal = oneHopBlast.text.match(/Total Affected Files\s*:\s*(\d+)/);
    check(
      'get_blast_radius honors maxHops=1',
      !failed(oneHopBlast) &&
        oneHopTotal?.[1] === '1' &&
        oneHopBlast.text.includes('src/billing/invoice.ts') &&
        !/Hop 1:[\s\S]*calculator\.ts/.test(oneHopBlast.text.split('REVERSE DEPENDENCIES')[0]),
      failed(oneHopBlast) ? errorText(oneHopBlast).slice(0, 160) : `total=${oneHopTotal ? oneHopTotal[1] : 'missing'}`
    );

    const pythonBlast = await callToolSafe(client, 'get_blast_radius', {
      filePath: 'tools/report/compare_baselines.py',
      maxHops: 2,
    });
    const pythonReverse = pythonBlast.text.split('REVERSE DEPENDENCIES')[1] || '';
    check(
      'get_blast_radius resolves Python bare-module imports for reverse dependencies',
      !failed(pythonBlast) &&
        pythonBlast.text.includes('Total Affected Files : 1') &&
        /Hop 1:[\s\S]*tools\/tests\/test_compare_baselines\.py/.test(pythonReverse),
      failed(pythonBlast) ? errorText(pythonBlast).slice(0, 160) : `reverse=${pythonReverse.slice(0, 140)}`
    );

    // ---------------------------------------------------------------------
    // 10. Memory concurrency + CRUD + persistence
    // ---------------------------------------------------------------------
    const concurrentMemoryResults = await Promise.all(
      ['Alpha', 'Beta', 'Gamma'].map((suffix) =>
        callToolSafe(client, 'store_critical_memory', {
          category: 'decision',
          title: `Concurrent Memory ${suffix}`,
          content: `Concurrent store payload ${suffix} with marker CONCURRENT_${suffix.toUpperCase()}`,
          priority: 'medium',
          tags: ['concurrency', suffix.toLowerCase()],
        })
      )
    );
    const concurrentMemoryList = await callToolSafe(client, 'list_critical_memory', { category: 'decision' });
    const concurrentEntries = parseJson<any[]>(concurrentMemoryList.text) || [];
    const concurrentTitles = concurrentEntries.map((e) => e.title);
    check(
      'concurrent store_critical_memory calls preserve every entry on a fresh store',
      concurrentMemoryResults.every((r) => !failed(r)) &&
        ['Concurrent Memory Alpha', 'Concurrent Memory Beta', 'Concurrent Memory Gamma'].every((title) =>
          concurrentTitles.includes(title)
        ),
      `stored=${concurrentMemoryResults.filter((r) => !failed(r)).length}/3, listed=${concurrentEntries.length}`
    );
    for (const result of concurrentMemoryResults) {
      const idMatch = result.text.match(/\[(mem_[^\]]+)\]/);
      if (idMatch) {
        await callToolSafe(client, 'delete_critical_memory', { id: idMatch[1] });
      }
    }

    const storedMemoryRes = await callToolSafe(client, 'store_critical_memory', {
      category: 'constraint',
      title: 'Billing Constraint',
      content: 'All billing totals must be rounded to integer cents before persistence.',
      priority: 'high',
      tags: ['billing', 'rounding', 'money'],
    });
    const storedMemoryId = storedMemoryRes.text.match(/\[(mem_[^\]]+)\]/)?.[1] || '';
    check(
      'store_critical_memory persists and returns a memory id',
      !failed(storedMemoryRes) && !!storedMemoryId && /Successfully stored critical memory/i.test(storedMemoryRes.text),
      storedMemoryId || errorText(storedMemoryRes).slice(0, 140)
    );

    const persistentMemoryRes = await callToolSafe(client, 'store_critical_memory', {
      category: 'architecture',
      title: 'Persistent Architecture Note',
      content: 'Invoices flow from report to invoice to calculator to tax with PERSISTENT_MEMORY_MARKER.',
      priority: 'high',
      tags: ['invoice', 'architecture', 'persistence'],
    });
    const persistentMemoryId = persistentMemoryRes.text.match(/\[(mem_[^\]]+)\]/)?.[1] || '';
    check(
      'second memory entry stores with architecture category',
      !failed(persistentMemoryRes) && !!persistentMemoryId,
      persistentMemoryId || errorText(persistentMemoryRes).slice(0, 140)
    );

    const listConstraintRes = await callToolSafe(client, 'list_critical_memory', { category: 'constraint' });
    const constraintList = parseJson<any[]>(listConstraintRes.text) || [];
    const listGotchaRes = await callToolSafe(client, 'list_critical_memory', { category: 'gotcha' });
    const gotchaList = parseJson<any[]>(listGotchaRes.text) || [];
    const allMemoryListRes = await callToolSafe(client, 'list_critical_memory');
    const allMemoryList = parseJson<any[]>(allMemoryListRes.text) || [];
    check(
      'list_critical_memory filters by category and returns full metadata',
      !failed(listConstraintRes) &&
        !failed(listGotchaRes) &&
        !failed(allMemoryListRes) &&
        constraintList.length === 1 &&
        constraintList[0].id === storedMemoryId &&
        constraintList[0].priority === 'high' &&
        Array.isArray(constraintList[0].tags) &&
        constraintList[0].tags.includes('rounding') &&
        gotchaList.length === 0 &&
        allMemoryList.length === 2,
      `constraint=${constraintList.length}, gotcha=${gotchaList.length}, all=${allMemoryList.length}`
    );

    const recallRes = await callToolSafe(client, 'recall_critical_memory', {
      query: 'billing rounding cents',
      category: 'constraint',
      limit: 1,
    });
    const recalled = parseJson<any[]>(recallRes.text) || [];
    check(
      'recall_critical_memory ranks relevant persistent memory',
      !failed(recallRes) && recalled.length === 1 && recalled[0].id === storedMemoryId,
      recalled.map((m) => m.title).join(',') || errorText(recallRes).slice(0, 140)
    );

    const duplicateMemoryRes = await callToolSafe(client, 'store_critical_memory', {
      category: 'constraint',
      title: 'billing constraint',
      content: 'All billing totals must be rounded to integer cents before persistence.',
      priority: 'medium',
      tags: ['billing', 'updated'],
    });
    const duplicateMemoryId = duplicateMemoryRes.text.match(/\[(mem_[^\]]+)\]/)?.[1] || '';
    const afterDuplicateList = parseJson<any[]>(
      (await callToolSafe(client, 'list_critical_memory')).text
    ) || [];
    check(
      'storing the same memory content updates in place instead of duplicating',
      !failed(duplicateMemoryRes) &&
        duplicateMemoryId === storedMemoryId &&
        afterDuplicateList.length === 2,
      `idSame=${duplicateMemoryId === storedMemoryId}, count=${afterDuplicateList.length}`
    );

    const deleteBadMemory = await callToolSafe(client, 'delete_critical_memory', { id: 'mem_not_real' });
    check(
      'delete_critical_memory reports missing ids as errors',
      failed(deleteBadMemory) && /not found/i.test(errorText(deleteBadMemory)),
      errorText(deleteBadMemory).slice(0, 120)
    );

    // ---------------------------------------------------------------------
    // 11. Capability equalization + path-context security
    // ---------------------------------------------------------------------
    const equalizeRes = await callToolSafe(client, 'equalize_context', {
      prompt: 'Refactor billing tax rounding and verification tests for src/billing/tax.ts, ensuring all billing totals are expressed in integer cents with explicit verification criteria.',
    });
    check(
      'equalize_context injects recalled memory and verified workspace file signatures',
      !failed(equalizeRes) &&
        equalizeRes.text.includes('SHANAXON CONTEXT EQUALIZER AUTOMATIC AUGMENTATION') &&
        equalizeRes.text.includes('All billing totals must be rounded to integer cents') &&
        equalizeRes.text.includes('src/billing/tax.ts') &&
        equalizeRes.text.includes('Workspace Target File Signatures') &&
        equalizeRes.text.includes('STANDARD_TAX_RATE'),
      failed(equalizeRes) ? errorText(equalizeRes).slice(0, 160) : `chars=${equalizeRes.text.length}`
    );

    const equalizeSecurityRes = await callToolSafe(client, 'equalize_context', {
      prompt: `Please inspect ${slashOutsidePath} and src/config/credentials.ts for billing tax refactor verification criteria.`,
    });
    check(
      'equalize_context blocks prompt-referenced sensitive and outside-workspace files',
      !failed(equalizeSecurityRes) &&
        !equalizeSecurityRes.text.includes('OUTSIDE_SECRET_LEAK_MARKER') &&
        !equalizeSecurityRes.text.includes('CREDENTIAL_FILE_LEAK_MARKER') &&
        !equalizeSecurityRes.text.includes('Workspace Target File Signatures'),
      failed(equalizeSecurityRes) ? errorText(equalizeSecurityRes).slice(0, 160) : ''
    );

    // ---------------------------------------------------------------------
    // 12. Task analysis and failure detection
    // ---------------------------------------------------------------------
    const analyzeRes = await callToolSafe(client, 'analyze_task', {
      prompt: 'Fix bug causing stack trace error in parser function with regression test',
      modelName: 'claude-3-7-sonnet',
    });
    const analyzed = parseJson<any>(analyzeRes.text);
    check(
      'analyze_task returns deterministic TaskProfile and ModelPolicy output',
      !failed(analyzeRes) &&
        !!analyzed &&
        analyzed.taskProfile?.taskType === 'bug_investigation' &&
        analyzed.taskProfile?.confidence >= 0.85 &&
        analyzed.modelPolicy?.maxAllowedTier === 'medium' &&
        analyzed.recommendedTier === 'medium',
      analyzed
        ? `type=${analyzed.taskProfile?.taskType}, confidence=${analyzed.taskProfile?.confidence}, tier=${analyzed.recommendedTier}`
        : errorText(analyzeRes).slice(0, 140)
    );

    const analyzeDefaultModelRes = await callToolSafe(client, 'analyze_task', {
      prompt: 'Implement new feature for invoice export',
    });
    const analyzedDefault = parseJson<any>(analyzeDefaultModelRes.text);
    check(
      'analyze_task uses configured activeModel when modelName omitted',
      !failed(analyzeDefaultModelRes) &&
        analyzedDefault?.modelPolicy?.modelName === 'claude-3-5-haiku' &&
        analyzedDefault?.taskProfile?.taskType === 'new_feature',
      analyzedDefault?.modelPolicy?.modelName || errorText(analyzeDefaultModelRes).slice(0, 140)
    );

    const longHistoryTurn = { prompt: 'x'.repeat(80_000), response: 'y'.repeat(80_000) };
    const failureRes = await callToolSafe(client, 'detect_agent_failure', {
      history: [
        { role: 'user', prompt: 'Fix the failing build please' },
        { role: 'assistant', prompt: 'Fix the failing build please', response: 'Trying a fix.' },
        { role: 'user', prompt: 'Fix the failing build please' },
        { role: 'assistant', prompt: 'Fix the failing build please', response: 'Trying a fix.' },
        { role: 'user', prompt: 'Fix the failing build please' },
        { role: 'assistant', prompt: 'Fix the failing build please', response: "Error: Cannot find module 'left-pad'" },
        longHistoryTurn,
        { role: 'user', prompt: 'Do not change the public API but please refactor and update the parser.' },
      ],
    });
    const failureActions = parseJson<any[]>(failureRes.text) || [];
    const failurePatterns = failureActions.map((a) => a.pattern);
    check(
      'detect_agent_failure identifies retries, context exhaustion, missing deps, and conflicts',
      !failed(failureRes) &&
        ['repetitive_retry', 'context_exhaustion', 'missing_dependency_hallucination', 'conflicting_constraints'].every(
          (pattern) => failurePatterns.includes(pattern)
        ) &&
        failureActions.every((a) => typeof a.recommendedAction === 'string' && a.recommendedAction.length > 0),
      failed(failureRes) ? errorText(failureRes).slice(0, 160) : `patterns=${failurePatterns.join(',')}`
    );

    // ---------------------------------------------------------------------
    // 13. Concurrency across reads/maps/analyzers/retrievals + report/ledger
    // ---------------------------------------------------------------------
    const concurrentReadTargets = [
      { rel: 'src/billing/tax.ts', content: SAMPLE_TAX },
      { rel: 'src/billing/invoice.ts', content: SAMPLE_INVOICE },
      { rel: 'src/billing/report.ts', content: SAMPLE_REPORT },
      { rel: 'src/search/zeta_quantum.ts', content: SAMPLE_ZETA_QUANTUM },
    ];
    const concurrentCalls = await Promise.all([
      ...concurrentReadTargets.map((target) =>
        callToolSafe(client, 'read_optimized_file', {
          filePath: target.rel,
          compressionTier: 'medium',
        })
      ),
      callToolSafe(client, 'fetch_optimized_repository_map', {
        directoryPath: 'src/search',
        level: 'medium',
        semanticQuery: 'quantum flux',
        maxTokenBudget: 300,
      }),
      callToolSafe(client, 'list_critical_memory'),
      callToolSafe(client, 'analyze_task', { prompt: 'Explain how billing invoice totals work' }),
      callToolSafe(client, 'compress_output', { content: jsonPayload }),
      callToolSafe(client, 'get_token_savings_report'),
    ]);
    const concurrentReadResults = concurrentCalls.slice(0, concurrentReadTargets.length);
    const concurrentOtherResults = concurrentCalls.slice(concurrentReadTargets.length);
    check(
      'concurrent mixed tool calls complete without errors or hangs',
      concurrentCalls.every((r) => !failed(r)),
      concurrentCalls
        .map((r, i) => (failed(r) ? `#${i}:${errorText(r).slice(0, 60)}` : 'ok'))
        .join(' ')
    );
    let concurrentMarkersOk = true;
    for (let i = 0; i < concurrentReadResults.length; i++) {
      const res = concurrentReadResults[i];
      const hashes = extractMarkerHashes(res.text);
      if (hashes.length !== 1) {
        concurrentMarkersOk = false;
        continue;
      }
      rememberHash(hashes[0], concurrentReadTargets[i].content, true);
      const restored = await callToolSafe(client, 'retrieve_original', { hash: hashes[0] });
      if (failed(restored) || extractRestoredBody(restored.text) !== concurrentReadTargets[i].content) {
        concurrentMarkersOk = false;
      }
    }
    check(
      'concurrent reads produce retrievable markers for every file',
      concurrentMarkersOk,
      `reads=${concurrentReadResults.length}`
    );

    const concurrentLedger: any[] = await (async () => {
      try {
        return JSON.parse(await fsp.readFile(path.join(workspace, 'telemetry_ledger.json'), 'utf-8'));
      } catch {
        return [];
      }
    })();
    const concurrentReport = await callToolSafe(client, 'get_token_savings_report');
    const concurrentReported = concurrentReport.text.match(/Total Intercepted Commands\s*:\s*(\d+)/);
    const concurrentMapText = concurrentOtherResults[0]?.text || '';
    const mapLoggedFiles = (concurrentMapText.match(/\(Allocated Tier: (?:normal|medium|aggressive)\)/g) || []).length;
    const expectedConcurrentLedger =
      ledgerRecords.length + concurrentReadTargets.length + mapLoggedFiles;
    check(
      'concurrent reads leave a valid, complete telemetry ledger',
      Array.isArray(concurrentLedger) &&
        concurrentLedger.length === expectedConcurrentLedger &&
        !failed(concurrentReport) &&
        Number(concurrentReported?.[1]) === concurrentLedger.length,
      `ledger=${concurrentLedger.length}, expected=${expectedConcurrentLedger} (mapFiles=${mapLoggedFiles}), reported=${concurrentReported?.[1] ?? 'missing'}`
    );

    // Session receipts and fresh-session empty receipt behavior
    const contextReceiptRes = await callToolSafe(client, 'get_context_receipt');
    check(
      'get_context_receipt reports session audit trail',
      !failed(contextReceiptRes) &&
        contextReceiptRes.text.includes('SHANAXON SESSION FINOPS AUDIT') &&
        contextReceiptRes.text.includes('read_optimized_file') &&
        contextReceiptRes.text.includes('fetch_optimized_repository_map') &&
        /Total Requests Audited\s*:\s*[1-9]\d*/.test(contextReceiptRes.text) &&
        /local heuristic estimates/i.test(contextReceiptRes.text) &&
        /provider-billed usage/i.test(contextReceiptRes.text) &&
        /verified total conversation-token savings/i.test(contextReceiptRes.text),
      failed(contextReceiptRes) ? errorText(contextReceiptRes).slice(0, 140) : ''
    );

    // ---------------------------------------------------------------------
    // 14. Benchmark suite
    // ---------------------------------------------------------------------
    const benchmarkRes = await callToolSafe(client, 'run_benchmark');
    const benchmark = parseJson<any>(benchmarkRes.text);
    check(
      'run_benchmark passes all 50 deterministic scenarios',
      !failed(benchmarkRes) &&
        !!benchmark &&
        benchmark.totalScenarios === 50 &&
        benchmark.passedScenarios === 50 &&
        benchmark.passRatePct === 100 &&
        Array.isArray(benchmark.results) &&
        benchmark.results.every((r: any) => r.passed === true),
      benchmark
        ? `${benchmark.passedScenarios}/${benchmark.totalScenarios} (${benchmark.passRatePct}%)`
        : errorText(benchmarkRes).slice(0, 160)
    );

    // Persistence files before closing session 1
    let retrieveDisk: Record<string, any> = {};
    let memoryDisk: any = null;
    let economicsDisk: any = null;
    try {
      retrieveDisk = JSON.parse(await fsp.readFile(path.join(workspace, '.shanaxon/retrieve_cache.json'), 'utf-8'));
    } catch {}
    try {
      memoryDisk = JSON.parse(await fsp.readFile(path.join(workspace, '.shanaxon/memory.json'), 'utf-8'));
    } catch {}
    try {
      economicsDisk = JSON.parse(await fsp.readFile(path.join(workspace, '.shanaxon/economics_ledger.json'), 'utf-8'));
    } catch {}

    check(
      'retrieve cache persists every tracked marker to disk',
      crossSessionHashes.every((hash) => Object.prototype.hasOwnProperty.call(retrieveDisk, hash)),
      `tracked=${crossSessionHashes.length}, disk=${Object.keys(retrieveDisk).length}`
    );
    check(
      'critical memory and economics ledgers persist valid JSON to disk',
      !!memoryDisk &&
        Array.isArray(memoryDisk.entries) &&
        memoryDisk.entries.some((e: any) => e.id === persistentMemoryId) &&
        Array.isArray(economicsDisk) &&
        economicsDisk.length > 0,
      `memoryEntries=${Array.isArray(memoryDisk?.entries) ? memoryDisk.entries.length : 'invalid'}, economics=${Array.isArray(economicsDisk) ? economicsDisk.length : 'invalid'}`
    );

    // ---------------------------------------------------------------------
    // 15. Cross-session persistence + configured env budget + fresh receipts
    // ---------------------------------------------------------------------
    await closeSession(session1);
    session1 = null;

    session2 = await connectSession(workspace, { SHANAXON_MAX_BUDGET: '90' });
    const client2 = session2.client;

    const freshOptimizationReceipt = await callToolSafe(client2, 'get_optimization_receipt');
    const freshContextReceipt = await callToolSafe(client2, 'get_context_receipt');
    check(
      'fresh session starts with no stale receipt or context audit',
      !failed(freshOptimizationReceipt) &&
        /No optimization receipt generated in current session/i.test(freshOptimizationReceipt.text) &&
        !failed(freshContextReceipt) &&
        /No tool invocations recorded in this session/i.test(freshContextReceipt.text),
      `${freshOptimizationReceipt.text.slice(0, 60)} | ${freshContextReceipt.text.slice(0, 60)}`
    );

    let crossSessionRoundTrips = true;
    for (const hash of crossSessionHashes) {
      const restored = await callToolSafe(client2, 'retrieve_original', { hash });
      const expected = hashExpectations.get(hash);
      if (failed(restored) || extractRestoredBody(restored.text) !== expected) {
        crossSessionRoundTrips = false;
      }
    }
    check(
      'cross-session retrieve_original restores every marker byte-for-byte',
      crossSessionRoundTrips && crossSessionHashes.length >= 8,
      `hashes=${crossSessionHashes.length}`
    );

    if (crossSessionHashes.length > 0) {
      const timedRetrievalStart = Date.now();
      const timedRetrieval = await callToolSafe(client2, 'retrieve_original', {
        hash: crossSessionHashes[0],
      });
      const timedRetrievalMs = Date.now() - timedRetrievalStart;
      check(
        'retrieve_original completes promptly for a persisted marker',
        !failed(timedRetrieval) && timedRetrievalMs < 5000,
        failed(timedRetrieval)
          ? errorText(timedRetrieval).slice(0, 140)
          : `ms=${timedRetrievalMs}`
      );
    }

    const crossMemoryList = await callToolSafe(client2, 'list_critical_memory');
    const crossMemoryEntries = parseJson<any[]>(crossMemoryList.text) || [];
    const crossRecall = await callToolSafe(client2, 'recall_critical_memory', {
      query: 'invoice persistence architecture',
      category: 'architecture',
    });
    const crossRecalled = parseJson<any[]>(crossRecall.text) || [];
    check(
      'critical memory persists across MCP server sessions',
      !failed(crossMemoryList) &&
        Array.isArray(crossMemoryEntries) &&
        crossMemoryEntries.some((e) => e.id === persistentMemoryId) &&
        !failed(crossRecall) &&
        crossRecalled.some((e) => e.id === persistentMemoryId),
      `entries=${crossMemoryEntries.length}, recalled=${crossRecalled.length}`
    );

    const envBudgetRead = await callToolSafe(client2, 'read_optimized_file', {
      filePath: 'src/edge/large.ts',
      compressionTier: 'normal',
    });
    const envBudgetTokens = Tokenizer.countTokens(envBudgetRead.text);
    check(
      'SHANAXON_MAX_BUDGET enforces a configured hard response budget',
      !failed(envBudgetRead) && envBudgetTokens <= 90 && envBudgetTokens > 0,
      failed(envBudgetRead) ? errorText(envBudgetRead).slice(0, 140) : `response=${envBudgetTokens}/90`
    );

    // Ensure session 2 still processes normal non-read tools after tight budget.
    const finalTools = await client2.listTools();
    check(
      'second session exposes the same complete tool surface',
      finalTools.tools.length === 22,
      `count=${finalTools.tools.length}`
    );

    // ---------------------------------------------------------------------
    // 15. Standalone CLI workflows (no MCP client required)
    // ---------------------------------------------------------------------
    const cliWorkspace = await fsp.mkdtemp(path.join(os.tmpdir(), 'shanaxon-cli-verify-'));
    try {
      await fsp.writeFile(
        path.join(cliWorkspace, '.shanaxon.json'),
        JSON.stringify(
          {
            defaultTier: 'medium',
            activeModel: 'claude-3-5-haiku',
            pricingModel: 'claude-3-5-haiku',
          },
          null,
          2
        )
      );
      await fsp.mkdir(path.join(cliWorkspace, 'src'), { recursive: true });
      await fsp.writeFile(path.join(cliWorkspace, 'src', 'service.ts'), SAMPLE_CALCULATOR, 'utf-8');
      await fsp.writeFile(path.join(cliWorkspace, '.env'), 'CLI_SECRET_LEAK_MARKER=1\n', 'utf-8');
      await fsp.mkdir(path.join(cliWorkspace, 'tools', 'report'), { recursive: true });
      await fsp.mkdir(path.join(cliWorkspace, 'tools', 'tests'), { recursive: true });
      await fsp.writeFile(
        path.join(cliWorkspace, 'tools', 'report', 'compare_baselines.py'),
        '"""Baseline helpers."""\nfrom statistics import mean\n\ndef compare(a, b):\n    return mean(a) - mean(b)\n',
        'utf-8'
      );
      await fsp.writeFile(
        path.join(cliWorkspace, 'tools', 'tests', 'test_compare_baselines.py'),
        'import sys\nfrom pathlib import Path\nsys.path.insert(0, str(Path(__file__).resolve().parents[1] / "report"))\nfrom compare_baselines import compare\n',
        'utf-8'
      );

      const cliHelp = runCli(['--help'], cliWorkspace);
      check(
        'CLI help documents standalone read/map/pack/impact/restore/report commands',
        cliHelp.status === 0 &&
          ['read <file>', 'map [dir]', 'pack <paths...>', 'impact <file>', 'restore <hash>', 'report [--last N]'].every(
            (text) => cliHelp.stdout.includes(text)
          ),
        cliHelp.status === 0 ? '' : cliHelp.stderr.slice(0, 140)
      );

      const cliRead = runCli(['read', 'src/service.ts', '--tier', 'medium', '--json'], cliWorkspace);
      const cliReadJson = parseJson<any>(cliRead.stdout);
      const cliReadHash = typeof cliReadJson?.content === 'string'
        ? cliReadJson.content.match(/\[shanaxon:retrieve hash=([a-f0-9]{8})\]/)?.[1] || ''
        : '';
      check(
        'CLI read compresses a file, emits a retrievable marker, and reports JSON metadata',
        cliRead.status === 0 &&
          !!cliReadJson &&
          cliReadJson.command === 'read' &&
          cliReadJson.rawTokens > cliReadJson.compressedTokens &&
          cliReadJson.content.includes('export function calculateOrderTotal') &&
          !!cliReadHash,
        cliRead.status === 0
          ? `tokens=${cliReadJson?.rawTokens}→${cliReadJson?.compressedTokens}, hash=${cliReadHash || 'missing'}`
          : cliRead.stderr.slice(0, 180)
      );

      const cliRestore = runCli(['restore', cliReadHash, '--json'], cliWorkspace);
      const cliRestoreJson = parseJson<any>(cliRestore.stdout);
      check(
        'CLI restore round-trips the original file from a retrieve marker hash',
        cliRestore.status === 0 && !!cliRestoreJson && cliRestoreJson.content === SAMPLE_CALCULATOR,
        cliRestore.status === 0 ? `file=${cliRestoreJson?.file}` : cliRestore.stderr.slice(0, 180)
      );

      const cliReadBudget = runCli(
        ['read', 'src/service.ts', '--tier', 'medium', '--budget', '80', '--out', 'budgeted.txt'],
        cliWorkspace
      );
      let cliBudgetText = '';
      try {
        cliBudgetText = await fsp.readFile(path.join(cliWorkspace, 'budgeted.txt'), 'utf-8');
      } catch {}
      check(
        'CLI read enforces --budget and writes inside the workspace with --out',
        cliReadBudget.status === 0 &&
          cliBudgetText.length > 0 &&
          estimateTokens(cliBudgetText) <= 80 &&
          cliReadBudget.stdout.includes('Wrote budgeted.txt'),
        cliReadBudget.status === 0
          ? `tokens=${estimateTokens(cliBudgetText)}/80`
          : cliReadBudget.stderr.slice(0, 180)
      );

      const cliMap = runCli(['map', 'src', '--tier', 'medium', '--budget', '900', '--json'], cliWorkspace);
      const cliMapJson = parseJson<any>(cliMap.stdout);
      check(
        'CLI map produces a compressed directory map within budget',
        cliMap.status === 0 &&
          !!cliMapJson &&
          cliMapJson.command === 'map' &&
          Array.isArray(cliMapJson.files) &&
          cliMapJson.files.some((f: any) => f.file === 'src/service.ts') &&
          cliMapJson.files.every((f: any) => f.content.includes('[shanaxon:retrieve') || f.tier === 'normal'),
        cliMap.status === 0
          ? `files=${cliMapJson?.files?.length ?? 0}, omitted=${cliMapJson?.omitted?.length ?? 0}`
          : cliMap.stderr.slice(0, 180)
      );

      const cliPack = runCli(['pack', 'src', '--tier', 'normal', '--out', 'packed.txt'], cliWorkspace);
      let cliPackedText = '';
      try {
        cliPackedText = await fsp.readFile(path.join(cliWorkspace, 'packed.txt'), 'utf-8');
      } catch {}
      check(
        'CLI pack bundles files into one compressed context file',
        cliPack.status === 0 &&
          cliPackedText.includes('Shanaxon Pack:') &&
          cliPackedText.includes('File: src/service.ts'),
        cliPack.status === 0 ? `chars=${cliPackedText.length}` : cliPack.stderr.slice(0, 180)
      );

      const cliImpact = runCli(
        ['impact', 'tools/report/compare_baselines.py', '--json'],
        cliWorkspace
      );
      const cliImpactJson = parseJson<any>(cliImpact.stdout);
      check(
        'CLI impact resolves Python bare-module reverse dependencies',
        cliImpact.status === 0 &&
          !!cliImpactJson &&
          Array.isArray(cliImpactJson.reverseDeps?.['1']) &&
          cliImpactJson.reverseDeps['1'].includes('tools/tests/test_compare_baselines.py'),
        cliImpact.status === 0
          ? `reverse=${JSON.stringify(cliImpactJson?.reverseDeps || {})}`
          : cliImpact.stderr.slice(0, 180)
      );

      const cliReport = runCli(['report', '--last', '3', '--json'], cliWorkspace);
      const cliReportJson = parseJson<any>(cliReport.stdout);
      check(
        'CLI report shows a recent per-operation telemetry breakdown',
        cliReport.status === 0 &&
          !!cliReportJson &&
          cliReportJson.command === 'report' &&
          Array.isArray(cliReportJson.records) &&
          cliReportJson.records.length > 0 &&
          cliReportJson.records.length <= 3 &&
          cliReportJson.summary?.totalCommands === cliReportJson.records.length,
        cliReport.status === 0
          ? `records=${cliReportJson?.records?.length ?? 0}`
          : cliReport.stderr.slice(0, 180)
      );

      const cliBlockedEnv = runCli(['read', '.env', '--raw'], cliWorkspace);
      const cliBlockedOut = runCli(['read', 'src/service.ts', '--out', '../escape.txt'], cliWorkspace);
      const cliMissingFile = runCli(['read', 'src/does-not-exist.ts', '--raw'], cliWorkspace);
      check(
        'CLI preserves guardrails for sensitive files, outside output paths, and missing files',
        cliBlockedEnv.status !== 0 &&
          /Access denied|sensitive/i.test(cliBlockedEnv.stderr) &&
          cliBlockedOut.status !== 0 &&
          /inside the workspace/i.test(cliBlockedOut.stderr) &&
          cliMissingFile.status !== 0 &&
          /not found|Access denied/i.test(cliMissingFile.stderr),
        `env=${cliBlockedEnv.status}, out=${cliBlockedOut.status}, missing=${cliMissingFile.status}`
      );
    } finally {
      try {
        await fsp.rm(cliWorkspace, { recursive: true, force: true });
      } catch {}
    }
  } finally {
    await closeSession(session1);
    await closeSession(session2);
    if (process.env.SHANAXON_KEEP_REAL_WORLD_WORKSPACE === '1') {
      console.log(`Kept real-world workspace for inspection: ${workspace}`);
      console.log(`Kept outside fixture for inspection: ${outsideDir}`);
    } else {
      try {
        await fsp.rm(workspace, { recursive: true, force: true });
      } catch {}
      try {
        await fsp.rm(outsideDir, { recursive: true, force: true });
      } catch {}
    }
  }

  const failedChecks = checks.filter((c) => !c.passed);
  console.log(`\n${checks.length - failedChecks.length}/${checks.length} real-world checks passed.`);
  if (failedChecks.length > 0) {
    console.error('Failed checks:');
    for (const f of failedChecks) {
      console.error(` - ${f.name}: ${f.details}`);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Shanaxon real-world verification crashed:', err);
  process.exit(1);
});
