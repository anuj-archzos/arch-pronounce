import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Pronunciation Check',
  description: 'Upload or record speech and get pronunciation feedback in seconds.'
};

export default function RootLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
