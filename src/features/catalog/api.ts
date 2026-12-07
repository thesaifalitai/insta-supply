import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';

import { supabase } from '@/lib/supabase';

export const ShopSchema = z.object({ id: z.uuid(), name: z.string(), area: z.string() });
export type Shop = z.infer<typeof ShopSchema>;

export const ProductSchema = z.object({
  id: z.uuid(),
  shop_id: z.uuid(),
  name: z.string(),
  price_cents: z.number().int().positive(),
  stock: z.number().int().nonnegative(),
});
export type Product = z.infer<typeof ProductSchema>;

const LiveProductSchema = ProductSchema.pick({ id: true, price_cents: true, stock: true });

/**
 * The current price and stock of the given products, straight from the database. A
 * product that is no longer sold is not returned: customers can only read active ones.
 */
export async function fetchLiveProducts(ids: string[]) {
  const { data, error } = await supabase
    .from('products')
    .select('id, price_cents, stock')
    .in('id', ids)
    .eq('active', true);
  if (error) throw error;
  return z.array(LiveProductSchema).parse(data);
}

export function useShops() {
  return useQuery({
    queryKey: ['shops'],
    queryFn: async () => {
      const { data, error } = await supabase.from('shops').select('id, name, area').order('name');
      if (error) throw error;
      return z.array(ShopSchema).parse(data);
    },
  });
}

export function useShopProducts(shopId: string) {
  return useQuery({
    queryKey: ['products', shopId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('products')
        .select('id, shop_id, name, price_cents, stock')
        .eq('shop_id', shopId)
        .eq('active', true)
        .order('name');
      if (error) throw error;
      return z.array(ProductSchema).parse(data);
    },
  });
}
