import type { Menu } from '../lib/view';

// Forks can supply their own menu photography and sections here.
export const menuPresentation: Record<string, { image: string; section: string }> = {
  'masala dosa': { image: '/menu/dosa.jpg', section: 'Kitchen' },
  'filter coffee': { image: '/menu/coffee.jpg', section: 'Drinks' },
  'paneer wrap': { image: '/menu/wrap.jpg', section: 'Kitchen' },
};

export function presentMenuItem(item: Menu) {
  const fallback = menuPresentation[item.presentation_key ?? item.name.trim().toLowerCase()];
  return {
    image: item.has_photo ? '/menu-photo/' + item.id : fallback?.image ?? '',
    section: item.category || fallback?.section || 'Menu',
  };
}
