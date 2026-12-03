const CHECKOUT_SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js'

export interface RazorpaySuccess {
  razorpay_payment_id: string
  razorpay_subscription_id: string
  razorpay_signature: string
}

interface RazorpayOptions {
  key: string
  subscription_id: string
  name: string
  description: string
  prefill?: { email?: string; name?: string }
  theme?: { color?: string }
  handler: (response: RazorpaySuccess) => void
  modal?: { ondismiss?: () => void }
}

interface RazorpayInstance {
  open(): void
  on(
    event: 'payment.failed',
    handler: (response: { error?: { description?: string } }) => void,
  ): void
}

type RazorpayConstructor = new (options: RazorpayOptions) => RazorpayInstance

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor
  }
}

let loading: Promise<RazorpayConstructor> | null = null

/** Loads Razorpay Checkout once per page. */
export function loadRazorpayCheckout(): Promise<RazorpayConstructor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay)
  loading ??= new Promise<RazorpayConstructor>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = CHECKOUT_SCRIPT
    script.async = true
    script.onload = () => {
      if (window.Razorpay) resolve(window.Razorpay)
      else reject(new Error('Razorpay Checkout did not load.'))
    }
    script.onerror = () => {
      loading = null
      script.remove()
      reject(
        new Error('Razorpay Checkout could not be reached. Check the connection and try again.'),
      )
    }
    document.head.appendChild(script)
  })
  return loading
}

export type CheckoutOutcome =
  | { kind: 'paid'; response: RazorpaySuccess }
  | { kind: 'dismissed' }
  | { kind: 'failed'; message: string }

/**
 * Opens Checkout for a subscription and settles when the person pays, closes
 * it, or the payment fails. Checkout stays open after a failure so the person
 * can retry; only paying or closing settles it then.
 */
export async function openRazorpayCheckout(input: {
  keyId: string
  subscriptionId: string
  businessName: string
  planName: string
  prefill: { email: string | null; name: string | null }
}): Promise<CheckoutOutcome> {
  const Razorpay = await loadRazorpayCheckout()
  return new Promise<CheckoutOutcome>((resolve) => {
    let lastFailure: string | null = null
    const checkout = new Razorpay({
      key: input.keyId,
      subscription_id: input.subscriptionId,
      name: input.businessName,
      description: input.planName,
      prefill: {
        ...(input.prefill.email ? { email: input.prefill.email } : {}),
        ...(input.prefill.name ? { name: input.prefill.name } : {}),
      },
      handler: (response) => resolve({ kind: 'paid', response }),
      modal: {
        ondismiss: () =>
          resolve(lastFailure ? { kind: 'failed', message: lastFailure } : { kind: 'dismissed' }),
      },
    })
    checkout.on('payment.failed', (response) => {
      lastFailure = response.error?.description ?? 'The payment did not go through.'
    })
    checkout.open()
  })
}
