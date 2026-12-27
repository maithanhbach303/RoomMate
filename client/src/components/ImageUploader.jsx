import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Cloud,
  ImageOff,
  Link2,
  Loader2,
  Plus,
  Star,
  Trash2,
  UploadCloud
} from 'lucide-react';
import { uploadImagesToCloudinary } from '../lib/api';
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_IMAGES_PER_LISTING
} from '../lib/constants';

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
 * Hybrid image uploader:
 * - Default mode: upload files through backend -> Cloudinary -> stores returned HTTPS URL
 * - Optional mode: paste image URL(s) directly
 */
export default function ImageUploader({
  images = [],
  onChange,
  onUploadingChange,
  disabled = false
}) {
  const inputRef = useRef(null);
  const [mode, setMode] = useState('upload'); // 'upload' | 'url'
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [multiUrl, setMultiUrl] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [brokenIds, setBrokenIds] = useState(new Set());

  function setBusyState(next) {
    setUploading(next);
    onUploadingChange?.(next);
  }

  async function handleFiles(fileList) {
    setErrorMsg('');
    if (disabled || uploading) return;

    const files = Array.from(fileList || []);
    if (!files.length) return;

    const remaining = MAX_IMAGES_PER_LISTING - images.length;
    if (remaining <= 0) {
      setErrorMsg(`Mỗi tin đăng chỉ được tối đa ${MAX_IMAGES_PER_LISTING} ảnh.`);
      return;
    }

    const accepted = [];
    const rejected = [];

    for (const file of files) {
      const normalizedType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
      if (!ALLOWED_IMAGE_TYPES.includes(normalizedType)) {
        rejected.push(`${file.name} (chỉ chấp nhận JPG, PNG, WebP)`);
        continue;
      }
      if (file.size > MAX_IMAGE_SIZE_BYTES) {
        rejected.push(`${file.name} (vượt quá 5MB)`);
        continue;
      }
      if (accepted.length >= remaining) {
        rejected.push(`${file.name} (vượt giới hạn ${MAX_IMAGES_PER_LISTING} ảnh)`);
        continue;
      }
      accepted.push(file);
    }

    if (rejected.length > 0) {
      setErrorMsg(`Một số ảnh không hợp lệ: ${rejected.join(', ')}.`);
    }
    if (accepted.length === 0) return;

    setBusyState(true);
    try {
      const data = await uploadImagesToCloudinary(accepted);
      const uploaded = Array.isArray(data.images) ? data.images : [];
      if (uploaded.length > 0) {
        const next = [...images, ...uploaded];
        if (!next.some(img => img.is_cover)) {
          next[0] = { ...next[0], is_cover: true };
        }
        onChange(next);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Không thể tải ảnh lên Cloudinary.');
    } finally {
      setBusyState(false);
    }
  }

  function addUrls(rawText) {
    setErrorMsg('');
    if (disabled || uploading) return;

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

  const busy = disabled || uploading;

  return (
    <div className="space-y-4">
      {/* Mode switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMode('upload');
              setErrorMsg('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              mode === 'upload'
                ? 'bg-white text-brand-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UploadCloud size={15} /> Tải ảnh lên (Cloudinary)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMode('url');
              setErrorMsg('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              mode === 'url'
                ? 'bg-white text-brand-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Link2 size={15} /> Dán URL ảnh
          </button>
        </div>

        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">
          {images.length} / {MAX_IMAGES_PER_LISTING} ảnh
        </span>
      </div>

      {mode === 'upload' ? (
        <div
          onDragOver={e => {
            e.preventDefault();
            if (!busy) setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={e => {
            e.preventDefault();
            setDragActive(false);
            handleFiles(e.dataTransfer.files);
          }}
          onClick={() => !busy && inputRef.current?.click()}
          className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition ${
            dragActive
              ? 'border-brand-500 bg-brand-50/70'
              : 'border-slate-300 bg-slate-50/70 hover:border-brand-500 hover:bg-brand-50/30'
          } ${busy ? 'cursor-not-allowed opacity-70' : ''}`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            disabled={busy}
            className="hidden"
            onChange={e => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white text-brand-600 shadow-sm">
            {uploading ? <Loader2 size={28} className="animate-spin" /> : <Cloud size={28} />}
          </div>
          <p className="mt-4 text-sm font-bold text-slate-800">
            {uploading ? (
              'Đang tải ảnh lên Cloudinary...'
            ) : (
              <>
                Kéo thả ảnh vào đây hoặc{' '}
                <span className="text-brand-700 underline">chọn từ thiết bị</span>
              </>
            )}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Ảnh được tải lên Cloudinary và tự lưu bằng đường dẫn HTTPS vào cơ sở dữ liệu · JPG, PNG, WebP · Tối đa 5MB/ảnh
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <Link2 size={16} className="text-brand-600" />
              Dán đường dẫn ảnh trực tiếp
            </span>
            <button
              type="button"
              onClick={() => {
                setMultiUrl(m => !m);
                setErrorMsg('');
              }}
              className="text-xs font-bold text-brand-700 hover:underline"
            >
              {multiUrl ? 'Nhập 1 URL' : 'Dán nhiều URL'}
            </button>
          </div>

          {multiUrl ? (
            <div className="space-y-2.5">
              <textarea
                rows={4}
                value={urlInput}
                disabled={busy}
                onChange={e => setUrlInput(e.target.value)}
                placeholder={'https://res.cloudinary.com/...\nhttps://example.com/phong-2.jpg'}
                className="input bg-white"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy || !urlInput.trim()}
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
                disabled={busy}
                onChange={e => setUrlInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addUrls(urlInput);
                  }
                }}
                placeholder="https://res.cloudinary.com/..."
                className="input flex-1 bg-white"
              />
              <button
                type="button"
                disabled={busy || !urlInput.trim()}
                onClick={() => addUrls(urlInput)}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                <Plus size={16} /> Thêm ảnh
              </button>
            </div>
          )}
        </div>
      )}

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
            const isCloudinaryUrl = /res\.cloudinary\.com/i.test(img.url || '');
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

                  {isCloudinaryUrl && (
                    <span className="absolute right-2 top-2 rounded-full bg-slate-950/70 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur">
                      Cloudinary
                    </span>
                  )}
                </div>

                <div className="space-y-2 p-2.5">
                  <p className="truncate text-[11px] text-slate-400" title={img.url}>
                    {img.name || img.url}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={busy || img.is_cover}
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
                      disabled={busy}
                      onClick={() => handleRemove(img.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                      title="Xóa ảnh"
                      aria-label="Xóa ảnh"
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
          Gợi ý: Tải ảnh trực tiếp từ thiết bị để tự động đẩy lên Cloudinary, hoặc chuyển sang tab &ldquo;Dán URL ảnh&rdquo; nếu đã có link sẵn.
        </div>
      )}
    </div>
  );
}
