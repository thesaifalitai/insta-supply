import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import { supabase } from '@/lib/supabase';

const JobSchema = z.object({
  order_id: z.uuid(),
  shop_names: z.array(z.string()),
  shop_areas: z.array(z.string()),
  stops: z.number().int(),
  dropoff_area: z.string(),
  deadline: z.string(),
});
export type Job = z.infer<typeof JobSchema>;

/** Open jobs, with only what a driver may see before accepting (Q18). */
export function useJobBoard(enabled: boolean) {
  return useQuery({
    queryKey: ['job-board'],
    enabled,
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('job_board');
      if (error) throw error;
      return z.array(JobSchema).parse(data);
    },
  });
}

const ActiveSchema = z.object({
  id: z.uuid(),
  status: z.string(),
  delivery_address: z.string(),
  delivery_phone: z.string(),
  delivery_notes: z.string(),
  door_arrived_at: z.string().nullable(),
  order_parts: z.array(
    z.object({
      id: z.uuid(),
      status: z.string(),
      arrived_at: z.string().nullable(),
      code_attempts: z.number().int(),
      shops: z.object({
        name: z.string(),
        // Visible only while this driver is working the order (RLS).
        shop_locations: z.object({ address: z.string() }).nullable(),
      }),
      order_items: z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          quantity: z.number().int(),
          refunded: z.boolean(),
        }),
      ),
    }),
  ),
});
export type ActiveOrder = z.infer<typeof ActiveSchema>;

/** The driver's current order, if any. RLS only returns orders they're actively working. */
export function useActiveOrder() {
  return useQuery({
    queryKey: ['active-order'],
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orders')
        .select(
          'id, status, delivery_address, delivery_phone, delivery_notes, door_arrived_at, ' +
            'order_parts(id, status, arrived_at, code_attempts, ' +
            'shops(name, shop_locations(address)), order_items(id, name, quantity, refunded))',
        )
        .in('status', ['picking_up', 'out_for_delivery'])
        .maybeSingle();
      if (error) throw error;
      return data ? ActiveSchema.parse(data) : null;
    },
  });
}

/** One mutation hook for every driver RPC; refreshes the board and active order after. */
export function useDriverAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ fn, args }: { fn: string; args: Record<string, unknown> }) => {
      const { data, error } = await supabase.rpc(fn, args);
      if (error) throw error;
      return data as unknown;
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['active-order'] });
      queryClient.invalidateQueries({ queryKey: ['job-board'] });
    },
  });
}
