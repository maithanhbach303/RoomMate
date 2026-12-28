import crypto from 'node:crypto';
import { isOwnedCloudinaryPublicId } from './cloudinary.js';

export const PROPERTY_TYPES = [
  'Phòng trọ',
  'Căn hộ mini',
  'Căn hộ',
  'Nhà nguyên căn',
  'Ký túc xá'
];

export const FURNISHED_OPTIONS = [
  'Có nội thất',
  'Không nội thất',
  'Nội thất cơ bản'
];

export const LISTING_STATUSES = [
  'DRAFT',
  'PENDING',
  'ACTIVE',
  'REJECTED',
  'HIDDEN',
  'RENTED'
];

export const PAYMENT_CYCLES = [
  'Hàng tháng',
  'Mỗi 2 tháng',
  'Mỗi 3 tháng',
  'Mỗi 6 tháng',
  'Thỏa thuận'
];

export const CONTACT_METHODS = ['roommate', 'phone', 'zalo'];

export const ALLOWED_IMAGE_MIMES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp']
]);

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMAGES_PER_LISTING = 10;
export const MAX_IMAGE_URL_LENGTH = 2000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHONE_RE = /^[0-9+\-.\s()]{8,20}$/;

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function cleanText(value, maxLength = 2000) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

/**
 * Verifies real image format via magic bytes (prevents MIME spoofing).
 */
export function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

export function validateImageFile({ buffer, mimeType, size }) {
  const actualSize = buffer ? buffer.length : size;
  if (!Buffer.isBuffer(buffer) || actualSize === 0) {
    return { ok: false, error: 'Tệp hình ảnh trống hoặc không hợp lệ.' };
  }
  if (actualSize > MAX_IMAGE_SIZE_BYTES) {
    return { ok: false, error: 'Mỗi ảnh không được vượt quá 5MB.' };
  }
  const declared = String(mimeType || '').toLowerCase().trim();
  const normalizedDeclared = declared === 'image/jpg' ? 'image/jpeg' : declared;
  if (!ALLOWED_IMAGE_MIMES.has(normalizedDeclared)) {
    return { ok: false, error: 'Chỉ hỗ trợ ảnh định dạng JPG, PNG hoặc WebP.' };
  }
  const detected = detectImageMime(buffer);
  if (!detected || detected !== normalizedDeclared) {
    return { ok: false, error: 'Nội dung tệp không khớp định dạng ảnh hợp lệ (JPG/PNG/WebP).' };
  }
  return {
    ok: true,
    mimeType: detected,
    extension: ALLOWED_IMAGE_MIMES.get(detected),
    size: actualSize
  };
}

/**
 * Strictly validates that an image URL uses http: or https: (blocks javascript:, data:, etc.).
 */
export function isValidImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_URL_LENGTH) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Normalizes and validates an array of image URLs or image objects.
 * Accepts: ["https://..."] OR [{ id?, url, is_cover?, name?, public_id? }]
 * When `ownerUserId` is passed, only keeps `public_id` if it belongs to that user's Cloudinary folder.
 */
