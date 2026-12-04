/**
 * iKhokha payment callback endpoint.
 *
 * We acknowledge the callback so iKhokha stops retrying, but we do NOT treat the
 * order as paid here yet: signature verification and order status updates still
 * need to be wired up. The buyer is only told a payment succeeded after the
 * gateway itself confirms it on the hosted checkout page.
 */
export async function onRequestPost(context: { request: Request }) {
  try {
    await context.request.text();
  } catch {
    // Empty or malformed callbacks are still acknowledged.
  }

  return new Response("OK", {
    status: 200,
    headers: { "Content-Type": "text/plain" },
  });
}
