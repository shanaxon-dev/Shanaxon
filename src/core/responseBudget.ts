import { ContextReceipt, ContextReceiptGenerator } from './contextReceipt';
import { estimateTokens } from './budgetManager';

/**
 * Smallest maxTokenBudget accepted explicitly by the MCP tools. The fallback
 * notice `[omitted]` estimates at 3 tokens under the local heuristic, so 4 is
 * the smallest ceiling that can always return a valid response.
 */
export const MIN_MAX_TOKEN_BUDGET = 4;

export interface ResolvedTokenBudget {
  value?: number;
  error?: string;
}

/**
 * Resolves an explicit `maxTokenBudget` tool argument, falling back to the
 * configured workspace budget when the argument is absent. Invalid explicit
 * values return an error instead of being silently ignored.
 */
export function resolveMaxTokenBudget(
  args: Record<string, any> | undefined,
  configuredBudget?: number
): ResolvedTokenBudget {
  const hasExplicit =
    !!args &&
    Object.prototype.hasOwnProperty.call(args, 'maxTokenBudget') &&
    args.maxTokenBudget !== undefined &&
    args.maxTokenBudget !== null &&
    args.maxTokenBudget !== '';

  if (hasExplicit) {
    const parsed = Number(args!.maxTokenBudget);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return { error: 'Error: maxTokenBudget must be a positive number of tokens.' };
    }
    const floored = Math.floor(parsed);
    if (floored < MIN_MAX_TOKEN_BUDGET) {
      return { error: `Error: maxTokenBudget must be at least ${MIN_MAX_TOKEN_BUDGET} tokens.` };
    }
    return { value: floored };
  }

  if (configuredBudget !== undefined && Number.isFinite(configuredBudget) && configuredBudget > 0) {
    if (configuredBudget < MIN_MAX_TOKEN_BUDGET) {
      return { error: `Error: configured maxTokenBudget must be at least ${MIN_MAX_TOKEN_BUDGET} tokens.` };
    }
    return { value: Math.floor(configuredBudget) };
  }

  return {};
}

/**
 * Renders a response body with an optional receipt footer. When maxTokenBudget
 * is present, `receipt.budgetUsed` is set to the emitted response token estimate
 * (including body and footer) rather than only the compressed file content.
 */
export function renderReceiptedResponse(
  body: string,
  receipt: ContextReceipt,
  receiptGenerator: ContextReceiptGenerator,
  maxBudget: number | undefined,
  includeFooter: boolean
): { text: string; totalTokens: number; footerIncluded: boolean } {
  if (maxBudget === undefined) {
    const footer = includeFooter ? receiptGenerator.formatAsFooter(receipt) : '';
    const text = `${body}${footer}`;
    return {
      text,
      totalTokens: estimateTokens(text),
      footerIncluded: includeFooter,
    };
  }

  if (!includeFooter) {
    const totalTokens = estimateTokens(body);
    receipt.budgetUsed = totalTokens;
    return { text: body, totalTokens, footerIncluded: false };
  }

  // Find a fixed point where the footer's `Budget Utilization` field reflects
  // the full response token estimate including the footer itself.
  let budgetUsed = estimateTokens(body);
  let text = body;
  for (let i = 0; i < 5; i++) {
    receipt.budgetUsed = budgetUsed;
    const footer = receiptGenerator.formatAsFooter(receipt);
    text = `${body}${footer}`;
    const nextTotal = estimateTokens(text);
    if (nextTotal === budgetUsed) {
      break;
    }
    budgetUsed = nextTotal;
  }

  const finalTotal = estimateTokens(text);
  if (receipt.budgetUsed !== finalTotal) {
    receipt.budgetUsed = finalTotal;
    const footer = receiptGenerator.formatAsFooter(receipt);
    text = `${body}${footer}`;
  }

  return {
    text,
    totalTokens: estimateTokens(text),
    footerIncluded: true,
  };
}
