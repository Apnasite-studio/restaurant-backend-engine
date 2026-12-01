export type Line = { id: string; name: string; quantity: number; unitPricePaise: number };
export type Menu = { id: string; name: string; price_paise: number; available: boolean; category?: string | null; display_order?: number; presentation_key?: string; has_photo?: boolean };
export type Order = { id: string; status: 'new' | 'preparing' | 'ready' | 'completed'; lines: Line[]; subtotal_paise: number };
export type Ticket = Pick<Order, 'id' | 'status'> & { created_at: string; lines: Pick<Line, 'name' | 'quantity'>[] };
export type Staff = { id: string; email: string; role: string };
export type Workspace = { outlet: { id: string; name: string; kitchen_enabled: boolean }; restaurant: string; owner: boolean; counter: boolean; kitchen: boolean; corrections: boolean; live: boolean };
export type Document = {
  id: string;
  kind: 'demo_receipt' | 'demo_correction' | 'tax_invoice' | 'credit_note';
  number: string;
  snapshot: {
    merchant: { name: string; address?: string; gstin?: string; stateCode?: string };
    lines: Line[]; subtotalPaise: number; totalPaise: number; issueDate: string; outlet: string;
    tender?: string; reason?: string; originalNumber?: string; originalIssueDate?: string;
    sac?: string; taxBps?: number; cgstPaise?: number; sgstPaise?: number;
  };
};
export const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
export const shortOrder = (id: string) => id.slice(0, 8).toUpperCase();
