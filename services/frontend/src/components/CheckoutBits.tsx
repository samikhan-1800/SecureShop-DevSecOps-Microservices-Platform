import { Icon } from './Icon';

/** Progress indicator shared by the cart, checkout and confirmation views. */
export function CheckoutSteps({ step }: { step: 1 | 2 | 3 | 4 }) {
  const steps = ['Cart', 'Delivery', 'Payment', 'Confirmation'];
  return (
    <div className="ss-steps" aria-label={`Checkout step ${step} of ${steps.length}`}>
      {steps.map((s, i) => (
        <span key={s} style={{ display: 'contents' }}>
          {i > 0 && <hr />}
          <span className={i + 1 < step ? 'is-done' : i + 1 === step ? 'is-active' : ''}>
            <i>{i + 1 < step ? '✓' : i + 1}</i>
            {s}
          </span>
        </span>
      ))}
    </div>
  );
}

export function Assurance() {
  return (
    <div className="ss-assurance">
      <div>
        <Icon name="lock" size={16} /> Encrypted session, no card data stored
      </div>
      <div>
        <Icon name="truck" size={16} /> Free shipping on every order
      </div>
      <div>
        <Icon name="refresh" size={16} /> 30-day hassle-free returns
      </div>
    </div>
  );
}
