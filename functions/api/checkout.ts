import md5 from "md5";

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
  // Ozow (free; online onboarding currently closed)
  OZOW_SITE_CODE?: string;
  OZOW_API_KEY?: string;
  OZOW_PRIVATE_KEY?: string;
  OZOW_IS_TEST?: string;
  // PayFast (blocked: requires supplier invoices / proof of inventory)
  PAYFAST_MERCHANT_ID?: string;
  PAYFAST_MERCHANT_KEY?: string;
  PAYFAST_PASSPHRASE?: string;
  PAYFAST_SANDBOX?: string;
  // Paystack (fallback)
  PAYSTACK_SECRET_KEY?: string;
  // iKhokha iK Pay Gateway (free to install, no monthly fee, sole proprietor OK)
  IK_APP_ID?: string;
  IK_APP_KEY?: string;
  // Yoco (optional; once-off signup fee for online-only merchants)
  YOCO_SECRET_KEY?: string;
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

    // --- 1. iKhokha iK Pay (free to join, no stock-proof requirement) ---
    if (env.IK_APP_ID && env.IK_APP_KEY) {
      const response = await createIkhokhaPayment(
        context,
        payload,
        env.IK_APP_ID,
        env.IK_APP_KEY,
      );
      const data = (await response.clone().json().catch(() => ({}))) as { orderId?: string };
      if (data.orderId) void saveOrder(env, payload, data.orderId, "ikhokha");
      return response;
    }

    // --- 2. Ozow (free, but onboarding currently closed) ---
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

    // --- 3. PayFast (blocked: supplier invoices / inventory proof required) ---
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

    // --- 4. Paystack (pending review) ---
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

    // --- 5. Yoco (optional; has a once-off signup fee, so never the free default) ---
    if (env.YOCO_SECRET_KEY) {
      const response = await createYocoPayment(context, payload, env.YOCO_SECRET_KEY);
      const data = (await response.clone().json().catch(() => ({}))) as { orderId?: string };
      if (data.orderId) void saveOrder(env, payload, data.orderId, "yoco");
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

/* -------------------------------------------------------------------------- */
/*  iKhokha iK Pay Gateway (free to join, no stock-proof requirement)          */
/* -------------------------------------------------------------------------- */

/**
 * iK Pay signs `path + JSON body` with HMAC-SHA256, escaping backslashes,
 * quotes, apostrophes and nulls before hashing. The signature is lowercase hex.
 */
function escapeIkhokhaPayload(value: string): string {
  let result = "";
  for (const char of value) {
    if (char === "\\" || char === '"' || char === "'") result += `\\${char}`;
    else if (char === "\u0000") result += "\\0";
    else result += char;
  }
  return result;
}

async function ikhokhaSignature(body: string, secret: string): Promise<string> {
  const path = "/public-api/v1/api/payment";
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(escapeIkhokhaPayload(path + body)),
  );
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function createIkhokhaPayment(
  context: PagesContext,
  payload: OrderPayload,
  appId: string,
  appKey: string,
) {
  const origin = new URL(context.request.url).origin;
  const reference = `pc_${Date.now()}`;
  const endpoint = "https://api.ikhokha.com/public-api/v1/api/payment";

  const body = JSON.stringify({
    entityID: appId,
    externalEntityID: reference,
    amount: Math.round(payload.total * 100),
    currency: "ZAR",
    requesterUrl: origin,
    description: `PulseCart order ${reference}`,
    paymentReference: reference,
    mode: "live",
    externalTransactionID: reference,
    urls: {
      callbackUrl: `${origin}/api/ikhokha/notify`,
      successPageUrl: `${origin}/checkout/success`,
      failurePageUrl: `${origin}/checkout/error`,
      cancelUrl: `${origin}/checkout/cancel`,
    },
  });

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "IK-APPID": appId,
      "IK-SIGN": await ikhokhaSignature(body, appKey),
    },
    body,
  });

  const data = (await response.json().catch(() => ({}))) as {
    responseCode?: string;
    message?: string;
    paylinkUrl?: string;
    paylinkID?: string;
  };

  if (!response.ok || !data.paylinkUrl) {
    return json(
      { error: data.message || "iKhokha payment link creation failed." },
      400,
    );
  }

  return json(
    {
      success: true,
      paymentUrl: data.paylinkUrl,
      orderId: data.paylinkID ?? reference,
      gateway: "ikhokha",
    },
    200,
  );
}

