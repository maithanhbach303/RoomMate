const API = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

export const getToken = () => localStorage.getItem('rm_token');
export const setToken = token => {
  if (token) localStorage.setItem('rm_token', token);
  else localStorage.removeItem('rm_token');
};

export async function apiCall(path, opts = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(opts.headers || {})
  };

  const res = await fetch(API + path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Yêu cầu thất bại (${res.status}).`);
    err.status = res.status;
    err.errors = data.errors;
    throw err;
  }
  return data;
}
