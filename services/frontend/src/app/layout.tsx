import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Header } from '@/components/Header';
import { Providers } from '@/components/Providers';
import { Splash } from '@/components/Splash';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'SecureShop', template: '%s · SecureShop' },
  description: 'SecureShop - a microservices storefront deployed through a fully automated DevSecOps pipeline.',
};

export const viewport: Viewport = {
  themeColor: '#16131c',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <Splash />
          <Header />
          <main className="ss-main">{children}</main>
          <footer className="ss-footer">
            <div className="ss-container ss-row">
              <span>© SecureShop - DevSecOps semester project</span>
              <span className="ss-spacer" />
              <Link href="/architecture">How this is built →</Link>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
