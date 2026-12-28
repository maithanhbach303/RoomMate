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

  // 3b. Check real-time chat tables and extended message columns
  const { error: convErr } = await db
    .from('conversations')
    .select('id,user_a_id,user_b_id,last_message_body,last_message_at')
    .limit(1);
  if (convErr) {
    console.error('❌ Bảng public.conversations chưa sẵn sàng:', convErr.message);
    hasError = true;
  } else {
    console.log('✅ Bảng public.conversations: sẵn sàng.');
  }

  const { error: partErr } = await db
    .from('conversation_participants')
    .select('conversation_id,user_id,last_read_at')
    .limit(1);
  if (partErr) {
    console.error('❌ Bảng public.conversation_participants chưa sẵn sàng:', partErr.message);
    hasError = true;
  } else {
    console.log('✅ Bảng public.conversation_participants: sẵn sàng.');
  }

  const { error: msgExtErr } = await db
    .from('messages')
    .select('id,conversation_id,status,delivered_at,read_at,client_temp_id')
    .limit(1);
  if (msgExtErr) {
    console.error('❌ Cột real-time chat trên public.messages chưa đủ:', msgExtErr.message);
    hasError = true;
  } else {
    console.log('✅ Bảng public.messages: đủ cột trạng thái real-time.');
  }

  // 3c. Check phone verification columns & table
  const { error: userPhoneErr } = await db
    .from('users')
    .select('id,phone_number,phone_verified,phone_verified_at')
    .limit(1);
  if (userPhoneErr) {
    console.error('❌ Cột xác minh SĐT trên public.users chưa đủ:', userPhoneErr.message);
    hasError = true;
  } else {
    console.log('✅ Bảng public.users: đủ cột phone_number, phone_verified, phone_verified_at.');
  }

  const { error: otpTableErr } = await db
    .from('phone_verification_sessions')
    .select('id,phone_number,purpose,status')
    .limit(1);
  if (otpTableErr) {
    console.error('❌ Bảng public.phone_verification_sessions chưa sẵn sàng:', otpTableErr.message);
    hasError = true;
  } else {
    console.log('✅ Bảng public.phone_verification_sessions: sẵn sàng.');
  }

  if (hasError) {
    console.log('\n👉 Hãy chạy các file migration trong Supabase Dashboard → SQL Editor:');
    console.log('   - supabase/migrations/20261222_landlord_listings.sql');
    console.log('   - supabase/migrations/20261227_realtime_chat.sql');
    console.log('   - supabase/migrations/20261228_phone_verification.sql');
    process.exit(1);
  }

  // 4. Check Twilio Verify SMS config (non-blocking info)
  const hasTwilio = Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_VERIFY_SERVICE_SID?.trim()
  );
  if (hasTwilio) {
    console.log('✅ Twilio Verify SMS: đã cấu hình đủ biến môi trường.');
  } else {
    console.warn(
      '⚠️ Twilio Verify SMS: chưa điền TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_VERIFY_SERVICE_SID (chế độ dev mock chỉ bật khi NODE_ENV !== production).'
    );
  }

  // 4. Check Cloudinary config (non-blocking info)
  const hasCloudinary = Boolean(
    process.env.CLOUDINARY_CLOUD_NAME?.trim() &&
      process.env.CLOUDINARY_API_KEY?.trim() &&
      process.env.CLOUDINARY_API_SECRET?.trim()
  );
  if (hasCloudinary) {
    console.log('✅ Cloudinary: đã cấu hình đủ biến môi trường.');
  } else {
    console.warn(
      '⚠️ Cloudinary: chưa điền CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET trong server/.env (cần để upload ảnh trực tiếp).'
    );
  }

  console.log('\n🎉 Schema Supabase đã hoàn chỉnh và sẵn sàng dùng cho RoomMate (ảnh upload Cloudinary, lưu URL trong JSONB)!');
}

run().catch(err => {
  console.error('❌ Lỗi kiểm tra:', err?.message || err);
  process.exit(1);
});
