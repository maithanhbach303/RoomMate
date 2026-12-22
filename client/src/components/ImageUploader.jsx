import React, { useState } from 'react';
import { AlertCircle, ImageOff, Link2, Plus, Star, Trash2 } from 'lucide-react';
import { MAX_IMAGES_PER_LISTING } from '../lib/constants';

function isValidUrl(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed || trimmed.length > 2000) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * URL-based image manager:
 * - Paste one or multiple image URLs (http:// or https://)
 * - Preview thumbnails immediately (detects broken links)
 * - Pick cover image or remove any image URL
 */
export default function ImageUploader({
  images = [],
  onChange,
  disabled = false
}) {
  const [urlInput, setUrlInput] = useState('');
  const [multiMode, setMultiMode] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [brokenIds, setBrokenIds] = useState(new Set());

  function addUrls(rawText) {
    setErrorMsg('');
    if (disabled) return;

    const candidates = rawText
      .split(/\r?\n|,/)
      .map(s => s.trim())
      .filter(Boolean);

    if (candidates.length === 0) {
      setErrorMsg('Vui lòng dán ít nhất một đường dẫn ảnh (https://...).');
      return;
    }

    const existingUrls = new Set(images.map(img => img.url));
    const remaining = MAX_IMAGES_PER_LISTING - images.length;
    if (remaining <= 0) {
      setErrorMsg(`Mỗi tin đăng chỉ được lưu tối đa ${MAX_IMAGES_PER_LISTING} ảnh.`);
      return;
    }

    const accepted = [];
    const rejected = [];

    for (const url of candidates) {
      if (!isValidUrl(url)) {
        rejected.push(`URL không hợp lệ: ${url.slice(0, 60)}`);
        continue;
      }
      if (existingUrls.has(url)) {
        rejected.push(`URL đã tồn tại: ${url.slice(0, 60)}`);
        continue;
      }
      if (accepted.length >= remaining) {
        rejected.push(`Vượt giới hạn ${MAX_IMAGES_PER_LISTING} ảnh`);
        break;
      }
      existingUrls.add(url);
      accepted.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${accepted.length}`,
        url,
        is_cover: false,
        name: ''
      });
    }

    if (accepted.length > 0) {
      const next = [...images, ...accepted];
      if (!next.some(img => img.is_cover)) {
        next[0] = { ...next[0], is_cover: true };
      }
      onChange(next);
      setUrlInput('');
    }

    if (rejected.length > 0) {
      setErrorMsg(rejected.join(' · '));
    }
  }

  function handleSelectCover(id) {
    onChange(images.map(img => ({ ...img, is_cover: img.id === id })));
  }

  function handleRemove(id) {
    const next = images.filter(img => img.id !== id);
    if (next.length > 0 && !next.some(img => img.is_cover)) {
      next[0] = { ...next[0], is_cover: true };
    }
    onChange(next);
    setBrokenIds(prev => {
      const copy = new Set(prev);
      copy.delete(id);
      return copy;
    });
  }

  function handleKeyDown(e) {
    if (!multiMode && e.key === 'Enter') {
      e.preventDefault();
      addUrls(urlInput);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <Link2 size={17} className="text-brand-600" />
            Thêm ảnh bằng đường dẫn URL
            <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-500">
              {images.length}/{MAX_IMAGES_PER_LISTING}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setMultiMode(m => !m);
              setErrorMsg('');
            }}
            className="text-xs font-bold text-brand-700 hover:underline"
          >
            {multiMode ? 'Chuyển sang nhập 1 URL' : 'Dán nhiều URL cùng lúc'}
          </button>
        </div>

        {multiMode ? (
          <div className="space-y-2.5">
            <textarea
              rows={4}
              value={urlInput}
              disabled={disabled}
              onChange={e => setUrlInput(e.target.value)}
              placeholder={'https://example.com/phong-1.jpg\nhttps://example.com/phong-2.jpg\nMỗi dòng một URL ảnh...'}
              className="input bg-white"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={disabled || !urlInput.trim()}
                onClick={() => addUrls(urlInput)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                <Plus size={16} /> Thêm tất cả URL
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              type="url"
              value={urlInput}
              disabled={disabled}
              onChange={e => setUrlInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="https://images.unsplash.com/photo-..."
              className="input flex-1 bg-white"
            />
            <button
              type="button"
              disabled={disabled || !urlInput.trim()}
              onClick={() => addUrls(urlInput)}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <Plus size={16} /> Thêm ảnh
            </button>
          </div>
        )}

        <p className="mt-2.5 text-xs text-slate-500">
          Chỉ chấp nhận đường dẫn bắt đầu bằng <code>https://</code> hoặc <code>http://</code>. Tối đa {MAX_IMAGES_PER_LISTING} ảnh cho mỗi tin đăng.
        </p>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {images.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
          {images.map(img => {
            const isBroken = brokenIds.has(img.id);
            return (
              <div
                key={img.id}
                className={`group overflow-hidden rounded-2xl border bg-white ${
                  img.is_cover ? 'border-brand-500 ring-2 ring-brand-500/25' : 'border-slate-200'
                }`}
              >
                <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                  {isBroken ? (
                    <div className="grid h-full place-items-center p-4 text-center text-slate-400">
                      <div>
                        <ImageOff size={28} className="mx-auto text-rose-400" />
                        <p className="mt-1.5 text-[11px] font-semibold text-rose-600">
                          Không tải được ảnh từ URL này
                        </p>
                      </div>
                    </div>
                  ) : (
                    <img
                      src={img.url}
                      alt={img.name || 'Ảnh phòng trọ'}
                      className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                      onError={() => setBrokenIds(prev => new Set(prev).add(img.id))}
                    />
                  )}

                  {img.is_cover && (
                    <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-brand-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow">
                      <Star size={11} fill="currentColor" /> Ảnh bìa
                    </span>
                  )}
                </div>

                <div className="space-y-2 p-2.5">
                  <p className="truncate text-[11px] text-slate-400" title={img.url}>
                    {img.url}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={disabled || img.is_cover}
                      onClick={() => handleSelectCover(img.id)}
                      className={`text-xs font-bold transition ${
                        img.is_cover
                          ? 'text-brand-700'
                          : 'text-slate-600 hover:text-brand-700'
                      }`}
                    >
                      {img.is_cover ? 'Đang là ảnh bìa' : 'Đặt làm ảnh bìa'}
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleRemove(img.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                      title="Xóa URL ảnh"
                      aria-label="Xóa URL ảnh"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
          Gợi ý: Bạn có thể dán link ảnh phòng từ Google Photos công khai, Imgur, Cloudinary hoặc bất kỳ host ảnh `https://` nào.
        </div>
      )}
    </div>
  );
}
