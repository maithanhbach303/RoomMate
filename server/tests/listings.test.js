import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canTransitionStatus,
  formatListingsResponse,
  isValidImageUrl,
  isValidUuid,
  normalizeImageUrls,
  sanitizePostgrestSearch,
  validateListingPayload
} from '../src/listingHelpers.js';

test('validateListingPayload accepts valid listing with URL images and strips spoofed ownership fields', () => {
  const result = validateListingPayload({
    landlord_id: '00000000-0000-0000-0000-000000000099',
    user_id: '00000000-0000-0000-0000-000000000099',
    views_count: 999999,
    title: 'Phòng trọ thoáng mát gần ĐH Bách Khoa',
    description: 'Phòng rộng 25m2, có máy lạnh, ban công thoáng mát, an ninh 24/7, giờ giấc tự do.',
    property_type: 'Phòng trọ',
    furnished: 'Có nội thất',
    price: 3500000,
    deposit: 3500000,
    area: 25,
    bedrooms: 1,
    bathrooms: 1,
    max_occupants: 2,
    province: 'TP. Hồ Chí Minh',
    district: 'Bình Thạnh',
    ward: 'Phường 25',
    address: '123 Điện Biên Phủ',
    electricity_price: 3500,
    water_price: 100000,
    internet_fee: 100000,
    service_fee: 50000,
    amenities: ['Wi-Fi', 'Điều hòa', 'Wi-Fi'],
    images: [
      'https://images.example.com/room-1.jpg',
      { url: 'https://images.example.com/room-2.jpg', is_cover: true }
    ],
    contact_name: 'Nguyễn Văn A',
    contact_phone: '0901234567',
    contact_methods: ['roommate', 'phone']
  });

  assert.equal(result.ok, true);
  assert.equal('landlord_id' in result.data, false);
  assert.equal('user_id' in result.data, false);
  assert.equal('views_count' in result.data, false);
  assert.deepEqual(result.data.amenities, ['Wi-Fi', 'Điều hòa']);
  assert.equal(result.data.city, 'TP. Hồ Chí Minh');
  assert.equal(result.data.room_type, 'Phòng trọ');
  assert.equal(result.data.images.length, 2);
  assert.equal(result.data.images[0].is_cover, false);
  assert.equal(result.data.images[1].is_cover, true);
});

test('validateListingPayload allows incomplete draft when title exists', () => {
  const result = validateListingPayload(
    { title: 'Nháp phòng Quận 1', price: 0, description: '' },
    { isDraft: true }
  );
  assert.equal(result.ok, true);
  assert.equal(result.data.price, 0);
  assert.equal(result.data.area, null);
});

test('validateListingPayload rejects invalid publish payload', () => {
  const badPrice = validateListingPayload({
    title: 'Phòng đẹp giá rẻ',
    description: 'Mô tả đầy đủ hơn hai mươi ký tự cho phòng trọ này.',
    price: 0,
    area: 20,
    province: 'Hà Nội',
    district: 'Cầu Giấy',
    contact_name: 'Lan'
  });
  assert.equal(badPrice.ok, false);

  const badArea = validateListingPayload({
    title: 'Phòng đẹp giá rẻ',
    description: 'Mô tả đầy đủ hơn hai mươi ký tự cho phòng trọ này.',
    price: 3000000,
    area: -5,
    province: 'Hà Nội',
    district: 'Cầu Giấy',
    contact_name: 'Lan'
  });
  assert.equal(badArea.ok, false);

  const badImage = validateListingPayload({
    title: 'Phòng đẹp giá rẻ',
    description: 'Mô tả đầy đủ hơn hai mươi ký tự cho phòng trọ này.',
    price: 3000000,
    area: 20,
    province: 'Hà Nội',
    district: 'Cầu Giấy',
    contact_name: 'Lan',
    images: ['javascript:alert(1)']
  });
  assert.equal(badImage.ok, false);
});

