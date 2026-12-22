import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL?.trim();
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

if (!url || !serviceKey) {
  console.error('❌ Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY trong server/.env');
  process.exit(1);
}

const db = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const REQUIRED_LISTING_COLUMNS = [
  'id',
  'user_id',
  'landlord_id',
  'title',
  'description',
  'property_type',
  'price',
  'deposit',
  'area',
  'bedrooms',
  'bathrooms',
  'max_occupants',
  'furnished',
  'province',
  'district',
  'ward',
  'address',
  'location_note',
  'electricity_price',
  'water_price',
  'internet_fee',
  'service_fee',
  'other_fees',
  'payment_cycle',
  'amenities',
  'images',
  'contact_name',
  'contact_phone',
  'contact_methods',
  'status',
  'views_count',
  'created_at',
  'updated_at'
];

async function run() {
  console.log('🔍 Đang kiểm tra schema Supabase...');
  let hasError = false;

  // 1. Check listings columns
  const { error: listingsErr } = await db
    .from('listings')
    .select(REQUIRED_LISTING_COLUMNS.join(','))
    .limit(1);

  if (listingsErr) {
    console.error('❌ Bảng public.listings chưa đủ cột:', listingsErr.message);
    hasError = true;
  } else {
    console.log(`✅ Bảng public.listings: đủ ${REQUIRED_LISTING_COLUMNS.length} cột bắt buộc.`);
  }

  // 2. Check favorites table
  const { error: favErr } = await db.from('favorites').select('user_id,listing_id').limit(1);
  if (favErr) {
    console.error('❌ Bảng public.favorites chưa tồn tại hoặc lỗi:', favErr.message);
    hasError = true;
  } else {
    console.log('✅ Bảng public.favorites: sẵn sàng.');
  }

  // 3. Check core tables
  for (const tbl of ['users', 'profiles', 'messages']) {
    const { error } = await db.from(tbl).select('*').limit(1);
    if (error) {
      console.error(`❌ Bảng public.${tbl}:`, error.message);
      hasError = true;
    } else {
      console.log(`✅ Bảng public.${tbl}: sẵn sàng.`);
    }
  }

  if (hasError) {
    console.log('\n👉 Hãy chạy file sau trong Supabase Dashboard → SQL Editor:');
    console.log('   supabase/migrations/20261222_landlord_listings.sql');
    process.exit(1);
  }

  console.log('\n🎉 Schema Supabase đã hoàn chỉnh và sẵn sàng dùng cho RoomMate (lưu ảnh bằng URL)!');
}

run().catch(err => {
  console.error('❌ Lỗi kiểm tra:', err?.message || err);
  process.exit(1);
});
