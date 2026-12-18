import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import { Shell } from '@/components/Shell';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'SecureShop Admin', template: '%s · SecureShop Admin' },
  description: 'SecureShop back office: orders, catalogue, customers and e-mail delivery.',
  robots: { index: false, follow: false },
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
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