export function normalizeImageUrls(
  rawImages,
  { maxCount = MAX_IMAGES_PER_LISTING, ownerUserId = null, allowAnyPublicId = false } = {}
) {
  if (rawImages === undefined || rawImages === null) {
    return { ok: true, images: [] };
  }
  if (!Array.isArray(rawImages)) {
    return { ok: false, error: 'Danh sách hình ảnh không hợp lệ.' };
  }

  const normalized = [];
  const seenUrls = new Set();

  for (const entry of rawImages) {
    const url = typeof entry === 'string' ? entry.trim() : String(entry?.url || '').trim();
    if (!url) continue;

    if (!isValidImageUrl(url)) {
      return {
        ok: false,
        error: `URL ảnh không hợp lệ (chỉ chấp nhận http:// hoặc https://): ${url.slice(0, 80)}`
      };
    }

    if (seenUrls.has(url)) continue;
    seenUrls.add(url);

    if (normalized.length >= maxCount) {
      return {
        ok: false,
        error: `Mỗi tin đăng chỉ được lưu tối đa ${maxCount} ảnh.`
      };
    }

    const rawPublicId =
      typeof entry === 'object' && typeof entry?.public_id === 'string'
        ? entry.public_id.trim().slice(0, 250)
        : '';
    const safePublicId =
      rawPublicId && (allowAnyPublicId || isOwnedCloudinaryPublicId(rawPublicId, ownerUserId))
        ? rawPublicId
        : '';

    const item = {
      id:
        typeof entry === 'object' && entry?.id && typeof entry.id === 'string'
          ? entry.id.slice(0, 80)
          : crypto.randomUUID(),
      url,
      is_cover: typeof entry === 'object' ? Boolean(entry?.is_cover) : false,
      name: typeof entry === 'object' ? cleanText(entry?.name || '', 120) : ''
    };
    if (safePublicId) item.public_id = safePublicId;

    normalized.push(item);
  }

  // Ensure exactly one cover image when array is non-empty
  if (normalized.length > 0) {
    let coverAssigned = false;
    for (const img of normalized) {
      if (img.is_cover && !coverAssigned) {
        coverAssigned = true;
      } else {
        img.is_cover = false;
      }
    }
    if (!coverAssigned) normalized[0].is_cover = true;
  }

  return { ok: true, images: normalized };
}

function parseNonNegativeNumber(value, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return NaN;
  return num;
}

function parseNonNegativeInt(value, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0) return NaN;
  return num;
}

/**
 * Validates and normalizes listing creation/update payload.
 * Never reads landlord_id / user_id / views_count from client input.
 */
