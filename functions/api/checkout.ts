interface OrderItem {
  slug: string;
  title: string;
  quantity: number;
  priceZar: number;
  totalZar: number;
}

interface OrderCustomer {
  name: string;
  email: string;
  phone: string;
  address: string;
  notes?: string;
}

interface OrderPayload {
  items: OrderItem[];
  subtotal: number;
  shipping: number;
  total: number;
  customer: OrderCustomer;
  payment: "card" | "eft";
  /** Set when the buyer is signed in; used to attach the order to their account. */
  userId?: string;
}

interface Env {
  // Ozow (primary — instant EFT, no card needed)
  OZOW_SITE_CODE?: string;
  OZOW_API_KEY?: string;
  OZOW_PRIVATE_KEY?: string;
  OZOW_IS_TEST?: string;
  // PayFast (fallback)
  PAYFAST_MERCHANT_ID?: string;
  PAYFAST_MERCHANT_KEY?: string;
  PAYFAST_PASSPHRASE?: string;
  PAYFAST_SANDBOX?: string;
  // Paystack (fallback)
  PAYSTACK_SECRET_KEY?: string;
  // Supabase (server-side only; service key NEVER goes to the browser)
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_KEY?: string;
}

type PagesContext = {
  request: Request;
  env: Record<string, string | undefined>;
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Save an order to Supabase server-side using the SERVICE key.
 * The browser never sees this key. RLS is bypassed only here, on the server.
 * Silent failure is intentional: an account-history write must never block a payment.
 */
async function saveOrder(
  env: Env,
  payload: OrderPayload,
  reference: string,
  gateway: string,
): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY || !payload.userId) return;
  try {
    await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        user_id: payload.userId,
        reference,
        gateway,
        total_zar: payload.total,
        status: "pending",
        items_json: payload.items,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // account history is best-effort only
  }
}

/**
 * Cloudflare Pages Function: POST /api/checkout
 *
 * Creates a hosted payment request with the configured gateway and returns the
 * secure payment URL. Ozow (instant EFT) is preferred; PayFast and Paystack are
 * supported as fallbacks. Keys stay server-side — the buyer never sees them.
 */
export async function onRequestPost(context: PagesContext) {
  try {
    const payload = (await context.request.json()) as OrderPayload;

    // --- Validate ---
    if (!payload.items || payload.items.length === 0) {
      return json({ error: "No items in order." }, 400);
    }
    if (!payload.customer?.name || !payload.customer?.email) {
      return json({ error: "Customer details are required." }, 400);
    }
    if (!payload.total || payload.total <= 0) {
      return json({ error: "Invalid order total." }, 400);
    }

    const env = context.env as unknown as Env;

    // --- 1. Ozow (primary) ---
    if (env.OZOW_SITE_CODE && env.OZOW_API_KEY && env.OZOW_PRIVATE_KEY) {
      const response = await createOzowPayment(context, payload, {
        siteCode: env.OZOW_SITE_CODE,
        apiKey: env.OZOW_API_KEY,
        privateKey: env.OZOW_PRIVATE_KEY,
        isTest: env.OZOW_IS_TEST === "true",
      });
      const data = (await response.clone().json().catch(() => ({}))) as {
        orderId?: string;
      };
      if (data.orderId) void saveOrder(env, payload, data.orderId, "ozow");
      return response;
    }

    // --- 2. PayFast (fallback) ---
    if (env.PAYFAST_MERCHANT_ID && env.PAYFAST_MERCHANT_KEY) {
      const response = await createPayFastPayment(context, payload, {
        merchantId: env.PAYFAST_MERCHANT_ID,
        merchantKey: env.PAYFAST_MERCHANT_KEY,
        passphrase: env.PAYFAST_PASSPHRASE,
        sandbox: env.PAYFAST_SANDBOX === "true",
      });
      const data = (await response.clone().json().catch(() => ({}))) as {
        orderId?: string;
      };
      if (data.orderId) void saveOrder(env, payload, data.orderId, "payfast");
      return response;
    }

    // --- 3. Paystack (fallback) ---
    if (env.PAYSTACK_SECRET_KEY) {
      const response = await createPaystackPayment(
        context,
        payload,
        env.PAYSTACK_SECRET_KEY,
      );
      const data = (await response.clone().json().catch(() => ({}))) as {
        orderId?: string;
      };
      if (data.orderId) void saveOrder(env, payload, data.orderId, "paystack");
      return response;
    }

    // --- No gateway configured: never claim payment succeeded ---
    return json(
      {
        error:
          "Payments are not configured yet. Please contact us directly to order.",
      },
      503,
    );
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message : "Checkout failed." },
      400,
    );
  }
}
