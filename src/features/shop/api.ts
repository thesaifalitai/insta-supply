import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import { supabase } from '@/lib/supabase';

const PartSchema = z.object({
  id: z.uuid(),
  order_id: z.uuid(),
  status: z.string(),
  subtotal_cents: z.number().int(),
  customer_label: z.string(),
  created_at: z.string(),
  order_items: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      quantity: z.number().int(),
      unit_price_cents: z.number().int(),
      flag: z.string().nullable(),
    }),
  ),
  // RLS returns the code only to the shop that owns the part (Q7).
  part_codes: z.object({ pickup_code: z.string() }).nullable(),
});
export type ShopPart = z.infer<typeof PartSchema>;

/** The signed-in shop's parts. RLS limits rows to this shop (Q17). */
export function useShopParts() {
  return useQuery({
    queryKey: ['shop-parts'],
    refetchInterval: 5000, // replaced by Realtime with tracking (step 10)
    queryFn: async () => {
      const { data, error } = await supabase
        .from('order_parts')
        .select(
          'id, order_id, status, subtotal_cents, customer_label, created_at, ' +
            'order_items(id, name, quantity, unit_price_cents, flag), part_codes(pickup_code)',
        )
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return z.array(PartSchema).parse(data);
    },
  });
}

export function useRespond() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (args: { partId: string; accept: boolean; unavailable: string[] }) => {
      const { error } = await supabase.rpc('shop_respond', {
        p_part: args.partId,
        p_accept: args.accept,
        p_unavailable: args.unavailable,
      });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['shop-parts'] }),
  });
}