/* -------------------------------------------------------------------------- */
/*  Yoco (optional; has a once-off signup fee)                                 */
/* -------------------------------------------------------------------------- */

async function createYocoPayment(
  context: PagesContext,
  payload: OrderPayload,
  secretKey: string,
) {
  const origin = new URL(context.request.url).origin;
  const reference = `pc_${Date.now()}`;

  const response = await fetch("https://payments.yoco.com/api/checkouts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": reference,
    },
    body: JSON.stringify({
      amount: Math.round(payload.total * 100),
      currency: "ZAR",
      successUrl: `${origin}/checkout/success`,
      cancelUrl: `${origin}/checkout/cancel`,
      failureUrl: `${origin}/checkout/error`,
      externalId: reference,
      metadata: {
        customerEmail: payload.customer.email,
        customerPhone: payload.customer.phone,
        address: payload.customer.address,
        items: payload.items,
      },
      lineItems: payload.items.map((item) => ({
        displayName: item.title,
        quantity: item.quantity,
        pricingDetails: { price: Math.round(item.priceZar * 100) },
      })),
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    id?: string;
    redirectUrl?: string;
    message?: string;
    reason?: string;
  };

  if (!response.ok || !data.redirectUrl) {
    return json(
      { error: data.message || data.reason || "Yoco checkout creation failed." },
      400,
    );
  }

  return json(
    {
      success: true,
      paymentUrl: data.redirectUrl,
      orderId: data.id ?? reference,
      gateway: "yoco",
    },
    200,
  );
}

/* -------------------------------------------------------------------------- */
/*  Ozow (instant EFT)                                                         */
/* -------------------------------------------------------------------------- */

async function createOzowPayment(
  context: PagesContext,
  payload: OrderPayload,
  config: {
    siteCode: string;
    apiKey: string;
    privateKey: string;
    isTest: boolean;
  },
) {
  const origin = new URL(context.request.url).origin;
  const reference = `pc_${Date.now()}`;

  // Ozow hash fields must be concatenated in this exact order, with values only.
  // Amount must have exactly two decimals. Booleans must be "true"/"false".
  const fields: Array<string | number | boolean> = [
    config.siteCode,
    "ZA",
    "ZAR",
    payload.total.toFixed(2),
    reference,
    reference.replace(/[^a-zA-Z0-9 -]/g, "").slice(0, 30) || "PULSECART",
    payload.customer.name,
    `${origin}/checkout/cancel`,
    `${origin}/checkout/error`,
    `${origin}/checkout/success`,
    `${origin}/api/ozow/notify`,
    config.isTest ? "true" : "false",
  ];

  const concatenated = fields.map((field) => String(field)).join("") + config.privateKey;
  const hashCheck = await sha512Hex(concatenated.toLowerCase());

  const response = await fetch("https://api.ozow.com/postpaymentrequest", {
    method: "POST",
    headers: {
      ApiKey: config.apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      siteCode: config.siteCode,
      countryCode: "ZA",
      currencyCode: "ZAR",
      amount: payload.total.toFixed(2),
      transactionReference: reference,
      bankReference: reference.replace(/[^a-zA-Z0-9 -]/g, "").slice(0, 30) || "PULSECART",
      customer: payload.customer.name,
      cancelUrl: `${origin}/checkout/cancel`,
      errorUrl: `${origin}/checkout/error`,
      successUrl: `${origin}/checkout/success`,
      notifyUrl: `${origin}/api/ozow/notify`,
      isTest: config.isTest,
      hashCheck,
    }),
  });

  const data = (await response.json()) as {
    paymentRequestId?: string;
    url?: string | null;
    errorMessage?: string | null;
  };

  // Ozow returns HTTP 200 even for rejected requests ÔÇö check for a URL.
  if (!data.url || data.errorMessage) {
    return json(
      { error: data.errorMessage || "Ozow payment request was rejected." },
      400,
    );
  }

  return json(
    {
      success: true,
      paymentUrl: data.url,
      orderId: reference,
      gateway: "ozow",
    },
    200,
  );
}

