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

const LedgerSchema = z.object({
  id: z.number().int(),
  kind: z.string(),
  amount_cents: z.number().int(),
  created_at: z.string(),
});
const ClaimSchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  status: z.string(),
  note: z.string().nullable(),
  created_at: z.string(),
  order_items: z.object({ name: z.string(), quantity: z.number().int() }),
});
export type ShopClaim = z.infer<typeof ClaimSchema>;

/** What the shop is owed (append-only ledger) and its claims. RLS: own rows only. */
export function useShopMoney() {
  return useQuery({
    queryKey: ['shop-money'],
    refetchInterval: 15000,
    queryFn: async () => {
      const [ledger, claims] = await Promise.all([
        supabase
          .from('ledger_entries')
          .select('id, kind, amount_cents, created_at')
          .order('id', { ascending: false })
          .limit(100),
        supabase
          .from('claims')
          .select('id, kind, status, note, created_at, order_items(name, quantity)')
          .order('created_at', { ascending: false })
          .limit(50),
      ]);
      if (ledger.error) throw ledger.error;
      if (claims.error) throw claims.error;
      return {
        ledger: z.array(LedgerSchema).parse(ledger.data),
        claims: z.array(ClaimSchema).parse(claims.data),
      };
    },
  });
}

export function useRespondClaim() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (args: { claimId: string; confirm: boolean }) => {
      const { error } = await supabase.rpc('respond_claim', {
        p_claim: args.claimId,
        p_confirm: args.confirm,
      });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['shop-money'] }),
  });
}