export function validateListingPayload(body = {}, { isDraft = false, ownerUserId = null } = {}) {
  const errors = [];

  const title = cleanText(body.title, 180);
  const description = cleanText(body.description, 5000);
  const property_type = cleanText(body.property_type || body.room_type || 'Phòng trọ', 60);
  const furnished = cleanText(body.furnished || 'Nội thất cơ bản', 60);
  const province = cleanText(body.province || body.city || '', 120);
  const district = cleanText(body.district || '', 120);
  const ward = cleanText(body.ward || '', 120);
  const address = cleanText(body.address || '', 250);
  const location_note = cleanText(body.location_note || '', 500);
  const other_fees = cleanText(body.other_fees || '', 500);
  const payment_cycle = cleanText(body.payment_cycle || 'Hàng tháng', 80);
  const move_in = cleanText(body.move_in || '', 120);
  const gender_preference = cleanText(body.gender_preference || 'Không yêu cầu', 40);
  const contact_name = cleanText(body.contact_name || '', 120);
  const contact_phone = cleanText(body.contact_phone || '', 20);

  const price = parseNonNegativeNumber(body.price, 0);
  const deposit = parseNonNegativeNumber(body.deposit, 0);
  const area =
    body.area === undefined || body.area === null || body.area === ''
      ? null
      : Number(body.area);
  const bedrooms = parseNonNegativeInt(body.bedrooms, 1);
  const bathrooms = parseNonNegativeInt(body.bathrooms, 1);
  const max_occupants = parseNonNegativeInt(body.max_occupants, 1);
  const electricity_price = parseNonNegativeNumber(body.electricity_price, 0);
  const water_price = parseNonNegativeNumber(body.water_price, 0);
  const internet_fee = parseNonNegativeNumber(body.internet_fee, 0);
  const service_fee = parseNonNegativeNumber(body.service_fee, 0);

  const resolvedPropertyType = PROPERTY_TYPES.includes(property_type)
    ? property_type
    : isDraft
      ? 'Phòng trọ'
      : '';
  if (!resolvedPropertyType) {
    errors.push('Loại hình phòng không hợp lệ.');
  }

  const resolvedFurnished = FURNISHED_OPTIONS.includes(furnished)
    ? furnished
    : isDraft
      ? 'Nội thất cơ bản'
      : '';
  if (!resolvedFurnished) {
    errors.push('Tình trạng nội thất không hợp lệ.');
  }

  if (Number.isNaN(price) || price > 1_000_000_000) {
    errors.push('Giá thuê phải là số không âm hợp lệ.');
  }
  if (Number.isNaN(deposit) || deposit > 5_000_000_000) {
    errors.push('Tiền đặt cọc phải là số không âm hợp lệ.');
  }
  if (area !== null && (!Number.isFinite(area) || area <= 0 || area > 10_000)) {
    errors.push('Diện tích phải lớn hơn 0 m².');
  }
  if (Number.isNaN(bedrooms) || bedrooms > 50) {
    errors.push('Số phòng ngủ không hợp lệ.');
  }
  if (Number.isNaN(bathrooms) || bathrooms > 50) {
    errors.push('Số phòng vệ sinh không hợp lệ.');
  }
  if (Number.isNaN(max_occupants) || max_occupants < 1 || max_occupants > 100) {
    errors.push('Số người ở tối đa phải từ 1 trở lên.');
  }
  if (
    Number.isNaN(electricity_price) ||
    Number.isNaN(water_price) ||
    Number.isNaN(internet_fee) ||
    Number.isNaN(service_fee)
  ) {
    errors.push('Các chi phí dịch vụ phải là số không âm hợp lệ.');
  }

  if (contact_phone && !PHONE_RE.test(contact_phone)) {
    errors.push('Số điện thoại liên hệ không hợp lệ.');
  }

  let images;
  if (body.images !== undefined) {
    const imgCheck = normalizeImageUrls(body.images, { ownerUserId });
    if (!imgCheck.ok) {
      errors.push(imgCheck.error);
    } else {
      images = imgCheck.images;
    }
  }

  if (!isDraft) {
    if (title.length < 5) errors.push('Tiêu đề tin đăng cần ít nhất 5 ký tự.');
    if (description.length < 20) errors.push('Mô tả chi tiết cần ít nhất 20 ký tự.');
    if (!Number.isFinite(price) || price <= 0) errors.push('Giá thuê hàng tháng phải lớn hơn 0.');
    if (area === null) errors.push('Vui lòng nhập diện tích phòng (m²).');
    if (!province) errors.push('Vui lòng nhập Tỉnh/Thành phố.');
    if (!district) errors.push('Vui lòng nhập Quận/Huyện.');
    if (!contact_name) errors.push('Vui lòng nhập tên người liên hệ.');
  } else {
    if (!title) errors.push('Vui lòng nhập tiêu đề để lưu bản nháp.');
  }

  const amenities = Array.isArray(body.amenities)
    ? [...new Set(body.amenities.map(v => cleanText(String(v), 80)).filter(Boolean))].slice(0, 30)
    : [];

  const contact_methods = Array.isArray(body.contact_methods)
    ? [...new Set(body.contact_methods.filter(m => CONTACT_METHODS.includes(m)))]
    : ['roommate', 'phone'];
  if (contact_methods.length === 0) contact_methods.push('roommate');

  const safeGender = ['Không yêu cầu', 'Nam', 'Nữ'].includes(gender_preference)
    ? gender_preference
    : 'Không yêu cầu';

  const safePaymentCycle = PAYMENT_CYCLES.includes(payment_cycle)
    ? payment_cycle
    : PAYMENT_CYCLES[0];

  if (errors.length > 0) {
    return { ok: false, errors, error: errors[0] };
  }

  const data = {
    title,
    description,
    property_type: resolvedPropertyType,
    room_type: resolvedPropertyType,
    price: Number.isFinite(price) ? Math.round(price) : 0,
    deposit: Number.isFinite(deposit) ? Math.round(deposit) : 0,
    area: area === null ? null : Math.round(area * 100) / 100,
    bedrooms,
    bathrooms,
    max_occupants,
    furnished: resolvedFurnished,
    province,
    city: province,
    district,
    ward,
    address,
    location_note,
    electricity_price: Math.round(electricity_price),
    water_price: Math.round(water_price),
    internet_fee: Math.round(internet_fee),
    service_fee: Math.round(service_fee),
    other_fees,
    payment_cycle: safePaymentCycle,
    amenities,
    contact_name,
    contact_phone,
    contact_methods,
    gender_preference: safeGender,
    move_in
  };

  if (images !== undefined) {
    data.images = images;
  }

  return { ok: true, data };
}

