const API = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

export const getToken = () => localStorage.getItem('rm_token');
export const setToken = token => {
  if (token) localStorage.setItem('rm_token', token);
  else localStorage.removeItem('rm_token');
};

export async function apiCall(path, opts = {}) {
  const token = getToken();
  const isFormData = opts.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(opts.headers || {})
  };

  const res = await fetch(API + path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Yêu cầu thất bại (${res.status}).`);
    err.status = res.status;
    err.code = data.code;
    err.errors = data.errors;
    err.retry_after = data.retry_after;
    err.remaining_attempts = data.remaining_attempts;
    err.locked = data.locked;
    throw err;
  }
  return data;
}

/**
 * Uploads selected image files through the Express backend to Cloudinary.
 * Returns { images: [{ id, url, public_id, is_cover, name }] }.
 */
export async function uploadImagesToCloudinary(files) {
  const formData = new FormData();
  files.forEach(file => {
    formData.append('images', file);
  });
  return apiCall('/uploads/images', {
    method: 'POST',
    body: formData
  });
}
