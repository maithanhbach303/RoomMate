import crypto from 'node:crypto';

const DEFAULT_FOLDER = 'roommate/listings';

export function getCloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || '';
  const folder = (process.env.CLOUDINARY_FOLDER?.trim() || DEFAULT_FOLDER).replace(/^\/+|\/+$/g, '');
  return { cloudName, apiKey, apiSecret, folder };
}

export function isCloudinaryConfigured() {
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  return Boolean(cloudName && apiKey && apiSecret);
}

/**
 * Generates official Cloudinary SHA-1 signature for signed REST API requests.
 * Excludes empty values, `file`, `cloud_name`, `resource_type`, and `api_key`.
 */
export function signCloudinaryParams(params, apiSecret) {
  const excluded = new Set(['file', 'cloud_name', 'resource_type', 'api_key', 'signature']);
  const toSign = Object.entries(params)
    .filter(([k, v]) => !excluded.has(k) && v !== undefined && v !== null && String(v) !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  return crypto
    .createHash('sha1')
    .update(`${toSign}${apiSecret}`)
    .digest('hex');
}

/**
 * Uploads an image Buffer to Cloudinary and returns its secure URL and public_id.
 * Uses native Node fetch + FormData + Blob (zero external dependencies).
 */
export async function uploadBufferToCloudinary(
  buffer,
  { mimeType = 'image/jpeg', filename = 'room.jpg', subfolder = '', fetchImpl = fetch } = {}
) {
  const { cloudName, apiKey, apiSecret, folder } = getCloudinaryConfig();
  if (!cloudName || !apiKey || !apiSecret) {
    throw Object.assign(
      new Error(
        'Chưa cấu hình Cloudinary trên server (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET).'
      ),
      { status: 503 }
    );
  }

  const targetFolder = subfolder
    ? `${folder}/${String(subfolder).replace(/^\/+|\/+$/g, '')}`
    : folder;
  const timestamp = Math.floor(Date.now() / 1000);
  const signParams = {
    folder: targetFolder,
    timestamp
  };
  const signature = signCloudinaryParams(signParams, apiSecret);

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType }), filename || 'room.jpg');
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', targetFolder);
  form.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;
  const res = await fetchImpl(endpoint, { method: 'POST', body: form });
  const data = await res.json().catch(() => ({}));

  if (!res.ok || !data?.secure_url) {
    const message = data?.error?.message || `Cloudinary upload failed (${res.status}).`;
    throw Object.assign(new Error(`Không thể tải ảnh lên Cloudinary: ${message}`), {
      status: 502
    });
  }

  return {
    url: data.secure_url,
    public_id: data.public_id || '',
    width: data.width || null,
    height: data.height || null,
    format: data.format || '',
    bytes: data.bytes || buffer.length
  };
}

/**
 * Deletes an image from Cloudinary by public_id (signed, best-effort).
 */
export async function deleteFromCloudinary(publicId, { fetchImpl = fetch } = {}) {
  if (!publicId || typeof publicId !== 'string') return { ok: false, skipped: true };
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  if (!cloudName || !apiKey || !apiSecret) return { ok: false, skipped: true };

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams({ public_id: publicId, timestamp }, apiSecret);

  const form = new FormData();
  form.append('public_id', publicId);
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/destroy`;
  try {
    const res = await fetchImpl(endpoint, { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data?.result === 'ok', result: data?.result };
  } catch {
    return { ok: false };
  }
}

/**
 * Validates that a client-supplied public_id belongs strictly to the authenticated user's folder.
 * Prevents deleting another user's Cloudinary asset via forged payloads.
 */
export function isOwnedCloudinaryPublicId(publicId, userId) {
  if (!publicId || typeof publicId !== 'string' || !userId) return false;
  const { folder } = getCloudinaryConfig();
  const prefix = `${folder}/${userId}/`;
  return publicId.startsWith(prefix) && !publicId.includes('..');
}