export function canTransitionStatus(currentStatus, nextStatus) {
  if (!LISTING_STATUSES.includes(nextStatus)) {
    return { ok: false, error: 'Trạng thái tin đăng không hợp lệ.' };
  }
  if (currentStatus === nextStatus) return { ok: true };

  if (nextStatus === 'REJECTED') {
    return { ok: false, error: 'Bạn không có quyền đặt trạng thái bị từ chối.' };
  }

  if (currentStatus === 'REJECTED' && nextStatus === 'ACTIVE') {
    return {
      ok: false,
      error: 'Tin bị từ chối cần chỉnh sửa và gửi duyệt lại trước khi hiển thị.'
    };
  }

  return { ok: true };
}

export function sanitizePostgrestSearch(value) {
  return String(value || '')
    .replace(/[%_,()]/g, ' ')
    .trim()
    .slice(0, 120);
}

/**
 * Formats listings returned from Supabase (URL-based images, cover first, phone privacy respected).
 * Exposes `public_id` only to the owner so the edit form can retain Cloudinary ownership metadata.
 */
export function formatListingsResponse(rows = [], { viewerId = null, includeContactPhone = true } = {}) {
  return rows.map(row => {
    const { users, ...rest } = row;
    const isOwner = Boolean(viewerId && (rest.landlord_id === viewerId || rest.user_id === viewerId));
    const rawImages = Array.isArray(rest.images) ? rest.images : [];
    const formattedImages = rawImages
      .map(img => {
        const entry = {
          id: img.id || '',
          url: typeof img === 'string' ? img : img.url || '',
          is_cover: Boolean(img?.is_cover),
          name: img?.name || ''
        };
        if (isOwner && img?.public_id) {
          entry.public_id = img.public_id;
        }
        return entry;
      })
      .filter(img => isValidImageUrl(img.url))
      .sort((a, b) => Number(b.is_cover) - Number(a.is_cover));

    const methods = Array.isArray(rest.contact_methods) ? rest.contact_methods : ['roommate', 'phone'];
    const canShowPhone = isOwner || (includeContactPhone && methods.includes('phone'));

    return {
      ...rest,
      landlord_id: rest.landlord_id || rest.user_id,
      user_id: rest.user_id || rest.landlord_id,
      province: rest.province || rest.city || '',
      city: rest.city || rest.province || '',
      property_type: rest.property_type || rest.room_type || 'Phòng trọ',
      price: Number(rest.price || 0),
      deposit: Number(rest.deposit || 0),
      area: rest.area !== null && rest.area !== undefined ? Number(rest.area) : null,
      electricity_price: Number(rest.electricity_price || 0),
      water_price: Number(rest.water_price || 0),
      internet_fee: Number(rest.internet_fee || 0),
      service_fee: Number(rest.service_fee || 0),
      views_count: Number(rest.views_count || 0),
      amenities: Array.isArray(rest.amenities) ? rest.amenities : [],
      contact_methods: methods,
      contact_phone: canShowPhone ? rest.contact_phone || '' : '',
      images: formattedImages,
      cover_image: formattedImages[0]?.url || '',
      owner_name: users?.name || rest.contact_name || 'Chủ trọ RoomMate',
      owner_joined_at: users?.created_at || null,
      owner_phone_verified: Boolean(users?.phone_verified)
    };
  });
}

export function buildFullAddress(listing) {
  return [listing.address, listing.ward, listing.district, listing.province || listing.city]
    .map(part => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(', ');
}
