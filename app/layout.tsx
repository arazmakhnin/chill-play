import type { Metadata, Viewport } from 'next';
import './globals.css';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://chill-play.lakearo-8d8.workers.dev';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'Chill & Play — теннисный турнир',
  description: 'Расписание, live-счёт и результаты парного теннисного турнира.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Chill & Play', statusBarStyle: 'default' },
  openGraph: {
    title: 'Chill & Play',
    description: 'Live-счёт и результаты парного теннисного турнира.',
    type: 'website',
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'Chill & Play — парный теннисный турнир' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Chill & Play',
    description: 'Live-счёт и результаты парного теннисного турнира.',
    images: ['/og.png'],
  },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#fbfaf9' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ru"><body>{children}</body></html>;
}
