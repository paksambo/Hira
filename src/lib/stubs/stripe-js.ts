// Safe no-op stub for optional @stripe/stripe-js imports pulled transitively
// by @privy-io/react-auth -> @stripe/crypto when Stripe onramp is unused.
export async function loadStripe(): Promise<null> {
  return null;
}

const stripeStub = { loadStripe };

export default stripeStub;
