'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { CATEGORIES, type Category } from '@/lib/supabase';

// Set once in the root layout from the server. Components without the provider (or while it is
// unset) fall back to every section, so the navigation can never come up empty.
const ActiveCategoriesContext = createContext<string[] | null>(null);

export function ActiveCategoriesProvider({ slugs, children }: { slugs: string[]; children: ReactNode }) {
  return <ActiveCategoriesContext.Provider value={slugs}>{children}</ActiveCategoriesContext.Provider>;
}

/** The sections to show in public menus: those with at least one published article. */
export function useActiveCategories(): Category[] {
  const slugs = useContext(ActiveCategoriesContext);
  if (!slugs) return CATEGORIES;
  const filtered = CATEGORIES.filter((c) => slugs.includes(c.slug));
  return filtered.length > 0 ? filtered : CATEGORIES;
}
