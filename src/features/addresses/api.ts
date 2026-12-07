import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import { supabase } from '@/lib/supabase';

import { type AddressForm, isAddressLimit, MAX_ADDRESSES, SavedAddressSchema } from './addresses';

const COLUMNS = 'id, label, address, area, phone, notes, is_default, last_used_at, created_at';
const KEY = ['addresses'];

export class AddressLimitError extends Error {
  constructor() {
    super(`You can save up to ${MAX_ADDRESSES} addresses. Delete one to add another.`);
  }
}

/** The signed-in customer's saved addresses. Row level security returns only their own. */
export function useAddresses() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('addresses')
        .select(COLUMNS)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return z.array(SavedAddressSchema).parse(data);
    },
  });
}

function toRow(form: AddressForm) {
  return {
    label: form.label.trim(),
    address: form.address.trim(),
    area: form.area.trim(),
    phone: form.phone.trim(),
    notes: form.notes.trim(),
  };
}

/** Add an address, or change one when an id is given. */
export function useSaveAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, form }: { id?: string; form: AddressForm }) => {
      const { error } = id
        ? await supabase.from('addresses').update(toRow(form)).eq('id', id)
        : await supabase.from('addresses').insert(toRow(form));
      if (isAddressLimit(error)) throw new AddressLimitError();
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

/** Mark one address as the default. The database takes the mark off the previous one. */
export function useSetDefaultAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('addresses').update({ is_default: true }).eq('id', id);
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

/** Delete a saved address. Orders keep their own copy, so none of them changes. */
export function useDeleteAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('addresses').delete().eq('id', id);
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
