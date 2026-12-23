import { supabase } from './client';
import { refusalStatus } from './functions';

/** Sends a letter to the archive. `status` is the refusal's: 429 too many, 400 not accepted; none when the server wasn't reached. */
export const sendContactMessage = async (
  letter: { name: string; email: string; subject: string; message: string; website: string },
): Promise<{ ok: boolean; status?: number }> => {
  const { data, error } = await supabase.functions.invoke('contact-email', { body: letter });
  if (!error && data?.ok === true) return { ok: true };
  console.error('The letter was not sent:', error ?? data);
  return { ok: false, status: refusalStatus(error) };
};
