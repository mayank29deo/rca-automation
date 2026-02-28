import './globals.css';

export const metadata = {
  title: 'RCA Dashboard',
  description: 'Dashboard for RCA Automation',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