/** SHA-512 hash, returned as a lowercase hex string (Ozow hashCheck format). */
async function sha512Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-512", data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/* -------------------------------------------------------------------------- */
/*  PayFast (fallback)                                                         */
/* -------------------------------------------------------------------------- */

async function createPayFastPayment(
  context: PagesContext,
  payload: OrderPayload,
  config: {
    merchantId: string;
    merchantKey: string;
    passphrase?: string;
    sandbox: boolean;
  },
) {
  const base = config.sandbox
    ? "https://sandbox.payfast.co.za/eng/process"
    : "https://www.payfast.co.za/eng/process";

  const origin = new URL(context.request.url).origin;

  const payfastPayload: Record<string, string> = {
    merchant_id: config.merchantId,
    merchant_key: config.merchantKey,
    return_url: `${origin}/checkout/success`,
    cancel_url: `${origin}/checkout/cancel`,
    notify_url: `${origin}/api/checkout/webhook/payfast`,
    name_first: payload.customer.name.split(" ")[0] || "",
    name_last: payload.customer.name.split(" ").slice(1).join(" ") || "",
    email_address: payload.customer.email,
    cell_number: payload.customer.phone,
    m_payment_id: `pc_${Date.now()}`,
    amount: payload.total.toFixed(2),
    item_name: payload.items.map((i) => i.title).join(", ") || "PulseCart order",
    item_description: `PulseCart order ÔÇö ${payload.items.length} item(s)`,
    custom_str1: payload.customer.address,
    custom_str2: payload.customer.notes || "",
  };

  const signature = computePayFastSignature(payfastPayload, config.passphrase);
  const params = new URLSearchParams({ ...payfastPayload, signature });

  return json(
    {
      success: true,
      paymentUrl: `${base}?${params.toString()}`,
      orderId: payfastPayload.m_payment_id,
      gateway: "payfast",
    },
    200,
  );
}

/* -------------------------------------------------------------------------- */
/*  Paystack (fallback)                                                        */
/* -------------------------------------------------------------------------- */

async function createPaystackPayment(
  context: PagesContext,
  payload: OrderPayload,
  secretKey: string,
) {
  const origin = new URL(context.request.url).origin;

  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: payload.customer.email,
      amount: Math.round(payload.total * 100),
      currency: "ZAR",
      reference: `pc_${Date.now()}`,
      callback_url: `${origin}/checkout/success`,
      metadata: {
        customer_name: payload.customer.name,
        customer_phone: payload.customer.phone,
        address: payload.customer.address,
        items: payload.items,
      },
    }),
  });

  const data = (await response.json()) as {
    status?: boolean;
    message?: string;
    data?: { authorization_url?: string; reference?: string };
  };

  if (!data.status || !data.data?.authorization_url) {
    return json(
      { error: data.message || "Paystack initialization failed." },
      400,
    );
  }

  return json(
    {
      success: true,
      paymentUrl: data.data.authorization_url,
      orderId: data.data.reference,
      gateway: "paystack",
    },
    200,
  );
}

/* -------------------------------------------------------------------------- */
/*  PayFast signature helpers                                                  */
/* -------------------------------------------------------------------------- */

function pfEncode(value: string): string {
  return encodeURIComponent(value.trim())
    .replace(/%20/g, "+")
    .replace(/[!'()*~]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function computePayFastSignature(
  params: Record<string, string>,
  passphrase?: string,
): string {
  const lines = Object.entries(params)
    .filter(([key, value]) => key !== "signature" && value !== "")
    .map(([key, value]) => `${key}=${pfEncode(value)}`);

  if (passphrase) {
    lines.push(`passphrase=${pfEncode(passphrase)}`);
  }

  return md5(lines.join("&"));
}
