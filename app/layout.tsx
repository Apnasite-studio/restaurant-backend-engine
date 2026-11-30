import type { CSSProperties, ReactNode } from 'react';
import { brand } from '../client/brand';
import './styles.css';

export const metadata = { title: brand.name, description: 'Restaurant operations' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body style={{ '--accent': brand.accent } as CSSProperties}>{children}</body></html>;
}
