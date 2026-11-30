'use client';
export function PrintButton() {
  return <button className="no-print" type="button" onClick={() => window.print()}>Print document</button>;
}
