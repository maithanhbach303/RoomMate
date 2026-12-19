import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL?.trim();
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

console.log('SUPABASE URL EXISTS:', !!url);
console.log('SUPABASE URL FORMAT:', url?.startsWith('https://'));
console.log('SUPABASE KEY EXISTS:', !!serviceKey);
console.log('SUPABASE KEY LENGTH:', serviceKey?.length);

if (!url || !serviceKey) {
  throw new Error('Missing Supabase environment variables');
}

const db = createClient(url, serviceKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
});

export default db;