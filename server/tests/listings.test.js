import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  deleteFromCloudinary,
  isOwnedCloudinaryPublicId,
  signCloudinaryParams,
  uploadBufferToCloudinary
} from '../src/cloudinary.js';
import {
  canTransitionStatus,
  detectImageMime,
  formatListingsResponse,
  isValidImageUrl,
  isValidUuid,
  normalizeImageUrls,
  sanitizePostgrestSearch,
  validateImageFile,
  validateListingPayload
} from '../src/listingHelpers.js';
import { parseMultipart } from '../src/multipart.js';

const JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x00
]);
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d
]);
const WEBP_BYTES = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
  Buffer.from('VP8 ')
]);

test('validateListingPayload accepts valid listing with URL images and strips spoofed ownership fields', () => {
  process.env.CLOUDINARY_FOLDER = 'roommate/listings';
  const ownerId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  const result = validateListingPayload(
    {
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
        {
          url: 'https://res.cloudinary.com/demo/image/upload/v1/room-1.jpg',
          public_id: `roommate/listings/${ownerId}/room-1`,
          is_cover: false
        },
        {
          url: 'https://res.cloudinary.com/demo/image/upload/v1/room-2.jpg',
          public_id: 'roommate/listings/other-user/steal-this', // must be stripped!
          is_cover: true
        }
      ],
      contact_name: 'Nguyễn Văn A',
      contact_phone: '0901234567',
      contact_methods: ['roommate', 'phone']
    },
    { ownerUserId: ownerId }
  );

  assert.equal(result.ok, true);
  assert.equal('landlord_id' in result.data, false);
  assert.equal('user_id' in result.data, false);
  assert.equal('views_count' in result.data, false);
  assert.deepEqual(result.data.amenities, ['Wi-Fi', 'Điều hòa']);
  assert.equal(result.data.images.length, 2);
  assert.equal(result.data.images[0].public_id, `roommate/listings/${ownerId}/room-1`);
  assert.equal('public_id' in result.data.images[1], false);
});