test('isValidImageUrl and normalizeImageUrls enforce safe HTTP(S) URLs, dedupe, cap at 10, and pick cover', () => {
  assert.equal(isValidImageUrl('https://cdn.example.com/a.jpg'), true);
  assert.equal(isValidImageUrl('http://cdn.example.com/b.png'), true);
  assert.equal(isValidImageUrl('javascript:alert(1)'), false);
  assert.equal(isValidImageUrl('data:image/png;base64,abc'), false);
  assert.equal(isValidImageUrl('ftp://example.com/a.jpg'), false);
  assert.equal(isValidImageUrl('not-a-url'), false);

  const normalized = normalizeImageUrls([
    'https://cdn.example.com/1.jpg',
    'https://cdn.example.com/1.jpg', // duplicate
    'https://cdn.example.com/2.jpg'
  ]);
  assert.equal(normalized.ok, true);
  assert.equal(normalized.images.length, 2);
  assert.equal(normalized.images[0].is_cover, true);
  assert.equal(normalized.images[1].is_cover, false);

  // Exceeding 10 images fails cleanly
  const tooMany = normalizeImageUrls(
    Array.from({ length: 11 }, (_, i) => `https://cdn.example.com/${i}.jpg`)
  );
  assert.equal(tooMany.ok, false);

  // Unsafe URL fails cleanly
  assert.equal(normalizeImageUrls(['javascript:alert(1)']).ok, false);
});

test('canTransitionStatus enforces landlord authorization boundaries', () => {
  assert.equal(canTransitionStatus('DRAFT', 'ACTIVE').ok, true);
  assert.equal(canTransitionStatus('ACTIVE', 'HIDDEN').ok, true);
  assert.equal(canTransitionStatus('HIDDEN', 'ACTIVE').ok, true);
  assert.equal(canTransitionStatus('ACTIVE', 'RENTED').ok, true);
  assert.equal(canTransitionStatus('RENTED', 'ACTIVE').ok, true);
  assert.equal(canTransitionStatus('REJECTED', 'PENDING').ok, true);
  assert.equal(canTransitionStatus('REJECTED', 'DRAFT').ok, true);

  assert.equal(canTransitionStatus('ACTIVE', 'REJECTED').ok, false);
  assert.equal(canTransitionStatus('REJECTED', 'ACTIVE').ok, false);
  assert.equal(canTransitionStatus('ACTIVE', 'INVALID').ok, false);
});

test('formatListingsResponse sorts cover URL first and respects phone privacy settings', () => {
  const rows = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      landlord_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      price: '3200000',
      contact_phone: '0909999888',
      contact_methods: ['roommate'],
      images: [
        { id: 'img1', url: 'https://cdn.example.com/1.jpg', is_cover: false },
        { id: 'img2', url: 'https://cdn.example.com/2.jpg', is_cover: true },
        { id: 'bad', url: 'javascript:alert(1)', is_cover: false }
      ],
      users: { name: 'Chủ trọ A', created_at: '2026-01-01T00:00:00Z' }
    }
  ];

  const [publicView] = formatListingsResponse(rows, { viewerId: null });
  assert.equal(publicView.contact_phone, '');
  assert.equal(publicView.cover_image, 'https://cdn.example.com/2.jpg');
  assert.equal(publicView.images.length, 2); // bad URL filtered out

  const [ownerView] = formatListingsResponse(rows, {
    viewerId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  });
  assert.equal(ownerView.contact_phone, '0909999888');
});

test('isValidUuid and sanitizePostgrestSearch handle edge cases', () => {
  assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(sanitizePostgrestSearch('foo%,(bar)_baz'), 'foo   bar  baz');
});

test('security check: no Supabase service-role key reference exists in client/src', () => {
  const clientSrc = path.resolve(import.meta.dirname, '../../client/src');
  const walk = dir =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });

  for (const file of walk(clientSrc)) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      /SUPABASE_SERVICE_ROLE_KEY|service_role/i.test(content),
      false,
      `Found forbidden service-role reference in ${file}`
    );
  }
});
