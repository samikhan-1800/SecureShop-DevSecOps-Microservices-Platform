import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { MainShell } from '@/components/MainShell';
import { Providers } from '@/components/Providers';
import { Splash } from '@/components/Splash';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'SecureShop: secure commerce on Kubernetes', template: '%s · SecureShop' },
  description:
    'SecureShop is a microservices storefront on Kubernetes, shipped by a fully automated DevSecOps pipeline with quality gates, image scanning, E2E tests and auto-rollback.',
};

export const viewport: Viewport = {
  themeColor: '#13254d',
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
          <MainShell>{children}</MainShell>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
