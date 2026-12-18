import Link from 'next/link';
import { Logo } from './Header';

const STACK = ['Next.js', 'Node.js', 'Kubernetes', 'Terraform', 'Ansible', 'Jenkins', 'SonarQube', 'Trivy', 'Prometheus', 'Grafana'];

export function Footer() {
  return (
    <footer className="ss-footer">
      <div className="ss-container">
        <div className="ss-footer__grid">
          <div>
            <Link href="/" className="ss-logo" aria-label="SecureShop home">
              <Logo />
            </Link>
            <p style={{ margin: '16px 0 0', maxWidth: '38ch', color: '#94a3b8' }}>
              A microservices storefront where every release is tested, scanned and deployed automatically, then rolled back if
              it fails.
            </p>
            <div className="ss-footer__stack">
              {STACK.map((s) => (
                <span key={s}>{s}</span>
              ))}
            </div>
          </div>
          <div>
            <h4>Shop</h4>
            <ul>
              <li>
                <Link href="/">All products</Link>
              </li>
              <li>
                <Link href="/cart">Cart</Link>
              </li>
              <li>
                <Link href="/orders">My orders</Link>
              </li>
            </ul>
          </div>
          <div>
            <h4>Platform</h4>
            <ul>
              <li>
                <Link href="/architecture#pipeline">CI/CD pipeline</Link>
              </li>
              <li>
                <Link href="/architecture#topology">Topology &amp; data flow</Link>
              </li>
              <li>
                <Link href="/architecture#services">Microservices</Link>
              </li>
              <li>
                <Link href="/architecture#tooling">DevSecOps tooling</Link>
              </li>
            </ul>
          </div>
          <div>
            <h4>Account</h4>
            <ul>
              <li>
                <Link href="/login">Sign in</Link>
              </li>
              <li>
                <Link href="/signup">Create account</Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="ss-footer__bottom">
          <span>© {new Date().getFullYear()} SecureShop · DevSecOps semester project</span>
          <span className="ss-spacer" />
          <span>Demo store: no real payments are taken.</span>
        </div>
      </div>
    </footer>
  );
}