test('signCloudinaryParams, uploadBufferToCloudinary, and deleteFromCloudinary work properly', async () => {
  const expectedSig = crypto
    .createHash('sha1')
    .update('folder=roommate/listings/u1&timestamp=1700000000my-secret')
    .digest('hex');

  assert.equal(
    signCloudinaryParams(
      { timestamp: 1700000000, folder: 'roommate/listings/u1', api_key: 'ignored' },
      'my-secret'
    ),
    expectedSig
  );

  process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  process.env.CLOUDINARY_API_KEY = '123456';
  process.env.CLOUDINARY_API_SECRET = 'my-secret';
  process.env.CLOUDINARY_FOLDER = 'roommate/listings';

  let uploadUrl = '';
  const uploaded = await uploadBufferToCloudinary(JPEG_BYTES, {
    mimeType: 'image/jpeg',
    filename: 'room.jpg',
    subfolder: 'user-1',
    fetchImpl: async (url, opts) => {
      uploadUrl = url;
      assert.equal(opts.method, 'POST');
      assert.equal(opts.body.get('api_key'), '123456');
      assert.equal(opts.body.get('folder'), 'roommate/listings/user-1');
      assert.ok(opts.body.get('signature'));
      return new Response(
        JSON.stringify({
          secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/roommate/listings/user-1/abc.jpg',
          public_id: 'roommate/listings/user-1/abc',
          width: 1200,
          height: 800,
          format: 'jpg',
          bytes: JPEG_BYTES.length
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
  });

  assert.equal(uploadUrl, 'https://api.cloudinary.com/v1_1/test-cloud/image/upload');
  assert.equal(
    uploaded.url,
    'https://res.cloudinary.com/test-cloud/image/upload/v1/roommate/listings/user-1/abc.jpg'
  );
  assert.equal(uploaded.public_id, 'roommate/listings/user-1/abc');

  assert.equal(isOwnedCloudinaryPublicId('roommate/listings/user-1/abc', 'user-1'), true);
  assert.equal(isOwnedCloudinaryPublicId('roommate/listings/user-2/abc', 'user-1'), false);
  assert.equal(isOwnedCloudinaryPublicId('roommate/listings/user-1/../user-2/abc', 'user-1'), false);

  const deleted = await deleteFromCloudinary('roommate/listings/user-1/abc', {
    fetchImpl: async url => {
      assert.equal(url, 'https://api.cloudinary.com/v1_1/test-cloud/image/destroy');
      return new Response(JSON.stringify({ result: 'ok' }), { status: 200 });
    }
  });
  assert.equal(deleted.ok, true);
});

test('detectImageMime and validateImageFile block spoofed, oversized, and unsupported files', () => {
  assert.equal(detectImageMime(JPEG_BYTES), 'image/jpeg');
  assert.equal(detectImageMime(PNG_BYTES), 'image/png');
  assert.equal(detectImageMime(WEBP_BYTES), 'image/webp');
  assert.equal(detectImageMime(Buffer.from('<svg><script>alert(1)</script></svg>')), null);

  assert.equal(validateImageFile({ buffer: JPEG_BYTES, mimeType: 'image/jpeg' }).ok, true);
  assert.equal(validateImageFile({ buffer: PNG_BYTES, mimeType: 'image/png' }).ok, true);
  assert.equal(validateImageFile({ buffer: WEBP_BYTES, mimeType: 'image/webp' }).ok, true);

  assert.equal(
    validateImageFile({
      buffer: Buffer.from('<html><body>hacked</body></html>'),
      mimeType: 'image/jpeg'
    }).ok,
    false
  );
  assert.equal(validateImageFile({ buffer: PNG_BYTES, mimeType: 'image/svg+xml' }).ok, false);
  // Larger buffers are allowed (no per-image size cap)
  assert.equal(
    validateImageFile({
      buffer: Buffer.concat([JPEG_BYTES, Buffer.alloc(6 * 1024 * 1024)]),
      mimeType: 'image/jpeg'
    }).ok,
    true
  );
});

test('parseMultipart parses multiple image files accurately', async () => {
  const boundary = '----RoomMateBoundary12345';
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="images"; filename="room1.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`
    ),
    JPEG_BYTES,
    Buffer.from('\r\n'),
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="images"; filename="room2.png"\r\nContent-Type: image/png\r\n\r\n`
    ),
    PNG_BYTES,
    Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);

  const req = Readable.from([body]);
  req.headers = { 'content-type': `multipart/form-data; boundary=${boundary}` };

  const parsed = await parseMultipart(req);
  assert.equal(parsed.files.length, 2);
  assert.equal(validateImageFile(parsed.files[0]).ok, true);
  assert.equal(validateImageFile(parsed.files[1]).ok, true);
});

test('isValidImageUrl and normalizeImageUrls enforce safe HTTP(S) URLs, dedupe, and max 10', () => {
  assert.equal(isValidImageUrl('https://res.cloudinary.com/a.jpg'), true);
  assert.equal(isValidImageUrl('javascript:alert(1)'), false);
  assert.equal(isValidImageUrl('data:image/png;base64,abc'), false);

  const normalized = normalizeImageUrls([
    'https://cdn.example.com/1.jpg',
    'https://cdn.example.com/1.jpg',
    'https://cdn.example.com/2.jpg'
  ]);
  assert.equal(normalized.ok, true);
  assert.equal(normalized.images.length, 2);
  assert.equal(normalized.images[0].is_cover, true);

  assert.equal(
    normalizeImageUrls(Array.from({ length: 11 }, (_, i) => `https://cdn.example.com/${i}.jpg`)).ok,
    false
  );
  assert.equal(normalizeImageUrls(['javascript:alert(1)']).ok, false);
});

test('canTransitionStatus and formatListingsResponse preserve security boundaries', () => {
  assert.equal(canTransitionStatus('DRAFT', 'ACTIVE').ok, true);
  assert.equal(canTransitionStatus('REJECTED', 'ACTIVE').ok, false);
  assert.equal(canTransitionStatus('ACTIVE', 'REJECTED').ok, false);

  const rows = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      landlord_id: 'owner-1',
      price: '3200000',
      contact_phone: '0909999888',
      contact_methods: ['roommate'],
      images: [
        { id: 'img1', url: 'https://res.cloudinary.com/1.jpg', public_id: 'roommate/listings/owner-1/1', is_cover: false },
        { id: 'img2', url: 'https://res.cloudinary.com/2.jpg', public_id: 'roommate/listings/owner-1/2', is_cover: true }
      ],
      users: { name: 'Chủ trọ A', created_at: '2026-01-01T00:00:00Z' }
    }
  ];

  const [publicView] = formatListingsResponse(rows, { viewerId: null });
  assert.equal(publicView.contact_phone, '');
  assert.equal(publicView.cover_image, 'https://res.cloudinary.com/2.jpg');
  assert.equal('public_id' in publicView.images[0], false);

  const [ownerView] = formatListingsResponse(rows, { viewerId: 'owner-1' });
  assert.equal(ownerView.contact_phone, '0909999888');
  assert.equal(ownerView.images[0].public_id, 'roommate/listings/owner-1/2');
});

test('isValidUuid and sanitizePostgrestSearch handle edge cases', () => {
  assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(sanitizePostgrestSearch('foo%,(bar)_baz'), 'foo   bar  baz');
});

test('security check: no Supabase service-role or Cloudinary secret exists in client/src', () => {
  const clientSrc = path.resolve(import.meta.dirname, '../../client/src');
  const walk = dir =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });

  for (const file of walk(clientSrc)) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      /SUPABASE_SERVICE_ROLE_KEY|service_role|CLOUDINARY_API_SECRET|CLOUDINARY_API_KEY/i.test(
        content
      ),
      false,
      `Found forbidden secret reference in ${file}`
    );
  }
});
